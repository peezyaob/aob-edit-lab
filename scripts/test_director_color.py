#!/usr/bin/env python3
"""His own color on raw clips: the right table on the right clip, once, and true colors. Offline, synthetic footage, through the worker's real get_source."""
import base64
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
import director_color as dc  # noqa: E402
import render_director_jobs as rj  # noqa: E402

grid = np.linspace(0, 1, dc.SIZE)
b, g, r = np.meshgrid(grid, grid, grid, indexing="ij")
rgb = np.stack([r.ravel(), g.ravel(), b.ravel()], 1)
pack = lambda t: base64.b64encode(np.round(np.clip(t, 0, 1) * 65535).astype("<u2").tobytes()).decode()
LOW, TOP = 0.14, 0.76  # a made-up flat picture: black at 0.14, white at 0.76
same, unlog = pack(rgb), pack((rgb - LOW) / (TOP - LOW))
swap, loglook = pack(rgb[:, [2, 1, 0]]), pack(np.clip((rgb - LOW) / (TOP - LOW), 0, 1)[:, [2, 1, 0]])
BARS = np.array([[0, 0, 0], [200, 40, 30], [30, 150, 60], [40, 60, 190], [128, 128, 128], [255, 255, 255]])


def clip(path, log=False, tag="bt709", ten=False, more=(), seconds=2):
    """Six flat colors side by side, filmed plain or flat."""
    colors = BARS / 255
    colors = colors * (TOP - LOW) + LOW if log else colors
    frame = np.repeat(np.repeat((colors * 255).round().astype(np.uint8)[None], 960, 0), 90, 1)
    vf = f"scale=out_color_matrix={tag or 'bt709'}:out_range=tv,format={'yuv420p10le' if ten else 'yuv420p'}"
    tags = ["-colorspace", tag, "-color_primaries", "bt709", "-color_trc", "bt709"] if tag else []
    enc = ["-c:v", "libx265", "-x265-params", "log-level=none"] if ten else ["-c:v", "libx264"]
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "540x960", "-r", "30", "-i", "-",
                    "-vf", vf, *enc, "-preset", "ultrafast", "-crf", "8", *tags, *more, "-f", "mp4", path], input=frame.tobytes() * (seconds * 30), check=True)
    return path


def bars(path, at=1.0):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(at), "-i", path, "-frames:v", "1", "-vf", "scale=540:960:in_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=rgb24", "-f", "rawvideo", "-"], check=True, capture_output=True).stdout
    f = np.frombuffer(raw, np.uint8).reshape(960, 540, 3).astype(int)
    return np.array([f[400:560, i * 90 + 30:i * 90 + 60].mean((0, 1)) for i in range(6)])


def near(path, want, by, why, at=1.0):
    got = bars(path, at)
    assert np.abs(got - want).max() <= by, (why, got.round().tolist(), np.asarray(want).tolist())


with tempfile.TemporaryDirectory() as td:
    p = lambda n: os.path.join(td, n)
    tables, asked, made = {}, [], []

    def request(body, token=None, endpoint=None, timeout=90):
        assert body == {"action": "color", "jobId": "j1"} and endpoint == rj.ROOM_CUT_API and token == "t"
        asked.append(body)
        return {"ok": True, **tables}
    rj.request, rj.download = request, lambda url, path, *_: shutil.copy(url, path)
    rj.upload = lambda url, path, *_: made.append(shutil.copy(path, url))

    def run(files, camera=None, look=None, log=False, color=True, joined=None, info=None, key=""):
        tables.clear()
        tables.update(camera=camera, look=look, log=log)
        out = p(f"out{len(os.listdir(td))}.mp4")
        source = {"url": files[0]} if len(files) == 1 else {"url": None, "graded": True, "join": {"parts": files, "uploadUrl": p("graded.mp4"), "grade": {"by": "room-color", "parts": [{}]}}}
        rj.get_source({"id": "j1", "content_video_id": "v1", "workerToken": "t", "source": info or source,
                       "plan_snapshot": {"room": "p1", "color": "original", **({"clipColor": {"camera": "c", "look": key, "log": log}} if color else {})}}, out, {} if joined is None else joined, td)
        return out
    plain, flat = clip(p("plain.mp4")), clip(p("flat.mp4"), log=True)

    for name, tag, ten in (("tagged", "bt709", False), ("no tag", None, False), ("ten bit", "bt709", True)):
        near(run([clip(p("a.mp4"), tag=tag, ten=ten)], look=same), BARS, 5, "a look that changes nothing changes nothing, " + name)
        near(run([clip(p("a.mp4"), log=True, tag=tag, ten=ten)], camera=unlog), BARS, 8, "D-Log M becomes normal, " + name)
    near(run([plain], camera=unlog), BARS, 5, "a normal clip is never converted")
    near(run([flat], camera=unlog, look=swap), BARS[:, ::-1], 8, "his look goes on after the conversion")
    near(run([flat], camera=unlog, look=loglook, log=True), BARS[:, ::-1], 8, "a look made for log replaces the conversion")
    near(run([plain], camera=unlog, look=loglook, log=True), BARS, 5, "and is left off a normal clip")
    phone = clip(p("phone.mov"), log=True, more=["-movflags", "use_metadata_tags", "-metadata", "com.apple.quicktime.make=Apple"])
    assert dc.about(phone)[2] and not dc.about(flat)[2]
    near(run([phone], camera=unlog), bars(phone), 5, "a phone clip isn't D-Log M")

    # Several clips, each judged alone, and the colored copy is what gets saved.
    joined = {}
    both = run([flat, plain], camera=unlog, joined=joined)
    near(both, BARS, 8, "first clip converted", 1.0)
    near(both, BARS, 5, "second left alone", 3.0)
    assert len(made) == 1 and not dc.flat(p("graded.mp4"), 4)
    n = len(asked)
    near(run([p("graded.mp4")], camera=unlog, look=swap, info={"url": p("graded.mp4"), "graded": True}, joined={}), BARS, 8, "a colored copy never gets color again")
    assert len(asked) == n
    # The same worker, another look: nothing of the old color is used again.
    near(run([flat, plain], camera=unlog, look=swap, key="s", joined=joined), BARS[:, ::-1], 8, "a new look", 3.0)
    one = {}
    near(run([flat], camera=unlog, joined=one), BARS, 8, "one clip")
    near(run([flat], camera=unlog, look=swap, key="s", joined=one), BARS[:, ::-1], 8, "one clip, another look")
    near(run([flat], color=False, joined=one), bars(flat), 5, "and no color at all")
    rj.request = lambda *_a, **_k: (_ for _ in ()).throw(RuntimeError("A color file is missing"))
    try:
        run([flat], camera=unlog)
        raise AssertionError("a missing color must stop the job")
    except RuntimeError as exc:
        assert "missing" in str(exc)
print("director_color: all checks passed")
