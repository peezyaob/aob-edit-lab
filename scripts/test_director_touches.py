#!/usr/bin/env python3
"""The Director's own sounds and effects on a finished cut. Offline, synthetic footage; needs node and `npm ci` in worker/fx."""
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
os.environ.setdefault("DIRECTOR_RENDER_URL", "https://example.invalid/functions/v1/aob-director-render")
os.environ.setdefault("DIRECTOR_RENDER_TOKEN", "test")
import director_room as room  # noqa: E402
import director_touches as dt  # noqa: E402
import render_director_jobs as rj  # noqa: E402

# The worker's lists are the Director's lists.
listed = re.findall(r'^  \["([a-z0-9-]+)", "[^"]*", "(\w+)", [\d.]+,', (HERE.parent / "supabase/functions/_shared/touches.ts").read_text(), re.M)
FX = {i: g for i, g in listed[:100]}
assert len(FX) == 100 and {i for i, g in FX.items() if g == "words"} == dt.WORDS and dt.OVER | {"blur-box"} == {i for i, g in FX.items() if g in ("words", "graphic")} and dt.SPOTS <= set(FX)
docker = (HERE.parent / "worker/Dockerfile").read_text()
assert "director_touches.py" in docker and all(f"app/src/lib/{f}.ts" in docker for f in ("reelfx", "reelfxIds", "soundfx", "renderDraft", "editModel"))


def ff(*args):
    return subprocess.run(["ffmpeg", "-y", "-nostdin", "-v", "error", *args], check=True, capture_output=True).stdout


def pixel(path, at, x=440, y=300, size=200):
    return tuple(ff("-ss", str(at), "-i", path, "-frames:v", "1", "-vf", f"crop={size}:{size}:{x}:{y},scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")[:3])


def loud(path, a, b):
    err = subprocess.run(["ffmpeg", "-nostdin", "-ss", str(a), "-t", str(b - a), "-i", path, "-vn", "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    return float(re.search(r"mean_volume: (-?[\d.]+|-inf)", err).group(1))


base = {"room": "p1", "archetype": "cinematic", "renderFamily": "cinematic", "color": "original", "sound": "voice clarity", "palette": {"main": "#191919", "text": "#FFFFFF", "accent": "#E3C37E"},
        "recipe": {"look": "natural", "frame": "full", "captions": "none", "captionSize": "medium", "captionColor": "white", "pace": "calm", "camera": "drift", "transition": "cut"},
        "hookWord": "", "hookFx": "", "captionStyle": "none", "rows": [], "edits": [], "animations": [], "visuals": [], "moments": []}
e = lambda key, id_, a, b, **x: {"key": key, "id": id_, "start": a, "end": b, "why": "", **x}
KEEP = os.getenv("KEEP")

with tempfile.TemporaryDirectory() as td:
    raw = os.path.join(td, "raw.mp4")
    # Blue for 4 seconds, then red. The voice stops at 6.
    ff("-f", "lavfi", "-i", "color=0x2040B0:s=1080x1920:r=30:d=4", "-f", "lavfi", "-i", "color=0xB03020:s=1080x1920:r=30:d=5", "-f", "lavfi", "-i", "sine=300:d=9",
       "-filter_complex", "[0][1]concat=n=2:v=1:a=0[v];[2]volume='if(lt(t,6),1,0)':eval=frame[a]", "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", raw)

    def make(name, touches, source=raw):
        out = os.path.join(KEEP or td, "done-" + name + ".mp4")
        with tempfile.TemporaryDirectory() as inner:
            job = {"id": "j", "version_index": 0, "plan_snapshot": {**base, **({"touches": touches} if touches is not None else {})}, "source": {"title": "T"}}
            rj.render(source, out, job, inner)
        return out, job["_missed"]

    plain, missed = make("plain", None)
    assert missed == []
    both, missed = make("both", {"effects": [e("e0", "color-drains", 0.5, 2.5), e("e1", "shutter", 3.7, 4.3), e("e2", "word-slam", 5, 7, text="LOCK IN"), e("e3", "negative", 7.5, 7.9, off=True), e("e4", "not-real", 8, 8.5)],
                                  "sounds": [e("s0", "knock", 7, 7.28, gain=0.7), e("s1", "ding", 8, 9, gain=0.7, off=True)]})
    assert missed == ["e4"], missed
    assert abs(rj.probe_duration(both) - rj.probe_duration(plain)) < 0.05
    b0, b1 = pixel(plain, 2.2), pixel(both, 2.2)
    assert max(b1) - min(b1) < (max(b0) - min(b0)) * 0.4, ("the color drained", b0, b1)
    assert max(pixel(both, 4.0, y=100)) < 20 and max(pixel(plain, 4.05, y=100)) > 100, ("the shutter is shut on the cut", pixel(both, 4.0, y=100))
    grab = lambda path, at: ff("-ss", str(at), "-i", path, "-frames:v", "1", "-vf", "scale=108:192", "-f", "rawvideo", "-pix_fmt", "gray", "-")
    apart = lambda t: sum(abs(p - q) > 40 for p, q in zip(grab(plain, t), grab(both, t)))
    assert apart(6.2) > 300, ("the words are up", apart(6.2))
    assert apart(3.0) < 20 and apart(7.7) < 20, ("nothing where nothing was placed, or where he took it off", apart(3.0), apart(7.7))
    assert loud(both, 7.0, 7.3) > -40 and loud(plain, 7.0, 7.3) < -60, (loud(both, 7.0, 7.3), loud(plain, 7.0, 7.3))
    assert loud(both, 8.0, 8.9) < -60 and abs(loud(both, 2, 5) - loud(plain, 2, 5)) < 0.6, "taken off, and the voice stays as loud"

    # A silent clip gets sounds too, and a background longer than its file goes round.
    quiet = os.path.join(td, "quiet.mp4")
    ff("-i", raw, "-an", "-c:v", "copy", quiet)
    out, missed = make("quiet", {"effects": [], "sounds": [e("s0", "rain", 0, 9, gain=0.35)]}, quiet)
    assert missed == [] and loud(out, 8.1, 8.5) > -60, (missed, loud(out, 8.1, 8.5))

    # Wide footage: an arrow would point at the wrong place. No node: the video still renders and says what is missing.
    wide = os.path.join(td, "wide.mp4")
    ff("-f", "lavfi", "-i", "color=0x2040B0:s=1280x720:r=30:d=3", "-f", "lavfi", "-i", "sine=300:d=3", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", wide)
    assert make("wide", {"effects": [e("e0", "draw-arrow", 0.5, 2.5, x=0.5, y=0.5)], "sounds": []}, wide)[1] == ["e0"]
    os.environ["DIRECTOR_NODE"] = "/nowhere/node"
    out, missed = make("bare", {"effects": [e("e0", "tilt", 1, 3)], "sounds": [e("s0", "knock", 1, 1.3, gain=0.7)]})
    del os.environ["DIRECTOR_NODE"]
    assert missed == ["e0", "s0"] and abs(rj.probe_duration(out) - 9) < 0.1, missed

    told = []
    room.tell_missed({"id": "j", "_missed": ["e4"]}, told.append)
    assert told == [{"action": "missed", "jobId": "j", "keys": ["e4"]}]
    room.tell_missed({"id": "j", "_missed": ["e4"]}, lambda body: 1 / 0)

    # Every one of the 100 can be drawn, and words stay off his face and the captions.
    for i, g in FX.items():
        job = {"effect": i, "W": 270, "H": 480, "fps": 10, "n": 2, "secs": 1, "clear": True, "text": "ONE 20" if g == "words" or i in dt.OVER else "", "x": 0.5, "y": 0.5}
        assert len(subprocess.run(dt.node("frames", json.dumps(job)), check=True, capture_output=True).stdout) == 270 * 480 * 4 * 2, i
    y, (top, low) = dt._place({"id": "word-slam", "text": "LOCK IN"}, 2, (300, 560, 780, 1000), (1500, 1640))
    assert (low <= 560 or top >= 1000) and low <= 1500, (y, top, low)
print("director_touches: all checks passed")
