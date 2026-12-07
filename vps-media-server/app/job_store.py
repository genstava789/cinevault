from __future__ import annotations

import asyncio
import json
import os
import secrets
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ACTIVE_STATUSES = {"queued", "running"}
TERMINAL_STATUSES = {"completed", "failed", "cancelled"}


@dataclass
class TrackedJob:
    id: str
    kind: str
    title: str = "Tugas VPS"
    status: str = "running"
    stage: str = "Menyiapkan..."
    progress: int = 0
    subtitle_count: int = 0
    optimize_stream: bool = False
    crop_black_bars: bool = False
    burn_subtitle: bool = False
    output_destination: str = "vps"
    queue_position: int | None = None
    eta_seconds: int | None = None
    encode_speed: float | None = None
    read: bool = False
    created_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    updated_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    completed_at: str | None = None
    error: str | None = None
    result: dict[str, Any] | None = None
    cancel_event: asyncio.Event = field(default_factory=asyncio.Event)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "kind": self.kind,
            "title": self.title,
            "status": self.status,
            "stage": self.stage,
            "progress": self.progress,
            "subtitleCount": self.subtitle_count,
            "optimizeStream": self.optimize_stream,
            "cropBlackBars": self.crop_black_bars,
            "burnSubtitle": self.burn_subtitle,
            "outputDestination": self.output_destination,
            "queuePosition": self.queue_position,
            "etaSeconds": self.eta_seconds,
            "encodeSpeed": self.encode_speed,
            "read": self.read,
            "createdAt": self.created_at,
            "updatedAt": self.updated_at,
            "completedAt": self.completed_at,
            "error": self.error,
            "result": self.result,
        }

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> TrackedJob | None:
        job_id = str(raw.get("id") or "").strip()
        kind = str(raw.get("kind") or "").strip()
        if not job_id or not kind:
            return None
        status = str(raw.get("status") or "failed").strip()
        if status not in ACTIVE_STATUSES and status not in TERMINAL_STATUSES:
            status = "failed"
        try:
            progress = max(0, min(100, int(raw.get("progress") or 0)))
        except (TypeError, ValueError):
            progress = 0
        try:
            sub_count = max(0, int(raw.get("subtitleCount") or 0))
        except (TypeError, ValueError):
            sub_count = 0

        now_iso = datetime.now(UTC).isoformat()
        raw_dest = raw.get("outputDestination")
        normalized_dest = raw_dest if raw_dest in {"vps", "gdrive", "s3"} else "vps"
        raw_eta = raw.get("etaSeconds")
        eta_seconds = int(raw_eta) if isinstance(raw_eta, (int, float)) and raw_eta >= 0 else None
        raw_speed = raw.get("encodeSpeed")
        encode_speed = (
            float(raw_speed) if isinstance(raw_speed, (int, float)) and raw_speed > 0 else None
        )
        raw_qpos = raw.get("queuePosition")
        queue_position = int(raw_qpos) if isinstance(raw_qpos, int) and raw_qpos > 0 else None

        return cls(
            id=job_id,
            kind=kind,
            title=str(raw.get("title") or "Tugas VPS")[:180],
            status=status,
            stage=str(raw.get("stage") or "")[:240],
            progress=progress,
            subtitle_count=sub_count,
            optimize_stream=bool(raw.get("optimizeStream")),
            crop_black_bars=bool(raw.get("cropBlackBars")),
            burn_subtitle=bool(raw.get("burnSubtitle")),
            output_destination=normalized_dest,
            queue_position=queue_position,
            eta_seconds=eta_seconds,
            encode_speed=encode_speed,
            read=bool(raw.get("read")),
            created_at=str(raw.get("createdAt") or now_iso),
            updated_at=str(raw.get("updatedAt") or now_iso),
            completed_at=str(raw["completedAt"]) if raw.get("completedAt") else None,
            error=str(raw["error"]) if raw.get("error") else None,
            result=raw.get("result") if isinstance(raw.get("result"), dict) else None,
        )


class JobStore:
    def __init__(self, state_file: Path, max_jobs: int = 80) -> None:
        self.state_file = state_file
        self.max_jobs = max_jobs
        self.jobs: dict[str, TrackedJob] = {}
        self._last_flush_ts: float = 0.0

    def load(self) -> None:
        if not self.state_file.is_file():
            return
        try:
            raw_text = self.state_file.read_text(encoding="utf-8")
            parsed = json.loads(raw_text)
        except Exception:
            return

        items = parsed.get("jobs") if isinstance(parsed, dict) else parsed
        if not isinstance(items, list):
            return

        changed = False
        now_iso = datetime.now(UTC).isoformat()
        self.jobs.clear()
        for item in items[-self.max_jobs :]:
            if not isinstance(item, dict):
                continue
            job = TrackedJob.from_dict(item)
            if not job:
                continue
            # Recover orphaned active jobs left over from a previous process restart
            if job.status in ACTIVE_STATUSES:
                job.status = "failed"
                job.stage = "Terhenti saat server direstart"
                job.error = "Proses terhenti karena server VPS direstart sebelum selesai."
                job.queue_position = None
                job.eta_seconds = None
                job.encode_speed = None
                job.completed_at = now_iso
                job.updated_at = now_iso
                job.read = False
                changed = True
            self.jobs[job.id] = job

        if changed:
            self.save(force=True)

    def save(self, *, force: bool = False) -> None:
        now = time.monotonic()
        if not force and (now - self._last_flush_ts) < 1.5:
            return
        self._last_flush_ts = now
        try:
            self.state_file.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "version": 1,
                "savedAt": datetime.now(UTC).isoformat(),
                "jobs": [j.to_dict() for j in list(self.jobs.values())[-self.max_jobs :]],
            }
            tmp_path = self.state_file.with_suffix(".tmp")
            tmp_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            os.replace(tmp_path, self.state_file)
        except OSError:
            # Never break media processing if state file flush fails transiently
            pass

    def count_running(self) -> int:
        return sum(1 for j in self.jobs.values() if j.status == "running")

    def count_active(self) -> int:
        return sum(1 for j in self.jobs.values() if j.status in ACTIVE_STATUSES)

    def count_queued(self) -> int:
        return sum(1 for j in self.jobs.values() if j.status == "queued")

    def get(self, job_id: str) -> TrackedJob | None:
        return self.jobs.get(job_id)

    def create(
        self,
        kind: str,
        stage: str,
        *,
        title: str,
        status: str = "running",
        subtitle_count: int = 0,
        optimize_stream: bool = False,
        crop_black_bars: bool = False,
        burn_subtitle: bool = False,
        output_destination: str = "vps",
        queue_position: int | None = None,
    ) -> TrackedJob:
        job_id = f"job_{hex(int(time.time() * 1000))[2:]}_{secrets.token_hex(4)}"
        safe_status = status if status in ACTIVE_STATUSES else "running"
        job = TrackedJob(
            id=job_id,
            kind=kind,
            title=(title or "Tugas VPS").strip()[:180],
            status=safe_status,
            stage=stage,
            subtitle_count=max(0, int(subtitle_count)),
            optimize_stream=bool(optimize_stream),
            crop_black_bars=bool(crop_black_bars),
            burn_subtitle=bool(burn_subtitle),
            output_destination=(
                output_destination if output_destination in {"vps", "gdrive", "s3"} else "vps"
            ),
            queue_position=queue_position,
            read=False,
        )
        self.jobs[job_id] = job
        if len(self.jobs) > self.max_jobs:
            for old_id in list(self.jobs.keys()):
                if self.jobs[old_id].status not in ACTIVE_STATUSES:
                    del self.jobs[old_id]
                    if len(self.jobs) <= max(20, self.max_jobs - 15):
                        break
        self.save(force=True)
        return job

    def update(
        self,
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
        status_changed = False
        if stage is not None:
            job.stage = stage
        if progress is not None:
            job.progress = max(0, min(100, int(progress)))
        if queue_position is not ...:
            job.queue_position = queue_position
        if eta_seconds is not ...:
            job.eta_seconds = eta_seconds
        if encode_speed is not ...:
            job.encode_speed = encode_speed
        if status is not None and status != job.status:
            job.status = status
            status_changed = True
            if status == "running":
                job.queue_position = None
            elif status in TERMINAL_STATUSES:
                # Ensure freshly completed/failed jobs trigger unread badge across all browsers
                job.read = False
                job.queue_position = None
                job.eta_seconds = None
                job.encode_speed = None
        if error is not None:
            job.error = error
        if result is not None:
            job.result = result
        if completed_at is not None:
            job.completed_at = completed_at
        job.updated_at = datetime.now(UTC).isoformat()
        self.save(force=status_changed or result is not None or error is not None)

    def summary(self) -> dict[str, int]:
        running = 0
        queued = 0
        completed = 0
        failed = 0
        unread = 0
        for j in self.jobs.values():
            if j.status == "running":
                running += 1
            elif j.status == "queued":
                queued += 1
            elif j.status == "completed":
                completed += 1
                if not j.read:
                    unread += 1
            else:
                failed += 1
                if not j.read:
                    unread += 1
        return {
            "total": len(self.jobs),
            "active": running + queued,
            "running": running,
            "queued": queued,
            "completed": completed,
            "failed": failed,
            "unread": unread,
        }

    def list_recent(self, limit: int = 50) -> list[dict[str, Any]]:
        safe_limit = max(1, min(100, int(limit)))
        all_jobs = list(self.jobs.values())
        # Running first, then queued in FIFO order, then newest finished jobs
        running_list = [j for j in all_jobs if j.status == "running"][::-1]
        queued_list = sorted(
            [j for j in all_jobs if j.status == "queued"],
            key=lambda j: (j.queue_position if j.queue_position is not None else 9999, j.created_at),
        )
        finished_list = [j for j in all_jobs if j.status not in ACTIVE_STATUSES][::-1]
        ordered = (running_list + queued_list + finished_list)[:safe_limit]
        return [j.to_dict() for j in ordered]

    def mark_read(self, job_id: str | None = None) -> int:
        updated = 0
        if job_id:
            job = self.jobs.get(job_id)
            if job and not job.read and job.status in TERMINAL_STATUSES:
                job.read = True
                updated = 1
        else:
            for job in self.jobs.values():
                if not job.read and job.status in TERMINAL_STATUSES:
                    job.read = True
                    updated += 1
        if updated > 0:
            self.save(force=True)
        return updated

    def delete(self, job_id: str) -> bool:
        job = self.jobs.get(job_id)
        if not job:
            return False
        if job.status in ACTIVE_STATUSES:
            raise ValueError("Job masih berjalan atau antri. Batalkan proses terlebih dahulu sebelum menghapus.")
        del self.jobs[job_id]
        self.save(force=True)
        return True

    def clear_finished(self) -> int:
        to_remove = [jid for jid, j in self.jobs.items() if j.status not in ACTIVE_STATUSES]
        for jid in to_remove:
            del self.jobs[jid]
        if to_remove:
            self.save(force=True)
        return len(to_remove)
