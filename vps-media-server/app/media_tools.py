from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import socket
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote, urlparse

import httpx

from .validators import (
    ALLOWED_AUDIO_BITRATES,
    is_blocked_internal_host,
    is_valid_drive_file_id,
    normalize_subtitle_lang,
    sanitize_base_filename,
    validate_external_download_url,
)

ProgressCallback = Callable[[str | None, int | None], None]


async def _probe_binary(binary: str, args: list[str]) -> dict[str, Any]:
    try:
        proc = await asyncio.create_subprocess_exec(
            binary,
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=5.0)
        if proc.returncode != 0:
            return {"available": False, "version": None}
        first_line = stdout.decode("utf-8", errors="replace").splitlines()[0].strip()
        return {"available": True, "version": first_line[:120] or "available"}
    except Exception:
        return {"available": False, "version": None}


async def detect_tools() -> dict[str, dict[str, Any]]:
    ffmpeg, ffprobe, mkvmerge, aria2c = await asyncio.gather(
        _probe_binary("ffmpeg", ["-version"]),
        _probe_binary("ffprobe", ["-version"]),
        _probe_binary("mkvmerge", ["--version"]),
        _probe_binary("aria2c", ["--version"]),
    )
    return {
        "ffmpeg": ffmpeg,
        "ffprobe": ffprobe,
        "mkvmerge": mkvmerge,
        "aria2c": aria2c,
    }


def get_disk_stats(dir_path: Path) -> dict[str, int | None]:
    try:
        usage = shutil.disk_usage(dir_path)
        return {"totalBytes": int(usage.total), "freeBytes": int(usage.free)}
    except Exception:
        return {"totalBytes": None, "freeBytes": None}


async def assert_public_hostname(hostname: str) -> None:
    if is_blocked_internal_host(hostname):
        raise ValueError("Host tujuan termasuk alamat privat/lokal dan diblokir demi keamanan.")

    loop = asyncio.get_running_loop()
    try:
        infos = await loop.getaddrinfo(hostname, None, proto=socket.IPPROTO_TCP)
    except Exception as exc:
        raise ValueError(f'Domain "{hostname}" tidak dapat di-resolve (DNS gagal).') from exc

    if not infos:
        raise ValueError(f'Domain "{hostname}" tidak memiliki alamat IP valid.')

    for info in infos:
        ip_str = info[4][0]
        if is_blocked_internal_host(ip_str):
            raise ValueError(
                f'Domain "{hostname}" mengarah ke IP privat ({ip_str}) dan diblokir demi keamanan.'
            )


async def probe_media_file(abs_path: Path) -> dict[str, Any]:
    proc = await asyncio.create_subprocess_exec(
        "ffprobe",
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(abs_path),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=30.0)
    except TimeoutError as exc:
        proc.kill()
        await proc.wait()
        raise ValueError("Timeout saat menganalisis video dengan ffprobe.") from exc

    if proc.returncode != 0:
        err_text = stderr.decode("utf-8", errors="replace").strip()[:180]
        raise ValueError(
            f"File bukan video yang valid atau korup (ffprobe gagal){': ' + err_text if err_text else '.'}"
        )

    try:
        parsed = json.loads(stdout.decode("utf-8", errors="replace") or "{}")
    except json.JSONDecodeError as exc:
        raise ValueError("Gagal membaca output metadata ffprobe.") from exc

    streams = parsed.get("streams") or []
    fmt = parsed.get("format") or {}

    video_stream = next(
        (
            s
            for s in streams
            if s.get("codec_type") == "video" and (s.get("disposition") or {}).get("attached_pic") != 1
        ),
        None,
    )
    if not video_stream:
        raise ValueError("File tidak memiliki stream video yang valid.")

    audio_streams = [
        {
            "index": idx,
            "codec": str(s.get("codec_name") or "").lower(),
            "channels": int(s["channels"]) if s.get("channels") else None,
            "language": (s.get("tags") or {}).get("language"),
        }
        for idx, s in enumerate(st for st in streams if st.get("codec_type") == "audio")
    ]

    subtitle_streams = [
        {
            "index": idx,
            "codec": str(s.get("codec_name") or "").lower(),
            "language": (s.get("tags") or {}).get("language"),
            "title": (s.get("tags") or {}).get("title"),
        }
        for idx, s in enumerate(st for st in streams if st.get("codec_type") == "subtitle")
    ]

    raw_duration = fmt.get("duration") or video_stream.get("duration") or "0"
    try:
        duration_sec = float(raw_duration)
        if duration_sec <= 0:
            duration_sec = None
    except (TypeError, ValueError):
        duration_sec = None

    try:
        size_bytes = int(fmt.get("size") or 0) or None
    except (TypeError, ValueError):
        size_bytes = None

    return {
        "formatName": str(fmt.get("format_name") or "").lower(),
        "durationSec": duration_sec,
        "sizeBytes": size_bytes,
        "video": {
            "codec": str(video_stream.get("codec_name") or "").lower(),
            "pixFmt": str(video_stream.get("pix_fmt") or "").lower(),
            "width": int(video_stream["width"]) if video_stream.get("width") else None,
            "height": int(video_stream["height"]) if video_stream.get("height") else None,
        },
        "audio": audio_streams,
        "subtitles": subtitle_streams,
    }


def _infer_ext(url_str: str, content_type: str, content_disposition: str) -> str | None:
    for candidate in (content_disposition, url_str):
        if re.search(r'\.mkv(?:["\';?\s]|$)', candidate, re.IGNORECASE):
            return "mkv"
        if re.search(r'\.mp4(?:["\';?\s]|$)', candidate, re.IGNORECASE):
            return "mp4"
    ct = (content_type or "").lower()
    if "matroska" in ct:
        return "mkv"
    if "mp4" in ct:
        return "mp4"
    return None


def _parse_aria2_line(line: str) -> tuple[int | None, str | None, str | None]:
    pct_m = re.search(r"\((\d{1,3})%\)", line)
    speed_m = re.search(r"DL:([^\s\]]+)", line)
    eta_m = re.search(r"ETA:([^\s\]]+)", line)
    pct = min(99, max(0, int(pct_m.group(1)))) if pct_m else None
    speed = speed_m.group(1) if speed_m else None
    eta = eta_m.group(1) if eta_m else None
    return pct, speed, eta


async def _terminate_proc(proc: asyncio.subprocess.Process) -> None:
    if proc.returncode is not None:
        return
    try:
        proc.terminate()
        await asyncio.wait_for(proc.wait(), timeout=3.0)
    except Exception:
        try:
            proc.kill()
            await proc.wait()
        except Exception:
            pass


async def _run_subproc_with_cancel(
    cmd: list[str],
    cancel_event: asyncio.Event,
    on_stdout_line: Callable[[str], None] | None = None,
    on_stderr_line: Callable[[str], None] | None = None,
) -> tuple[int, str]:
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    tail_err: list[str] = []

    async def _read_stream(
        stream: asyncio.StreamReader | None,
        handler: Callable[[str], None] | None,
        capture: bool,
    ) -> None:
        if stream is None:
            return
        buf = b""
        while True:
            chunk = await stream.read(4096)
            if not chunk:
                break
            buf += chunk
            parts = re.split(rb"[\r\n]+", buf)
            buf = parts[-1]
            for raw_line in parts[:-1]:
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                if capture:
                    tail_err.append(line)
                    if len(tail_err) > 25:
                        tail_err.pop(0)
                if handler:
                    handler(line)
        if buf:
            line = buf.decode("utf-8", errors="replace").strip()
            if line:
                if capture:
                    tail_err.append(line)
                if handler:
                    handler(line)

    async def _watch_cancel() -> None:
        await cancel_event.wait()
        await _terminate_proc(proc)

    cancel_task = asyncio.create_task(_watch_cancel())
    try:
        await asyncio.gather(
            _read_stream(proc.stdout, on_stdout_line, capture=False),
            _read_stream(proc.stderr, on_stderr_line, capture=True),
        )
        code = await proc.wait()
    finally:
        cancel_task.cancel()
        try:
            await cancel_task
        except asyncio.CancelledError:
            pass

    return code, " | ".join(tail_err[-4:])


async def download_url_with_aria2c(
    *,
    url: str,
    target_dir: Path,
    preferred_name: str | None,
    cancel_event: asyncio.Event,
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    ok, normalized_url, hostname = validate_external_download_url(url)
    if not ok:
        raise ValueError(normalized_url)
    await assert_public_hostname(hostname)

    if on_progress:
        on_progress("Memeriksa tautan download...", 2)

    detected_ext = _infer_ext(normalized_url, "", "")
    header_filename = ""

    async with httpx.AsyncClient(follow_redirects=True, timeout=15.0) as client:
        try:
            resp = await client.head(normalized_url)
            if resp.status_code in {403, 405, 501}:
                async with client.stream("GET", normalized_url, headers={"Range": "bytes=0-0"}) as r2:
                    resp = r2
            if resp.status_code not in {200, 206}:
                raise ValueError(
                    f"URL download tidak dapat diakses (HTTP {resp.status_code}). Pastikan tautan adalah direct link yang aktif."
                )

            final_host = resp.url.host or ""
            if final_host:
                await assert_public_hostname(final_host)

            ct = (resp.headers.get("content-type") or "").lower()
            if ct.startswith(("text/html", "text/plain", "application/json", "image/")):
                raise ValueError(
                    f'URL mengembalikan konten "{ct.split(";")[0]}", bukan file video langsung (direct download).'
                )

            cd = resp.headers.get("content-disposition") or ""
            cd_m = re.search(r'filename\*?=(?:UTF-8\'\'|")?([^";\r\n"]+)', cd, re.IGNORECASE)
            if cd_m:
                header_filename = unquote(cd_m.group(1)).strip()

            detected_ext = _infer_ext(str(resp.url), ct, cd) or detected_ext
        except httpx.HTTPError as exc:
            raise ValueError(f"Gagal menghubungi URL download: {exc}") from exc

    if cancel_event.is_set():
        raise ValueError("Proses download dibatalkan.")

    target_dir.mkdir(parents=True, exist_ok=True)
    url_basename = unquote(Path(urlparse(normalized_url).path).name)
    base_name = sanitize_base_filename(preferred_name or header_filename or url_basename, "video")
    suffix = hex(int(time.time() * 1000))[-5:]
    initial_ext = detected_ext or "mp4"
    temp_name = f"{base_name}-{suffix}.{initial_ext}"
    temp_abs = target_dir / temp_name

    if on_progress:
        on_progress("Mengunduh video dengan aria2c...", 5)

    last_aria_err = ""

    def _handle_aria_line(line: str) -> None:
        nonlocal last_aria_err
        if "ERROR" in line or "errorCode=" in line:
            last_aria_err = line
        pct, speed, eta = _parse_aria2_line(line)
        if (pct is not None or speed) and on_progress:
            speed_txt = f" ({speed}/s)" if speed else ""
            eta_txt = f" • ETA {eta}" if eta else ""
            on_progress(f"Mengunduh via aria2c{speed_txt}{eta_txt}", pct)

    cmd = [
        "aria2c",
        "--allow-overwrite=true",
        "--auto-file-renaming=false",
        "--max-connection-per-server=8",
        "--split=8",
        "--min-split-size=4M",
        "--max-tries=3",
        "--retry-wait=2",
        "--timeout=30",
        "--connect-timeout=15",
        "--summary-interval=1",
        "--console-log-level=notice",
        "--download-result=hide",
        "--dir",
        str(target_dir),
        "--out",
        temp_name,
        "--",
        normalized_url,
    ]

    try:
        code, stderr_tail = await _run_subproc_with_cancel(
            cmd,
            cancel_event,
            on_stdout_line=_handle_aria_line,
            on_stderr_line=_handle_aria_line,
        )
        if cancel_event.is_set():
            raise ValueError("Proses download dibatalkan.")
        if code != 0:
            detail = (last_aria_err or stderr_tail)[:180]
            raise ValueError(
                f"aria2c gagal mengunduh file (kode {code}){': ' + detail if detail else '.'}"
            )
    except Exception:
        temp_abs.unlink(missing_ok=True)
        Path(f"{temp_abs}.aria2").unlink(missing_ok=True)
        raise

    if on_progress:
        on_progress("Memvalidasi stream video dengan ffprobe...", 96)

    try:
        probe = await probe_media_file(temp_abs)
    except Exception:
        temp_abs.unlink(missing_ok=True)
        raise

    final_ext = "mkv" if "matroska" in probe["formatName"] else "mp4"
    final_abs = temp_abs
    if final_ext != initial_ext:
        final_abs = target_dir / f"{base_name}-{suffix}.{final_ext}"
        temp_abs.rename(final_abs)

    return {
        "absPath": final_abs,
        "fileName": final_abs.name,
        "extension": final_ext,
        "sizeBytes": final_abs.stat().st_size,
        "probe": probe,
    }


async def download_from_google_drive(
    *,
    file_id: str,
    file_name: str,
    extension: str,
    access_token: str,
    target_dir: Path,
    cancel_event: asyncio.Event,
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    if not is_valid_drive_file_id(file_id):
        raise ValueError("ID file Google Drive tidak valid.")
    if not access_token:
        raise ValueError("Token akses Google Drive tidak tersedia.")

    target_dir.mkdir(parents=True, exist_ok=True)
    safe_ext = "mkv" if extension == "mkv" else "mp4"
    base_name = sanitize_base_filename(file_name, f"gdrive-{file_id[:8]}")
    suffix = hex(int(time.time() * 1000))[-5:]
    out_name = f"{base_name}-{suffix}.{safe_ext}"
    out_abs = target_dir / out_name

    if on_progress:
        on_progress("Menyalin file dari Google Drive ke VPS...", 3)

    drive_url = (
        f"https://www.googleapis.com/drive/v3/files/{quote(file_id, safe='')}"
        "?alt=media&acknowledgeAbuse=true&supportsAllDrives=true"
    )

    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=None) as client:
            async with client.stream(
                "GET",
                drive_url,
                headers={"Authorization": f"Bearer {access_token}"},
            ) as resp:
                if resp.status_code in {401, 403}:
                    raise ValueError(
                        "Akses Google Drive ditolak atau token kedaluwarsa. Silakan login ulang Drive."
                    )
                if resp.status_code != 200:
                    raise ValueError(
                        f"Gagal menyalin file dari Google Drive (HTTP {resp.status_code})."
                    )

                total_bytes = int(resp.headers.get("content-length") or 0)
                downloaded = 0
                last_report = 0.0

                with out_abs.open("wb") as fh:
                    async for chunk in resp.aiter_bytes(chunk_size=256 * 1024):
                        if cancel_event.is_set():
                            raise ValueError("Proses salin dari Google Drive dibatalkan.")
                        fh.write(chunk)
                        downloaded += len(chunk)
                        now = time.monotonic()
                        if now - last_report >= 0.5 and on_progress:
                            last_report = now
                            pct = (
                                min(95, int(downloaded * 95 / total_bytes))
                                if total_bytes > 0
                                else None
                            )
                            mb = downloaded / (1024 * 1024)
                            total_txt = (
                                f" / {total_bytes / (1024 * 1024):.1f} MB"
                                if total_bytes > 0
                                else ""
                            )
                            on_progress(f"Menyalin dari Google Drive ({mb:.1f} MB{total_txt})...", pct)
    except Exception:
        out_abs.unlink(missing_ok=True)
        raise

    if on_progress:
        on_progress("Memvalidasi video hasil salin...", 97)

    try:
        probe = await probe_media_file(out_abs)
    except Exception:
        out_abs.unlink(missing_ok=True)
        raise

    return {
        "absPath": out_abs,
        "fileName": out_name,
        "extension": safe_ext,
        "sizeBytes": out_abs.stat().st_size,
        "probe": probe,
    }


async def _run_ffmpeg_progress(
    *,
    args: list[str],
    duration_sec: float | None,
    cancel_event: asyncio.Event,
    stage_prefix: str,
    on_progress: ProgressCallback | None = None,
) -> None:
    speed_label = ""

    def _on_stdout(line: str) -> None:
        nonlocal speed_label
        if line.startswith("speed="):
            speed_label = line[6:].strip()
        elif line.startswith("out_time_us=") and duration_sec and duration_sec > 0 and on_progress:
            try:
                us = int(line[12:].strip())
                pct = min(99, max(1, int((us / 1_000_000 / duration_sec) * 100)))
                spd = f" ({speed_label})" if speed_label and speed_label != "N/A" else ""
                on_progress(f"{stage_prefix}{spd}", pct)
            except ValueError:
                pass

    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", *args]
    code, err_tail = await _run_subproc_with_cancel(cmd, cancel_event, on_stdout_line=_on_stdout)
    if cancel_event.is_set():
        raise ValueError("Proses encode/remux FFmpeg dibatalkan.")
    if code != 0:
        raise ValueError(
            f"FFmpeg gagal memproses video (kode {code}){': ' + err_tail[:260] if err_tail else '.'}"
        )


async def _run_mkvmerge_progress(
    *,
    args: list[str],
    cancel_event: asyncio.Event,
    stage_prefix: str,
    on_progress: ProgressCallback | None = None,
) -> None:
    def _on_line(line: str) -> None:
        m = re.search(r"Progress:\s*(\d{1,3})%", line)
        if m and on_progress:
            pct = min(99, max(1, int(m.group(1))))
            on_progress(stage_prefix, pct)

    cmd = ["mkvmerge", *args]
    code, err_tail = await _run_subproc_with_cancel(
        cmd, cancel_event, on_stdout_line=_on_line, on_stderr_line=_on_line
    )
    if cancel_event.is_set():
        raise ValueError("Proses penggabungan subtitle (mkvmerge) dibatalkan.")
    # mkvmerge returns 0 (ok) or 1 (warnings but valid output); 2 = error
    if code not in {0, 1}:
        raise ValueError(
            f"mkvmerge gagal menggabungkan subtitle (kode {code}){': ' + err_tail[:260] if err_tail else '.'}"
        )


async def process_video_with_tools(
    *,
    input_abs_path: Path,
    output_dir: Path,
    output_base_name: str,
    optimize_stream: bool,
    reencode_video_mode: str,  # 'smart' | 'force'
    convert_audio_aac: bool,
    audio_bitrate: str,
    output_container: str,  # 'mp4' | 'mkv'
    subtitles: list[dict[str, Any]],
    cancel_event: asyncio.Event,
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    if on_progress:
        on_progress("Menganalisis codec video & audio...", 4)
    probe = await probe_media_file(input_abs_path)

    safe_bitrate = audio_bitrate if audio_bitrate in ALLOWED_AUDIO_BITRATES else "192k"
    subs = subtitles or []
    has_subs = len(subs) > 0
    container = "mkv" if output_container == "mkv" else "mp4"

    safe_base = sanitize_base_filename(output_base_name or input_abs_path.name, "encoded")
    suffix = hex(int(time.time() * 1000))[-5:]
    final_name = f"{safe_base}-{suffix}.{container}"
    final_abs = output_dir / final_name

    video_codec = probe["video"]["codec"]
    pix_fmt = probe["video"]["pixFmt"]
    is_browser_h264 = video_codec == "h264" and (not pix_fmt or pix_fmt in {"yuv420p", "yuvj420p"})

    needs_video_encode = optimize_stream and (reencode_video_mode == "force" or not is_browser_h264)
    has_audio = len(probe["audio"]) > 0
    first_audio = probe["audio"][0]["codec"] if has_audio else ""
    mp4_unsafe_audio = container == "mp4" and has_audio and first_audio not in {"aac", "mp3", "opus"}
    needs_aac = has_audio and (convert_audio_aac or mp4_unsafe_audio)

    if container == "mkv":
        mux_input = input_abs_path
        intermediate_path: Path | None = None
        try:
            if needs_video_encode or needs_aac:
                intermediate_path = output_dir / f".tmp-{safe_base}-{suffix}.mkv"
                ff_args = ["-y", "-i", str(input_abs_path), "-map", "0:v:0", "-map", "0:a?", "-map", "0:s?"]
                if needs_video_encode:
                    ff_args.extend(
                        [
                            "-c:v",
                            "libx264",
                            "-preset",
                            "veryfast",
                            "-crf",
                            "22",
                            "-pix_fmt",
                            "yuv420p",
                            "-profile:v",
                            "high",
                            "-level",
                            "4.1",
                        ]
                    )
                else:
                    ff_args.extend(["-c:v", "copy"])

                if needs_aac:
                    ff_args.extend(["-c:a", "aac", "-b:a", safe_bitrate, "-ac", "2", "-ar", "48000"])
                else:
                    ff_args.extend(["-c:a", "copy"])

                ff_args.extend(["-c:s", "copy", str(intermediate_path)])
                stage_label = (
                    "Mengencode video H.264 & audio AAC (FFmpeg)..."
                    if needs_video_encode
                    else "Mengonversi audio ke AAC tanpa re-encode video (FFmpeg)..."
                )
                await _run_ffmpeg_progress(
                    args=ff_args,
                    duration_sec=probe["durationSec"],
                    cancel_event=cancel_event,
                    stage_prefix=stage_label,
                    on_progress=lambda st, p: on_progress(
                        st, int(p * 0.8) if (has_subs and p is not None) else p
                    )
                    if on_progress
                    else None,
                )
                mux_input = intermediate_path

            if has_subs or mux_input == input_abs_path:
                mkv_args = ["-o", str(final_abs), str(mux_input)]
                for sub in subs:
                    lang = normalize_subtitle_lang(sub.get("language"))
                    title = re.sub(r"[\r\n\x00]", "", str(sub.get("title") or lang.upper()))[:80]
                    mkv_args.extend(
                        [
                            "--language",
                            f"0:{lang}",
                            "--track-name",
                            f"0:{title}",
                            "--default-track-flag",
                            f"0:{'yes' if sub.get('isDefault') else 'no'}",
                            str(sub["absPath"]),
                        ]
                    )

                await _run_mkvmerge_progress(
                    args=mkv_args,
                    cancel_event=cancel_event,
                    stage_prefix="Menggabungkan subtitle softsub dengan mkvmerge (tanpa burn/re-encode)...",
                    on_progress=lambda st, p: on_progress(
                        st, 80 + int(p * 0.18) if (intermediate_path and p is not None) else p
                    )
                    if on_progress
                    else None,
                )
            elif intermediate_path:
                os.replace(intermediate_path, final_abs)
                intermediate_path = None
        except Exception:
            final_abs.unlink(missing_ok=True)
            raise
        finally:
            if intermediate_path:
                intermediate_path.unlink(missing_ok=True)
    else:
        # MP4 output with FFmpeg (+faststart + optional AAC + optional mov_text softsubs)
        ff_args = ["-y", "-i", str(input_abs_path)]
        for sub in subs:
            ff_args.extend(["-i", str(sub["absPath"])])

        ff_args.extend(["-map", "0:v:0"])
        if has_audio:
            ff_args.extend(["-map", "0:a:0"])
        for i in range(len(subs)):
            ff_args.extend(["-map", f"{i + 1}:0"])

        if needs_video_encode:
            ff_args.extend(
                [
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "22",
                    "-pix_fmt",
                    "yuv420p",
                    "-profile:v",
                    "high",
                    "-level",
                    "4.1",
                ]
            )
        else:
            ff_args.extend(["-c:v", "copy"])

        if has_audio:
            if needs_aac:
                ff_args.extend(["-c:a", "aac", "-b:a", safe_bitrate, "-ac", "2", "-ar", "48000"])
            else:
                ff_args.extend(["-c:a", "copy"])

        if has_subs:
            ff_args.extend(["-c:s", "mov_text"])
            for i, sub in enumerate(subs):
                lang = normalize_subtitle_lang(sub.get("language"))
                title = re.sub(r"[\r\n\x00]", "", str(sub.get("title") or lang.upper()))[:80]
                ff_args.extend(
                    [
                        f"-metadata:s:s:{i}",
                        f"language={lang}",
                        f"-metadata:s:s:{i}",
                        f"title={title}",
                        f"-disposition:s:{i}",
                        "default" if sub.get("isDefault") else "0",
                    ]
                )

        ff_args.extend(["-movflags", "+faststart", str(final_abs)])

        stage_label = (
            "Mengencode H.264 + AAC + Faststart MP4 (FFmpeg)..."
            if needs_video_encode
            else "Remux cepat video + konversi audio AAC + Faststart MP4..."
            if needs_aac
            else "Optimisasi streaming Faststart & gabung subtitle MP4..."
        )

        try:
            await _run_ffmpeg_progress(
                args=ff_args,
                duration_sec=probe["durationSec"],
                cancel_event=cancel_event,
                stage_prefix=stage_label,
                on_progress=on_progress,
            )
        except Exception:
            final_abs.unlink(missing_ok=True)
            raise

    if on_progress:
        on_progress("Memverifikasi file hasil akhir...", 99)
    final_probe = await probe_media_file(final_abs)
    return {
        "absPath": final_abs,
        "fileName": final_name,
        "extension": container,
        "sizeBytes": final_abs.stat().st_size,
        "probe": final_probe,
    }
