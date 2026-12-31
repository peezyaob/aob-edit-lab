#!/usr/bin/env python3
"""End-to-end grading regression: uploaded fixture -> LUT -> Director cut -> verified MP4.
All remote requests are mocked; the FFmpeg work, cut, grade, and final delivery QC are real.
"""
import base64
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
os.environ.setdefault("DIRECTOR_RENDER_URL", "https://example.invalid/functions/v1/aob-director-render")
os.environ.setdefault("DIRECTOR_RENDER_TOKEN", "test")
os.environ["DIRECTOR_SUBJECT_FRAMING"] = "0"
import director_cloud as cloud
import director_transcription as dt
import render_director_jobs as rj

grid = np.linspace(0, 1, 33)
b, g, r = np.meshgrid(grid, grid, grid, indexing="ij")
rgb = np.stack([r.ravel(), g.ravel(), b.ravel()], 1)
def pack(table):
    return base64.b64encode(np.round(np.clip(table, 0, 1) * 65535).astype("<u2").tobytes()).decode()

LOW, TOP = 0.14, 0.76
bars = np.array([[0, 0, 0], [185, 68, 34], [32, 135, 70], [40, 58, 182], [126, 126, 126], [255, 255, 255]])
camera, look = pack((rgb - LOW) / (TOP - LOW)), pack(rgb[:, [2, 1, 0]])
selection = {"camera": "c", "look": "l", "log": False}

def fixture(path, flat):
    colors = bars / 255
    if flat:
        colors = LOW + colors * (TOP - LOW)
    frame = np.repeat(np.repeat(np.round(colors * 255).astype(np.uint8)[None], 640, 0), 60, 1)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "360x640", "-r", "24", "-i", "-", "-f", "lavfi", "-i", "sine=frequency=400:sample_rate=48000", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-t", "1.5", "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-crf", "8", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:a", "aac", path], input=frame.tobytes() * 36, check=True)

def pixels(path, at):
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-ss", str(at), "-i", path, "-frames:v", "1", "-vf", "scale=360:640:in_color_matrix=bt709,format=rgb24", "-f", "rawvideo", "-"])
    frame = np.frombuffer(raw, np.uint8).reshape(640, 360, 3)
    return np.array([frame[280:360, i*60+20:i*60+40].mean((0, 1)) for i in range(6)])

with tempfile.TemporaryDirectory() as td:
    flat, normal, joined, done = [os.path.join(td, n) for n in ("flat.mp4", "normal.mp4", "joined.mp4", "done.mp4")]
    fixture(flat, True)
    fixture(normal, False)
    originals = [pathlib.Path(p).read_bytes() for p in (flat, normal)]
    requests, completed = [], []
    plan = {"room": "p1", "clipColor": selection, "color": "original", "archetype": "cinematic", "renderFamily": "cinematic",
            "palette": {"main": "#191919", "text": "#FFFFFF", "accent": "#E3C37E"},
            # Simulate a stale Director recipe: the user's LUT always takes priority.
            "recipe": {"look": "mono", "frame": "full", "captions": "none", "captionSize": "medium", "captionColor": "white", "pace": "steady", "camera": "steady", "transition": "cut"},
            "rows": [{"start": 0.1, "end": 1.4, "picture": -1, "move": "cut"}, {"start": 1.6, "end": 2.9, "picture": -1, "move": "cut"}],
            "edits": [], "animations": [], "visuals": [], "moments": [], "fixes": []}

    def request(body, token=None, endpoint=None, timeout=90):
        requests.append(body["action"])
        if body["action"] == "color":
            assert endpoint == rj.ROOM_CUT_API and token == "t"
            return {"ok": True, "camera": camera, "look": look, "log": False}
        if body["action"] == "cut":
            assert endpoint == rj.ROOM_CUT_API and body["stills"]
            return {"ok": True, "plan": plan}
        return {"ok": True}

    rj.request = request
    rj.download = lambda url, path, *_: shutil.copy(url, path)
    rj.upload = lambda url, path, *_: shutil.copy(path, url)
    rj.report_result = lambda body, token: completed.append(body)
    cloud.footage_analysis = lambda *_: (None, None)
    dt.transcribe_audio = lambda *_a, **_k: {"words": [], "transcript": "", "cues": [], "signals": {}}
    job = {"id": "j1", "content_video_id": "v1", "version_index": 0, "workerToken": "t",
           "plan_snapshot": {"room": "p1", "clipColor": selection},
           "source": {"url": None, "graded": True, "title": "Test", "join": {"parts": [flat, normal], "uploadUrl": joined, "grade": {"by": "room-color", "parts": [selection]}}},
           "output": {"uploadUrl": done, "path": "final.mp4"}}
    rj._render_each([job], set(), set(), {}, {}, td)
    assert completed[-1]["action"] == "complete", completed
    assert requests.count("color") == 1 and requests.count("cut") == 1, requests
    assert rj.verify_render(done, expect_audio=True) > 0
    tags = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_space,color_transfer,color_primaries", "-of", "json", done]))["streams"][0]
    assert all(tags.get(key) == "bt709" for key in ("color_space", "color_transfer", "color_primaries")), tags
    assert abs(rj.probe_duration(done) - 2.6) < 0.15
    for at in (0.65, 1.95):
        got = pixels(done, at)
        assert np.abs(got - bars[:, ::-1]).max() <= 10, ("custom grade changed at final export", at, got.round().tolist())
    assert [pathlib.Path(p).read_bytes() for p in (flat, normal)] == originals, "original uploads changed"
print("director_color_export: all checks passed")
