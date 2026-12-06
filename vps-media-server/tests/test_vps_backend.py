import tempfile
import unittest
from pathlib import Path

from app.validators import (
    encode_rel_path_for_stream,
    extract_video_extension,
    is_blocked_internal_host,
    normalize_subtitle_lang,
    parse_vps_stream_rel_path,
    resolve_safe_media_path,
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

        # Reject binary, html/xss, wrong extension
        self.assertFalse(validate_subtitle_content("evil.srt", b"<html><script>alert(1)</script></html>")[0])
        self.assertFalse(validate_subtitle_content("bin.srt", b"00:00:01,000 --> 00:00:02,000\x00bin")[0])
        self.assertFalse(validate_subtitle_content("payload.exe", b"MZ...")[0])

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


if __name__ == "__main__":
    unittest.main()
