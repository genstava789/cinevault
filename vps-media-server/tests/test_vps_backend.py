import io
import tempfile
import unittest
import zipfile
from pathlib import Path

from app.job_store import JobStore
from app.subsource import decode_subtitle_to_utf8, extract_subtitle_from_subsource_payload
from app.validators import (
    compute_encode_eta,
    encode_rel_path_for_stream,
    extract_video_extension,
    format_media_timestamp,
    is_blocked_internal_host,
    normalize_subtitle_lang,
    parse_ffmpeg_speed,
    parse_vps_stream_rel_path,
    resolve_cropdetect_window,
    resolve_safe_media_path,
    select_safe_crop_filter,
    validate_external_download_url,
    validate_subtitle_content,
)


class TestVpsValidators(unittest.TestCase):
    def test_ssrf_and_external_url_validation(self) -> None:
        self.assertTrue(is_blocked_internal_host("127.0.0.1"))
        self.assertTrue(is_blocked_internal_host("169.254.169.254"))
        self.assertTrue(is_blocked_internal_host("10.0.0.5"))
        self.assertTrue(is_blocked_internal_host("localhost"))
        self.assertFalse(is_blocked_internal_host("cdn.example.com"))

        ok, url, host = validate_external_download_url("https://cdn.example.com/movie.mp4")
        self.assertTrue(ok)
        self.assertEqual(host, "cdn.example.com")
        self.assertEqual(url, "https://cdn.example.com/movie.mp4")

        bad_ok, _, _ = validate_external_download_url("http://192.168.1.10/secret.mp4")
        self.assertFalse(bad_ok)

    def test_safe_media_path_blocks_traversal(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            ok, abs_p, rel = resolve_safe_media_path(root, "downloads/movie.mp4")
            self.assertTrue(ok)
            self.assertEqual(rel, "downloads/movie.mp4")
            self.assertEqual(abs_p, (root / "downloads" / "movie.mp4").resolve())

            bad_ok, _, _ = resolve_safe_media_path(root, "../../etc/passwd")
            self.assertFalse(bad_ok)

    def test_subtitle_validation_srt_vtt_ass_and_rejects_unsafe(self) -> None:
        srt_ok, srt_fmt, _ = validate_subtitle_content(
            "indo.srt", b"1\n00:00:01,000 --> 00:00:04,500\nHalo dunia!\n"
        )
        self.assertTrue(srt_ok)
        self.assertEqual(srt_fmt, "srt")

        vtt_ok, vtt_fmt, _ = validate_subtitle_content(
            "eng.vtt", b"WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello world\n"
        )
        self.assertTrue(vtt_ok)
        self.assertEqual(vtt_fmt, "vtt")

        ass_ok, ass_fmt, _ = validate_subtitle_content(
            "anime.ass", b"[Script Info]\nTitle: Test\n[Events]\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Hi\n"
        )
        self.assertTrue(ass_ok)
        self.assertEqual(ass_fmt, "ass")

        ssa_ok, ssa_fmt, _ = validate_subtitle_content(
            "classic.ssa", b"[Script Info]\nScriptType: v4.00\n[Events]\nDialogue: Marked=0,0:00:01.00,0:00:03.00,Default,,0,0,0,,Halo\n"
        )
        self.assertTrue(ssa_ok)
        self.assertEqual(ssa_fmt, "ssa")

        # Reject binary, html/xss, wrong extension
        self.assertFalse(validate_subtitle_content("evil.srt", b"<html><script>alert(1)</script></html>")[0])
        self.assertFalse(validate_subtitle_content("bin.srt", b"00:00:01,000 --> 00:00:02,000\x00bin")[0])
        self.assertFalse(validate_subtitle_content("payload.exe", b"MZ...")[0])

    def test_cropdetect_selection_and_encode_eta_helpers(self) -> None:
        # Union bounding box across frames trims 2.39:1 letterbox without over-cropping bright frames
        crop = select_safe_crop_filter(
            [
                (1920, 800, 0, 140),
                (1920, 804, 0, 138),
                (120, 80, 900, 500),  # degenerate dark fade ignored
            ],
            1920,
            1080,
        )
        self.assertEqual(crop, "crop=1920:804:0:138")

        # Negligible 4px border noise should NOT trigger a crop
        self.assertIsNone(select_safe_crop_filter([(1916, 1076, 2, 2)], 1920, 1080))

        # Parse FFmpeg speeds
        self.assertAlmostEqual(parse_ffmpeg_speed("1.85x") or 0.0, 1.85)
        self.assertIsNone(parse_ffmpeg_speed("N/A"))
        self.assertIsNone(parse_ffmpeg_speed("0.0x"))

        # Compute smoothed ETA: 600s video, 120s encoded in 60s at 2.0x -> ~240s remaining
        eta, ema = compute_encode_eta(
            duration_sec=600.0,
            out_time_sec=120.0,
            elapsed_sec=60.0,
            instant_speed=2.0,
            prev_ema_speed=None,
        )
        self.assertEqual(eta, 240)
        self.assertAlmostEqual(ema or 0.0, 2.0)

    def test_resolve_cropdetect_window_handles_default_and_short_videos(self) -> None:
        # Standard full movie (>= 4m10s): exact 04:00 for 10s
        normal = resolve_cropdetect_window(5400.0, 240.0, 10.0)
        self.assertEqual(normal["startSec"], 240.0)
        self.assertEqual(normal["sampleDurationSec"], 10.0)
        self.assertEqual(normal["startFormatted"], "04:00")
        self.assertEqual(normal["endFormatted"], "04:10")
        self.assertFalse(normal["adjusted"])
        self.assertIsNone(normal["reason"])

        # Video just over 4 minutes (4m04s = 244s): shifted back slightly to fit full 10s
        near_edge = resolve_cropdetect_window(244.0, 240.0, 10.0)
        self.assertEqual(near_edge["startSec"], 234.0)
        self.assertEqual(near_edge["sampleDurationSec"], 10.0)
        self.assertTrue(near_edge["adjusted"])
        self.assertIsNotNone(near_edge["reason"])

        # Video shorter than 4 minutes (3m00s = 180s): safely moved to 25% (00:45) for 10s
        short_3m = resolve_cropdetect_window(180.0, 240.0, 10.0)
        self.assertEqual(short_3m["startSec"], 45.0)
        self.assertEqual(short_3m["sampleDurationSec"], 10.0)
        self.assertEqual(short_3m["startFormatted"], "00:45")
        self.assertTrue(short_3m["adjusted"])

        # Very short clip (6s <= 10s): start at 00:00 for full 6s
        tiny_6s = resolve_cropdetect_window(6.0, 240.0, 10.0)
        self.assertEqual(tiny_6s["startSec"], 0.0)
        self.assertEqual(tiny_6s["sampleDurationSec"], 6.0)
        self.assertTrue(tiny_6s["adjusted"])

        # Unknown duration: safe start at 00:00 for 10s
        unknown = resolve_cropdetect_window(None, 240.0, 10.0)
        self.assertEqual(unknown["startSec"], 0.0)
        self.assertEqual(unknown["sampleDurationSec"], 10.0)
        self.assertTrue(unknown["adjusted"])
        self.assertEqual(format_media_timestamp(3665), "01:01:05")

    def test_video_ext_and_stream_url_roundtrip(self) -> None:
        self.assertEqual(extract_video_extension("Film.2025.MKV"), "mkv")
        self.assertEqual(extract_video_extension("movie.mp4"), "mp4")
        self.assertIsNone(extract_video_extension("movie.mp4.exe"))
        self.assertEqual(normalize_subtitle_lang("id"), "ind")
        self.assertEqual(normalize_subtitle_lang("en"), "eng")

        encoded = encode_rel_path_for_stream("encoded/Film Baru (2025).mp4")
        parsed = parse_vps_stream_rel_path(
            f"https://media.rich-isle.nyc.boxd.sh/stream/{encoded}",
            "https://media.rich-isle.nyc.boxd.sh",
        )
        self.assertEqual(parsed, "encoded/Film Baru (2025).mp4")


class TestSubsourceExtractor(unittest.TestCase):
    def _make_zip(self, files: dict[str, bytes]) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for name, content in files.items():
                zf.writestr(name, content)
        return buf.getvalue()

    def test_extracts_single_srt_from_zip_and_ignores_macosx_junk(self) -> None:
        srt_bytes = "1\n00:00:01,000 --> 00:00:03,000\nHalo dunia — mantap!\n".encode("cp1252")
        archive = self._make_zip(
            {
                "__MACOSX/._movie.srt": b"junk",
                "README.txt": b"subsource",
                "Avengers.Endgame.2019.ID.srt": srt_bytes,
            }
        )
        res = extract_subtitle_from_subsource_payload(archive)
        self.assertFalse(res["requiresSelection"])
        self.assertEqual(res["format"], "srt")
        self.assertEqual(res["fileName"], "Avengers.Endgame.2019.ID.srt")
        self.assertIn("Halo dunia", res["contentBytes"].decode("utf-8"))

    def test_multi_file_pack_auto_matches_episode_or_requests_selection(self) -> None:
        ep1 = b"1\n00:00:01,000 --> 00:00:03,000\nEpisode 1\n"
        ep2 = b"1\n00:00:01,000 --> 00:00:03,000\nEpisode 2\n"
        archive = self._make_zip(
            {
                "Breaking.Bad.S01E01.srt": ep1,
                "Breaking.Bad.S01E02.srt": ep2,
            }
        )

        # Without episode hint -> asks user to pick
        need_pick = extract_subtitle_from_subsource_payload(archive)
        self.assertTrue(need_pick["requiresSelection"])
        self.assertEqual(len(need_pick["entries"]), 2)

        # With episode hint -> auto picks S01E02
        auto_ep2 = extract_subtitle_from_subsource_payload(
            archive, season_number=1, episode_number=2
        )
        self.assertFalse(auto_ep2["requiresSelection"])
        self.assertEqual(auto_ep2["fileName"], "Breaking.Bad.S01E02.srt")

        # With explicit preferred_entry -> extracts exact match
        explicit = extract_subtitle_from_subsource_payload(
            archive, preferred_entry="Breaking.Bad.S01E01.srt"
        )
        self.assertFalse(explicit["requiresSelection"])
        self.assertEqual(explicit["fileName"], "Breaking.Bad.S01E01.srt")

    def test_rejects_zip_slip_and_unsafe_archive(self) -> None:
        bad_zip = self._make_zip(
            {
                "../../etc/evil.srt": b"1\n00:00:01,000 --> 00:00:02,000\nHi\n",
                "notes.txt": b"only text",
            }
        )
        with self.assertRaises(ValueError):
            extract_subtitle_from_subsource_payload(bad_zip)

    def test_decodes_utf16_and_cp1252_to_utf8(self) -> None:
        utf16 = "1\n00:00:01,000 --> 00:00:02,000\nCafé\n".encode("utf-16")
        decoded = decode_subtitle_to_utf8(utf16).decode("utf-8")
        self.assertIn("Café", decoded)


class TestJobStorePersistence(unittest.TestCase):
    def test_persists_jobs_across_restarts_and_recovers_orphaned_running(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            state_file = Path(tmp) / "jobs-state.json"
            store = JobStore(state_file)
            active = store.create(
                "process_video",
                "Menggabungkan subtitle...",
                title="Gabung Subtitle • Avengers",
                subtitle_count=2,
                optimize_stream=False,
            )
            store.update(active, progress=55)

            done = store.create("import_url", "Download...", title="Download URL • Bunny.mp4")
            store.update(
                done,
                status="completed",
                progress=100,
                stage="Selesai",
                result={"name": "Bunny.mp4", "streamUrl": "https://example.com/stream/Bunny.mp4"},
            )

            self.assertEqual(
                store.summary(),
                {
                    "total": 2,
                    "active": 1,
                    "running": 1,
                    "queued": 0,
                    "completed": 1,
                    "failed": 0,
                    "unread": 1,
                },
            )

            # Cannot delete an active running job
            with self.assertRaises(ValueError):
                store.delete(active.id)

            # Mark read updates unread count
            self.assertEqual(store.mark_read(), 1)
            self.assertEqual(store.summary()["unread"], 0)

            # Simulate VPS restart -> reload into fresh JobStore
            reloaded = JobStore(state_file)
            reloaded.load()
            self.assertEqual(len(reloaded.jobs), 2)
            recovered_active = reloaded.get(active.id)
            assert recovered_active is not None
            self.assertEqual(recovered_active.status, "failed")
            self.assertFalse(recovered_active.read)

            reloaded_done = reloaded.get(done.id)
            assert reloaded_done is not None
            self.assertEqual(reloaded_done.status, "completed")
            self.assertTrue(reloaded_done.read)

            # Clear finished deletes both now-terminal jobs
            self.assertEqual(reloaded.clear_finished(), 2)
            self.assertEqual(reloaded.summary()["total"], 0)

    def test_clear_finished_preserves_running_jobs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            store = JobStore(Path(tmp) / "jobs-state.json")
            running = store.create("process_video", "Encoding...", title="Encode • Film A")
            finished = store.create("process_video", "Selesai", title="Encode • Film B")
            store.update(finished, status="completed", progress=100)

            cleared = store.clear_finished()
            self.assertEqual(cleared, 1)
            self.assertIsNotNone(store.get(running.id))
            self.assertIsNone(store.get(finished.id))

    def test_persists_s3_output_destination_across_restarts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            state_file = Path(tmp) / "jobs-state.json"
            store = JobStore(state_file)
            job = store.create(
                "process_video",
                "Mengunggah ke S3 Bucket...",
                title="Encode → S3 • Oldboy.mp4",
                output_destination="s3",
            )
            store.update(
                job,
                status="completed",
                progress=100,
                result={
                    "name": "Oldboy.mp4",
                    "streamUrl": "https://cinevault.example.com/api/s3/stream/cloud/Oldboy.mp4",
                    "destination": "s3",
                    "s3Bucket": "cloud",
                    "s3Key": "Oldboy.mp4",
                },
            )
            reloaded = JobStore(state_file)
            reloaded.load()
            loaded_job = reloaded.get(job.id)
            assert loaded_job is not None
            self.assertEqual(loaded_job.output_destination, "s3")
            self.assertEqual(loaded_job.result["s3Bucket"], "cloud")

    def test_queue_ordering_summary_and_eta_clearing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            store = JobStore(Path(tmp) / "jobs-state.json")
            done = store.create("process_video", "Selesai", title="Film Done")
            store.update(done, status="completed", progress=100)

            running = store.create(
                "process_video",
                "Mengencode...",
                title="Film Running",
                crop_black_bars=True,
                burn_subtitle=True,
            )
            store.update(running, progress=40, eta_seconds=180, encode_speed=1.75)

            q2 = store.create(
                "process_video",
                "Antrian #2",
                title="Film Q2",
                status="queued",
                queue_position=2,
            )
            q1 = store.create(
                "process_video",
                "Antrian #1",
                title="Film Q1",
                status="queued",
                queue_position=1,
            )

            self.assertEqual(
                store.summary(),
                {
                    "total": 4,
                    "active": 3,
                    "running": 1,
                    "queued": 2,
                    "completed": 1,
                    "failed": 0,
                    "unread": 1,
                },
            )

            ordered_ids = [j["id"] for j in store.list_recent()]
            self.assertEqual(ordered_ids, [running.id, q1.id, q2.id, done.id])
            self.assertEqual(store.list_recent()[0]["etaSeconds"], 180)
            self.assertEqual(store.list_recent()[0]["encodeSpeed"], 1.75)
            self.assertTrue(store.list_recent()[0]["cropBlackBars"])
            self.assertTrue(store.list_recent()[0]["burnSubtitle"])

            # Transitioning to completed automatically clears eta/speed/queuePosition
            store.update(running, status="completed", progress=100)
            self.assertIsNone(running.eta_seconds)
            self.assertIsNone(running.encode_speed)
            self.assertIsNone(running.queue_position)

            # Transitioning queued -> running clears queue_position
            store.update(q1, status="running", stage="Mulai encode...")
            self.assertIsNone(q1.queue_position)


class TestS3ClientHelpers(unittest.TestCase):
    def test_bucket_key_prefix_and_url_helpers(self) -> None:
        from datetime import UTC, datetime

        from app.s3_client import (
            build_s3_object_url,
            build_s3_presigned_get_url,
            is_valid_s3_bucket_name,
            sanitize_s3_key,
            sanitize_s3_prefix,
            sign_s3_request_headers,
        )

        self.assertTrue(is_valid_s3_bucket_name("cloud"))
        self.assertFalse(is_valid_s3_bucket_name("../bad"))
        self.assertEqual(sanitize_s3_key("/movies/Film (2025).mkv"), "movies/Film (2025).mkv")
        self.assertIsNone(sanitize_s3_key("movies/../../etc/passwd"))
        self.assertEqual(sanitize_s3_prefix("encoded"), "encoded/")
        self.assertEqual(sanitize_s3_prefix(""), "")

        url = build_s3_object_url(
            "https://nexus49rd.s3.hf.co",
            "cloud",
            "movies/Film (2025) [1080p].mp4",
            force_path_style=True,
        )
        self.assertEqual(
            url,
            "https://nexus49rd.s3.hf.co/cloud/movies/Film%20%282025%29%20%5B1080p%5D.mp4",
        )

        full_url, headers = sign_s3_request_headers(
            method="POST",
            url=url,
            access_key_id="AKIAEXAMPLE",
            secret_access_key="SECRETEXAMPLE",
            region="us-east-1",
            query_params=[("uploads", "")],
            now_utc=datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC),
        )
        self.assertTrue(full_url.endswith("?uploads="))
        self.assertIn("AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20261206/us-east-1/s3/aws4_request", headers["Authorization"])
        self.assertEqual(headers["x-amz-date"], "20261206T120000Z")

        presigned = build_s3_presigned_get_url(
            endpoint="https://nexus49rd.s3.hf.co",
            region="us-east-1",
            bucket="cloud",
            key="movies/Film (2025).mp4",
            access_key_id="AKIAEXAMPLE",
            secret_access_key="SECRETEXAMPLE",
            force_path_style=True,
            expires_seconds=600,
            now_utc=datetime(2026, 12, 6, 12, 0, 0, tzinfo=UTC),
        )
        self.assertIn("X-Amz-Algorithm=AWS4-HMAC-SHA256", presigned)
        self.assertIn("X-Amz-Expires=600", presigned)
        self.assertIn("X-Amz-Signature=", presigned)


class TestVpsMediaFileDeletion(unittest.TestCase):
    def test_delete_safe_media_entry_and_protect_system_dirs(self) -> None:
        from app.validators import delete_safe_media_entry, summarize_media_dir

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / "downloads").mkdir()
            (root / "downloads" / "sample.mp4").write_bytes(b"12345678")
            (root / "downloads" / "batch").mkdir()
            (root / "downloads" / "batch" / "ep1.mkv").write_bytes(b"1234")
            (root / "tmp").mkdir()
            (root / "tmp" / "jobs-state.json").write_text("{}", encoding="utf-8")

            count, total_bytes = summarize_media_dir(root, root / "downloads")
            self.assertEqual(count, 2)
            self.assertEqual(total_bytes, 12)

            # Rejects protected roots, tmp, hidden, traversal
            self.assertFalse(delete_safe_media_entry(root, "")[0])
            self.assertFalse(delete_safe_media_entry(root, "downloads")[0])
            self.assertFalse(delete_safe_media_entry(root, "tmp/jobs-state.json")[0])
            self.assertFalse(delete_safe_media_entry(root, "../../etc/passwd")[0])
            self.assertFalse(delete_safe_media_entry(root, "downloads/.env")[0])

            # Deletes regular media file and reports freed bytes
            ok, rel, freed = delete_safe_media_entry(root, "downloads/sample.mp4")
            self.assertTrue(ok)
            self.assertEqual(rel, "downloads/sample.mp4")
            self.assertEqual(freed, 8)
            self.assertFalse((root / "downloads" / "sample.mp4").exists())

            # Deletes nested non-protected subfolder and reports freed bytes
            ok_dir, rel_dir, freed_dir = delete_safe_media_entry(root, "downloads/batch")
            self.assertTrue(ok_dir)
            self.assertEqual(rel_dir, "downloads/batch")
            self.assertEqual(freed_dir, 4)
            self.assertFalse((root / "downloads" / "batch").exists())


if __name__ == "__main__":
    unittest.main()
