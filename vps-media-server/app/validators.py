from __future__ import annotations

import ipaddress
import os
import re
import shutil
import unicodedata
from pathlib import Path
from urllib.parse import quote, unquote, urlparse

ALLOWED_VIDEO_EXTENSIONS = {"mp4", "mkv"}
ALLOWED_SUBTITLE_EXTENSIONS = {"srt", "vtt", "ass", "ssa"}
BURNABLE_SUBTITLE_EXTENSIONS = {"srt", "ass", "ssa"}
PROTECTED_MEDIA_ROOT_DIRS = {"library", "downloads", "encoded", "tmp"}
MAX_SUBTITLE_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_AUDIO_BITRATES = {"128k", "192k", "256k"}
ALLOWED_SUBTITLE_LANGS = {
    "ind",
    "eng",
    "jpn",
    "kor",
    "zho",
    "msa",
    "tha",
    "vie",
    "ara",
    "fra",
    "deu",
    "spa",
    "und",
}

_EXT_RE = re.compile(r"\.([a-z0-9]+)$", re.IGNORECASE)
_DRIVE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{10,128}$")
_SRT_CUE_RE = re.compile(r"\d{1,2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{3}")
_VTT_CUE_RE = re.compile(r"\d{1,2}:\d{2}(?::\d{2})?\.\d{3}\s*-->")


def is_blocked_internal_host(hostname: str) -> bool:
    host = (hostname or "").strip().lower().strip("[]")
    if not host:
        return True
    if host in {"localhost", "0.0.0.0", "::1", "::"} or host.endswith(
        (".local", ".internal", ".localhost")
    ):
        return True

    try:
        ip = ipaddress.ip_address(host)
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            return True
    except ValueError:
        pass
    return False


def validate_external_download_url(raw_url: str) -> tuple[bool, str, str]:
    """Return (ok, normalized_url_or_error, hostname)."""
    if not isinstance(raw_url, str):
        return False, "URL download harus berupa teks.", ""
    trimmed = raw_url.strip()
    if not trimmed or len(trimmed) > 2048:
        return False, "URL download kosong atau terlalu panjang.", ""

    parsed = urlparse(trimmed)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or not parsed.hostname:
        return False, "URL download wajib menggunakan protokol http atau https yang valid.", ""
    if is_blocked_internal_host(parsed.hostname):
        return False, "Host internal atau alamat privat tidak diizinkan untuk diunduh.", ""
    return True, trimmed, parsed.hostname


def is_valid_drive_file_id(raw_id: str) -> bool:
    return bool(_DRIVE_ID_RE.match((raw_id or "").strip()))


def extract_video_extension(filename: str) -> str | None:
    if not isinstance(filename, str):
        return None
    trimmed = filename.strip()
    if not trimmed or "\x00" in trimmed:
        return None
    match = _EXT_RE.search(trimmed)
    if not match:
        return None
    ext = match.group(1).lower()
    return ext if ext in ALLOWED_VIDEO_EXTENSIONS else None


def extract_subtitle_extension(filename: str) -> str | None:
    if not isinstance(filename, str):
        return None
    trimmed = filename.strip()
    if not trimmed or "\x00" in trimmed:
        return None
    match = _EXT_RE.search(trimmed)
    if not match:
        return None
    ext = match.group(1).lower()
    return ext if ext in ALLOWED_SUBTITLE_EXTENSIONS else None


def sanitize_base_filename(raw_name: str, fallback: str = "video") -> str:
    without_ext = re.sub(r"\.[a-z0-9]{1,8}$", "", (raw_name or "").strip(), flags=re.IGNORECASE)
    normalized = unicodedata.normalize("NFKD", without_ext).encode("ascii", "ignore").decode("ascii")
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", normalized).strip("-")[:96]
    return cleaned or fallback


def resolve_safe_media_path(media_root: Path, raw_rel_path: str = "") -> tuple[bool, Path | None, str]:
    """Return (ok, abs_path_or_None, rel_path_or_error)."""
    root = media_root.resolve()
    rel = (raw_rel_path or "").replace("\\", "/").lstrip("/").strip()
    if "\x00" in rel:
        return False, None, "Path mengandung karakter tidak valid."

    segments = [seg for seg in rel.split("/") if seg]
    for seg in segments:
        if seg in {".", ".."}:
            return False, None, "Path traversal tidak diizinkan."

    target = (root.joinpath(*segments) if segments else root).resolve()
    if target != root and root not in target.parents:
        return False, None, "Path berada di luar direktori media VPS."

    return True, target, "/".join(segments)


def validate_subtitle_content(filename: str, raw_bytes: bytes) -> tuple[bool, str, int]:
    """Return (ok, format_or_error, size_bytes)."""
    ext = extract_subtitle_extension(filename)
    if not ext:
        return (
            False,
            "Format subtitle tidak didukung. Hanya file .srt, .vtt, .ass, dan .ssa yang diizinkan.",
            0,
        )

    if not raw_bytes:
        return False, "File subtitle kosong.", 0
    if len(raw_bytes) > MAX_SUBTITLE_BYTES:
        return False, "Ukuran file subtitle maksimal 5 MB.", 0
    if b"\x00" in raw_bytes:
        return False, "File subtitle terdeteksi sebagai file biner dan ditolak demi keamanan.", 0

    try:
        text = raw_bytes.decode("utf-8-sig", errors="replace").strip()
    except Exception:
        return False, "File subtitle tidak dapat dibaca sebagai teks UTF-8.", 0

    if not text:
        return False, "Isi file subtitle kosong.", 0

    head_sample = text[:1024].lower()
    if any(tok in head_sample for tok in ("<!doctype html", "<html", "<script", "<?php")):
        return False, "Konten file subtitle tidak valid (terdeteksi markup HTML/script).", 0

    if ext == "vtt":
        if not re.match(r"^WEBVTT(\s|$)", text, re.IGNORECASE) and not _VTT_CUE_RE.search(text):
            return False, "File .vtt tidak memiliki header WEBVTT atau format timestamp yang valid.", 0
    elif ext == "srt":
        if not _SRT_CUE_RE.search(text):
            return (
                False,
                "File .srt tidak memiliki format timestamp subtitle yang valid (00:00:01,000 --> ...).",
                0,
            )
    elif ext in {"ass", "ssa"}:
        if not (
            re.search(r"\[Script Info\]", text, re.IGNORECASE)
            or re.search(r"\[Events\]", text, re.IGNORECASE)
            or re.search(r"^Dialogue:", text, re.IGNORECASE | re.MULTILINE)
        ):
            return (
                False,
                f"File .{ext} tidak memiliki struktur SubStation Alpha ([Script Info]/[Events]/Dialogue).",
                0,
            )

    return True, ext, len(raw_bytes)


def normalize_subtitle_lang(raw: str | None) -> str:
    val = (raw or "").strip().lower()
    mapping = {
        "id": "ind",
        "in": "ind",
        "ind": "ind",
        "en": "eng",
        "eng": "eng",
        "ja": "jpn",
        "jp": "jpn",
        "jpn": "jpn",
        "ko": "kor",
        "kr": "kor",
        "kor": "kor",
        "zh": "zho",
        "cn": "zho",
        "zho": "zho",
        "ms": "msa",
        "msa": "msa",
        "th": "tha",
        "tha": "tha",
        "vi": "vie",
        "vie": "vie",
        "ar": "ara",
        "ara": "ara",
        "fr": "fra",
        "fra": "fra",
        "de": "deu",
        "deu": "deu",
        "es": "spa",
        "spa": "spa",
    }
    mapped = mapping.get(val, val)
    return mapped if mapped in ALLOWED_SUBTITLE_LANGS else "und"


def encode_rel_path_for_stream(rel_path: str) -> str:
    return "/".join(quote(seg, safe="") for seg in rel_path.split("/") if seg)


def parse_vps_stream_rel_path(url_str: str, public_base_url: str) -> str | None:
    if not url_str or not public_base_url:
        return None
    try:
        u = urlparse(url_str)
        base = urlparse(public_base_url)
        if (u.scheme, u.netloc) != (base.scheme, base.netloc):
            return None
        if not u.path.startswith("/stream/"):
            return None
        raw_rel = "/".join(unquote(s) for s in u.path[len("/stream/") :].split("/") if s)
        return raw_rel or None
    except Exception:
        return None


def summarize_media_dir(
    media_root: Path, dir_path: Path, max_entries: int = 2000
) -> tuple[int, int]:
    """Return (file_count, total_bytes) inside a media directory, ignoring hidden files and tmp."""
    file_count = 0
    total_bytes = 0
    visited = 0
    resolved_root = media_root.resolve()
    try:
        for root_str, dirnames, filenames in os.walk(dir_path):
            root_path = Path(root_str)
            try:
                rel_root = root_path.resolve().relative_to(resolved_root).as_posix()
            except ValueError:
                rel_root = ""
            if rel_root == ".":
                rel_root = ""
            dirnames[:] = [
                d
                for d in dirnames
                if not d.startswith(".")
                and not (f"{rel_root}/{d}" if rel_root else d).startswith("tmp")
            ]
            for fname in filenames:
                if fname.startswith("."):
                    continue
                visited += 1
                if visited > max_entries:
                    return file_count, total_bytes
                try:
                    st = (root_path / fname).stat()
                except OSError:
                    continue
                file_count += 1
                total_bytes += max(0, st.st_size)
    except OSError:
        pass
    return file_count, total_bytes


def delete_safe_media_entry(media_root: Path, raw_rel_path: str) -> tuple[bool, str, int]:
    """Safely delete a file or non-protected subfolder inside media_root."""
    ok, abs_target, rel_path = resolve_safe_media_path(media_root, raw_rel_path)
    if not ok or abs_target is None:
        return False, rel_path, 0
    if not rel_path:
        return False, "Direktori root media VPS tidak dapat dihapus.", 0

    segments = rel_path.split("/")
    if any(seg.startswith(".") for seg in segments):
        return False, "File atau folder tersembunyi tidak dapat dihapus.", 0
    if segments[0] == "tmp":
        return False, "Direktori sementara (tmp) tidak dapat dihapus langsung.", 0
    if len(segments) == 1 and segments[0] in PROTECTED_MEDIA_ROOT_DIRS:
        return False, f'Folder sistem "{segments[0]}" tidak dapat dihapus.', 0

    if not abs_target.exists() and not abs_target.is_symlink():
        return False, f'File atau folder "{rel_path}" tidak ditemukan di VPS.', 0

    freed = 0
    try:
        if abs_target.is_symlink():
            freed = max(0, abs_target.lstat().st_size)
        elif abs_target.is_file():
            freed = max(0, abs_target.stat().st_size)
        elif abs_target.is_dir():
            _, freed = summarize_media_dir(media_root, abs_target, max_entries=50_000)
    except OSError:
        freed = 0

    try:
        if abs_target.is_dir() and not abs_target.is_symlink():
            shutil.rmtree(abs_target)
        else:
            abs_target.unlink()
    except OSError as exc:
        return False, f'Gagal menghapus "{rel_path}": {exc}', 0

    return True, rel_path, freed


def select_safe_crop_filter(
    raw_crops: list[tuple[int, int, int, int]],
    src_width: int | None,
    src_height: int | None,
) -> str | None:
    """Choose a safe union bounding crop=W:H:X:Y from cropdetect samples.

    Using the union across representative frames ensures bright scenes are never
    over-cropped while persistent letterbox/pillarbox black bars are trimmed cleanly
    without altering pixel scale or resolution of the active picture.
    """
    if not src_width or not src_height or src_width < 64 or src_height < 64 or not raw_crops:
        return None

    min_w = int(src_width * 0.55)
    min_h = int(src_height * 0.55)
    valid: list[tuple[int, int, int, int]] = []
    for w, h, x, y in raw_crops:
        if w < min_w or h < min_h:
            continue
        if x < 0 or y < 0 or x + w > src_width + 2 or y + h > src_height + 2:
            continue
        clamped_x = max(0, min(src_width - 2, x))
        clamped_y = max(0, min(src_height - 2, y))
        clamped_w = min(w, src_width - clamped_x)
        clamped_h = min(h, src_height - clamped_y)
        if clamped_w >= min_w and clamped_h >= min_h:
            valid.append((clamped_w, clamped_h, clamped_x, clamped_y))

    if not valid:
        return None

    min_x = min(c[2] for c in valid)
    min_y = min(c[3] for c in valid)
    max_x2 = max(c[2] + c[0] for c in valid)
    max_y2 = max(c[3] + c[1] for c in valid)

    # Round to even coordinates/dimensions for yuv420p compatibility
    even_x = (min_x // 2) * 2
    even_y = (min_y // 2) * 2
    even_w = min(src_width - even_x, ((max_x2 - even_x + 1) // 2) * 2)
    even_h = min(src_height - even_y, ((max_y2 - even_y + 1) // 2) * 2)
    even_w = (even_w // 2) * 2
    even_h = (even_h // 2) * 2

    if even_w < min_w or even_h < min_h:
        return None

    trimmed_w = src_width - even_w
    trimmed_h = src_height - even_h
    # Ignore negligible 2-6px noise; only crop real letterbox/pillarbox bars
    if trimmed_w < 8 and trimmed_h < 8:
        return None

    return f"crop={even_w}:{even_h}:{even_x}:{even_y}"


def format_media_timestamp(seconds: float | None) -> str:
    if seconds is None or seconds < 0:
        return "00:00"
    total = int(round(seconds))
    hrs, rem = divmod(total, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs:02d}:{mins:02d}:{secs:02d}"
    return f"{mins:02d}:{secs:02d}"


def resolve_cropdetect_window(
    duration_sec: float | None,
    requested_start_sec: float = 240.0,
    requested_duration_sec: float = 10.0,
) -> dict[str, object]:
    """Compute a safe (startSec, sampleDurationSec) window for FFmpeg cropdetect.

    Defaults to starting at minute 4 (240s) for 10 seconds, and gracefully adjusts
    when the video duration is unknown or shorter than 4 minutes so FFmpeg never
    seeks past EOF or misses active frames.
    """
    req_start = max(0.0, float(requested_start_sec))
    req_dur = min(30.0, max(1.0, float(requested_duration_sec)))

    if duration_sec is None or duration_sec <= 0:
        start_sec = 0.0
        sample_dur = round(req_dur, 2)
        adjusted = req_start > 0.0
        reason = (
            f"Durasi video tidak terdeteksi; pemeriksaan dimulai aman dari 00:00 selama {sample_dur:g} detik."
            if adjusted
            else None
        )
    elif duration_sec >= req_start + req_dur:
        start_sec = round(req_start, 2)
        sample_dur = round(req_dur, 2)
        adjusted = False
        reason = None
    elif duration_sec <= req_dur:
        start_sec = 0.0
        sample_dur = round(max(0.5, duration_sec), 2)
        adjusted = True
        reason = (
            f"Video berdurasi singkat ({format_media_timestamp(duration_sec)}); "
            f"memeriksa seluruh durasi mulai 00:00 ({sample_dur:g} detik)."
        )
    elif duration_sec >= req_start:
        sample_dur = round(min(req_dur, duration_sec), 2)
        start_sec = round(max(0.0, duration_sec - sample_dur), 2)
        adjusted = True
        reason = (
            f"Durasi video ({format_media_timestamp(duration_sec)}) mendekati batas "
            f"{format_media_timestamp(req_start)}; pemeriksaan digeser aman ke "
            f"{format_media_timestamp(start_sec)} selama {sample_dur:g} detik."
        )
    else:
        # Strictly shorter than requested start (e.g. < 4 minutes): sample at ~25% to avoid dark intro
        sample_dur = round(min(req_dur, duration_sec), 2)
        max_safe_start = max(0.0, duration_sec - sample_dur)
        start_sec = round(min(duration_sec * 0.25, max_safe_start), 2)
        adjusted = True
        reason = (
            f"Video berdurasi kurang dari {format_media_timestamp(req_start)} "
            f"({format_media_timestamp(duration_sec)}); pemeriksaan dialihkan aman ke "
            f"{format_media_timestamp(start_sec)} selama {sample_dur:g} detik."
        )

    end_sec = start_sec + sample_dur
    return {
        "startSec": start_sec,
        "sampleDurationSec": sample_dur,
        "endSec": round(end_sec, 2),
        "startFormatted": format_media_timestamp(start_sec),
        "endFormatted": format_media_timestamp(end_sec),
        "durationFormatted": format_media_timestamp(duration_sec) if duration_sec else None,
        "adjusted": adjusted,
        "reason": reason,
    }


def parse_ffmpeg_speed(raw_speed: str | None) -> float | None:
    if not raw_speed:
        return None
    cleaned = raw_speed.strip().lower().rstrip("x").strip()
    if not cleaned or cleaned in {"n/a", "nan", "inf"}:
        return None
    try:
        val = float(cleaned)
        if val > 0.005 and val < 10_000:
            return val
    except ValueError:
        pass
    return None


def compute_encode_eta(
    *,
    duration_sec: float | None,
    out_time_sec: float,
    elapsed_sec: float,
    instant_speed: float | None,
    prev_ema_speed: float | None,
) -> tuple[int | None, float | None]:
    """Estimate remaining wall-clock seconds using smoothed FFmpeg speed + average rate."""
    if not duration_sec or duration_sec <= 0 or out_time_sec < 0:
        return None, prev_ema_speed

    remaining_media = max(0.0, duration_sec - out_time_sec)
    if remaining_media <= 0.5:
        return 1, prev_ema_speed

    ema_speed = prev_ema_speed
    if instant_speed is not None and instant_speed > 0.005:
        ema_speed = (
            instant_speed if prev_ema_speed is None else (0.35 * instant_speed + 0.65 * prev_ema_speed)
        )

    avg_speed = (
        out_time_sec / elapsed_sec if elapsed_sec >= 1.5 and out_time_sec >= 0.5 else None
    )

    if ema_speed is not None and avg_speed is not None:
        effective_speed = 0.6 * ema_speed + 0.4 * avg_speed
    elif ema_speed is not None:
        effective_speed = ema_speed
    elif avg_speed is not None:
        effective_speed = avg_speed
    else:
        return None, ema_speed

    if effective_speed <= 0.005:
        return None, ema_speed

    eta_sec = max(1, int(round(remaining_media / effective_speed)))
    return eta_sec, round(ema_speed, 3) if ema_speed is not None else None
