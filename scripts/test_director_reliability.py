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
import director_color  # noqa: F401  numpy can't be loaded twice, and run_batch forgets what was first loaded inside it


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

    def test_the_video_ends_with_the_picture_without_holding_pictures_back(self):
        # "-shortest" kept ten seconds of full-size pictures in memory and the cloud worker was killed (2026-12-25).
        import director_scenes
        long_sound, commands, encode = self.root / "long-sound.mp4", [], worker.run_encode
        make(long_sound, 3, 5)
        for cuts, less in (([], 0), ([1.5], 0.2)):
            with patch.object(director_scenes, "detect_scene_boundaries", return_value=cuts), \
                    patch.object(self, "quiet_early", long_sound), \
                    patch.object(worker, "run_encode", lambda cmd, *a, **k: (commands.append(cmd), encode(cmd, *a, **k))):
                out = self._render(f"ends{len(cuts)}.mp4", DIRECTOR_SCENE_TRANSITIONS="1")
            self.assertNotIn("-shortest", commands[-1])
            self.assertAlmostEqual(worker.probe_duration(str(out)), 3 - less, delta=0.35)

    def test_gold_sweep_is_seen_and_crosses_the_picture(self):
        import director_recipe
        rec = {"look": "warm", "transition": "fade"}
        plan = {"animations": [{"at": 1, "until": 3, "type": "gold-sweep"}, {"at": 3.2, "until": 3.8, "type": "gold-sweep"}]}
        chain = ",".join(director_recipe.timed_filters(plan, rec, False, None))

        def gold(at):
            row = worker.subprocess.check_output([
                "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=black:s=1080x1920:r=10:d=4", "-vf",
                f"{chain},trim=start={at},crop=1080:4:0:1346,scale=9:1:flags=area,format=gray", "-frames:v", "1", "-f", "rawvideo", "-"])
            return [i for i, v in enumerate(row) if v > 100]
        early, middle, late = gold(1.4), gold(2.0), gold(2.6)
        self.assertTrue(early and early[0] == 0 and early[-1] < 6, early)
        self.assertEqual(len(middle), 9)
        self.assertTrue(late and late[-1] == 8 and late[0] > 2, late)
        self.assertEqual(gold(0.5), [])
        self.assertTrue(gold(3.5))

    def test_failure_reason_leads_with_the_first_complaint(self):
        # A picture filter that breaks: ffmpeg's last lines only say that nothing was written.
        cmd = ["ffmpeg", "-y", "-i", str(self.good), "-vf", "crop=5000:5000",
               "-c:a", "aac", str(self.root / "bad.mp4")]
        with self.assertRaises(worker.subprocess.CalledProcessError) as caught:
            worker.run_encode(cmd, 60, 4)
        told = worker.failure_reason(caught.exception)
        print("REASON:", told)
        self.assertRegex(told.split(" | ")[0], r"(?i)crop|size")
        self.assertNotIn("Terminating thread", told.split(" | ")[0])
        self.assertLessEqual(len(told), 450)
        noise = worker.subprocess.CalledProcessError(234, ["ffmpeg"], stderr="[x] Bad thing: Invalid argument\n" + "[aost] Terminating thread\n" * 9)
        self.assertIn("Bad thing", worker.failure_reason(noise))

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
            self.assertTrue(any(str(a).endswith("final-clean-sound.flac") for a in calls[1]))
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

    def test_a_working_worker_reports_in_and_never_fails_a_render(self):
        """A killed worker left versions at "rendering" for hours (2026-12-24)."""
        heard, settled = [], {"done"}

        def request(payload, token, timeout=None):
            heard.append((payload["jobId"], payload["stage"], payload["beat"]))
            raise urllib.error.URLError("no answer")
        with patch.object(worker, "request", request), \
                worker.heartbeat([{**job("a"), "_stage": "rendering"}, job("done")], settled, every=0.02):
            time.sleep(0.2)
        count = len(heard)
        self.assertGreater(count, 2)
        self.assertEqual(set(heard), {("a", "rendering", True)})
        time.sleep(0.1)
        self.assertLessEqual(len(heard), count + 1)  # it stops with the batch

    def test_an_idle_worker_asks_for_lost_jobs(self):
        def looped(queue, turns, done=0):
            batches, left = [], [turns]

            def batch():
                batches.append(1)
                return len(batches) <= done  # so many videos were waiting

            def sleep(_):
                left[0] -= 1
                if not left[0]:
                    raise KeyboardInterrupt
            before = signal.getsignal(signal.SIGTERM)
            with patch.object(director_cloud.time, "sleep", sleep):
                try:
                    director_cloud.loop(batch, lambda _: {"queue": queue}, None)
                except KeyboardInterrupt:
                    pass
            signal.signal(signal.SIGTERM, before)
            return len(batches)
        self.assertEqual(looped({"queued": 0, "rendering": 1}, 5), 1)  # once, not on every check
        self.assertEqual(looped({"queued": 0, "rendering": 0}, 5), 0)
        self.assertEqual(looped({"queued": 2, "rendering": 0}, 5), 5)
        self.assertEqual(looped({"queued": 2, "rendering": 0}, 1, done=3), 4)  # three in a row with no wait between them

    def test_a_step_is_stopped_before_the_machine_runs_out_of_memory(self):
        left = iter([1000, 900])
        with self.assertRaises(worker.OutOfRoom) as caught:
            with worker.memory_guard(lambda: next(left, 100), every=0.05):
                subprocess.run(["sleep", "20"], check=True)
        self.assertIn("Out of memory", worker.failure_reason(caught.exception))
        for reads in (lambda: 1000, lambda: 100):  # plenty left, or a machine that says it is full before any work
            with worker.memory_guard(reads, every=0.05):
                subprocess.run(["sleep", "0.4"], check=True)
        with self.assertRaises(ValueError):  # any other failure keeps its own reason
            with worker.memory_guard(lambda: 1000, every=0.05):
                raise ValueError("x")

    def test_out_of_memory_is_final(self):
        told = []
        with patch.object(worker, "get_source", side_effect=worker.OutOfRoom("Out of memory: x")), patch.object(worker, "report_stage"), \
                patch.object(worker, "report_result", lambda body, token: told.append(body)), self.assertRaises(RuntimeError):
            worker._render_each([{"id": "j", "workerToken": "t", "plan_snapshot": {}}], set(), set(), {}, {}, "/tmp")
        self.assertEqual([(t["action"], t.get("final")) for t in told], [("fail", True)])


if __name__ == "__main__":
    unittest.main()
