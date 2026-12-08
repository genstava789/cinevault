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

from .subsource import decode_subtitle_to_utf8
from .validators import (
    ALLOWED_AUDIO_BITRATES,
    BURNABLE_SUBTITLE_EXTENSIONS,
    compute_encode_eta,
    format_media_timestamp,
    is_blocked_internal_host,
    is_valid_drive_file_id,
    normalize_subtitle_lang,
    parse_ffmpeg_speed,
    resolve_cropdetect_window,
    sanitize_base_filename,
    select_safe_crop_filter,
    validate_external_download_url,
)

ProgressCallback = Callable[[str | None, int | None], None]
MetricsCallback = Callable[[int | None, float | None], None]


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


def _format_ffmpeg_headers_arg(headers: dict[str, str] | None) -> str | None:
    if not headers:
        return None
    lines: list[str] = []
    for k, v in headers.items():
        clean_k = re.sub(r"[\r\n:]+", "", str(k)).strip()
        clean_v = re.sub(r"[\r\n]+", "", str(v)).strip()
        if clean_k and clean_v:
            lines.append(f"{clean_k}: {clean_v}")
    if not lines:
        return None
    return "\r\n".join(lines) + "\r\n"


async def probe_media_file(
    abs_path: Path | str,
    *,
    headers: dict[str, str] | None = None,
    timeout_sec: float = 30.0,
) -> dict[str, Any]:
    cmd = ["ffprobe", "-v", "error"]
    hdr_arg = _format_ffmpeg_headers_arg(headers)
    if hdr_arg:
        cmd.extend(["-headers", hdr_arg])
    cmd.extend(
        [
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(abs_path),
        ]
    )
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout_sec)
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
    cwd: Path | None = None,
) -> tuple[int, str]:
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        cwd=str(cwd) if cwd else None,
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


_CROPDETECT_RE = re.compile(r"crop=(\d+):(\d+):(\d+):(\d+)")


def _pick_representative_crop_lines(lines: list[str], limit: int = 8) -> list[str]:
    if len(lines) <= limit:
        return lines
    # Keep first, evenly spaced middle samples, and last line for readable diagnostic output
    step = (len(lines) - 1) / float(limit - 1)
    indices = sorted({int(round(i * step)) for i in range(limit)})
    return [lines[idx] for idx in indices]


async def run_manual_cropdetect(
    *,
    source_input: Path | str,
    probe: dict[str, Any],
    cancel_event: asyncio.Event,
    start_sec: float = 240.0,
    sample_duration_sec: float = 10.0,
    headers: dict[str, str] | None = None,
    timeout_sec: float | None = None,
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    """Run FFmpeg cropdetect from default minute 4 (240s) for 10s (safely adjusted for <4 min videos)
    and return both the recommended safe crop filter and printable raw FFmpeg output."""
    src_w = probe["video"].get("width")
    src_h = probe["video"].get("height")
    duration = probe.get("durationSec")
    if not src_w or not src_h:
        raise ValueError("Resolusi video tidak terbaca dari metadata ffprobe.")

    window = resolve_cropdetect_window(
        duration,
        requested_start_sec=start_sec,
        requested_duration_sec=sample_duration_sec,
    )
    actual_start = float(window["startSec"])
    actual_dur = float(window["sampleDurationSec"])
    window_adjusted = bool(window["adjusted"])
    window_note = str(window["reason"]) if window["reason"] else None

    hdr_arg = _format_ffmpeg_headers_arg(headers)

    async def _sample_window(seek_sec: float, dur_sec: float) -> tuple[list[tuple[int, int, int, int]], list[str]]:
        crops: list[tuple[int, int, int, int]] = []
        raw_lines: list[str] = []

        def _collect_crop(line: str) -> None:
            m = _CROPDETECT_RE.search(line)
            if m:
                crops.append(
                    (int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4)))
                )
                raw_lines.append(line.strip())

        cmd = ["ffmpeg", "-hide_banner", "-nostats"]
        if hdr_arg:
            cmd.extend(["-headers", hdr_arg])
        cmd.extend(
            [
                "-ss",
                f"{max(0.0, seek_sec):.2f}",
                "-i",
                str(source_input),
                "-t",
                f"{max(0.5, dur_sec):.2f}",
                "-vf",
                "cropdetect=limit=24:round=2:reset=0",
                "-an",
                "-sn",
                "-dn",
                "-f",
                "null",
                "-",
            ]
        )

        coro = _run_subproc_with_cancel(cmd, cancel_event, on_stderr_line=_collect_crop)
        if timeout_sec is not None:
            await asyncio.wait_for(coro, timeout=timeout_sec)
        else:
            await coro
        if cancel_event.is_set():
            raise ValueError("Proses cek cropdetect dibatalkan.")
        return crops, raw_lines

    if on_progress:
        on_progress(
            f"Memeriksa cropdetect ({window['startFormatted']}–{window['endFormatted']}, {actual_dur:g} dtk)...",
            35,
        )

    raw_crops, raw_lines = await _sample_window(actual_start, actual_dur)

    # Safety fallback if seek produced zero frames (e.g. broken index or short stream)
    if not raw_crops and actual_start > 0.0:
        fallback_dur = round(min(actual_dur, duration if duration and duration > 0 else 5.0), 2)
        if on_progress:
            on_progress(
                f"Fallback cek cropdetect dari 00:00 ({fallback_dur:g} dtk)...",
                65,
            )
        raw_crops, raw_lines = await _sample_window(0.0, fallback_dur)
        actual_start = 0.0
        actual_dur = fallback_dur
        window_adjusted = True
        window_note = (
            f"Frame pada posisi awal tidak terbaca; pemeriksaan dialihkan aman ke 00:00 selama {fallback_dur:g} detik."
        )

    if on_progress:
        on_progress("Menghitung area crop aman dari hasil FFmpeg...", 88)

    recommended = select_safe_crop_filter(raw_crops, src_w, src_h)
    sample_window_label = (
        f"{format_media_timestamp(actual_start)}–{format_media_timestamp(actual_start + actual_dur)} "
        f"({actual_dur:g} dtk)"
    )
    selected_lines = _pick_representative_crop_lines(raw_lines, limit=8)

    crop_detail = f"Tidak ada black bar signifikan (pertahankan {src_w}x{src_h})"
    if recommended:
        cm = _CROPDETECT_RE.match(recommended)
        if cm:
            cw, ch = int(cm.group(1)), int(cm.group(2))
            trim_parts: list[str] = []
            if src_h - ch > 0:
                trim_parts.append(f"-{src_h - ch}px tinggi")
            if src_w - cw > 0:
                trim_parts.append(f"-{src_w - cw}px lebar")
            trim_desc = f", {', '.join(trim_parts)}" if trim_parts else ""
            crop_detail = f"{recommended} (output {cw}x{ch}{trim_desc})"
        else:
            crop_detail = recommended

    dur_txt = format_media_timestamp(duration) if duration else "Tidak diketahui"
    output_lines = [
        f"Resolusi Asli : {src_w}x{src_h} • Durasi: {dur_txt}",
        f"Jendela Cek   : {sample_window_label}",
    ]
    if window_note:
        output_lines.append(f"Catatan Aman  : {window_note}")
    output_lines.append(f"Rekomendasi   : {crop_detail}")
    if selected_lines:
        output_lines.append(
            f"--- Output FFmpeg cropdetect ({len(raw_crops)} frame, sampel {len(selected_lines)}) ---"
        )
        output_lines.extend(selected_lines)
    else:
        output_lines.append("--- Output FFmpeg cropdetect: tidak ada sampel frame yang terdeteksi ---")

    summary = (
        f"{recommended} ({sample_window_label})"
        if recommended
        else f"Tidak ada black bar ({sample_window_label})"
    )

    return {
        "recommendedCrop": recommended,
        "hasBlackBars": bool(recommended),
        "sourceWidth": src_w,
        "sourceHeight": src_h,
        "durationSec": duration,
        "sampleStartSec": actual_start,
        "sampleDurationSec": actual_dur,
        "sampleWindowLabel": sample_window_label,
        "windowAdjusted": window_adjusted,
        "windowNote": window_note,
        "samplesCount": len(raw_crops),
        "rawLines": selected_lines,
        "outputText": "\n".join(output_lines),
        "summary": summary,
    }


async def detect_black_bars_crop(
    *,
    input_abs_path: Path,
    probe: dict[str, Any],
    cancel_event: asyncio.Event,
    on_progress: ProgressCallback | None = None,
) -> str | None:
    """Sample frames from default minute 4 for 10s (safely adjusted for <4 min videos)
    with FFmpeg cropdetect to trim persistent black bars without changing active picture quality."""
    src_w = probe["video"].get("width")
    src_h = probe["video"].get("height")
    if not src_w or not src_h:
        return None
    details = await run_manual_cropdetect(
        source_input=input_abs_path,
        probe=probe,
        cancel_event=cancel_event,
        start_sec=240.0,
        sample_duration_sec=10.0,
        on_progress=lambda st, _pct: on_progress(st, 8) if on_progress else None,
    )
    return details["recommendedCrop"]


async def _run_ffmpeg_progress(
    *,
    args: list[str],
    duration_sec: float | None,
    cancel_event: asyncio.Event,
    stage_prefix: str,
    on_progress: ProgressCallback | None = None,
    on_metrics: MetricsCallback | None = None,
    cwd: Path | None = None,
) -> None:
    started_mono = time.monotonic()
    last_emit_mono = 0.0
    ema_speed: float | None = None
    latest_speed_float: float | None = None
    latest_out_sec: float | None = None

    def _on_stdout(line: str) -> None:
        nonlocal last_emit_mono, ema_speed, latest_speed_float, latest_out_sec
        if line.startswith("speed="):
            parsed = parse_ffmpeg_speed(line[6:].strip())
            if parsed is not None:
                latest_speed_float = parsed
        elif line.startswith("out_time_us="):
            try:
                us = int(line[12:].strip())
                if us >= 0:
                    latest_out_sec = us / 1_000_000.0
            except ValueError:
                pass
        elif line.startswith("out_time_ms=") and latest_out_sec is None:
            try:
                ms = int(line[12:].strip())
                if ms >= 0:
                    latest_out_sec = ms / 1_000_000.0
            except ValueError:
                pass
        elif line.startswith("progress="):
            is_end = line == "progress=end"
            if not duration_sec or duration_sec <= 0 or latest_out_sec is None:
                return
            pct = 99 if is_end else min(99, max(1, int((latest_out_sec / duration_sec) * 100)))
            now_mono = time.monotonic()
            if last_emit_mono > 0.0 and not is_end and pct < 99 and (now_mono - last_emit_mono) < 0.75:
                return
            last_emit_mono = now_mono

            eta_sec, ema_speed = compute_encode_eta(
                duration_sec=duration_sec,
                out_time_sec=latest_out_sec,
                elapsed_sec=max(0.1, now_mono - started_mono),
                instant_speed=latest_speed_float,
                prev_ema_speed=ema_speed,
            )
            display_speed = ema_speed if ema_speed is not None else latest_speed_float
            spd_txt = f" ({display_speed:.2f}x)" if display_speed is not None else ""
            if on_progress:
                on_progress(f"{stage_prefix}{spd_txt}", pct)
            if on_metrics:
                on_metrics(
                    1 if is_end else eta_sec,
                    round(display_speed, 2) if display_speed is not None else None,
                )

    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", *args]
    code, err_tail = await _run_subproc_with_cancel(
        cmd, cancel_event, on_stdout_line=_on_stdout, cwd=cwd
    )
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
    crop_black_bars: bool = False,
    burn_subtitle: bool = False,
    on_progress: ProgressCallback | None = None,
    on_metrics: MetricsCallback | None = None,
) -> dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    if on_progress:
        on_progress("Menganalisis codec video & audio...", 4)
    probe = await probe_media_file(input_abs_path)

    safe_bitrate = audio_bitrate if audio_bitrate in ALLOWED_AUDIO_BITRATES else "192k"
    subs = list(subtitles or [])
    container = "mkv" if output_container == "mkv" else "mp4"

    safe_base = sanitize_base_filename(output_base_name or input_abs_path.name, "encoded")
    suffix = hex(int(time.time() * 1000))[-5:]
    final_name = f"{safe_base}-{suffix}.{container}"
    final_abs = output_dir / final_name

    # Optional auto-crop black bar detection (never scales active resolution)
    crop_filter: str | None = None
    if optimize_stream and crop_black_bars:
        crop_filter = await detect_black_bars_crop(
            input_abs_path=input_abs_path,
            probe=probe,
            cancel_event=cancel_event,
            on_progress=on_progress,
        )
        if on_progress:
            if crop_filter:
                on_progress(
                    f"Black bar terdeteksi ({crop_filter}) — memotong tanpa ubah kualitas...",
                    12,
                )
            else:
                on_progress("Tidak ditemukan black bar signifikan — mempertahankan frame asli...", 12)

    # Optional burn subtitle (hardsub) for .srt / .ass / .ssa
    burn_filter: str | None = None
    burned_sub_name: str | None = None
    filter_work_dir: Path | None = None
    softsub_tracks = list(subs)

    if optimize_stream and burn_subtitle:
        burn_candidate = next(
            (s for s in subs if s.get("isDefault") and s.get("format") in BURNABLE_SUBTITLE_EXTENSIONS),
            None,
        ) or next(
            (s for s in subs if s.get("format") in BURNABLE_SUBTITLE_EXTENSIONS),
            None,
        )
        if not burn_candidate:
            raise ValueError(
                "Burn subtitle memerlukan minimal 1 subtitle berformat .srt, .ass, atau .ssa."
            )

        burn_fmt = str(burn_candidate["format"]).lower()
        burned_sub_name = str(burn_candidate.get("title") or Path(str(burn_candidate["absPath"])).name)
        filter_work_dir = output_dir / f".subwork-{suffix}"
        filter_work_dir.mkdir(parents=True, exist_ok=True)
        staged_burn_file = filter_work_dir / f"burn.{burn_fmt}"
        raw_sub_bytes = Path(burn_candidate["absPath"]).read_bytes()
        staged_burn_file.write_bytes(decode_subtitle_to_utf8(raw_sub_bytes))

        if burn_fmt in {"ass", "ssa"}:
            burn_filter = f"ass=burn.{burn_fmt}"
        else:
            burn_filter = (
                "subtitles=burn.srt:charenc=UTF-8:"
                "force_style='FontName=DejaVu Sans,FontSize=20,Outline=1.5,Shadow=1,MarginV=24'"
            )

        softsub_tracks = [s for s in subs if s is not burn_candidate]

    vf_chain: list[str] = []
    if crop_filter:
        vf_chain.append(crop_filter)
    if burn_filter:
        vf_chain.append(burn_filter)

    has_softsubs = len(softsub_tracks) > 0
    video_codec = probe["video"]["codec"]
    pix_fmt = probe["video"]["pixFmt"]
    is_browser_h264 = video_codec == "h264" and (not pix_fmt or pix_fmt in {"yuv420p", "yuvj420p"})

    needs_video_encode = optimize_stream and (
        reencode_video_mode == "force" or not is_browser_h264 or bool(vf_chain)
    )
    has_audio = len(probe["audio"]) > 0
    first_audio = probe["audio"][0]["codec"] if has_audio else ""
    mp4_unsafe_audio = container == "mp4" and has_audio and first_audio not in {"aac", "mp3", "opus"}
    needs_aac = has_audio and (convert_audio_aac or mp4_unsafe_audio)

    video_encode_args: list[str] = [
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        "-threads",
        "0",
        "-pix_fmt",
        "yuv420p",
        "-profile:v",
        "high",
        "-level",
        "4.1",
        "-max_muxing_queue_size",
        "1024",
    ]
    if vf_chain:
        video_encode_args = ["-vf", ",".join(vf_chain), *video_encode_args]

    feature_parts: list[str] = []
    if crop_filter:
        feature_parts.append("Crop Black Bar")
    if burn_filter:
        feature_parts.append("Burn Sub")
    if needs_aac:
        feature_parts.append("AAC 2ch")
    feature_suffix = f" + {' + '.join(feature_parts)}" if feature_parts else ""

    progress_base = 12 if (optimize_stream and crop_black_bars) else 0

    def _scale_pct(raw_pct: int | None, end_pct: int) -> int | None:
        if raw_pct is None:
            return None
        return min(end_pct, int(progress_base + (raw_pct / 100.0) * (end_pct - progress_base)))

    try:
        if container == "mkv":
            mux_input = input_abs_path
            intermediate_path: Path | None = None
            try:
                if needs_video_encode or needs_aac:
                    intermediate_path = output_dir / f".tmp-{safe_base}-{suffix}.mkv"
                    ff_args = [
                        "-y",
                        "-i",
                        str(input_abs_path),
                        "-map",
                        "0:v:0",
                        "-map",
                        "0:a?",
                        "-map",
                        "0:s?",
                    ]
                    if needs_video_encode:
                        ff_args.extend(video_encode_args)
                    else:
                        ff_args.extend(["-c:v", "copy"])

                    if needs_aac:
                        ff_args.extend(["-c:a", "aac", "-b:a", safe_bitrate, "-ac", "2", "-ar", "48000"])
                    else:
                        ff_args.extend(["-c:a", "copy"])

                    ff_args.extend(["-c:s", "copy", str(intermediate_path)])
                    stage_label = (
                        f"Mengencode H.264{feature_suffix}..."
                        if needs_video_encode
                        else "Mengonversi audio ke AAC 2ch tanpa re-encode video..."
                    )
                    ff_end = 80 if has_softsubs else 98
                    await _run_ffmpeg_progress(
                        args=ff_args,
                        duration_sec=probe["durationSec"],
                        cancel_event=cancel_event,
                        stage_prefix=stage_label,
                        on_progress=lambda st, p: on_progress(st, _scale_pct(p, ff_end))
                        if on_progress
                        else None,
                        on_metrics=on_metrics,
                        cwd=filter_work_dir if burn_filter else None,
                    )
                    mux_input = intermediate_path

                if has_softsubs or mux_input == input_abs_path:
                    if on_metrics:
                        on_metrics(None, None)
                    mkv_args = ["-o", str(final_abs), str(mux_input)]
                    for sub in softsub_tracks:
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
                        stage_prefix="Menggabungkan subtitle softsub dengan mkvmerge...",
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
            # MP4 output with FFmpeg (+faststart + optional AAC 2ch + optional crop/burn + optional mov_text softsubs)
            ff_args = ["-y", "-i", str(input_abs_path)]
            for sub in softsub_tracks:
                ff_args.extend(["-i", str(sub["absPath"])])

            ff_args.extend(["-map", "0:v:0"])
            if has_audio:
                ff_args.extend(["-map", "0:a:0"])
            for i in range(len(softsub_tracks)):
                ff_args.extend(["-map", f"{i + 1}:0"])

            if needs_video_encode:
                ff_args.extend(video_encode_args)
            else:
                ff_args.extend(["-c:v", "copy"])

            if has_audio:
                if needs_aac:
                    ff_args.extend(["-c:a", "aac", "-b:a", safe_bitrate, "-ac", "2", "-ar", "48000"])
                else:
                    ff_args.extend(["-c:a", "copy"])

            if has_softsubs:
                ff_args.extend(["-c:s", "mov_text"])
                for i, sub in enumerate(softsub_tracks):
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
                f"Mengencode H.264{feature_suffix} + Faststart MP4..."
                if needs_video_encode
                else "Remux cepat video + audio AAC 2ch + Faststart MP4..."
                if needs_aac
                else "Optimisasi streaming Faststart & gabung subtitle MP4..."
            )

            try:
                await _run_ffmpeg_progress(
                    args=ff_args,
                    duration_sec=probe["durationSec"],
                    cancel_event=cancel_event,
                    stage_prefix=stage_label,
                    on_progress=lambda st, p: on_progress(st, _scale_pct(p, 98))
                    if on_progress
                    else None,
                    on_metrics=on_metrics,
                    cwd=filter_work_dir if burn_filter else None,
                )
            except Exception:
                final_abs.unlink(missing_ok=True)
                raise
    finally:
        if filter_work_dir:
            shutil.rmtree(filter_work_dir, ignore_errors=True)

    if on_progress:
        on_progress("Memverifikasi file hasil akhir...", 99)
    final_probe = await probe_media_file(final_abs)
    return {
        "absPath": final_abs,
        "fileName": final_name,
        "extension": container,
        "sizeBytes": final_abs.stat().st_size,
        "cropApplied": crop_filter,
        "burnedSubtitle": burned_sub_name,
        "probe": final_probe,
    }


async def _find_or_create_gdrive_folder(
    client: httpx.AsyncClient,
    headers: dict[str, str],
    folder_name: str,
) -> str | None:
    try:
        escaped = folder_name.replace("\\", "\\\\").replace("'", "\\'")
        q = (
            f"name = '{escaped}' and mimeType = 'application/vnd.google-apps.folder' "
            "and 'root' in parents and trashed = false"
        )
        list_resp = await client.get(
            "https://www.googleapis.com/drive/v3/files",
            params={"q": q, "fields": "files(id,name)", "pageSize": "1"},
            headers=headers,
            timeout=15.0,
        )
        if list_resp.status_code == 200:
            files = (list_resp.json() or {}).get("files") or []
            if files and isinstance(files[0], dict) and files[0].get("id"):
                return str(files[0]["id"])

        create_resp = await client.post(
            "https://www.googleapis.com/drive/v3/files",
            params={"fields": "id"},
            headers={**headers, "Content-Type": "application/json; charset=UTF-8"},
            json={
                "name": folder_name,
                "mimeType": "application/vnd.google-apps.folder",
                "parents": ["root"],
            },
            timeout=15.0,
        )
        if create_resp.status_code in (200, 201):
            fid = (create_resp.json() or {}).get("id")
            if fid:
                return str(fid)
    except Exception:
        return None
    return None


async def upload_file_to_google_drive(
    *,
    abs_path: Path,
    file_name: str,
    extension: str,
    access_token: str,
    cancel_event: asyncio.Event,
    folder_name: str = "CineVault Uploads",
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    if not abs_path.is_file():
        raise ValueError("File hasil proses tidak ditemukan untuk diunggah ke Google Drive.")
    if not access_token.strip():
        raise ValueError("Token akses Google Drive tidak tersedia.")

    file_size = abs_path.stat().st_size
    if file_size <= 0:
        raise ValueError("File hasil proses kosong dan tidak dapat diunggah ke Google Drive.")

    safe_ext = "mkv" if extension == "mkv" else "mp4"
    mime_type = "video/x-matroska" if safe_ext == "mkv" else "video/mp4"
    clean_name = f"{sanitize_base_filename(file_name, 'video')}.{safe_ext}"
    auth_headers = {"Authorization": f"Bearer {access_token.strip()}"}

    if on_progress:
        on_progress("Menyiapkan upload ke Google Drive...", 2)

    async with httpx.AsyncClient(
        follow_redirects=True,
        timeout=httpx.Timeout(120.0, connect=20.0),
    ) as client:
        folder_id = await _find_or_create_gdrive_folder(client, auth_headers, folder_name)
        metadata: dict[str, Any] = {"name": clean_name, "mimeType": mime_type}
        if folder_id:
            metadata["parents"] = [folder_id]

        init_resp = await client.post(
            "https://www.googleapis.com/upload/drive/v3/files",
            params={"uploadType": "resumable", "fields": "id,name,size,mimeType"},
            headers={
                **auth_headers,
                "Content-Type": "application/json; charset=UTF-8",
                "X-Upload-Content-Type": mime_type,
                "X-Upload-Content-Length": str(file_size),
            },
            json=metadata,
            timeout=30.0,
        )

        if init_resp.status_code == 401:
            raise ValueError(
                "Sesi Google Drive kedaluwarsa saat mulai upload. Silakan login ulang Google Drive di CMS."
            )
        if init_resp.status_code == 403:
            raise ValueError(
                "Izin upload Google Drive ditolak (403). Aktifkan ulang izin upload Google Drive di Pengaturan CMS atau periksa kuota penyimpanan Drive."
            )
        if init_resp.status_code not in (200, 201):
            raise ValueError(
                f"Google Drive menolak inisialisasi upload (HTTP {init_resp.status_code})."
            )

        session_uri = init_resp.headers.get("location")
        if not session_uri:
            raise ValueError("Google Drive tidak mengembalikan URL sesi resumable upload.")

        # 8 MB chunk size (multiple of 256 KiB as required by Google resumable uploads)
        chunk_size = 8 * 1024 * 1024
        uploaded = 0
        final_payload: dict[str, Any] | None = None

        with abs_path.open("rb") as fh:
            while uploaded < file_size:
                if cancel_event.is_set():
                    raise ValueError("Upload ke Google Drive dibatalkan.")

                chunk = fh.read(chunk_size)
                if not chunk:
                    break
                start = uploaded
                end = uploaded + len(chunk) - 1
                chunk_headers = {
                    "Content-Length": str(len(chunk)),
                    "Content-Type": mime_type,
                    "Content-Range": f"bytes {start}-{end}/{file_size}",
                }

                resp: httpx.Response | None = None
                for attempt in range(2):
                    try:
                        resp = await client.put(
                            session_uri,
                            content=chunk,
                            headers=chunk_headers,
                        )
                    except httpx.HTTPError as exc:
                        if attempt == 1:
                            raise ValueError(f"Koneksi upload Google Drive terputus: {exc}") from exc
                        await asyncio.sleep(2.0)
                        continue
                    if resp.status_code >= 500 and attempt == 0:
                        await asyncio.sleep(2.0)
                        continue
                    break

                assert resp is not None
                if resp.status_code == 308:
                    uploaded = end + 1
                    pct = min(98, int((uploaded / file_size) * 100))
                    if on_progress:
                        mb_done = uploaded / (1024 * 1024)
                        mb_total = file_size / (1024 * 1024)
                        on_progress(
                            f"Mengunggah ke Google Drive ({mb_done:.1f} / {mb_total:.1f} MB)...",
                            pct,
                        )
                elif resp.status_code in (200, 201):
                    uploaded = end + 1
                    final_payload = resp.json()
                    if on_progress:
                        on_progress("Upload ke Google Drive selesai!", 100)
                    break
                elif resp.status_code == 401:
                    raise ValueError("Sesi Google Drive kedaluwarsa saat mengunggah video.")
                elif resp.status_code == 403:
                    raise ValueError(
                        "Upload Google Drive ditolak (403). Periksa izin drive.file atau kuota penyimpanan Drive Anda."
                    )
                else:
                    raise ValueError(
                        f"Upload ke Google Drive gagal (HTTP {resp.status_code})."
                    )

        if not final_payload or not final_payload.get("id"):
            raise ValueError("Google Drive tidak mengembalikan ID file hasil upload.")

        file_id = str(final_payload["id"]).strip()
        if not is_valid_drive_file_id(file_id):
            raise ValueError("ID file hasil upload Google Drive tidak valid.")

        return {
            "fileId": file_id,
            "fileName": str(final_payload.get("name") or clean_name),
            "extension": safe_ext,
            "sizeBytes": file_size,
        }
