"""Offline checks for a render worker that loses its connection, its clip or its life. Requires ffmpeg and ffprobe."""
import http.server
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import types
import unittest
from unittest.mock import patch
import urllib.error

with patch.dict(os.environ, {
    "DIRECTOR_RENDER_URL": "http://localhost/aob-director-render",
    "DIRECTOR_RENDER_TOKEN": "offline-test",
}):
    import render_director_jobs as worker
import director_cloud


def make(path, seconds, audio):
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=s=1080x1920:r=10:d={seconds}",
                    "-f", "lavfi", "-i", f"sine=f=440:d={audio}", "-c:v", "libx264", "-preset", "ultrafast",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", str(path)], check=True)


def job(name):
    return {"id": name, "source": {"url": "fixture"}, "output": {"uploadUrl": "fixture", "path": name}, "workerToken": name}


class Reliability(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.directory.cleanup)
        cls.root = Path(cls.directory.name)
        cls.good, cls.quiet_early = cls.root / "good.mp4", cls.root / "quiet.mp4"
        make(cls.good, 4, 4)
        make(cls.quiet_early, 4, 1)

    def run_batch(self, jobs, request, heard=None, **more):
        """One claimed batch with the network, analysis and encoder replaced."""
        copy = lambda src: (lambda _, target, *a: Path(target).write_bytes(Path(src).read_bytes()))  # noqa: E731
        with patch.multiple(worker, **{"request": request, "download": copy(self.good), "render": copy(self.good),
                                       "upload": lambda *a: None, **more}), \
                patch.object(worker.time, "sleep", lambda _: None), \
                patch.dict("sys.modules", {"director_cloud": None, "director_transcription": heard}):
            worker._render_jobs(jobs, set(), {}, {}, str(self.root))

    def test_one_dropped_message_does_not_lose_a_finished_render(self):
        sent = []

        def request(payload, *a, **k):
            sent.append(payload["action"])
            if sent.count("complete") == 1 and payload["action"] == "complete":
                raise urllib.error.URLError("connection reset")
            return {"ok": True}
        self.run_batch([job("a")], request)
        self.assertEqual([a for a in sent if a != "stage"], ["complete", "complete"])

    def test_a_plan_changed_after_the_second_look_is_the_one_rendered(self):
        """One claim per version: the second look runs once, and each version uses the plan its own claim brought."""
        plans, looks, queue = [], [], []
        heard = types.SimpleNamespace(transcribe_audio=lambda _: {"transcript": "words", "cues": []})

        def request(payload, *a, **k):
            if payload["action"] == "claim":
                return {"jobs": [queue.pop(0)]}
            if payload["action"] == "audio-refine":
                looks.append(1)
                return {"versions": [{"n": "second look"}] * 3}
            return {"ok": True}

        def render(source, target, one, *a):
            plans.append(one["plan_snapshot"]["n"])
            Path(target).write_bytes(self.good.read_bytes())
        for name, index, plan in (("a", 0, "first"), ("b", 1, "changed by Peezy")):
            queue.append({**job(name), "content_video_id": "v", "version_index": index, "plan_snapshot": {"n": plan}})
        carry = {}
        copy = lambda _, target, *a: Path(target).write_bytes(self.good.read_bytes())  # noqa: E731
        with patch.multiple(worker, request=request, download=copy, render=render, upload=lambda *a: None), \
                patch.dict("sys.modules", {"director_cloud": None, "director_transcription": heard}):
            worker.main(carry)
            worker.main(carry)
        shutil.rmtree(carry["join_dir"], ignore_errors=True)
        self.assertEqual((plans, len(looks)), (["second look", "changed by Peezy"], 1))

    def test_a_refusal_is_final(self):
        sent = []

        def request(payload, *a, **k):
            sent.append(payload["action"])
            if payload["action"] == "complete":
                raise urllib.error.HTTPError("x", 409, "Conflict", {}, None)
            return {"ok": True}
        with self.assertRaises(RuntimeError):
            self.run_batch([job("a")], request)
        self.assertEqual([a for a in sent if a != "stage"], ["complete", "fail"])

    def test_a_cut_short_download_is_refused(self):
        class Short(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Length", "1000")
                self.end_headers()
                self.wfile.write(b"x" * 400)

            def log_message(self, *a):
                pass
        server = http.server.HTTPServer(("127.0.0.1", 0), Short)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        with patch.dict(os.environ, {"no_proxy": "127.0.0.1", "NO_PROXY": "127.0.0.1"}), self.assertRaises(Exception):
            worker.download(f"http://127.0.0.1:{server.server_port}/clip", self.root / "short")

    def _render(self, name, **env):
        out = self.root / name
        with patch.dict(os.environ, {"DIRECTOR_AUTO_CAPTIONS": "0", "DIRECTOR_SUBJECT_FRAMING": "0",
                                     "DIRECTOR_FINAL_PRESET": "ultrafast", **env}), \
                tempfile.TemporaryDirectory() as td:
            worker.render(str(self.quiet_early), str(out), {"version_index": 0, "plan_snapshot": {"transitions": "Soft cross-fades"}}, td)
        worker.verify_render(str(out), expect_audio=True)
        return out

    def test_sound_that_ends_early_does_not_cut_the_video(self):
        # One second of sound under four of picture, with and without crossfades between scenes.
        import director_scenes
        plain = self._render("plain.mp4", DIRECTOR_SCENE_TRANSITIONS="0")
        with patch.object(director_scenes, "detect_scene_boundaries", return_value=[1.5, 2.8]):
            faded = self._render("faded.mp4", DIRECTOR_SCENE_TRANSITIONS="1")
        for out in (plain, faded):
            self.assertGreater(worker.probe_duration(str(out)), 3)
            worker.verify_length(str(self.quiet_early), str(out))

    def test_only_frames_marked_as_unplayed_may_be_missing(self):
        real = worker.subprocess.check_output
        for claimed, unplayed, passes in ((41, 1, True), (41, 0, False), (43, 1, False)):
            def fake(cmd, *args, **kwargs):
                if "packet=flags" in cmd:
                    return "K__\n" + "_D_\n" * unplayed
                out = real(cmd, *args, **kwargs)
                return out.replace('"nb_frames": "40"', f'"nb_frames": "{claimed}"') if "json" in cmd else out
            with patch.object(worker.subprocess, "check_output", fake):
                if passes:
                    self.assertEqual(worker.verify_render(str(self.good), expect_audio=True), 40)
                else:
                    with self.assertRaisesRegex(ValueError, "every declared video frame"):
                        worker.verify_render(str(self.good), expect_audio=True)

    def test_a_cut_off_file_cannot_pass_as_a_finished_video(self):
        cut = self.root / "cut.mp4"
        make(cut, 1, 1)
        with self.assertRaisesRegex(ValueError, "Output QC failed: the render is"):
            worker.verify_length(str(self.quiet_early), str(cut))
        worker.verify_length(str(self.good), str(self.good))

    def test_a_failed_encode_is_tried_once_more_with_a_rebuilt_soundtrack(self):
        import director_scenes
        real, calls = worker.run_encode, []

        def first_fails(cmd, *args, **kwargs):
            calls.append(cmd)
            if len(calls) == 1:
                raise worker.subprocess.CalledProcessError(234, cmd, stderr="aac: Invalid argument")
            return real(cmd, *args, **kwargs)
        for cuts in ([], [1.5, 2.8]):
            calls.clear()
            with patch.object(worker, "run_encode", first_fails), \
                    patch.object(director_scenes, "detect_scene_boundaries", return_value=cuts):
                out = self._render(f"again{len(cuts)}.mp4", DIRECTOR_SCENE_TRANSITIONS="1")
            self.assertEqual(len(calls), 2)
            self.assertTrue(any(str(a).endswith("clean-sound.wav") for a in calls[1]))
            self.assertGreater(worker.probe_duration(str(out)), 3)
        with patch.object(worker, "run_encode", side_effect=worker.subprocess.CalledProcessError(234, ["ffmpeg"], stderr="x")) as always, \
                self.assertRaises(worker.subprocess.CalledProcessError):
            self._render("never.mp4", DIRECTOR_SCENE_TRANSITIONS="0")
        self.assertEqual(always.call_count, 2)

    def test_a_stopped_worker_hands_back_its_jobs_and_temp_files(self):
        sent, seen = [], []

        def request(payload, *a, **k):
            sent.append((payload["action"], payload["jobId"]))
            return {"ok": True}

        def render(source, *a):
            seen.append(Path(source).parent)
            os.kill(os.getpid(), signal.SIGTERM)
            time.sleep(5)
        before = signal.signal(signal.SIGTERM, director_cloud._stop)
        self.addCleanup(signal.signal, signal.SIGTERM, before)
        with self.assertRaises(SystemExit):
            self.run_batch([job("a"), job("b")], request, render=render)
        self.assertEqual([x for x in sent if x[0] != "stage"], [("fail", "a"), ("fail", "b")])
        self.assertFalse(seen[0].exists())

    def test_a_stop_after_the_second_look_still_hands_back_every_job(self):
        # The second look gives each sibling its plan; that must not lose track of which render is running.
        sent = []

        def request(payload, *a, **k):
            sent.append((payload["action"], payload["jobId"]))
            return {"versions": [{}, {}, {}]} if payload["action"] == "audio-refine" else {"ok": True}

        def render(*_):
            raise SystemExit(143)
        heard = types.SimpleNamespace(transcribe_audio=lambda _: {"transcript": "hi", "cues": []})
        jobs = [{**job(n), "content_video_id": "v", "version_index": i} for i, n in enumerate("abc")]
        with self.assertRaises(SystemExit):
            self.run_batch(jobs, request, render=render, heard=heard)
        self.assertEqual([j for a, j in sent if a == "fail"], ["a", "b", "c"])

    def test_a_stop_while_reporting_a_failure_hands_back_the_rest(self):
        sent = []

        def request(payload, *a, **k):
            if payload["action"] == "fail":
                sent.append(payload["jobId"])
                if len(sent) == 1:
                    raise SystemExit(143)
            return {"ok": True}

        def render(*_):
            raise RuntimeError("bad clip")
        with self.assertRaises(SystemExit):
            self.run_batch([job("a"), job("b")], request, render=render)
        self.assertEqual(sent, ["a", "a", "b"])

    def test_a_stop_does_not_wait_for_transcription(self):
        from director_transcription import run_isolated
        before = signal.signal(signal.SIGTERM, director_cloud._stop)
        self.addCleanup(signal.signal, signal.SIGTERM, before)
        threading.Timer(2, os.kill, (os.getpid(), signal.SIGTERM)).start()
        started = time.monotonic()
        with self.assertRaises(SystemExit):
            run_isolated(time.sleep, 25)
        self.assertLess(time.monotonic() - started, 12)

    def test_a_stop_lets_a_paid_effect_finish(self):
        done = []

        def paid(*_):
            os.kill(os.getpid(), signal.SIGTERM)
            time.sleep(0.1)
            done.append(1)
        before = signal.getsignal(signal.SIGTERM)
        self.addCleanup(signal.signal, signal.SIGTERM, before)
        with patch.object(director_cloud, "run_fx_batch", paid), self.assertRaises(SystemExit):
            director_cloud.loop(None, lambda _: {"queue": {"fxConfirmed": 1}}, None)
        self.assertEqual(done, [1])

    def test_an_idle_worker_asks_for_lost_jobs(self):
        def looped(queue, turns):
            batches, left = [], [turns]

            def sleep(_):
                left[0] -= 1
                if not left[0]:
                    raise KeyboardInterrupt
            before = signal.getsignal(signal.SIGTERM)
            with patch.object(director_cloud.time, "sleep", sleep):
                try:
                    director_cloud.loop(lambda: batches.append(1), lambda _: {"queue": queue}, None)
                except KeyboardInterrupt:
                    pass
            signal.signal(signal.SIGTERM, before)
            return len(batches)
        self.assertEqual(looped({"queued": 0, "rendering": 1}, 5), 1)  # once, not on every check
        self.assertEqual(looped({"queued": 0, "rendering": 0}, 5), 0)
        self.assertEqual(looped({"queued": 2, "rendering": 0}, 5), 5)


if __name__ == "__main__":
    unittest.main()
