"""Offline checks for final Director artifacts. Requires ffmpeg and ffprobe."""
import os
from fractions import Fraction
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch


with patch.dict(os.environ, {
    "DIRECTOR_RENDER_URL": "http://localhost/aob-director-render",
    "DIRECTOR_RENDER_TOKEN": "offline-test",
}):
    import render_director_jobs as worker


class RenderOutputQC(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.directory.cleanup)
        root = Path(cls.directory.name)
        cls.valid = root / "valid.mp4"
        cls.silent = root / "silent.mp4"
        cls.broken = root / "broken.mp4"
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error",
                        "-f", "lavfi", "-i", "color=blue:size=1080x1920:rate=10",
                        "-f", "lavfi", "-i", "sine=frequency=440", "-t", "0.5",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                        str(cls.valid)], check=True)
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(cls.valid),
                        "-map", "0:v:0", "-c", "copy", str(cls.silent)], check=True)
        cls.broken.write_bytes(cls.valid.read_bytes()[:64])

    def test_render_with_audio(self):
        self.assertEqual(worker.verify_render(self.valid, expect_audio=True), 5)

    def test_color_managed_deliveries_require_rec709_tags(self):
        with self.assertRaisesRegex(ValueError, "Expected limited-range Rec.709"):
            worker.verify_render(self.valid, expect_audio=True, expect_sdr=True)

    def test_intentionally_silent(self):
        self.assertEqual(worker.verify_render(self.silent, expect_audio=False), 5)

    def test_pixels_that_are_not_square_are_refused(self):
        odd = Path(self.directory.name) / "odd.mp4"
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(self.valid), "-vf", "setsar=11008/11007:max=20000",
                        "-c:v", "libx264", "-c:a", "copy", str(odd)], check=True)
        with self.assertRaisesRegex(ValueError, "not square"):
            worker.verify_render(odd, expect_audio=True)

    def test_a_sideways_song_video_comes_out_square(self):
        """Rain - Ju, 2026-12-24: 16:9 music videos came out 11008:11007."""
        root = Path(self.directory.name)
        source, out = root / "wide.mp4", root / "wide-out.mp4"
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y",
                        "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30",
                        "-f", "lavfi", "-i", "sine=frequency=440", "-t", "1.2",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(source)], check=True)
        job = {"version_index": 0, "plan_snapshot": {"renderFamily": "signature"}, "source": {"music": True}}
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ, {
                "DIRECTOR_FINAL_PRESET": "ultrafast", "DIRECTOR_AUTO_CAPTIONS": "0", "DIRECTOR_SUBJECT_FRAMING": "0"}):
            worker.render(str(source), str(out), job, work)
        self.assertGreater(worker.verify_render(out, expect_audio=True), 30)
        rate = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
                                        "stream=sample_rate", "-of", "csv=p=0", str(out)], text=True).strip()
        self.assertEqual(rate, "48000")

    def test_a_file_marked_above_what_iphones_open_is_refused(self):
        """Rain - Ju, 2026-12-24: plain 1080p files marked level 6.2 never loaded on the iPhone."""
        high = Path(self.directory.name) / "high.mp4"
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(self.valid), "-c", "copy",
                        "-bsf:v", "h264_metadata=level=6.2", str(high)], check=True)
        with self.assertRaisesRegex(ValueError, "level 6.2"):
            worker.verify_render(high, expect_audio=True)

    def test_the_frame_rate_is_always_stated(self):
        """FFmpeg 7 on the worker loses it after setpts; the older one here does not, so check what we ask for."""
        root = Path(self.directory.name)
        clip = root / "film.mp4"
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc2=size=360x640:rate=24000/1001", "-t", "1.2", "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", str(clip)], check=True)
        self.assertEqual(worker.output_rate(str(clip), 1.0), Fraction(24000, 1001))
        self.assertEqual(worker.output_rate(str(clip), 1.06, crossfades=True), Fraction(159, 5))
        self.assertEqual(worker.output_rate(str(root / "missing.mp4"), 1.0), 30)
        commands, encode = [], worker.run_encode
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ, {
                "DIRECTOR_FINAL_PRESET": "ultrafast", "DIRECTOR_AUTO_CAPTIONS": "0", "DIRECTOR_SUBJECT_FRAMING": "0"}), \
                patch.object(worker, "run_encode", lambda cmd, *a: (commands.append(cmd), encode(cmd, *a))):
            worker.render(str(clip), str(root / "film-out.mp4"),
                          {"version_index": 0, "plan_snapshot": {"renderFamily": "signature"}, "source": {}}, work)
        self.assertIn("-r", commands[0])
        self.assertLess(commands[0].index("-threads"), commands[0].index("-i"))  # reading is capped too: 4 GB worker
        self.assertEqual(commands[0].count("-threads"), 2)
        worker.verify_render(root / "film-out.mp4", expect_audio=False)

    def test_long_videos_stay_small_enough_for_the_worker(self):
        """Files count toward the 2 GB worker's memory, so a long video's file has a ceiling and a short one's has none."""
        self.assertEqual(worker.final_rate(60), [])
        for seconds in (120, 272, 400):
            rate = float(worker.final_rate(seconds)[1][:-1])
            self.assertLessEqual(rate * seconds / 8, worker.FINAL_MB * 1.01)
        self.assertEqual(worker.final_rate(3600)[1], "6.0M")

    def test_missing_required_audio(self):
        with self.assertRaisesRegex(ValueError, "no audio track"):
            worker.verify_render(self.silent, expect_audio=True)

    def test_corrupt_output_never_uploads_or_completes(self):
        actions = []
        def request(payload, *args, **kwargs):
            actions.append(payload["action"])
            return {"jobs": [{"id": "sample", "source": {"url": "fixture"},
                              "output": {"uploadUrl": "fixture", "path": "fixture"},
                              "workerToken": "fixture"}]}

        with (patch.object(worker, "request", request),
              patch.object(worker, "download", lambda _, target: shutil.copy(self.valid, target)),
              patch.object(worker, "render", lambda _, target, *args: shutil.copy(self.broken, target)),
              patch.object(worker, "upload") as upload,
              patch.dict("sys.modules", {"director_cloud": None})):
            with self.assertRaises(RuntimeError):
                worker.main()
        upload.assert_not_called()
        self.assertEqual([a for a in actions if a != "stage"], ["claim", "fail"])


if __name__ == "__main__":
    unittest.main()
