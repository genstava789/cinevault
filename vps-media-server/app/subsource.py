from __future__ import annotations

import io
import re
import zipfile
from pathlib import PurePosixPath
from typing import Any

from .validators import MAX_SUBTITLE_BYTES, extract_subtitle_extension, validate_subtitle_content

SUBSOURCE_API_BASE = "https://api.subsource.net/api/v1"
MAX_SUBSOURCE_ARCHIVE_BYTES = 15 * 1024 * 1024  # 15 MB


class SubsourceDownloadError(RuntimeError):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code


def decode_subtitle_to_utf8(raw_bytes: bytes) -> bytes:
    """Decode subtitle bytes (UTF-8, UTF-16, CP1252, Latin-1) cleanly into UTF-8."""
    if not raw_bytes:
        return b""

    # UTF-16 BOM
    if raw_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return raw_bytes.decode("utf-16").encode("utf-8")
        except UnicodeDecodeError:
            pass

    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            text = raw_bytes.decode(enc)
            return text.encode("utf-8")
        except UnicodeDecodeError:
            continue

    return raw_bytes.decode("utf-8", errors="replace").encode("utf-8")


def _is_safe_zip_entry_name(name: str) -> bool:
    if not name or name.endswith("/") or name.startswith("/") or name.startswith("\\"):
        return False
    normalized = name.replace("\\", "/")
    if normalized.startswith("__MACOSX/") or "/__MACOSX/" in normalized:
        return False
    parts = PurePosixPath(normalized).parts
    if any(p in ("..", "") for p in parts):
        return False
    base = parts[-1]
    if base.startswith("._"):
        return False
    return extract_subtitle_extension(base) is not None


def _matches_episode(name: str, season: int | None, episode: int) -> bool:
    base = PurePosixPath(name.replace("\\", "/")).name
    patterns: list[str] = []
    if season is not None:
        patterns.extend(
            [
                rf"(?<![0-9])s0*{season}\s*[-._ ]?\s*e0*{episode}(?![0-9])",
                rf"(?<![0-9]){season}x0*{episode}(?![0-9])",
            ]
        )
    patterns.extend(
        [
            rf"(?<![a-z0-9])e0*{episode}(?![0-9])",
            rf"(?<![a-z0-9])ep(?:isode)?[\s._-]*0*{episode}(?![0-9])",
        ]
    )
    return any(re.search(pat, base, flags=re.IGNORECASE) for pat in patterns)


def _extract_filename_from_disposition(content_disposition: str) -> str:
    if not content_disposition:
        return ""
    m = re.search(r'filename="?([^";\r\n]+)"?', content_disposition, flags=re.IGNORECASE)
    return m.group(1).strip() if m else ""


def extract_subtitle_from_subsource_payload(
    payload: bytes,
    *,
    content_disposition: str = "",
    release_name: str | None = None,
    preferred_entry: str | None = None,
    season_number: int | None = None,
    episode_number: int | None = None,
) -> dict[str, Any]:
    if not payload:
        raise ValueError("File unduhan dari SubSource kosong.")
    if len(payload) > MAX_SUBSOURCE_ARCHIVE_BYTES:
        raise ValueError("Ukuran arsip subtitle SubSource terlalu besar (maks. 15 MB).")

    # Case 1: ZIP archive (standard SubSource download response)
    if payload[:2] == b"PK":
        try:
            zf = zipfile.ZipFile(io.BytesIO(payload))
        except zipfile.BadZipFile as exc:
            raise ValueError("Arsip ZIP dari SubSource rusak atau tidak valid.") from exc

        with zf:
            candidates: list[dict[str, Any]] = []
            for info in zf.infolist():
                if info.is_dir():
                    continue
                if info.flag_bits & 0x1:
                    # Encrypted ZIP entry
                    continue
                if not _is_safe_zip_entry_name(info.filename):
                    continue
                if info.file_size > MAX_SUBTITLE_BYTES:
                    continue
                base_name = PurePosixPath(info.filename.replace("\\", "/")).name
                ext = extract_subtitle_extension(base_name)
                if not ext:
                    continue
                candidates.append(
                    {
                        "info": info,
                        "entryName": info.filename,
                        "fileName": base_name[:180],
                        "format": ext,
                        "sizeBytes": info.file_size,
                    }
                )

            if not candidates:
                raise ValueError(
                    "Arsip ZIP SubSource tidak berisi file subtitle (.srt, .vtt, .ass, atau .ssa) yang valid."
                )

            candidates.sort(key=lambda c: c["fileName"].lower())

            chosen: dict[str, Any] | None = None
            if preferred_entry:
                for cand in candidates:
                    if cand["entryName"] == preferred_entry or cand["fileName"] == preferred_entry:
                        chosen = cand
                        break
                if chosen is None:
                    raise ValueError("File subtitle yang dipilih tidak ditemukan di dalam arsip ZIP.")
            elif len(candidates) == 1:
                chosen = candidates[0]
            elif episode_number is not None and episode_number > 0:
                ep_matches = [
                    cand
                    for cand in candidates
                    if _matches_episode(cand["entryName"], season_number, episode_number)
                ]
                if len(ep_matches) == 1:
                    chosen = ep_matches[0]

            if chosen is None:
                return {
                    "requiresSelection": True,
                    "entries": [
                        {
                            "entryName": c["entryName"],
                            "fileName": c["fileName"],
                            "format": c["format"],
                            "sizeBytes": c["sizeBytes"],
                        }
                        for c in candidates[:60]
                    ],
                }

            # Stream read with hard uncompressed size cap (anti zip-bomb)
            with zf.open(chosen["info"], "r") as stream:
                raw_entry = stream.read(MAX_SUBTITLE_BYTES + 1)
            if len(raw_entry) > MAX_SUBTITLE_BYTES:
                raise ValueError("Ukuran file subtitle hasil ekstraksi melebihi batas 5 MB.")

            utf8_bytes = decode_subtitle_to_utf8(raw_entry)
            ok, fmt_or_err, size_bytes = validate_subtitle_content(chosen["fileName"], utf8_bytes)
            if not ok:
                raise ValueError(fmt_or_err)

            return {
                "requiresSelection": False,
                "fileName": chosen["fileName"],
                "format": fmt_or_err,
                "contentBytes": utf8_bytes,
                "sizeBytes": size_bytes,
            }

    # Case 2: Direct raw subtitle file (non-ZIP)
    if len(payload) > MAX_SUBTITLE_BYTES:
        raise ValueError("Ukuran file subtitle maksimal 5 MB.")

    utf8_bytes = decode_subtitle_to_utf8(payload)
    disp_name = _extract_filename_from_disposition(content_disposition)
    file_name = disp_name if extract_subtitle_extension(disp_name) else ""
    if not file_name:
        base = (release_name or "subsource-subtitle").strip()[:140]
        head = utf8_bytes[:2048].decode("utf-8", errors="ignore").lstrip()
        if head.upper().startswith("WEBVTT"):
            ext = "vtt"
        elif "[script info]" in head.lower():
            ext = "ass"
        else:
            ext = "srt"
        file_name = f"{base}.{ext}"

    ok, fmt_or_err, size_bytes = validate_subtitle_content(file_name, utf8_bytes)
    if not ok:
        raise ValueError(fmt_or_err)

    return {
        "requiresSelection": False,
        "fileName": file_name[:180],
        "format": fmt_or_err,
        "contentBytes": utf8_bytes,
        "sizeBytes": size_bytes,
    }


async def download_subsource_archive(subtitle_id: int, api_key: str) -> tuple[bytes, str]:
    import httpx

    url = f"{SUBSOURCE_API_BASE}/subtitles/{subtitle_id}/download"
    headers = {
        "X-API-Key": api_key.strip(),
        "User-Agent": "CineVault-VPS/1.0",
    }

    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=httpx.Timeout(22.0, connect=10.0)) as client:
            async with client.stream("GET", url, headers=headers) as resp:
                if resp.status_code in (401, 403):
                    raise SubsourceDownloadError(
                        401, "SubSource API Key ditolak saat mengunduh subtitle."
                    )
                if resp.status_code == 404:
                    raise SubsourceDownloadError(
                        404, "File subtitle tidak ditemukan di SubSource."
                    )
                if resp.status_code == 429:
                    raise SubsourceDownloadError(
                        429, "Rate limit SubSource tercapai. Tunggu sebentar lalu coba lagi."
                    )
                if resp.status_code >= 400:
                    raise SubsourceDownloadError(
                        502, f"SubSource mengembalikan HTTP {resp.status_code} saat mengunduh subtitle."
                    )

                content_disposition = resp.headers.get("content-disposition") or ""
                chunks: list[bytes] = []
                total = 0
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    total += len(chunk)
                    if total > MAX_SUBSOURCE_ARCHIVE_BYTES:
                        raise SubsourceDownloadError(
                            413, "Ukuran arsip subtitle SubSource melebihi batas 15 MB."
                        )
                    chunks.append(chunk)
                return b"".join(chunks), content_disposition
    except SubsourceDownloadError:
        raise
    except httpx.TimeoutException as exc:
        raise SubsourceDownloadError(
            504, "Waktu unduh subtitle dari SubSource habis (timeout)."
        ) from exc
    except httpx.HTTPError as exc:
        raise SubsourceDownloadError(
            503, f"Gagal terhubung ke SubSource untuk mengunduh subtitle: {exc}"
        ) from exc
