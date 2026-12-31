#!/usr/bin/env python3
"""Offline upload -> color -> cut -> decoded export via the actual worker HTTP transfers.

Storage and Director responses are local fixtures, not Supabase or paid AI.
No real DJI calibration is inferred from the synthetic technical table.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

os.environ["DIRECTOR_ANALYSIS"] = "0"
os.environ["DIRECTOR_SUBJECT_FRAMING"] = "0"
os.environ["DIRECTOR_FINAL_PRESET"] = "veryfast"

import director_color as dc

grid = np.linspace(0, 1, dc.SIZE)
b, g, r = np.meshgrid(grid, grid, grid, indexing="ij")
rgb = np.stack([r.ravel(), g.ravel(), b.ravel()], 1)


def pack(values):
    return base64.b64encode(np.round(np.clip(values, 0, 1) * 65535).astype("<u2").tobytes()).decode()


CAMERA, LOOK = pack((rgb - .14) / .62), pack(rgb[:, [2, 1, 0]])
snapshot = {"version": 2, "camera": "test-camera", "look": "test-look", "log": False,
            "cameraProfile": "dlogm", "profiles": ["dlogm", "rec709", "auto"],
            "balance": [True, True, False], "inspector": 1}
orders = [[0, 1, 2], [2, 0, 1], [1, 2, 0]]
words = [{"start": i * 2 + .4, "end": i * 2 + .8, "text": text}
         for i, text in enumerate(["First.", "Second.", "Third."])]


def fixture(path, index, combined=False):
    # Portrait gradients, enough neutral tones for WB/exposure; distinct
    # colors and brightness make reordered clips independently recognizable.
    width, height = 180, 320
    row = np.linspace(.18, .77, width)[:, None] * [1.07, 1., .94] if index == 0 else (
        np.linspace(.21, .81, width)[:, None] * [1., 1., 1.] if index == 1 else
        np.linspace(.25, .72, width)[:, None] * [.85, .95, 1.15])
    if index == 0 or combined:
        row = row * .62 + .14
    frame = np.repeat(np.clip(row * 255, 0, 255).round().astype(np.uint8)[None], height, 0)
    hdr = index == 2 and not combined
    matrix, gamut, trc = ("bt2020nc", "bt2020", "arib-std-b67") if hdr else ("bt709", "bt709", "bt709")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{width}x{height}", "-r", "15", "-i", "-", "-f", "lavfi",
        "-i", f"sine=frequency={300 + index * 100}:sample_rate=48000:duration=2",
        "-vf", f"scale=out_color_matrix={'bt2020' if hdr else 'bt709'}:out_range=tv,format={'yuv420p10le' if hdr else 'yuv420p'},setparams=range=limited:color_primaries={gamut}:color_trc={trc}:colorspace={matrix}",
        "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-crf", "8",
        "-colorspace", matrix, "-color_primaries", gamut, "-color_trc", trc, "-color_range", "tv",
        "-c:a", "aac", "-t", "2", "-movflags", "+faststart", str(path)], input=frame.tobytes() * 30, check=True)


def samples(path, at):
    # Sample mid-frame, away from captions/edges and the steady crop's borders.
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-ss", str(at), "-i", str(path),
        "-frames:v", "1", "-vf", "scale=180:320:in_color_matrix=bt709,format=rgb24",
        "-f", "rawvideo", "-"])
    frame = np.frombuffer(raw, np.uint8).reshape(320, 180, 3).astype(float)
    return np.array([frame[130:190, x-5:x+5].mean((0, 1)) for x in (45, 90, 135)])


def main(folder, combined=False):
    # Separate log-only full export: one combined technical + creative LUT,
    # no second camera conversion or separate shot balance.
    plan_color = {**snapshot, **({"log": True, "profiles": ["dlogm"] * 3} if combined else {})}
    creative = pack(((rgb - .14) / .62)[:, [2, 1, 0]]) if combined else LOOK
    root = Path(folder)
    storage = root / "storage"
    storage.mkdir()
    actions, reports, uploads = [], [], []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def send(self, data, kind="application/json", status=200):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_PUT(self):
            name = self.path.removeprefix("/media/")
            assert self.path == "/media/" + name and "/" not in name
            (storage / name).write_bytes(self.rfile.read(int(self.headers["Content-Length"])))
            uploads.append(name)
            self.send(b"{}")

        def do_GET(self):
            name = self.path.removeprefix("/media/")
            assert self.path == "/media/" + name and "/" not in name
            data = (storage / name).read_bytes()
            seek = self.headers.get("Range", "")
            if seek.startswith("bytes="):
                first, last = seek[6:].split("-", 1)
                first, last = int(first), min(len(data)-1, int(last) if last else len(data)-1)
                if first > last:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{len(data)}")
                    self.end_headers()
                    return
                self.send_response(206)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(last-first+1))
                self.send_header("Content-Range", f"bytes {first}-{last}/{len(data)}")
                self.end_headers()
                try:
                    self.wfile.write(data[first:last+1])
                except OSError:
                    pass
            else:
                self.send(data, "video/mp4")

        def do_POST(self):
            assert self.headers["Authorization"] == "Bearer test"
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            action, jid = body["action"], body["jobId"]
            actions.append((jid, action, body.get("stage")))
            reply = {"ok": True}
            if action == "color":
                assert self.path.endswith("/room-cut")
                reply.update(camera=None if jid == "missing" else CAMERA,
                             look=None if jid == "missing" else creative, log=combined)
            elif action == "color-report":
                reports.append(body["report"])
            elif action == "cut":
                assert self.path.endswith("/room-cut") and jid != "missing"
                assert len(body["stills"]) >= 3 and len(body["clips"]) == 3 and body["words"] == words
                assert abs(body["duration"] - 6) < .2
                order = orders[int(jid)]
                reply["plan"] = {"room": "p1", "clipColor": plan_color, "archetype": "cinematic",
                    "renderFamily": "cinematic", "color": "original", "sound": "voice clarity",
                    "recipe": {"look": "natural", "frame": "full", "captions": "lower-clean",
                        "captionSize": "medium", "captionColor": "white", "pace": "calm",
                        "camera": "steady", "transition": "cut"},
                    "rows": [{"start": i * 2 + .2, "end": i * 2 + 1.4, "picture": -1, "move": "cut"} for i in order],
                    "hookWord": "", "hookFx": "", "fixes": [], "moments": [], "edits": [],
                    "animations": [], "visuals": []}
            elif action == "complete":
                assert (storage / body["outputPath"]).is_file()
            elif action == "fail":
                assert jid == "missing" and "D-Log M conversion LUT" in body["error"], body
            self.send(json.dumps(reply).encode())

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    base = f"http://127.0.0.1:{server.server_port}"
    os.environ["DIRECTOR_RENDER_URL"] = base + "/functions/v1/aob-director-render"
    os.environ["DIRECTOR_RENDER_TOKEN"] = "test"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        import director_transcription as dt
        import director_recipe as recipe
        import render_director_jobs as rj
        dt.transcribe_audio = lambda *_a, **_k: {"transcript": "First. Second. Third.", "words": words}
        # With our own LUT the renderer must not ask the recipe to add another grade.
        def unexpected_grade(*_a, **_k):
            raise AssertionError("An already graded room source was graded again")
        recipe.look_filters = unexpected_grade

        originals = []
        for index in range(3):
            path = root / f"source-{index}.mp4"
            fixture(path, index, combined)
            originals.append(hashlib.sha256(path.read_bytes()).hexdigest())
            rj.upload(base + f"/media/raw-{index}.mp4", path)

        def job(jid):
            missing = jid == "missing"
            snap = {**plan_color, "camera": "", "look": ""} if missing else plan_color
            return {"id": jid, "content_video_id": "missing-video" if missing else "video-1",
                "version_index": 0 if missing else int(jid), "workerToken": "test",
                "source": {"title": "Synthetic test", "join": {"parts": [base + f"/media/raw-{i}.mp4" for i in range(3)],
                    "uploadUrl": base + "/media/" + ("missing-join.mp4" if missing else "graded.mp4"),
                    "grade": {"by": "room-color", "parts": [{}] * 3}}},
                "plan_snapshot": {"room": "p1", "clipColor": snap},
                "output": {"uploadUrl": base + f"/media/export-{jid}.mp4", "path": f"export-{jid}.mp4"}}

        # Force one fixture onto the same streaming path as a >500 MB clip. The other
        # two must be fetched one at a time, even when source-color analysis is on.
        import director_join as dj
        real_huge, real_download = dj.huge, rj.download
        raw_downloads = []
        dj.huge = lambda url: url.endswith("/raw-2.mp4") or real_huge(url)
        def tracked_download(url, target, *args, **kwargs):
            if "/raw-" in url:
                assert not list(Path(target).parent.glob("part-*")), "raw clips accumulated on disk"
                raw_downloads.append(url.rsplit("/", 1)[-1])
            return real_download(url, target, *args, **kwargs)
        rj.download = tracked_download
        jobs = [job(str(i)) for i in range(3)]
        settled = set()
        rj._render_each(jobs, settled, set(), {}, {}, folder)
        assert settled == {"0", "1", "2"}
        assert raw_downloads == ["raw-0.mp4", "raw-1.mp4"], raw_downloads
        dj.huge, rj.download = real_huge, real_download
        assert uploads.count("graded.mp4") == 1, uploads
        assert len(reports) == 3 and all(report == reports[0] for report in reports)
        clips = reports[0]["clips"]
        assert [c["profile"] for c in clips] == (["dlogm"] * 3 if combined else ["dlogm", "rec709", "hlg"])
        assert [c["conversion"] for c in clips] == (["combined"] * 3 if combined else ["camera", "none", "hdr"])
        assert clips[0]["balance"] == ("combined" if combined else "applied") and clips[2]["balance"] == "off"
        assert all(c["look"] == ("combined" if combined else "creative") and c["before"] and c["after"] for c in clips)
        for i in range(3):
            output = storage / f"export-{i}.mp4"
            assert rj.verify_render(output, expect_audio=True, expect_sdr=True) >= 45
            assert abs(rj.probe_duration(output) - 3.6) < .13
            stages = [stage for jid, action, stage in actions if jid == str(i) and action == "stage"]
            assert stages == ["analyzing", "transcribing", "directing", "cutting", "rendering", "uploading"]
            assert (str(i), "complete", None) in actions
            assert [cue["text"] for cue in jobs[i]["plan_snapshot"]["captionCues"]] == [words[j]["text"] for j in orders[i]]
            for position, index in enumerate(orders[i]):
                before = samples(storage / "graded.mp4", index * 2 + .7)
                after = samples(output, position * 1.2 + .5)
                assert np.abs(before-after).max() <= 12, (i, position, before, after)
        assert len({hashlib.sha256((storage / f"export-{i}.mp4").read_bytes()).hexdigest() for i in range(3)}) == 3
        try:
            rj._render_each([job("missing")], set(), set(), {}, {}, folder)
        except RuntimeError:
            pass
        else:
            raise AssertionError("Missing conversion did not fail")
        assert ("missing", "fail", None) in actions
        assert not any(jid == "missing" and action == "cut" for jid, action, _ in actions)
        assert not (storage / "export-missing.mp4").exists() and not (storage / "missing-join.mp4").exists()
        assert [hashlib.sha256((storage / f"raw-{i}.mp4").read_bytes()).hexdigest() for i in range(3)] == originals
    finally:
        server.shutdown()
        thread.join(timeout=5)
        server.server_close()


if __name__ == "__main__":
    # A separate process is needed for each fixture because the worker caches its
    # API endpoint at import time. Keep them selectable for quick local tests.
    import sys
    combined = "--combined" in sys.argv
    with tempfile.TemporaryDirectory() as folder:
        main(folder, combined)
    print(f"director_color_e2e ({'combined log' if combined else 'mixed profiles'}): three distinct Rec.709 exports, uploaded sources unchanged, missing LUT rejected")
