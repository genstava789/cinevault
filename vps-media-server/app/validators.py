from __future__ import annotations

import ipaddress
import os
import re
import shutil
import unicodedata
from pathlib import Path
from urllib.parse import quote, unquote, urlparse

ALLOWED_VIDEO_EXTENSIONS = {"mp4", "mkv"}
ALLOWED_SUBTITLE_EXTENSIONS = {"srt", "vtt", "ass"}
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
            "Format subtitle tidak didukung. Hanya file .srt, .vtt, dan .ass yang diizinkan.",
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
    elif ext == "ass":
        if not (
            re.search(r"\[Script Info\]", text, re.IGNORECASE)
            or re.search(r"\[Events\]", text, re.IGNORECASE)
            or re.search(r"^Dialogue:", text, re.IGNORECASE | re.MULTILINE)
        ):
            return (
                False,
                "File .ass tidak memiliki struktur Advanced SubStation Alpha ([Script Info]/[Events]/Dialogue).",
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
