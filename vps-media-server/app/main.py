from __future__ import annotations

import asyncio
import base64
import hmac
import os
import re
import secrets
import shutil
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote, unquote

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from .job_store import JobStore, TrackedJob
from .media_tools import (
    assert_public_hostname,
    detect_tools,
    download_from_google_drive,
    download_url_with_aria2c,
    get_disk_stats,
    probe_media_file,
    process_video_with_tools,
    run_manual_cropdetect,
    upload_file_to_google_drive,
)
from .s3_client import (
    build_s3_presigned_get_url,
    download_from_s3,
    encode_s3_key,
    is_valid_s3_bucket_name,
    sanitize_s3_key,
    upload_file_to_s3,
)
from .subsource import (
    SubsourceDownloadError,
    download_subsource_archive,
    extract_subtitle_from_subsource_payload,
)
from .validators import (
    BURNABLE_SUBTITLE_EXTENSIONS,
    MAX_SUBTITLE_BYTES,
    PROTECTED_MEDIA_ROOT_DIRS,
    delete_safe_media_entry,
    encode_rel_path_for_stream,
    extract_video_extension,
    normalize_subtitle_lang,
    parse_vps_stream_rel_path,
    resolve_safe_media_path,
    sanitize_base_filename,
    summarize_media_dir,
    validate_external_download_url,
    validate_subtitle_content,
)

MEDIA_DIR = Path(os.getenv("MEDIA_DIR", str(Path.cwd() / "media"))).resolve()
PUBLIC_BASE_URL = (os.getenv("PUBLIC_BASE_URL") or "").strip().rstrip("/")
VPS_API_KEY = (os.getenv("VPS_API_KEY") or "").strip()
# Execute 1 media job at a time sequentially so VPS CPU stays responsive
MAX_CONCURRENT_JOBS = 1
MAX_QUEUED_JOBS = max(1, int(os.getenv("MAX_QUEUED_JOBS", "20")))

LIBRARY_DIR = MEDIA_DIR / "library"
DOWNLOADS_DIR = MEDIA_DIR / "downloads"
ENCODED_DIR = MEDIA_DIR / "encoded"
SUBS_DIR = MEDIA_DIR / "tmp" / "subs"
WORK_DIR = MEDIA_DIR / "tmp" / "work"
JOBS_STATE_FILE = MEDIA_DIR / "tmp" / "jobs-state.json"

STARTED_AT = time.time()


@dataclass
class SubtitleEntry:
    id: str
    file_name: str
    format: str
    size_bytes: int
    abs_path: Path
    created_at_ts: float


@dataclass
class _QueuedTask:
    job: TrackedJob
    runner: Callable[[], Awaitable[None]]
    on_skip_cleanup: Callable[[], None] | None = None


job_store = JobStore(JOBS_STATE_FILE, max_jobs=80)
subtitle_registry: dict[str, SubtitleEntry] = {}
cached_tools: dict[str, dict[str, Any]] | None = None
task_queue: asyncio.Queue[_QueuedTask] = asyncio.Queue()
queued_job_ids: list[str] = []
active_queue_job_id: str | None = None
queue_worker_task: asyncio.Task[Any] | None = None


def _ensure_dirs() -> None:
    for d in (LIBRARY_DIR, DOWNLOADS_DIR, ENCODED_DIR, SUBS_DIR, WORK_DIR):
        d.mkdir(parents=True, exist_ok=True)


def _get_public_base(request: Request) -> str:
    if PUBLIC_BASE_URL:
        return PUBLIC_BASE_URL
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "http").split(",")[0].strip()
    host = (
        request.headers.get("x-forwarded-host")
        or request.headers.get("host")
        or request.url.netloc
        or "localhost:3100"
    ).split(",")[0].strip()
    return f"{proto}://{host}"


def _build_stream_url(public_base: str, abs_file: Path) -> str:
    rel = abs_file.resolve().relative_to(MEDIA_DIR).as_posix()
    return f"{public_base}/stream/{encode_rel_path_for_stream(rel)}"


def _count_running_jobs() -> int:
    return job_store.count_running()


def _create_job(
    kind: str,
    stage: str,
    *,
    title: str = "Tugas VPS",
    status: str = "running",
    subtitle_count: int = 0,
    optimize_stream: bool = False,
    crop_black_bars: bool = False,
    burn_subtitle: bool = False,
    output_destination: str = "vps",
    queue_position: int | None = None,
) -> TrackedJob:
    return job_store.create(
        kind,
        stage,
        title=title,
        status=status,
        subtitle_count=subtitle_count,
        optimize_stream=optimize_stream,
        crop_black_bars=crop_black_bars,
        burn_subtitle=burn_subtitle,
        output_destination=output_destination,
        queue_position=queue_position,
    )


def _update_job(
    job: TrackedJob,
    *,
    stage: str | None = None,
    progress: int | None = None,
    status: str | None = None,
    error: str | None = None,
    result: dict[str, Any] | None = None,
    completed_at: str | None = None,
    queue_position: int | None = ...,  # type: ignore[assignment]
    eta_seconds: int | None = ...,  # type: ignore[assignment]
    encode_speed: float | None = ...,  # type: ignore[assignment]
) -> None:
    job_store.update(
        job,
        stage=stage,
        progress=progress,
        status=status,
        error=error,
        result=result,
        completed_at=completed_at,
        queue_position=queue_position,
        eta_seconds=eta_seconds,
        encode_speed=encode_speed,
    )


def _refresh_queue_positions() -> None:
    alive_ids: list[str] = []
    for jid in queued_job_ids:
        queued_job = job_store.get(jid)
        if queued_job and queued_job.status == "queued" and not queued_job.cancel_event.is_set():
            alive_ids.append(jid)
    queued_job_ids[:] = alive_ids
    for idx, jid in enumerate(queued_job_ids, start=1):
        queued_job = job_store.get(jid)
        if queued_job and queued_job.status == "queued":
            expected_stage = f"Dalam antrian (#{idx}) — menunggu tugas sebelumnya selesai..."
            if queued_job.queue_position != idx or queued_job.stage != expected_stage:
                _update_job(
                    queued_job,
                    queue_position=idx,
                    stage=expected_stage,
                    eta_seconds=None,
                    encode_speed=None,
                )


def _enqueue_job(
    job: TrackedJob,
    runner: Callable[[], Awaitable[None]],
    *,
    on_skip_cleanup: Callable[[], None] | None = None,
) -> None:
    global active_queue_job_id
    if active_queue_job_id is not None or len(queued_job_ids) > 0:
        queued_job_ids.append(job.id)
        pos = len(queued_job_ids)
        _update_job(
            job,
            status="queued",
            queue_position=pos,
            progress=0,
            stage=f"Dalam antrian (#{pos}) — menunggu tugas sebelumnya selesai...",
            eta_seconds=None,
            encode_speed=None,
        )
    else:
        active_queue_job_id = job.id
        _update_job(job, status="running", queue_position=None)

    task_queue.put_nowait(_QueuedTask(job=job, runner=runner, on_skip_cleanup=on_skip_cleanup))


async def _queue_worker_loop() -> None:
    global active_queue_job_id
    while True:
        item = await task_queue.get()
        job = item.job
        try:
            if job.id in queued_job_ids:
                queued_job_ids.remove(job.id)

            if job.cancel_event.is_set() or job.status == "cancelled":
                if item.on_skip_cleanup:
                    try:
                        item.on_skip_cleanup()
                    except Exception:
                        pass
                if active_queue_job_id == job.id:
                    active_queue_job_id = None
                _refresh_queue_positions()
                continue

            active_queue_job_id = job.id
            if job.status != "running":
                _update_job(
                    job,
                    status="running",
                    queue_position=None,
                    stage="Memulai proses dari antrian...",
                    eta_seconds=None,
                    encode_speed=None,
                )
            _refresh_queue_positions()
            await item.runner()
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            if job.status in {"queued", "running"}:
                _update_job(
                    job,
                    status="cancelled" if job.cancel_event.is_set() else "failed",
                    stage="Dibatalkan" if job.cancel_event.is_set() else "Tugas gagal dijalankan",
                    completed_at=datetime.now(UTC).isoformat(),
                    error=str(exc) or "Terjadi kesalahan saat memproses tugas.",
                )
        finally:
            if active_queue_job_id == job.id:
                active_queue_job_id = None
            _refresh_queue_positions()
            task_queue.task_done()


def _make_phase_progress_updater(
    job: TrackedJob,
    map_progress: Callable[[int], int],
) -> Callable[[str | None, int | None], None]:
    phase_start = time.monotonic()

    def _cb(stage: str | None, pct: int | None) -> None:
        mapped_pct = map_progress(pct) if pct is not None else None
        if pct is not None and 3 <= pct < 100:
            elapsed = time.monotonic() - phase_start
            if elapsed >= 2.0:
                eta_sec = max(1, int(round(elapsed * (100 - pct) / pct)))
                _update_job(
                    job,
                    stage=stage,
                    progress=mapped_pct,
                    eta_seconds=eta_sec,
                    encode_speed=None,
                )
                return
        _update_job(job, stage=stage, progress=mapped_pct)

    return _cb


def _cleanup_old_temp_files() -> None:
    cutoff = time.time() - 2 * 60 * 60
    active_job_ids = {
        j.id for j in job_store.jobs.values() if j.status in {"queued", "running"}
    }
    for sub_id in list(subtitle_registry.keys()):
        entry = subtitle_registry[sub_id]
        if entry.created_at_ts < cutoff:
            subtitle_registry.pop(sub_id, None)
            entry.abs_path.unlink(missing_ok=True)
    for folder in (SUBS_DIR, WORK_DIR):
        if not folder.exists():
            continue
        for item in folder.iterdir():
            if folder == WORK_DIR and any(item.name.startswith(jid) for jid in active_job_ids):
                continue
            try:
                if item.stat().st_mtime < cutoff:
                    if item.is_dir():
                        shutil.rmtree(item, ignore_errors=True)
                    else:
                        item.unlink(missing_ok=True)
            except OSError:
                pass


async def _periodic_cleanup() -> None:
    while True:
        await asyncio.sleep(30 * 60)
        _cleanup_old_temp_files()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    global cached_tools, queue_worker_task
    _ensure_dirs()
    job_store.load()
    cached_tools = await detect_tools()
    cleanup_task = asyncio.create_task(_periodic_cleanup())
    queue_worker_task = asyncio.create_task(_queue_worker_loop())
    try:
        yield
    finally:
        cleanup_task.cancel()
        if queue_worker_task:
            queue_worker_task.cancel()
            try:
                await queue_worker_task
            except asyncio.CancelledError:
                pass
            queue_worker_task = None


app = FastAPI(
    title="CineVault VPS Media Backend",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "HEAD"],
    allow_headers=["Content-Type", "Authorization", "Range"],
    expose_headers=["Content-Range", "Accept-Ranges", "Content-Length"],
)


def require_vps_auth(authorization: str | None = Header(default=None)) -> None:
    expected = (os.getenv("VPS_API_KEY") or VPS_API_KEY).strip()
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="VPS_API_KEY belum dikonfigurasi pada server VPS.",
        )
    auth = (authorization or "").strip()
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized. VPS API Key tidak valid.")
    provided = auth[7:].strip()
    if not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status_code=401, detail="Unauthorized. VPS API Key tidak valid.")


@app.exception_handler(HTTPException)
async def _http_exc_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"ok": False, "error": str(exc.detail)},
        headers={"Cache-Control": "no-store"},
    )


# ---------- Pydantic Schemas ----------


class ImportUrlRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2048)
    fileName: str | None = Field(default=None, max_length=180)
    targetDir: Literal["downloads", "library"] = "downloads"


class ImportGdriveRequest(BaseModel):
    fileId: str = Field(..., min_length=10, max_length=128)
    fileName: str = Field(default="gdrive-video", max_length=200)
    extension: Literal["mp4", "mkv"] = "mp4"
    accessToken: str = Field(..., min_length=10)


class S3ConnectionConfig(BaseModel):
    endpoint: str = Field(..., min_length=8, max_length=512)
    region: str = Field(default="us-east-1", max_length=64)
    accessKeyId: str = Field(..., min_length=1, max_length=256)
    secretAccessKey: str = Field(..., min_length=1, max_length=256)
    forcePathStyle: bool = True


class S3UploadConfig(S3ConnectionConfig):
    bucket: str = Field(..., min_length=1, max_length=63)
    prefix: str = Field(default="", max_length=512)
    uploadCutoffBytes: int | None = None
    chunkSizeBytes: int | None = None
    publicUrl: str = Field(default="", max_length=512)


class ImportS3Request(BaseModel):
    bucket: str = Field(..., min_length=1, max_length=63)
    key: str = Field(..., min_length=1, max_length=1024)
    fileName: str = Field(default="s3-video.mp4", max_length=255)
    extension: Literal["mp4", "mkv"] = "mp4"
    s3Config: S3ConnectionConfig


class ProcessSource(BaseModel):
    type: Literal["vps", "gdrive", "s3", "url"]
    relPath: str | None = None
    url: str | None = None
    fileId: str | None = None
    fileName: str | None = None
    extension: Literal["mp4", "mkv"] | None = None
    accessToken: str | None = None
    bucket: str | None = None
    key: str | None = None
    s3Config: S3ConnectionConfig | None = None


class SubtitleTrackInput(BaseModel):
    subtitleId: str
    language: str = "ind"
    title: str | None = None
    isDefault: bool = False


class ProcessEncodeRequest(BaseModel):
    source: ProcessSource
    optimizeStream: bool = True
    convertAudioAac: bool = True
    reencodeVideoMode: Literal["smart", "force"] = "smart"
    audioBitrate: Literal["128k", "192k", "256k"] = "192k"
    cropBlackBars: bool = False
    burnSubtitle: bool = False
    outputContainer: Literal["mp4", "mkv"] | None = None
    outputName: str | None = None
    subtitles: list[SubtitleTrackInput] = Field(default_factory=list, max_length=6)
    outputDestination: Literal["vps", "gdrive", "s3"] = "vps"
    gdriveUploadAccessToken: str | None = None
    s3UploadConfig: S3UploadConfig | None = None
    workerPublicOrigin: str | None = None
    callbackUrl: str | None = None
    callbackToken: str | None = None
    gdriveRefreshUrl: str | None = None
    autoApplyLabel: str | None = None
    autoApplyPostTitle: str | None = None
    autoApplyPostId: int | None = None
    autoApplyTargetKind: str | None = None


class ProbeRequest(BaseModel):
    relPath: str = Field(..., min_length=1, max_length=512)


class ProcessCropdetectRequest(BaseModel):
    source: ProcessSource
    startSeconds: float = Field(default=240.0, ge=0.0, le=36000.0)
    durationSeconds: float = Field(default=10.0, ge=1.0, le=30.0)
    label: str | None = Field(default=None, max_length=180)
    gdriveRefreshUrl: str | None = None
    callbackToken: str | None = None


class DeleteVpsFilesRequest(BaseModel):
    paths: list[str] = Field(..., min_length=1, max_length=50)


class ImportSubsourceSubtitleRequest(BaseModel):
    subtitleId: int = Field(..., ge=1)
    apiKey: str = Field(..., min_length=8, max_length=256)
    language: Literal["indonesian", "english"]
    releaseName: str | None = Field(default=None, max_length=180)
    preferredEntry: str | None = Field(default=None, max_length=260)
    seasonNumber: int | None = Field(default=None, ge=0, le=100)
    episodeNumber: int | None = Field(default=None, ge=1, le=2000)


# ---------- Public Liveness & HTTP Range Video Streaming ----------


@app.get("/health")
@app.head("/health")
async def public_health() -> dict[str, Any]:
    return {
        "ok": True,
        "service": "cinevault-vps-media-fastapi",
        "uptimeSeconds": int(time.time() - STARTED_AT),
    }


def _file_chunk_generator(abs_path: Path, start: int, length: int, chunk_size: int = 512 * 1024):
    with abs_path.open("rb") as fh:
        fh.seek(start)
        remaining = length
        while remaining > 0:
            data = fh.read(min(chunk_size, remaining))
            if not data:
                break
            remaining -= len(data)
            yield data


@app.api_route("/stream/{rel_path:path}", methods=["GET", "HEAD"])
async def stream_video(rel_path: str, request: Request) -> Response:
    decoded_rel = "/".join(unquote(s) for s in rel_path.split("/") if s)
    ok, abs_path, clean_rel = resolve_safe_media_path(MEDIA_DIR, decoded_rel)
    if not ok or abs_path is None or not clean_rel or clean_rel == "tmp" or clean_rel.startswith("tmp/"):
        raise HTTPException(status_code=403, detail="Akses file ditolak.")

    ext = extract_video_extension(clean_rel)
    if not ext:
        raise HTTPException(status_code=403, detail="Hanya file video .mp4 dan .mkv yang dapat di-stream.")

    if not abs_path.is_file():
        raise HTTPException(status_code=404, detail="File video tidak ditemukan.")
    file_size = abs_path.stat().st_size
    if file_size <= 0:
        raise HTTPException(status_code=404, detail="File video kosong.")

    content_type = "video/x-matroska" if ext == "mkv" else "video/mp4"
    safe_filename = f"{sanitize_base_filename(abs_path.name, 'video')}.{ext}"

    headers = {
        "Content-Type": content_type,
        "Accept-Ranges": "bytes",
        "Content-Disposition": f'inline; filename="{safe_filename}"',
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
    }

    range_header = request.headers.get("range")
    if range_header:
        m = re.match(r"^bytes=(\d*)-(\d*)$", range_header.strip(), re.IGNORECASE)
        if not m:
            return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{file_size}"})
        start_s, end_s = m.group(1), m.group(2)
        if not start_s and end_s:
            suffix_len = int(end_s)
            start = max(0, file_size - suffix_len)
            end = file_size - 1
        else:
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else file_size - 1

        if start < 0 or start >= file_size or end < start:
            return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{file_size}"})

        end = min(end, file_size - 1)
        chunk_len = end - start + 1
        part_headers = {
            **headers,
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Content-Length": str(chunk_len),
        }
        if request.method == "HEAD":
            return Response(status_code=206, headers=part_headers)
        return StreamingResponse(
            _file_chunk_generator(abs_path, start, chunk_len),
            status_code=206,
            headers=part_headers,
            media_type=content_type,
        )

    full_headers = {**headers, "Content-Length": str(file_size)}
    if request.method == "HEAD":
        return Response(status_code=200, headers=full_headers)
    return StreamingResponse(
        _file_chunk_generator(abs_path, 0, file_size),
        status_code=200,
        headers=full_headers,
        media_type=content_type,
    )


# ---------- Protected Admin VPS REST API (/api/vps/*) ----------


@app.get("/api/vps/health", dependencies=[Depends(require_vps_auth)])
async def vps_health(request: Request) -> dict[str, Any]:
    global cached_tools
    if cached_tools is None:
        cached_tools = await detect_tools()
    return {
        "ok": True,
        "service": "cinevault-vps-media-fastapi",
        "uptimeSeconds": int(time.time() - STARTED_AT),
        "publicBaseUrl": _get_public_base(request),
        "activeJobs": job_store.count_active(),
        "runningJobs": job_store.count_running(),
        "queuedJobs": job_store.count_queued(),
        "maxConcurrentJobs": MAX_CONCURRENT_JOBS,
        "maxQueuedJobs": MAX_QUEUED_JOBS,
        "disk": get_disk_stats(MEDIA_DIR),
        "tools": cached_tools,
    }


@app.get("/api/vps/files", dependencies=[Depends(require_vps_auth)])
async def vps_list_files(
    request: Request,
    dir: str = Query(default=""),
    q: str = Query(default=""),
    include_all: bool = Query(default=False),
) -> dict[str, Any]:
    ok, abs_dir, rel_dir = resolve_safe_media_path(MEDIA_DIR, dir)
    if not ok or abs_dir is None:
        raise HTTPException(status_code=400, detail=rel_dir)
    if rel_dir == "tmp" or rel_dir.startswith("tmp/"):
        raise HTTPException(status_code=403, detail="Direktori sementara tidak dapat diakses.")
    if not abs_dir.exists() or not abs_dir.is_dir():
        raise HTTPException(status_code=404, detail="Folder tidak ditemukan di VPS.")

    public_base = _get_public_base(request)
    folders: list[dict[str, Any]] = []
    videos: list[dict[str, Any]] = []
    other_files: list[dict[str, Any]] = []
    search_lower = q.strip().lower()

    if search_lower:
        for root_str, dirnames, filenames in os.walk(abs_dir):
            root_path = Path(root_str)
            rel_root = root_path.relative_to(MEDIA_DIR).as_posix()
            if rel_root == ".":
                rel_root = ""
            # Skip hidden and tmp dirs
            dirnames[:] = [
                d
                for d in dirnames
                if not d.startswith(".")
                and not (f"{rel_root}/{d}" if rel_root else d).startswith("tmp")
            ]
            for fname in filenames:
                if fname.startswith("."):
                    continue
                if search_lower not in fname.lower():
                    continue
                fpath = root_path / fname
                try:
                    st = fpath.stat()
                except OSError:
                    continue
                entry_rel = f"{rel_root}/{fname}" if rel_root else fname
                mtime = datetime.fromtimestamp(st.st_mtime, tz=UTC).isoformat()
                ext = extract_video_extension(fname)
                if ext and st.st_size > 0:
                    videos.append(
                        {
                            "relPath": entry_rel,
                            "name": fname,
                            "extension": ext,
                            "sizeBytes": st.st_size,
                            "modifiedTime": mtime,
                            "streamUrl": _build_stream_url(public_base, fpath),
                        }
                    )
                elif include_all:
                    raw_ext = fpath.suffix.lstrip(".").lower() or "file"
                    other_files.append(
                        {
                            "relPath": entry_rel,
                            "name": fname,
                            "extension": raw_ext[:12],
                            "sizeBytes": max(0, st.st_size),
                            "modifiedTime": mtime,
                        }
                    )
                if len(videos) + len(other_files) >= 120:
                    break
            if len(videos) + len(other_files) >= 120:
                break
    else:
        for entry in abs_dir.iterdir():
            if entry.name.startswith("."):
                continue
            entry_rel = f"{rel_dir}/{entry.name}" if rel_dir else entry.name
            if entry_rel == "tmp" or entry_rel.startswith("tmp/"):
                continue
            try:
                st = entry.stat()
            except OSError:
                continue
            mtime = datetime.fromtimestamp(st.st_mtime, tz=UTC).isoformat()
            if entry.is_dir():
                item_count, dir_bytes = (
                    summarize_media_dir(MEDIA_DIR, entry) if include_all else (None, None)
                )
                folder_item: dict[str, Any] = {
                    "relPath": entry_rel,
                    "name": entry.name,
                    "modifiedTime": mtime,
                    "protected": entry_rel in PROTECTED_MEDIA_ROOT_DIRS,
                }
                if item_count is not None and dir_bytes is not None:
                    folder_item["itemCount"] = item_count
                    folder_item["sizeBytes"] = dir_bytes
                folders.append(folder_item)
            elif entry.is_file():
                ext = extract_video_extension(entry.name)
                if ext and st.st_size > 0:
                    videos.append(
                        {
                            "relPath": entry_rel,
                            "name": entry.name,
                            "extension": ext,
                            "sizeBytes": st.st_size,
                            "modifiedTime": mtime,
                            "streamUrl": _build_stream_url(public_base, entry),
                        }
                    )
                elif include_all:
                    raw_ext = entry.suffix.lstrip(".").lower() or "file"
                    other_files.append(
                        {
                            "relPath": entry_rel,
                            "name": entry.name,
                            "extension": raw_ext[:12],
                            "sizeBytes": max(0, st.st_size),
                            "modifiedTime": mtime,
                        }
                    )

    folders.sort(key=lambda x: x["name"].lower())
    videos.sort(key=lambda x: x["modifiedTime"], reverse=True)
    other_files.sort(key=lambda x: x["modifiedTime"], reverse=True)
    payload: dict[str, Any] = {
        "ok": True,
        "dir": rel_dir,
        "folders": folders,
        "videos": videos,
        "disk": get_disk_stats(MEDIA_DIR),
    }
    if include_all:
        payload["otherFiles"] = other_files
    return payload


@app.delete("/api/vps/files", dependencies=[Depends(require_vps_auth)])
async def vps_delete_file(
    path: str = Query(..., min_length=1, max_length=512),
) -> dict[str, Any]:
    ok, rel_or_err, freed = delete_safe_media_entry(MEDIA_DIR, path)
    if not ok:
        status_code = 404 if "tidak ditemukan" in rel_or_err.lower() else 400
        raise HTTPException(status_code=status_code, detail=rel_or_err)
    return {
        "ok": True,
        "deleted": [rel_or_err],
        "failed": [],
        "freedBytes": freed,
        "disk": get_disk_stats(MEDIA_DIR),
    }


@app.post("/api/vps/files/delete", dependencies=[Depends(require_vps_auth)])
async def vps_delete_files_batch(req: DeleteVpsFilesRequest) -> dict[str, Any]:
    deleted: list[str] = []
    failed: list[dict[str, str]] = []
    freed_total = 0

    seen: set[str] = set()
    for raw in req.paths:
        normalized_key = raw.strip()
        if not normalized_key or normalized_key in seen:
            continue
        seen.add(normalized_key)
        ok, rel_or_err, freed = delete_safe_media_entry(MEDIA_DIR, normalized_key)
        if ok:
            deleted.append(rel_or_err)
            freed_total += freed
        else:
            failed.append({"path": normalized_key, "error": rel_or_err})

    if not deleted and failed:
        raise HTTPException(status_code=400, detail=failed[0]["error"])

    return {
        "ok": True,
        "deleted": deleted,
        "failed": failed,
        "freedBytes": freed_total,
        "disk": get_disk_stats(MEDIA_DIR),
    }


@app.post("/api/vps/subtitles/upload", status_code=201, dependencies=[Depends(require_vps_auth)])
async def vps_upload_subtitle(request: Request) -> dict[str, Any]:
    content_type = (request.headers.get("content-type") or "").lower()
    file_name = ""
    raw_bytes = b""

    if content_type.startswith("multipart/form-data"):
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(status_code=400, detail="File subtitle wajib diunggah pada field 'file'.")
        file_name = str(getattr(upload, "filename", "") or "").strip()
        raw_bytes = await upload.read()
    else:
        try:
            body = await request.json()
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Payload JSON subtitle tidak valid.") from exc
        file_name = str(body.get("fileName") or "").strip()
        if isinstance(body.get("contentBase64"), str) and body["contentBase64"]:
            try:
                raw_bytes = base64.b64decode(body["contentBase64"], validate=True)
            except Exception as exc:
                raise HTTPException(status_code=400, detail="Encoding base64 subtitle tidak valid.") from exc
        elif isinstance(body.get("content"), str):
            raw_bytes = body["content"].encode("utf-8")
        else:
            raise HTTPException(status_code=400, detail="Konten file subtitle wajib disertakan.")

    if len(raw_bytes) > MAX_SUBTITLE_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran file subtitle maksimal 5 MB.")

    ok, fmt_or_err, size_bytes = validate_subtitle_content(file_name, raw_bytes)
    if not ok:
        raise HTTPException(status_code=400, detail=fmt_or_err)

    SUBS_DIR.mkdir(parents=True, exist_ok=True)
    sub_id = f"sub_{hex(int(time.time() * 1000))[2:]}_{secrets.token_hex(5)}"
    safe_base = sanitize_base_filename(file_name, "subtitle")
    abs_path = SUBS_DIR / f"{sub_id}-{safe_base}.{fmt_or_err}"
    abs_path.write_bytes(raw_bytes)

    entry = SubtitleEntry(
        id=sub_id,
        file_name=file_name[:180],
        format=fmt_or_err,
        size_bytes=size_bytes,
        abs_path=abs_path,
        created_at_ts=time.time(),
    )
    subtitle_registry[sub_id] = entry

    return {
        "ok": True,
        "subtitle": {
            "id": entry.id,
            "fileName": entry.file_name,
            "format": entry.format,
            "sizeBytes": entry.size_bytes,
        },
    }


@app.post(
    "/api/vps/subtitles/import-subsource",
    dependencies=[Depends(require_vps_auth)],
)
async def vps_import_subsource_subtitle(
    payload: ImportSubsourceSubtitleRequest,
) -> JSONResponse:
    try:
        raw_archive, content_disposition = await download_subsource_archive(
            payload.subtitleId, payload.apiKey
        )
    except SubsourceDownloadError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    try:
        extracted = extract_subtitle_from_subsource_payload(
            raw_archive,
            content_disposition=content_disposition,
            release_name=payload.releaseName,
            preferred_entry=payload.preferredEntry,
            season_number=payload.seasonNumber,
            episode_number=payload.episodeNumber,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    iso_lang = "ind" if payload.language == "indonesian" else "eng"
    lang_label = "Indonesia" if payload.language == "indonesian" else "English"

    if extracted.get("requiresSelection"):
        return JSONResponse(
            status_code=200,
            content={
                "ok": True,
                "requiresSelection": True,
                "subtitleId": payload.subtitleId,
                "language": payload.language,
                "isoLang": iso_lang,
                "languageLabel": lang_label,
                "entries": extracted["entries"],
            },
            headers={"Cache-Control": "no-store"},
        )

    SUBS_DIR.mkdir(parents=True, exist_ok=True)
    sub_id = f"sub_{hex(int(time.time() * 1000))[2:]}_{secrets.token_hex(5)}"
    file_name = str(extracted["fileName"])[:180]
    sub_fmt = str(extracted["format"])
    content_bytes = bytes(extracted["contentBytes"])
    size_bytes = int(extracted["sizeBytes"])

    safe_base = sanitize_base_filename(file_name, "subsource")
    abs_path = SUBS_DIR / f"{sub_id}-{safe_base}.{sub_fmt}"
    abs_path.write_bytes(content_bytes)

    entry = SubtitleEntry(
        id=sub_id,
        file_name=file_name,
        format=sub_fmt,
        size_bytes=size_bytes,
        abs_path=abs_path,
        created_at_ts=time.time(),
    )
    subtitle_registry[sub_id] = entry

    return JSONResponse(
        status_code=201,
        content={
            "ok": True,
            "requiresSelection": False,
            "language": payload.language,
            "isoLang": iso_lang,
            "languageLabel": lang_label,
            "subtitle": {
                "id": entry.id,
                "fileName": entry.file_name,
                "format": entry.format,
                "sizeBytes": entry.size_bytes,
            },
        },
        headers={"Cache-Control": "no-store"},
    )


@app.post("/api/vps/import/url", status_code=202, dependencies=[Depends(require_vps_auth)])
async def vps_import_url(payload: ImportUrlRequest, request: Request) -> dict[str, Any]:
    if job_store.count_queued() >= MAX_QUEUED_JOBS:
        raise HTTPException(
            status_code=429,
            detail=f"Antrian tugas VPS penuh (maksimal {MAX_QUEUED_JOBS} tugas menunggu). Tunggu beberapa tugas selesai.",
        )

    public_base = _get_public_base(request)
    target_dir = LIBRARY_DIR if payload.targetDir == "library" else DOWNLOADS_DIR
    url_label = (payload.fileName or "").strip() or Path(unquote(payload.url.split("?")[0])).name or "Video URL"
    job = _create_job(
        "import_url",
        "Menyiapkan download aria2c...",
        title=f"Download URL • {url_label[:90]}",
    )

    async def _run() -> None:
        try:
            dl_cb = _make_phase_progress_updater(job, lambda pct: pct)
            downloaded = await download_url_with_aria2c(
                url=payload.url.strip(),
                target_dir=target_dir,
                preferred_name=(payload.fileName or "").strip() or None,
                cancel_event=job.cancel_event,
                on_progress=dl_cb,
            )
            rel_path = downloaded["absPath"].resolve().relative_to(MEDIA_DIR).as_posix()
            _update_job(
                job,
                status="completed",
                stage="Download selesai & tervalidasi",
                progress=100,
                completed_at=datetime.now(UTC).isoformat(),
                result={
                    "relPath": rel_path,
                    "name": downloaded["fileName"],
                    "extension": downloaded["extension"],
                    "sizeBytes": downloaded["sizeBytes"],
                    "streamUrl": _build_stream_url(public_base, downloaded["absPath"]),
                    "probe": downloaded["probe"],
                },
            )
        except Exception as exc:
            _update_job(
                job,
                status="cancelled" if job.cancel_event.is_set() else "failed",
                stage="Dibatalkan" if job.cancel_event.is_set() else "Gagal mengunduh",
                completed_at=datetime.now(UTC).isoformat(),
                error=str(exc) or "Gagal mengunduh video dari URL.",
            )

    _enqueue_job(job, _run)
    return {"ok": True, "jobId": job.id, "job": job.to_dict()}


@app.post("/api/vps/import/gdrive", status_code=202, dependencies=[Depends(require_vps_auth)])
async def vps_import_gdrive(payload: ImportGdriveRequest, request: Request) -> dict[str, Any]:
    if job_store.count_queued() >= MAX_QUEUED_JOBS:
        raise HTTPException(
            status_code=429,
            detail=f"Antrian tugas VPS penuh (maksimal {MAX_QUEUED_JOBS} tugas menunggu). Tunggu beberapa tugas selesai.",
        )

    public_base = _get_public_base(request)
    job = _create_job(
        "import_gdrive",
        "Menghubungkan ke Google Drive...",
        title=f"Salin Google Drive • {payload.fileName.strip()[:90]}",
    )

    async def _run() -> None:
        try:
            dl_cb = _make_phase_progress_updater(job, lambda pct: pct)
            copied = await download_from_google_drive(
                file_id=payload.fileId.strip(),
                file_name=payload.fileName.strip(),
                extension=payload.extension,
                access_token=payload.accessToken.strip(),
                target_dir=DOWNLOADS_DIR,
                cancel_event=job.cancel_event,
                on_progress=dl_cb,
            )
            rel_path = copied["absPath"].resolve().relative_to(MEDIA_DIR).as_posix()
            _update_job(
                job,
                status="completed",
                stage="Berhasil disalin dari Google Drive ke VPS",
                progress=100,
                completed_at=datetime.now(UTC).isoformat(),
                result={
                    "relPath": rel_path,
                    "name": copied["fileName"],
                    "extension": copied["extension"],
                    "sizeBytes": copied["sizeBytes"],
                    "streamUrl": _build_stream_url(public_base, copied["absPath"]),
                    "probe": copied["probe"],
                },
            )
        except Exception as exc:
            _update_job(
                job,
                status="cancelled" if job.cancel_event.is_set() else "failed",
                stage="Dibatalkan" if job.cancel_event.is_set() else "Gagal menyalin dari Drive",
                completed_at=datetime.now(UTC).isoformat(),
                error=str(exc) or "Gagal menyalin file dari Google Drive.",
            )

    _enqueue_job(job, _run)
    return {"ok": True, "jobId": job.id, "job": job.to_dict()}


@app.post("/api/vps/import/s3", status_code=202, dependencies=[Depends(require_vps_auth)])
async def vps_import_s3(payload: ImportS3Request, request: Request) -> dict[str, Any]:
    if job_store.count_queued() >= MAX_QUEUED_JOBS:
        raise HTTPException(
            status_code=429,
            detail=f"Antrian tugas VPS penuh (maksimal {MAX_QUEUED_JOBS} tugas menunggu). Tunggu beberapa tugas selesai.",
        )

    if not is_valid_s3_bucket_name(payload.bucket):
        raise HTTPException(status_code=400, detail="Nama bucket S3 tidak valid.")
    clean_key = sanitize_s3_key(payload.key)
    if not clean_key:
        raise HTTPException(status_code=400, detail="Key objek S3 tidak valid.")

    public_base = _get_public_base(request)
    label_name = payload.fileName.strip() or clean_key.split("/")[-1]
    job = _create_job(
        "import_s3",
        f"Menghubungkan ke S3 Bucket ({payload.bucket})...",
        title=f"Salin S3 • {label_name[:90]}",
    )

    async def _run() -> None:
        try:
            dl_cb = _make_phase_progress_updater(job, lambda pct: pct)
            copied = await download_from_s3(
                endpoint=payload.s3Config.endpoint,
                region=payload.s3Config.region,
                access_key_id=payload.s3Config.accessKeyId,
                secret_access_key=payload.s3Config.secretAccessKey,
                bucket=payload.bucket.strip(),
                key=clean_key,
                file_name=label_name,
                extension=payload.extension,
                force_path_style=payload.s3Config.forcePathStyle,
                target_dir=DOWNLOADS_DIR,
                cancel_event=job.cancel_event,
                on_progress=dl_cb,
            )
            rel_path = copied["absPath"].resolve().relative_to(MEDIA_DIR).as_posix()
            _update_job(
                job,
                status="completed",
                stage="Berhasil disalin dari S3 Bucket ke VPS",
                progress=100,
                completed_at=datetime.now(UTC).isoformat(),
                result={
                    "relPath": rel_path,
                    "name": copied["fileName"],
                    "extension": copied["extension"],
                    "sizeBytes": copied["sizeBytes"],
                    "streamUrl": _build_stream_url(public_base, copied["absPath"]),
                    "probe": copied["probe"],
                },
            )
        except Exception as exc:
            _update_job(
                job,
                status="cancelled" if job.cancel_event.is_set() else "failed",
                stage="Dibatalkan" if job.cancel_event.is_set() else "Gagal menyalin dari S3",
                completed_at=datetime.now(UTC).isoformat(),
                error=str(exc) or "Gagal menyalin file dari S3 Bucket.",
            )

    _enqueue_job(job, _run)
    return {"ok": True, "jobId": job.id, "job": job.to_dict()}


@app.post("/api/vps/process/encode", status_code=202, dependencies=[Depends(require_vps_auth)])
async def vps_process_encode(payload: ProcessEncodeRequest, request: Request) -> dict[str, Any]:
    if job_store.count_queued() >= MAX_QUEUED_JOBS:
        raise HTTPException(
            status_code=429,
            detail=f"Antrian tugas VPS penuh (maksimal {MAX_QUEUED_JOBS} tugas menunggu). Mohon tunggu beberapa tugas selesai.",
        )

    resolved_subs: list[dict[str, Any]] = []
    for sub_req in payload.subtitles:
        reg = subtitle_registry.get(sub_req.subtitleId.strip())
        if not reg or not reg.abs_path.exists():
            raise HTTPException(
                status_code=400,
                detail="File subtitle yang dipilih sudah kedaluwarsa atau tidak ditemukan. Silakan upload ulang subtitle.",
            )
        resolved_subs.append(
            {
                "absPath": reg.abs_path,
                "format": reg.format,
                "language": normalize_subtitle_lang(sub_req.language),
                "title": (sub_req.title or "").strip()[:80] or reg.file_name,
                "isDefault": bool(sub_req.isDefault),
            }
        )

    if not payload.optimizeStream and not resolved_subs:
        raise HTTPException(
            status_code=400,
            detail="Pilih minimal satu aksi: aktifkan Optimisasi Streaming / AAC atau tambahkan file Subtitle.",
        )

    crop_black_bars = bool(payload.cropBlackBars and payload.optimizeStream)
    burn_subtitle = bool(payload.burnSubtitle)
    if burn_subtitle:
        if not payload.optimizeStream:
            raise HTTPException(
                status_code=400,
                detail="Burn subtitle (hardsub) memerlukan mode Optimisasi / Re-encode Video aktif.",
            )
        if not any(s["format"] in BURNABLE_SUBTITLE_EXTENSIONS for s in resolved_subs):
            raise HTTPException(
                status_code=400,
                detail="Burn subtitle memerlukan minimal 1 subtitle berformat .srt, .ass, atau .ssa.",
            )

    public_base = _get_public_base(request)
    src = payload.source
    src_type = src.type
    src_rel_path = (src.relPath or "").strip()
    src_url = (src.url or "").strip()

    # Auto-detect if manual URL actually points to this VPS's own /stream/ endpoint
    if src_type == "url" and src_url:
        local_rel = parse_vps_stream_rel_path(src_url, public_base)
        if local_rel:
            src_type = "vps"
            src_rel_path = local_rel

    if src_type == "vps":
        ok, check_path, err_or_rel = resolve_safe_media_path(MEDIA_DIR, src_rel_path)
        if not ok or check_path is None or not err_or_rel or not check_path.is_file():
            raise HTTPException(
                status_code=400,
                detail=err_or_rel if not ok else "File lokal VPS tidak ditemukan.",
            )
    elif src_type == "gdrive":
        if not src.fileId or not src.accessToken:
            raise HTTPException(
                status_code=400,
                detail="Parameter fileId dan accessToken Google Drive tidak lengkap.",
            )
    elif src_type == "s3":
        if not src.bucket or not src.key or not src.s3Config:
            raise HTTPException(
                status_code=400,
                detail="Parameter bucket, key, dan s3Config sumber S3 tidak lengkap.",
            )
        if not is_valid_s3_bucket_name(src.bucket) or not sanitize_s3_key(src.key):
            raise HTTPException(status_code=400, detail="Bucket atau key sumber S3 tidak valid.")
    elif src_type == "url":
        if not src_url:
            raise HTTPException(status_code=400, detail="URL sumber video wajib diisi.")

    has_ass_softsub = (not burn_subtitle) and any(
        s["format"] in {"ass", "ssa"} for s in resolved_subs
    )
    container = (
        payload.outputContainer
        if payload.outputContainer in {"mp4", "mkv"}
        else (
            "mkv"
            if (has_ass_softsub and not payload.optimizeStream)
            else ("mp4" if payload.optimizeStream else "mkv")
        )
    )
    convert_aac = bool(payload.convertAudioAac and payload.optimizeStream)

    if payload.optimizeStream:
        tags: list[str] = []
        if crop_black_bars:
            tags.append("Crop")
        if burn_subtitle:
            tags.append("Burn Sub")
        elif resolved_subs:
            tags.append("Softsub")
        action_prefix = f"Encode ({' + '.join(tags)})" if tags else "Encode Video"
    else:
        action_prefix = "Gabung Subtitle"

    raw_target_name = (
        (payload.outputName or "").strip()
        or (src.fileName or "").strip()
        or (Path(src.key).name if src.key else "")
        or (Path(src_rel_path).name if src_rel_path else "")
        or (Path(unquote(src_url.split("?")[0])).name if src_url else "")
        or "Video"
    )
    output_dest = (
        payload.outputDestination
        if payload.outputDestination in {"vps", "gdrive", "s3"}
        else "vps"
    )
    if output_dest == "gdrive" and not (payload.gdriveUploadAccessToken or "").strip():
        raise HTTPException(
            status_code=400,
            detail="Token akses Google Drive wajib tersedia untuk mengunggah hasil ke Google Drive.",
        )
    if output_dest == "s3":
        if not payload.s3UploadConfig or not is_valid_s3_bucket_name(payload.s3UploadConfig.bucket):
            raise HTTPException(
                status_code=400,
                detail="Konfigurasi bucket S3 tujuan tidak lengkap atau tidak valid.",
            )

    dest_tag = " → Drive" if output_dest == "gdrive" else (" → S3" if output_dest == "s3" else "")
    job_title = f"{action_prefix}{dest_tag} • {raw_target_name[:80]}"

    job = _create_job(
        "process_video",
        "Menyiapkan pemrosesan video...",
        title=job_title,
        subtitle_count=len(resolved_subs),
        optimize_stream=bool(payload.optimizeStream),
        crop_black_bars=crop_black_bars,
        burn_subtitle=burn_subtitle,
        output_destination=output_dest,
    )

    # Snapshot staged subtitles into a per-job directory so long queue waits never lose them
    staged_subs_dir: Path | None = None
    if resolved_subs:
        staged_subs_dir = WORK_DIR / f"{job.id}-subs"
        staged_subs_dir.mkdir(parents=True, exist_ok=True)
        for idx, sub in enumerate(resolved_subs):
            dst = staged_subs_dir / f"sub-{idx}.{sub['format']}"
            shutil.copy2(sub["absPath"], dst)
            sub["absPath"] = dst

    async def _fetch_fresh_gdrive_token(fallback_token: str | None = None) -> str:
        fallback = (fallback_token or payload.gdriveUploadAccessToken or "").strip()
        if payload.gdriveRefreshUrl and payload.callbackToken:
            try:
                import httpx

                async with httpx.AsyncClient(timeout=12.0) as client:
                    resp = await client.post(
                        payload.gdriveRefreshUrl,
                        headers={"Authorization": f"Bearer {payload.callbackToken}"},
                    )
                    if resp.status_code == 200:
                        data = resp.json() or {}
                        fresh = str(data.get("accessToken") or "").strip()
                        if fresh:
                            return fresh
            except Exception:
                pass
        return fallback

    async def _invoke_auto_apply_callback(stream_url: str) -> tuple[bool, str | None]:
        if not payload.callbackUrl or not payload.callbackToken:
            return False, None
        try:
            import httpx

            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    payload.callbackUrl,
                    headers={
                        "Authorization": f"Bearer {payload.callbackToken}",
                        "Content-Type": "application/json",
                    },
                    json={"streamUrl": stream_url},
                )
                if resp.status_code == 200:
                    return True, None
                body = resp.json() if "application/json" in (resp.headers.get("content-type") or "") else {}
                err_msg = str(body.get("error") or f"HTTP {resp.status_code}")
                return False, err_msg
        except Exception as exc:
            return False, str(exc)

    async def _run() -> None:
        temp_work_dir: Path | None = None
        temp_output_dir: Path | None = None
        try:
            derived_base = (payload.outputName or "").strip()
            input_abs: Path

            is_remote_dest = output_dest in {"gdrive", "s3"}
            dl_span = 35 if is_remote_dest else 40
            if src_type == "vps":
                _, resolved_abs, _ = resolve_safe_media_path(MEDIA_DIR, src_rel_path)
                assert resolved_abs is not None
                input_abs = resolved_abs
                derived_base = derived_base or input_abs.name
            elif src_type == "gdrive":
                temp_work_dir = WORK_DIR / job.id
                dl_cb = _make_phase_progress_updater(job, lambda pct: int(pct * (dl_span / 100.0)))
                gdrive_src_token = await _fetch_fresh_gdrive_token(src.accessToken)
                copied = await download_from_google_drive(
                    file_id=(src.fileId or "").strip(),
                    file_name=(src.fileName or "gdrive-video").strip(),
                    extension=src.extension or "mp4",
                    access_token=gdrive_src_token,
                    target_dir=temp_work_dir,
                    cancel_event=job.cancel_event,
                    on_progress=dl_cb,
                )
                input_abs = copied["absPath"]
                derived_base = derived_base or (src.fileName or copied["fileName"])
            elif src_type == "s3":
                assert src.s3Config is not None
                temp_work_dir = WORK_DIR / job.id
                clean_s3_key = sanitize_s3_key(src.key or "")
                assert clean_s3_key is not None
                dl_cb = _make_phase_progress_updater(job, lambda pct: int(pct * (dl_span / 100.0)))
                copied = await download_from_s3(
                    endpoint=src.s3Config.endpoint,
                    region=src.s3Config.region,
                    access_key_id=src.s3Config.accessKeyId,
                    secret_access_key=src.s3Config.secretAccessKey,
                    bucket=(src.bucket or "").strip(),
                    key=clean_s3_key,
                    file_name=(src.fileName or Path(clean_s3_key).name).strip(),
                    extension=src.extension or "mp4",
                    force_path_style=src.s3Config.forcePathStyle,
                    target_dir=temp_work_dir,
                    cancel_event=job.cancel_event,
                    on_progress=dl_cb,
                )
                input_abs = copied["absPath"]
                derived_base = derived_base or (src.fileName or Path(clean_s3_key).name)
            else:
                temp_work_dir = WORK_DIR / job.id
                dl_cb = _make_phase_progress_updater(job, lambda pct: int(pct * (dl_span / 100.0)))
                downloaded = await download_url_with_aria2c(
                    url=src_url,
                    target_dir=temp_work_dir,
                    preferred_name=derived_base or None,
                    cancel_event=job.cancel_event,
                    on_progress=dl_cb,
                )
                input_abs = downloaded["absPath"]
                derived_base = derived_base or downloaded["fileName"]

            # Clear download-phase ETA before entering FFmpeg encoding phase
            _update_job(job, eta_seconds=None, encode_speed=None)

            has_download = temp_work_dir is not None
            enc_start = dl_span if has_download else 0
            enc_end = 74 if is_remote_dest else 98
            enc_scale = (enc_end - enc_start) / 100.0

            if is_remote_dest:
                temp_output_dir = WORK_DIR / f"{job.id}-out"
                target_out_dir = temp_output_dir
            else:
                target_out_dir = ENCODED_DIR

            processed = await process_video_with_tools(
                input_abs_path=input_abs,
                output_dir=target_out_dir,
                output_base_name=derived_base,
                optimize_stream=payload.optimizeStream,
                reencode_video_mode=payload.reencodeVideoMode,
                convert_audio_aac=convert_aac,
                audio_bitrate=payload.audioBitrate,
                output_container=container,
                subtitles=resolved_subs,
                cancel_event=job.cancel_event,
                crop_black_bars=crop_black_bars,
                burn_subtitle=burn_subtitle,
                on_progress=lambda st, pct: _update_job(
                    job,
                    stage=st,
                    progress=min(enc_end, int(enc_start + pct * enc_scale))
                    if pct is not None
                    else None,
                ),
                on_metrics=lambda eta_sec, speed: _update_job(
                    job,
                    eta_seconds=eta_sec,
                    encode_speed=speed,
                ),
            )

            # Clear encode ETA/speed before upload or completion phase
            _update_job(job, eta_seconds=None, encode_speed=None)

            final_rel_path = ""
            final_name = processed["fileName"]
            final_ext = processed["extension"]
            final_size = processed["sizeBytes"]
            final_stream_url = ""
            gdrive_file_id: str | None = None
            s3_bucket_out: str | None = None
            s3_key_out: str | None = None

            if output_dest == "gdrive":
                fresh_token = await _fetch_fresh_gdrive_token()
                up_cb = _make_phase_progress_updater(job, lambda pct: min(98, int(74 + pct * 0.24)))
                uploaded = await upload_file_to_google_drive(
                    abs_path=processed["absPath"],
                    file_name=final_name,
                    extension=final_ext,
                    access_token=fresh_token,
                    cancel_event=job.cancel_event,
                    on_progress=up_cb,
                )
                gdrive_file_id = uploaded["fileId"]
                final_name = uploaded["fileName"]
                safe_stream_name = f"{sanitize_base_filename(final_name, 'video')}.{final_ext}"
                worker_origin = (payload.workerPublicOrigin or "").strip().rstrip("/")
                final_stream_url = (
                    f"{worker_origin}/api/gdrive/stream/{gdrive_file_id}/{quote(safe_stream_name)}"
                    if worker_origin
                    else f"/api/gdrive/stream/{gdrive_file_id}/{quote(safe_stream_name)}"
                )
            elif output_dest == "s3":
                assert payload.s3UploadConfig is not None
                s3_cfg = payload.s3UploadConfig
                up_cb = _make_phase_progress_updater(job, lambda pct: min(98, int(74 + pct * 0.24)))
                uploaded = await upload_file_to_s3(
                    abs_path=processed["absPath"],
                    file_name=final_name,
                    extension=final_ext,
                    endpoint=s3_cfg.endpoint,
                    region=s3_cfg.region,
                    bucket=s3_cfg.bucket,
                    prefix=s3_cfg.prefix,
                    access_key_id=s3_cfg.accessKeyId,
                    secret_access_key=s3_cfg.secretAccessKey,
                    force_path_style=s3_cfg.forcePathStyle,
                    upload_cutoff_bytes=s3_cfg.uploadCutoffBytes,
                    chunk_size_bytes=s3_cfg.chunkSizeBytes,
                    cancel_event=job.cancel_event,
                    on_progress=up_cb,
                )
                s3_bucket_out = uploaded["bucket"]
                s3_key_out = uploaded["key"]
                final_name = uploaded["fileName"]
                encoded_key = encode_s3_key(s3_key_out)
                public_url_base = (s3_cfg.publicUrl or "").strip().rstrip("/")
                if public_url_base:
                    final_stream_url = f"{public_url_base}/{encoded_key}"
                else:
                    worker_origin = (payload.workerPublicOrigin or "").strip().rstrip("/")
                    stream_path = f"/api/s3/stream/{quote(s3_bucket_out, safe='')}/{encoded_key}"
                    final_stream_url = f"{worker_origin}{stream_path}" if worker_origin else stream_path
            else:
                final_rel_path = processed["absPath"].resolve().relative_to(MEDIA_DIR).as_posix()
                final_stream_url = _build_stream_url(public_base, processed["absPath"])

            auto_applied = False
            auto_apply_error: str | None = None
            if payload.callbackUrl and payload.callbackToken:
                _update_job(
                    job,
                    stage="Memperbarui URL konten CMS secara otomatis...",
                    progress=99,
                    eta_seconds=None,
                    encode_speed=None,
                )
                auto_applied, auto_apply_error = await _invoke_auto_apply_callback(final_stream_url)

            done_stage = (
                "Selesai diunggah ke Google Drive & diterapkan ke konten"
                if output_dest == "gdrive" and auto_applied
                else "Selesai diunggah ke Google Drive"
                if output_dest == "gdrive"
                else "Selesai diunggah ke S3 Bucket & diterapkan ke konten"
                if output_dest == "s3" and auto_applied
                else "Selesai diunggah ke S3 Bucket"
                if output_dest == "s3"
                else "Selesai diproses & diterapkan ke konten"
                if auto_applied
                else "Selesai diproses & siap diputar"
            )

            _update_job(
                job,
                status="completed",
                stage=done_stage,
                progress=100,
                completed_at=datetime.now(UTC).isoformat(),
                result={
                    "relPath": final_rel_path,
                    "name": final_name,
                    "extension": final_ext,
                    "sizeBytes": final_size,
                    "streamUrl": final_stream_url,
                    "destination": output_dest,
                    "gdriveFileId": gdrive_file_id,
                    "s3Bucket": s3_bucket_out,
                    "s3Key": s3_key_out,
                    "cropApplied": processed.get("cropApplied"),
                    "burnedSubtitle": processed.get("burnedSubtitle"),
                    "autoApplied": auto_applied,
                    "autoApplyPostId": payload.autoApplyPostId,
                    "autoApplyPostTitle": payload.autoApplyPostTitle,
                    "autoApplyLabel": payload.autoApplyLabel,
                    "autoApplyTargetKind": payload.autoApplyTargetKind,
                    "autoApplyError": auto_apply_error,
                    "probe": processed["probe"],
                },
            )
        except Exception as exc:
            _update_job(
                job,
                status="cancelled" if job.cancel_event.is_set() else "failed",
                stage="Dibatalkan" if job.cancel_event.is_set() else "Pemrosesan gagal",
                completed_at=datetime.now(UTC).isoformat(),
                error=str(exc) or "Gagal memproses video di VPS.",
            )
        finally:
            if temp_work_dir:
                shutil.rmtree(temp_work_dir, ignore_errors=True)
            if temp_output_dir:
                shutil.rmtree(temp_output_dir, ignore_errors=True)
            if staged_subs_dir:
                shutil.rmtree(staged_subs_dir, ignore_errors=True)

    _enqueue_job(
        job,
        _run,
        on_skip_cleanup=(
            (lambda: shutil.rmtree(staged_subs_dir, ignore_errors=True))
            if staged_subs_dir
            else None
        ),
    )
    return {"ok": True, "jobId": job.id, "job": job.to_dict()}


@app.post("/api/vps/process/cropdetect", status_code=202, dependencies=[Depends(require_vps_auth)])
async def vps_process_cropdetect(
    payload: ProcessCropdetectRequest, request: Request
) -> dict[str, Any]:
    if job_store.count_queued() >= MAX_QUEUED_JOBS:
        raise HTTPException(
            status_code=429,
            detail=f"Antrian tugas VPS penuh (maksimal {MAX_QUEUED_JOBS} tugas menunggu). Mohon tunggu beberapa tugas selesai.",
        )

    public_base = _get_public_base(request)
    src = payload.source
    src_type = src.type
    src_rel_path = (src.relPath or "").strip()
    src_url = (src.url or "").strip()

    if src_type == "url" and src_url:
        local_rel = parse_vps_stream_rel_path(src_url, public_base)
        if local_rel:
            src_type = "vps"
            src_rel_path = local_rel

    if src_type == "vps":
        ok, check_path, err_or_rel = resolve_safe_media_path(MEDIA_DIR, src_rel_path)
        if not ok or check_path is None or not err_or_rel or not check_path.is_file():
            raise HTTPException(
                status_code=400,
                detail=err_or_rel if not ok else "File lokal VPS tidak ditemukan.",
            )
    elif src_type == "gdrive":
        if not src.fileId or not src.accessToken:
            raise HTTPException(
                status_code=400,
                detail="Parameter fileId dan accessToken Google Drive tidak lengkap.",
            )
    elif src_type == "s3":
        if not src.bucket or not src.key or not src.s3Config:
            raise HTTPException(
                status_code=400,
                detail="Parameter bucket, key, dan s3Config sumber S3 tidak lengkap.",
            )
        if not is_valid_s3_bucket_name(src.bucket) or not sanitize_s3_key(src.key):
            raise HTTPException(status_code=400, detail="Bucket atau key sumber S3 tidak valid.")
    elif src_type == "url":
        if not src_url:
            raise HTTPException(status_code=400, detail="URL sumber video wajib diisi.")
        url_ok, url_or_err, _ = validate_external_download_url(src_url)
        if not url_ok:
            raise HTTPException(status_code=400, detail=url_or_err)

    raw_target_name = (
        (payload.label or "").strip()
        or (src.fileName or "").strip()
        or (Path(src.key).name if src.key else "")
        or (Path(src_rel_path).name if src_rel_path else "")
        or (Path(unquote(src_url.split("?")[0])).name if src_url else "")
        or "Video"
    )
    job = _create_job(
        "cropdetect_check",
        "Menyiapkan pemeriksaan cropdetect manual...",
        title=f"Cek Cropdetect • {raw_target_name[:85]}",
        crop_black_bars=True,
        output_destination="vps",
    )

    async def _fetch_fresh_gdrive_token(fallback_token: str | None = None) -> str:
        fallback = (fallback_token or "").strip()
        if payload.gdriveRefreshUrl and payload.callbackToken:
            try:
                import httpx

                async with httpx.AsyncClient(timeout=12.0) as client:
                    resp = await client.post(
                        payload.gdriveRefreshUrl,
                        headers={"Authorization": f"Bearer {payload.callbackToken}"},
                    )
                    if resp.status_code == 200:
                        data = resp.json() or {}
                        fresh = str(data.get("accessToken") or "").strip()
                        if fresh:
                            return fresh
            except Exception:
                pass
        return fallback

    async def _run() -> None:
        temp_work_dir: Path | None = None
        try:
            probe: dict[str, Any] | None = None
            crop_res: dict[str, Any] | None = None
            resolved_name = raw_target_name

            if src_type == "vps":
                _, resolved_abs, _ = resolve_safe_media_path(MEDIA_DIR, src_rel_path)
                assert resolved_abs is not None
                resolved_name = resolved_abs.name
                _update_job(job, stage="Membaca metadata video (ffprobe)...", progress=15)
                probe = await probe_media_file(resolved_abs)
                crop_res = await run_manual_cropdetect(
                    source_input=resolved_abs,
                    probe=probe,
                    cancel_event=job.cancel_event,
                    start_sec=payload.startSeconds,
                    sample_duration_sec=payload.durationSeconds,
                    on_progress=lambda st, pct: _update_job(job, stage=st, progress=pct),
                )
            elif src_type == "gdrive":
                gdrive_token = await _fetch_fresh_gdrive_token(src.accessToken)
                drive_url = (
                    f"https://www.googleapis.com/drive/v3/files/{quote((src.fileId or '').strip(), safe='')}"
                    "?alt=media&acknowledgeAbuse=true&supportsAllDrives=true"
                )
                auth_headers = {"Authorization": f"Bearer {gdrive_token}"}
                try:
                    _update_job(job, stage="Memeriksa metadata Google Drive (remote seek)...", progress=15)
                    probe = await probe_media_file(drive_url, headers=auth_headers, timeout_sec=25.0)
                    crop_res = await run_manual_cropdetect(
                        source_input=drive_url,
                        probe=probe,
                        cancel_event=job.cancel_event,
                        start_sec=payload.startSeconds,
                        sample_duration_sec=payload.durationSeconds,
                        headers=auth_headers,
                        timeout_sec=45.0,
                        on_progress=lambda st, pct: _update_job(job, stage=st, progress=pct),
                    )
                except Exception:
                    if job.cancel_event.is_set():
                        raise
                    temp_work_dir = WORK_DIR / job.id
                    dl_cb = _make_phase_progress_updater(job, lambda pct: int(pct * 0.65))
                    copied = await download_from_google_drive(
                        file_id=(src.fileId or "").strip(),
                        file_name=(src.fileName or "gdrive-video").strip(),
                        extension=src.extension or "mp4",
                        access_token=gdrive_token,
                        target_dir=temp_work_dir,
                        cancel_event=job.cancel_event,
                        on_progress=dl_cb,
                    )
                    probe = copied["probe"]
                    crop_res = await run_manual_cropdetect(
                        source_input=copied["absPath"],
                        probe=probe,
                        cancel_event=job.cancel_event,
                        start_sec=payload.startSeconds,
                        sample_duration_sec=payload.durationSeconds,
                        on_progress=lambda st, pct: _update_job(
                            job,
                            stage=st,
                            progress=65 + int((pct or 50) * 0.3),
                        ),
                    )
            elif src_type == "s3":
                assert src.s3Config is not None
                clean_s3_key = sanitize_s3_key(src.key or "")
                assert clean_s3_key is not None
                presigned_url = build_s3_presigned_get_url(
                    endpoint=src.s3Config.endpoint,
                    region=src.s3Config.region,
                    bucket=(src.bucket or "").strip(),
                    key=clean_s3_key,
                    access_key_id=src.s3Config.accessKeyId,
                    secret_access_key=src.s3Config.secretAccessKey,
                    force_path_style=src.s3Config.forcePathStyle,
                    expires_seconds=600,
                )
                try:
                    _update_job(job, stage="Memeriksa metadata S3 Bucket (remote seek)...", progress=15)
                    probe = await probe_media_file(presigned_url, timeout_sec=25.0)
                    crop_res = await run_manual_cropdetect(
                        source_input=presigned_url,
                        probe=probe,
                        cancel_event=job.cancel_event,
                        start_sec=payload.startSeconds,
                        sample_duration_sec=payload.durationSeconds,
                        timeout_sec=45.0,
                        on_progress=lambda st, pct: _update_job(job, stage=st, progress=pct),
                    )
                except Exception:
                    if job.cancel_event.is_set():
                        raise
                    temp_work_dir = WORK_DIR / job.id
                    dl_cb = _make_phase_progress_updater(job, lambda pct: int(pct * 0.65))
                    copied = await download_from_s3(
                        endpoint=src.s3Config.endpoint,
                        region=src.s3Config.region,
                        access_key_id=src.s3Config.accessKeyId,
                        secret_access_key=src.s3Config.secretAccessKey,
                        bucket=(src.bucket or "").strip(),
                        key=clean_s3_key,
                        file_name=(src.fileName or Path(clean_s3_key).name).strip(),
                        extension=src.extension or "mp4",
                        force_path_style=src.s3Config.forcePathStyle,
                        target_dir=temp_work_dir,
                        cancel_event=job.cancel_event,
                        on_progress=dl_cb,
                    )
                    probe = copied["probe"]
                    crop_res = await run_manual_cropdetect(
                        source_input=copied["absPath"],
                        probe=probe,
                        cancel_event=job.cancel_event,
                        start_sec=payload.startSeconds,
                        sample_duration_sec=payload.durationSeconds,
                        on_progress=lambda st, pct: _update_job(
                            job,
                            stage=st,
                            progress=65 + int((pct or 50) * 0.3),
                        ),
                    )
            else:
                ok_url, normalized_url, hostname = validate_external_download_url(src_url)
                if not ok_url:
                    raise ValueError(normalized_url)
                await assert_public_hostname(hostname)
                try:
                    _update_job(job, stage="Memeriksa metadata URL video (remote seek)...", progress=15)
                    probe = await probe_media_file(normalized_url, timeout_sec=25.0)
                    crop_res = await run_manual_cropdetect(
                        source_input=normalized_url,
                        probe=probe,
                        cancel_event=job.cancel_event,
                        start_sec=payload.startSeconds,
                        sample_duration_sec=payload.durationSeconds,
                        timeout_sec=45.0,
                        on_progress=lambda st, pct: _update_job(job, stage=st, progress=pct),
                    )
                except Exception:
                    if job.cancel_event.is_set():
                        raise
                    temp_work_dir = WORK_DIR / job.id
                    dl_cb = _make_phase_progress_updater(job, lambda pct: int(pct * 0.65))
                    downloaded = await download_url_with_aria2c(
                        url=normalized_url,
                        target_dir=temp_work_dir,
                        preferred_name=None,
                        cancel_event=job.cancel_event,
                        on_progress=dl_cb,
                    )
                    probe = downloaded["probe"]
                    crop_res = await run_manual_cropdetect(
                        source_input=downloaded["absPath"],
                        probe=probe,
                        cancel_event=job.cancel_event,
                        start_sec=payload.startSeconds,
                        sample_duration_sec=payload.durationSeconds,
                        on_progress=lambda st, pct: _update_job(
                            job,
                            stage=st,
                            progress=65 + int((pct or 50) * 0.3),
                        ),
                    )

            assert probe is not None and crop_res is not None
            detected_ext = "mkv" if "matroska" in probe.get("formatName", "") else "mp4"
            done_stage = f"Cropdetect selesai: {crop_res['summary']}"
            _update_job(
                job,
                status="completed",
                stage=done_stage,
                progress=100,
                completed_at=datetime.now(UTC).isoformat(),
                result={
                    "relPath": src_rel_path if src_type == "vps" else "",
                    "name": resolved_name,
                    "extension": detected_ext,
                    "sizeBytes": int(probe.get("sizeBytes") or 0),
                    "streamUrl": "",
                    "cropApplied": crop_res["recommendedCrop"],
                    "cropdetect": crop_res,
                    "probe": probe,
                },
            )
        except Exception as exc:
            _update_job(
                job,
                status="cancelled" if job.cancel_event.is_set() else "failed",
                stage="Dibatalkan" if job.cancel_event.is_set() else "Pemeriksaan cropdetect gagal",
                completed_at=datetime.now(UTC).isoformat(),
                error=str(exc) or "Gagal memeriksa cropdetect video di VPS.",
            )
        finally:
            if temp_work_dir:
                shutil.rmtree(temp_work_dir, ignore_errors=True)

    _enqueue_job(job, _run)
    return {"ok": True, "jobId": job.id, "job": job.to_dict()}


@app.get("/api/vps/jobs", dependencies=[Depends(require_vps_auth)])
async def vps_list_jobs(limit: int = Query(default=50, ge=1, le=100)) -> dict[str, Any]:
    return {
        "ok": True,
        "jobs": job_store.list_recent(limit=limit),
        "summary": job_store.summary(),
    }


@app.post("/api/vps/jobs/mark-read", dependencies=[Depends(require_vps_auth)])
async def vps_mark_jobs_read(request: Request) -> dict[str, Any]:
    body = await request.json() if (request.headers.get("content-type") or "").startswith("application/json") else {}
    job_id = str(body.get("jobId") or "").strip() if isinstance(body, dict) else ""
    updated = job_store.mark_read(job_id or None)
    return {"ok": True, "updated": updated, "summary": job_store.summary()}


@app.post("/api/vps/jobs/clear", dependencies=[Depends(require_vps_auth)])
async def vps_clear_finished_jobs() -> dict[str, Any]:
    cleared = job_store.clear_finished()
    return {"ok": True, "cleared": cleared, "summary": job_store.summary()}


@app.get("/api/vps/jobs/{job_id}", dependencies=[Depends(require_vps_auth)])
async def vps_get_job(job_id: str) -> dict[str, Any]:
    job = job_store.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job tidak ditemukan atau sudah dibersihkan.")
    return {"ok": True, "job": job.to_dict()}


@app.delete("/api/vps/jobs/{job_id}", dependencies=[Depends(require_vps_auth)])
async def vps_delete_job(job_id: str) -> dict[str, Any]:
    try:
        deleted = job_store.delete(job_id)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="Notifikasi job tidak ditemukan.")
    return {"ok": True, "deleted": True, "summary": job_store.summary()}


@app.post("/api/vps/jobs/{job_id}/cancel", dependencies=[Depends(require_vps_auth)])
async def vps_cancel_job(job_id: str) -> dict[str, Any]:
    job = job_store.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job tidak ditemukan.")
    if job.status == "queued":
        job.cancel_event.set()
        if job.id in queued_job_ids:
            queued_job_ids.remove(job.id)
        _update_job(
            job,
            status="cancelled",
            stage="Dibatalkan dari antrian",
            queue_position=None,
            eta_seconds=None,
            encode_speed=None,
            completed_at=datetime.now(UTC).isoformat(),
        )
        _refresh_queue_positions()
    elif job.status == "running":
        job.cancel_event.set()
        _update_job(
            job,
            status="cancelled",
            stage="Membatalkan proses...",
            eta_seconds=None,
            encode_speed=None,
        )
    return {"ok": True, "job": job.to_dict()}


@app.post("/api/vps/probe", dependencies=[Depends(require_vps_auth)])
async def vps_probe(payload: ProbeRequest) -> dict[str, Any]:
    ok, abs_path, err_or_rel = resolve_safe_media_path(MEDIA_DIR, payload.relPath)
    if not ok or abs_path is None or not err_or_rel or not abs_path.is_file():
        raise HTTPException(status_code=400, detail=err_or_rel if not ok else "File video tidak ditemukan.")
    try:
        probe = await probe_media_file(abs_path)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, "probe": probe}
