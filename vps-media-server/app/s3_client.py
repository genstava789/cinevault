from __future__ import annotations

import asyncio
import hashlib
import hmac
import math
import re
import time
import xml.etree.ElementTree as ET
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

from .validators import sanitize_base_filename, validate_external_download_url

ProgressCallback = Callable[[str | None, int | None], None]

EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
MIN_PART_BYTES = 5 * 1024 * 1024  # 5 MiB (S3 multipart minimum)
MAX_PART_BYTES = 5 * 1024 * 1024 * 1024  # 5 GiB (S3 single PUT / part max)
DEFAULT_UPLOAD_CUTOFF_BYTES = 2 * 1024 * 1024 * 1024  # 2 GiB
DEFAULT_CHUNK_SIZE_BYTES = 2 * 1024 * 1024 * 1024  # 2 GiB
_BUCKET_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$")


def is_valid_s3_bucket_name(bucket: str) -> bool:
    clean = (bucket or "").strip()
    if not clean or ".." in clean or "/" in clean or "\\" in clean:
        return False
    return bool(_BUCKET_RE.match(clean))


def sanitize_s3_key(raw_key: str) -> str | None:
    cleaned = (raw_key or "").replace("\\", "/").strip().lstrip("/")
    if not cleaned or len(cleaned) > 1024 or "\x00" in cleaned:
        return None
    segments = [seg for seg in cleaned.split("/") if seg]
    if not segments:
        return None
    for seg in segments:
        if seg in {".", ".."}:
            return None
    return "/".join(segments)


def sanitize_s3_prefix(raw_prefix: str | None) -> str:
    if not raw_prefix:
        return ""
    cleaned = raw_prefix.replace("\\", "/").strip().lstrip("/")
    if not cleaned or "\x00" in cleaned:
        return ""
    segments = [seg for seg in cleaned.split("/") if seg and seg not in {".", ".."}]
    return f"{'/'.join(segments)}/" if segments else ""


def encode_rfc3986_segment(seg: str) -> str:
    return quote(seg, safe="-_.~")


def encode_s3_key(key: str) -> str:
    return "/".join(encode_rfc3986_segment(seg) for seg in key.split("/") if seg)


def build_s3_object_url(
    endpoint: str,
    bucket: str,
    key: str,
    *,
    force_path_style: bool = True,
) -> str:
    clean_endpoint = endpoint.strip().rstrip("/")
    encoded_key = encode_s3_key(key)
    if force_path_style:
        return f"{clean_endpoint}/{encode_rfc3986_segment(bucket)}/{encoded_key}"
    parsed = urlparse(clean_endpoint)
    netloc = f"{bucket}.{parsed.netloc}"
    base_path = "" if parsed.path in {"", "/"} else parsed.path.rstrip("/")
    return f"{parsed.scheme}://{netloc}{base_path}/{encoded_key}"


def _hmac_sha256(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def sign_s3_request_headers(
    *,
    method: str,
    url: str,
    access_key_id: str,
    secret_access_key: str,
    region: str = "us-east-1",
    query_params: list[tuple[str, str]] | None = None,
    extra_headers: dict[str, str] | None = None,
    payload_hash: str = EMPTY_SHA256,
    now_utc: datetime | None = None,
) -> tuple[str, dict[str, str]]:
    """Build final URL (with query params) and AWS SigV4 signed headers."""
    parsed = urlparse(url)
    dt = now_utc or datetime.now(UTC)
    amz_date = dt.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = dt.strftime("%Y%m%d")
    safe_region = (region or "us-east-1").strip() or "us-east-1"

    encoded_params = sorted(
        (encode_rfc3986_segment(k), encode_rfc3986_segment(v))
        for k, v in (query_params or [])
    )
    canonical_query = "&".join(f"{k}={v}" for k, v in encoded_params)

    canonical_uri = parsed.path or "/"
    base_headers: dict[str, str] = {
        "host": parsed.netloc,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if extra_headers:
        for hk, hv in extra_headers.items():
            lower_k = hk.lower().strip()
            if lower_k in {"content-type", "range"}:
                base_headers[lower_k] = str(hv).strip()

    sorted_keys = sorted(base_headers.keys())
    canonical_headers = "".join(f"{k}:{base_headers[k]}\n" for k in sorted_keys)
    signed_headers = ";".join(sorted_keys)

    canonical_request = "\n".join(
        [
            method.upper(),
            canonical_uri,
            canonical_query,
            canonical_headers,
            signed_headers,
            payload_hash,
        ]
    )

    credential_scope = f"{date_stamp}/{safe_region}/s3/aws4_request"
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )

    k_date = _hmac_sha256(f"AWS4{secret_access_key}".encode("utf-8"), date_stamp)
    k_region = _hmac_sha256(k_date, safe_region)
    k_service = _hmac_sha256(k_region, "s3")
    k_signing = _hmac_sha256(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    out_headers: dict[str, str] = {}
    if extra_headers:
        out_headers.update(extra_headers)
    out_headers["x-amz-date"] = amz_date
    out_headers["x-amz-content-sha256"] = payload_hash
    out_headers["Authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={access_key_id}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    full_url = f"{url}?{canonical_query}" if canonical_query else url
    return full_url, out_headers


def build_s3_presigned_get_url(
    *,
    endpoint: str,
    region: str,
    bucket: str,
    key: str,
    access_key_id: str,
    secret_access_key: str,
    force_path_style: bool = True,
    expires_seconds: int = 600,
    now_utc: datetime | None = None,
) -> str:
    """Create a short-lived AWS SigV4 presigned GET URL so FFmpeg can seek directly via HTTP Range."""
    object_url = build_s3_object_url(
        endpoint,
        bucket,
        key,
        force_path_style=force_path_style,
    )
    parsed = urlparse(object_url)
    dt = now_utc or datetime.now(UTC)
    amz_date = dt.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = dt.strftime("%Y%m%d")
    safe_region = (region or "us-east-1").strip() or "us-east-1"
    safe_expires = max(60, min(3600, int(expires_seconds)))
    credential_scope = f"{date_stamp}/{safe_region}/s3/aws4_request"

    query_params = [
        ("X-Amz-Algorithm", "AWS4-HMAC-SHA256"),
        ("X-Amz-Credential", f"{access_key_id}/{credential_scope}"),
        ("X-Amz-Date", amz_date),
        ("X-Amz-Expires", str(safe_expires)),
        ("X-Amz-SignedHeaders", "host"),
    ]
    encoded_params = sorted(
        (encode_rfc3986_segment(k), encode_rfc3986_segment(v)) for k, v in query_params
    )
    canonical_query = "&".join(f"{k}={v}" for k, v in encoded_params)
    canonical_uri = parsed.path or "/"
    canonical_headers = f"host:{parsed.netloc}\n"
    canonical_request = "\n".join(
        [
            "GET",
            canonical_uri,
            canonical_query,
            canonical_headers,
            "host",
            "UNSIGNED-PAYLOAD",
        ]
    )
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    k_date = _hmac_sha256(f"AWS4{secret_access_key}".encode("utf-8"), date_stamp)
    k_region = _hmac_sha256(k_date, safe_region)
    k_service = _hmac_sha256(k_region, "s3")
    k_signing = _hmac_sha256(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    return f"{object_url}?{canonical_query}&X-Amz-Signature={signature}"


def _xml_escape(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&apos;")
    )


def _extract_xml_tag_text(xml_text: str, local_name: str) -> str | None:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        m = re.search(rf"<{local_name}(?:\s[^>]*)?>([^<]+)</{local_name}>", xml_text, re.IGNORECASE)
        return m.group(1).strip() if m else None
    for elem in root.iter():
        tag = elem.tag.split("}", 1)[-1]
        if tag == local_name and elem.text:
            return elem.text.strip()
    return None


async def _iter_file_slice(
    abs_path: Path,
    offset: int,
    length: int,
    cancel_event: asyncio.Event,
    on_bytes_read: Callable[[int], None] | None = None,
    read_block_size: int = 1024 * 1024,
) -> AsyncIterator[bytes]:
    remaining = length
    with abs_path.open("rb") as fh:
        fh.seek(offset)
        while remaining > 0:
            if cancel_event.is_set():
                raise ValueError("Upload ke S3 Bucket dibatalkan.")
            to_read = min(read_block_size, remaining)
            chunk = await asyncio.to_thread(fh.read, to_read)
            if not chunk:
                break
            remaining -= len(chunk)
            if on_bytes_read:
                on_bytes_read(len(chunk))
            yield chunk


async def download_from_s3(
    *,
    endpoint: str,
    region: str,
    access_key_id: str,
    secret_access_key: str,
    bucket: str,
    key: str,
    file_name: str,
    extension: str,
    force_path_style: bool,
    target_dir: Path,
    cancel_event: asyncio.Event,
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    if not is_valid_s3_bucket_name(bucket):
        raise ValueError("Nama bucket S3 tidak valid.")
    clean_key = sanitize_s3_key(key)
    if not clean_key:
        raise ValueError("Key objek S3 tidak valid.")

    import httpx

    from .media_tools import assert_public_hostname, probe_media_file

    ok, normalized_endpoint, hostname = validate_external_download_url(endpoint)
    if not ok:
        raise ValueError(f"Endpoint S3 tidak valid: {normalized_endpoint}")
    await assert_public_hostname(hostname)

    target_dir.mkdir(parents=True, exist_ok=True)
    safe_ext = "mkv" if extension == "mkv" else "mp4"
    base_name = sanitize_base_filename(file_name or clean_key.split("/")[-1], "s3-video")
    suffix = hex(int(time.time() * 1000))[-5:]
    out_name = f"{base_name}-{suffix}.{safe_ext}"
    out_abs = target_dir / out_name

    object_url = build_s3_object_url(
        normalized_endpoint,
        bucket,
        clean_key,
        force_path_style=force_path_style,
    )
    signed_url, headers = sign_s3_request_headers(
        method="GET",
        url=object_url,
        access_key_id=access_key_id.strip(),
        secret_access_key=secret_access_key.strip(),
        region=region,
        payload_hash=EMPTY_SHA256,
    )

    if on_progress:
        on_progress("Menyalin file dari S3 Bucket ke VPS...", 3)

    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=None) as client:
            async with client.stream("GET", signed_url, headers=headers) as resp:
                if resp.status_code in {401, 403}:
                    raise ValueError(
                        "Akses S3 Bucket ditolak (401/403). Periksa kredensial S3 di Pengaturan CMS."
                    )
                if resp.status_code == 404:
                    raise ValueError(f'File "{clean_key}" tidak ditemukan di bucket "{bucket}".')
                if resp.status_code != 200:
                    raise ValueError(
                        f"Gagal menyalin file dari S3 Bucket (HTTP {resp.status_code})."
                    )

                total_bytes = int(resp.headers.get("content-length") or 0)
                downloaded = 0
                last_report = 0.0

                with out_abs.open("wb") as fh:
                    async for chunk in resp.aiter_bytes(chunk_size=256 * 1024):
                        if cancel_event.is_set():
                            raise ValueError("Proses salin dari S3 Bucket dibatalkan.")
                        await asyncio.to_thread(fh.write, chunk)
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
                            on_progress(f"Menyalin dari S3 Bucket ({mb:.1f} MB{total_txt})...", pct)
    except Exception:
        out_abs.unlink(missing_ok=True)
        raise

    if on_progress:
        on_progress("Memvalidasi video hasil salin S3...", 97)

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


async def upload_file_to_s3(
    *,
    abs_path: Path,
    file_name: str,
    extension: str,
    endpoint: str,
    region: str,
    bucket: str,
    prefix: str,
    access_key_id: str,
    secret_access_key: str,
    force_path_style: bool,
    upload_cutoff_bytes: int | None,
    chunk_size_bytes: int | None,
    cancel_event: asyncio.Event,
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    if not abs_path.is_file():
        raise ValueError("File hasil proses tidak ditemukan untuk diunggah ke S3 Bucket.")
    if not is_valid_s3_bucket_name(bucket):
        raise ValueError("Nama bucket S3 tujuan tidak valid.")
    if not access_key_id.strip() or not secret_access_key.strip():
        raise ValueError("Kredensial S3 Bucket tidak lengkap.")

    import httpx

    from .media_tools import assert_public_hostname

    ok, normalized_endpoint, hostname = validate_external_download_url(endpoint)
    if not ok:
        raise ValueError(f"Endpoint S3 tidak valid: {normalized_endpoint}")
    await assert_public_hostname(hostname)

    file_size = abs_path.stat().st_size
    if file_size <= 0:
        raise ValueError("File hasil proses kosong dan tidak dapat diunggah ke S3 Bucket.")

    safe_ext = "mkv" if extension == "mkv" else "mp4"
    mime_type = "video/x-matroska" if safe_ext == "mkv" else "video/mp4"
    clean_name = f"{sanitize_base_filename(file_name, 'video')}.{safe_ext}"
    clean_prefix = sanitize_s3_prefix(prefix)
    object_key = f"{clean_prefix}{clean_name}"

    cutoff = max(
        MIN_PART_BYTES,
        min(MAX_PART_BYTES, int(upload_cutoff_bytes or DEFAULT_UPLOAD_CUTOFF_BYTES)),
    )
    chunk_size = max(
        MIN_PART_BYTES,
        min(MAX_PART_BYTES, int(chunk_size_bytes or DEFAULT_CHUNK_SIZE_BYTES)),
    )

    object_url = build_s3_object_url(
        normalized_endpoint,
        bucket,
        object_key,
        force_path_style=force_path_style,
    )

    if on_progress:
        on_progress(f"Menyiapkan upload ke S3 Bucket ({bucket})...", 2)

    ak = access_key_id.strip()
    sk = secret_access_key.strip()
    timeout_cfg = httpx.Timeout(connect=30.0, read=600.0, write=600.0, pool=30.0)

    async with httpx.AsyncClient(follow_redirects=True, timeout=timeout_cfg) as client:
        # Single-part streaming PUT when file_size <= upload_cutoff
        if file_size <= cutoff:
            last_report = 0.0
            for attempt in range(2):
                if cancel_event.is_set():
                    raise ValueError("Upload ke S3 Bucket dibatalkan.")
                sent_bytes = 0

                def _track_single(n: int) -> None:
                    nonlocal sent_bytes, last_report
                    sent_bytes += n
                    now = time.monotonic()
                    if on_progress and (now - last_report >= 0.5 or sent_bytes >= file_size):
                        last_report = now
                        pct = min(98, int((sent_bytes / file_size) * 98))
                        mb_done = sent_bytes / (1024 * 1024)
                        mb_total = file_size / (1024 * 1024)
                        on_progress(
                            f"Mengunggah ke S3 ({bucket}) • {mb_done:.1f} / {mb_total:.1f} MB",
                            pct,
                        )

                put_url, put_headers = sign_s3_request_headers(
                    method="PUT",
                    url=object_url,
                    access_key_id=ak,
                    secret_access_key=sk,
                    region=region,
                    extra_headers={
                        "Content-Type": mime_type,
                        "Content-Length": str(file_size),
                    },
                    payload_hash="UNSIGNED-PAYLOAD",
                )

                try:
                    resp = await client.put(
                        put_url,
                        headers=put_headers,
                        content=_iter_file_slice(
                            abs_path, 0, file_size, cancel_event, on_bytes_read=_track_single
                        ),
                    )
                except httpx.HTTPError as exc:
                    if attempt == 1:
                        raise ValueError(f"Koneksi upload S3 terputus: {exc}") from exc
                    await asyncio.sleep(2.0)
                    continue

                if resp.status_code in {200, 201}:
                    if on_progress:
                        on_progress("Upload ke S3 Bucket selesai!", 100)
                    return {
                        "bucket": bucket,
                        "key": object_key,
                        "fileName": clean_name,
                        "extension": safe_ext,
                        "sizeBytes": file_size,
                        "etag": (resp.headers.get("etag") or "").strip('"') or None,
                    }
                if resp.status_code in {401, 403}:
                    raise ValueError(
                        "Upload ke S3 Bucket ditolak (401/403). Periksa kredensial dan hak tulis bucket."
                    )
                if resp.status_code >= 500 and attempt == 0:
                    await asyncio.sleep(2.0)
                    continue
                err_msg = _extract_xml_tag_text(resp.text, "Message")
                raise ValueError(
                    f"Upload ke S3 Bucket gagal (HTTP {resp.status_code}){': ' + err_msg if err_msg else '.'}"
                )

        # Multipart Upload when file_size > upload_cutoff (streaming each part without buffering in RAM)
        if math.ceil(file_size / chunk_size) > 10_000:
            chunk_size = math.ceil(file_size / 10_000)

        init_url, init_headers = sign_s3_request_headers(
            method="POST",
            url=object_url,
            access_key_id=ak,
            secret_access_key=sk,
            region=region,
            query_params=[("uploads", "")],
            extra_headers={"Content-Type": mime_type},
            payload_hash=EMPTY_SHA256,
        )
        init_resp = await client.post(init_url, headers=init_headers)
        if init_resp.status_code in {401, 403}:
            raise ValueError(
                "Upload multipart S3 ditolak (401/403). Periksa kredensial dan izin tulis bucket."
            )
        if init_resp.status_code not in {200, 201}:
            err_msg = _extract_xml_tag_text(init_resp.text, "Message")
            raise ValueError(
                f"Gagal memulai multipart upload S3 (HTTP {init_resp.status_code}){': ' + err_msg if err_msg else '.'}"
            )

        upload_id = _extract_xml_tag_text(init_resp.text, "UploadId")
        if not upload_id:
            raise ValueError("Server S3 tidak mengembalikan UploadId untuk multipart upload.")

        parts: list[tuple[int, str]] = []
        total_parts = math.ceil(file_size / chunk_size)
        completed_bytes = 0
        last_report = 0.0

        try:
            for part_idx in range(total_parts):
                if cancel_event.is_set():
                    raise ValueError("Upload ke S3 Bucket dibatalkan.")
                part_number = part_idx + 1
                offset = part_idx * chunk_size
                part_len = min(chunk_size, file_size - offset)

                part_etag: str | None = None
                for attempt in range(2):
                    part_sent = 0

                    def _track_part(n: int) -> None:
                        nonlocal part_sent, last_report
                        part_sent += n
                        now = time.monotonic()
                        total_sent = completed_bytes + part_sent
                        if on_progress and (now - last_report >= 0.5 or total_sent >= file_size):
                            last_report = now
                            pct = min(97, int((total_sent / file_size) * 97))
                            mb_done = total_sent / (1024 * 1024)
                            mb_total = file_size / (1024 * 1024)
                            on_progress(
                                f"Mengunggah S3 Part {part_number}/{total_parts} ({mb_done:.1f} / {mb_total:.1f} MB)",
                                pct,
                            )

                    part_url, part_headers = sign_s3_request_headers(
                        method="PUT",
                        url=object_url,
                        access_key_id=ak,
                        secret_access_key=sk,
                        region=region,
                        query_params=[
                            ("partNumber", str(part_number)),
                            ("uploadId", upload_id),
                        ],
                        extra_headers={"Content-Length": str(part_len)},
                        payload_hash="UNSIGNED-PAYLOAD",
                    )

                    try:
                        part_resp = await client.put(
                            part_url,
                            headers=part_headers,
                            content=_iter_file_slice(
                                abs_path,
                                offset,
                                part_len,
                                cancel_event,
                                on_bytes_read=_track_part,
                            ),
                        )
                    except httpx.HTTPError as exc:
                        if attempt == 1:
                            raise ValueError(
                                f"Koneksi terputus saat mengunggah part {part_number}: {exc}"
                            ) from exc
                        await asyncio.sleep(2.0)
                        continue

                    if part_resp.status_code in {200, 201}:
                        part_etag = (part_resp.headers.get("etag") or "").strip()
                        if not part_etag:
                            raise ValueError(f"S3 tidak mengembalikan ETag untuk part {part_number}.")
                        break
                    if part_resp.status_code in {401, 403}:
                        raise ValueError("Upload part S3 ditolak (401/403).")
                    if part_resp.status_code >= 500 and attempt == 0:
                        await asyncio.sleep(2.0)
                        continue
                    err_msg = _extract_xml_tag_text(part_resp.text, "Message")
                    raise ValueError(
                        f"Upload part {part_number} S3 gagal (HTTP {part_resp.status_code}){': ' + err_msg if err_msg else '.'}"
                    )

                assert part_etag is not None
                parts.append((part_number, part_etag))
                completed_bytes += part_len

            if on_progress:
                on_progress("Menyelesaikan multipart upload S3...", 99)

            parts_xml = "".join(
                f"<Part><PartNumber>{num}</PartNumber><ETag>{_xml_escape(etag)}</ETag></Part>"
                for num, etag in parts
            )
            complete_body = f"<CompleteMultipartUpload>{parts_xml}</CompleteMultipartUpload>".encode(
                "utf-8"
            )
            complete_hash = hashlib.sha256(complete_body).hexdigest()
            comp_url, comp_headers = sign_s3_request_headers(
                method="POST",
                url=object_url,
                access_key_id=ak,
                secret_access_key=sk,
                region=region,
                query_params=[("uploadId", upload_id)],
                extra_headers={
                    "Content-Type": "application/xml",
                    "Content-Length": str(len(complete_body)),
                },
                payload_hash=complete_hash,
            )
            comp_resp = await client.post(comp_url, headers=comp_headers, content=complete_body)
            if comp_resp.status_code not in {200, 201} or "<Error>" in comp_resp.text:
                err_msg = _extract_xml_tag_text(comp_resp.text, "Message")
                raise ValueError(
                    f"Gagal menyelesaikan multipart upload S3 (HTTP {comp_resp.status_code}){': ' + err_msg if err_msg else '.'}"
                )

            final_etag = (
                _extract_xml_tag_text(comp_resp.text, "ETag") or comp_resp.headers.get("etag") or ""
            ).strip('"') or None
            if on_progress:
                on_progress("Upload ke S3 Bucket selesai!", 100)
            return {
                "bucket": bucket,
                "key": object_key,
                "fileName": clean_name,
                "extension": safe_ext,
                "sizeBytes": file_size,
                "etag": final_etag,
            }
        except Exception:
            # Best-effort abort so incomplete multipart parts don't linger in the bucket
            try:
                abort_url, abort_headers = sign_s3_request_headers(
                    method="DELETE",
                    url=object_url,
                    access_key_id=ak,
                    secret_access_key=sk,
                    region=region,
                    query_params=[("uploadId", upload_id)],
                    payload_hash=EMPTY_SHA256,
                )
                await client.delete(abort_url, headers=abort_headers, timeout=15.0)
            except Exception:
                pass
            raise
