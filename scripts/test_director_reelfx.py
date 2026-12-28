#!/usr/bin/env python3
"""Every reel effect draws on a real clip, leaves the rest of the video alone, keeps its words off the face, and never stops a render."""
import contextlib
import io
import os
import pathlib
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import cv2  # noqa: E402
import numpy as np  # noqa: E402
import director_reelfx as rx  # noqa: E402
import director_visuals as dv  # noqa: E402

CUES = [{"start": i * 1.0, "end": i + 0.9, "text": t} for i, t in enumerate(["Fresh bread every morning", "Knead it twice", "Let it rest", "Bake it hot"])]
PLAN = {"captionCues": CUES, "hookWord": "BREAD"}
OWN = {"text": "Bread", "items": ["Knead it", "Rest it", "Bake it"]}
HEADS = {"low": (300, 520, 780, 1080), "high": (240, 20, 840, 620)}  # room above the head, and none


class Person:
    """Stands in for the cut-out model, which this test doesn't download: a head and shoulders."""

    def __init__(self, head):
        x0, y0, x1, y1 = head
        m = np.zeros((rx.H, rx.W), np.uint8)
        cv2.ellipse(m, ((x0 + x1) // 2, (y0 + y1) // 2), ((x1 - x0) // 2 - 20, (y1 - y0) // 2 - 10), 0, 0, 360, 255, -1)
        cv2.ellipse(m, ((x0 + x1) // 2, y1 + 620), (430, 640), 0, 0, 360, 255, -1)
        self.m = m.astype(np.float32) / 255

    def __call__(self, frame):
        return self.m


def quiet(fn, *a, **k):
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        out = fn(*a, **k)
    return out, said.getvalue()


def clip(path, seconds=4):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc2=size=540x960:rate=30:duration={seconds}", "-vf",
                    "eq=saturation=0.6,format=yuv420p,setparams=range=tv:colorspace=bt709", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "14", path], check=True)
    return path


VF = ["scale=1080:1920", "eq=contrast=1.02"]


def still(source, vf, at):
    got = subprocess.run(["ffmpeg", "-v", "error", "-i", source, "-vf", ",".join([*vf, f"trim=start={at}", "scale=270:480", "format=rgb24"]), "-frames:v", "1", "-f", "rawvideo", "-"], capture_output=True, check=True)
    return np.frombuffer(got.stdout, np.uint8).reshape(480, 270, 3).astype(np.int16)


def row(name, a=1.0, b=2.0, own=OWN):
    return name, a, b, dv.Words(own if dv.REEL[name][0] or name == "papercutout" else {}, PLAN, a, b), (1560, 1700)


def run(rows, td, source, head="low", **k):
    return rx.effects(rows, td, VF, source=source, duration=4, plan=PLAN, head=HEADS[head], **k)


def test_lists():
    assert set(rx.EFFECTS) == set(dv.REEL) and len(rx.EFFECTS) == 20 and not set(dv.REEL) & set(dv.SCENES)
    assert rx.ONE_FACE < set(rx.EFFECTS)


def test_every_effect(source):
    """Each one changes its own second and nothing before or after it, with room above the head and without."""
    plain = {t: still(source, VF, t) for t in (0.5, 1.5, 2.5)}

    def one(job):
        name, head = job
        with tempfile.TemporaryDirectory() as td:
            filters, shown = run([row(name)], td, source, head)
            assert len(shown) == 1 and shown[0][0] == name, (name, head, "was not drawn")
            (_, a, b, zone), x0y = shown[0], HEADS[head]
            assert abs(a - 1) < 0.04 and abs(b - 2) < 0.04, (name, a, b)
            if zone != (0, 0) and name not in ("storydeck", "polaroid", "slider", "vhsrewind"):  # those cover the picture, or keep to the top corners
                eyes = x0y[1] + 0.45 * (x0y[3] - x0y[1])
                behind = name in ("wordbehind", "neonsign") and head == "low"
                assert behind or zone[1] <= eyes or zone[0] >= x0y[3] - 40, (name, head, zone, "words over the face")
                assert zone[0] >= 150 and zone[1] <= 1570, (name, head, zone, "words under the app's buttons or the captions")
            for t in (0.5, 2.5):
                assert np.abs(still(source, VF + filters, t) - plain[t]).mean() < 0.6, (name, t, "changed the video outside its time")
            assert np.abs(still(source, VF + filters, 1.5) - plain[1.5]).mean() > 1.5, (name, head, "can't be seen")

    with ThreadPoolExecutor(max(2, (os.cpu_count() or 2) // 2)) as pool:
        list(pool.map(one, [(n, "low") for n in rx.EFFECTS] + [(n, "high") for n in ("neonsign", "wordbehind", "orbit", "papercutout", "glasstype", "highlighter", "alerts")]))


def test_colors_stay(source, td):
    """An effect that draws nothing gives the same colors back, so the look doesn't jump when one starts."""
    rx.EFFECTS["spotlight"], kept = ((lambda s: lambda f, m, t: f), False), rx.EFFECTS["spotlight"]
    try:
        filters, shown = run([row("spotlight")], td, source)
        off = still(source, VF + filters, 1.5) - still(source, VF, 1.5)
    finally:
        rx.EFFECTS["spotlight"] = kept
    assert shown and abs(off.mean(axis=(0, 1))).max() < 0.8 and np.abs(off).mean() < 2, (off.mean(axis=(0, 1)), np.abs(off).mean())


def test_never_stops_a_render(source, td):
    rx.EFFECTS["orbit"], kept = ((lambda s: 1 / 0), True), rx.EFFECTS["orbit"]
    try:
        (filters, shown), said = quiet(run, [row("orbit", 0.5, 1.2), row("colorpop", 1.4, 2.2)], td, source)
    finally:
        rx.EFFECTS["orbit"] = kept
    assert [x[0] for x in shown] == ["colorpop"] and len(filters) == 1 and "Reel effect skipped (orbit" in said, said
    empty = Person(HEADS["low"])
    empty.m = empty.m * 0
    cut, rx.cutter = rx.cutter, lambda: empty
    try:
        (_, shown), said = quiet(run, [row("stickerpop"), row("alerts", 2.2, 3.0)], td, source)
    finally:
        rx.cutter = cut
    assert [x[0] for x in shown] == ["alerts"] and "nobody was found" in said, said
    (_, shown), said = quiet(run, [row("vertigo"), row("phonemockup", 2.2, 3.0)], td, source, whole=True)
    assert [x[0] for x in shown] == ["phonemockup"] and "shown whole" in said, said
    tools, rx.cv2 = rx.cv2, None
    try:
        assert quiet(run, [row("alerts")], td, source)[0] == ([], [])
    finally:
        rx.cv2 = tools
    most, rx.MOST = rx.MOST, 1.5
    try:
        (_, shown), said = quiet(run, [row("alerts", 0.5, 1.5), row("slider", 1.6, 2.6)], td, source)
    finally:
        rx.MOST = most
    assert len(shown) == 1 and "already has" in said, said


def test_planned_like_graphics():
    plan = {**PLAN, "visuals": ["glitchcut", "storydeck", "neonsign", "step"], "moments": [{"at": 5, "until": 12, "visual": "storydeck"}, {"at": 14, "until": 17, "visual": "neonsign", "text": "Bread"}]}
    rows, _ = quiet(dv.schedule, plan, 40)
    long = {v: b - a for v, a, b, _m in rows}
    assert set(long) == {"glitchcut", "storydeck", "neonsign", "step"} and long["glitchcut"] <= 1.001 and long["storydeck"] <= 4.001, rows
    with tempfile.TemporaryDirectory() as td:
        out, _ = quiet(dv.graphics, plan, td, duration=40)
        assert {r[0] for r in out["reel"]} == {"glitchcut", "storydeck", "neonsign"} and [w[0] for w in out["windows"]] == ["step"], out
        out, _ = quiet(dv.graphics, {**plan, "visuals": ["storydeck"]}, td, duration=40)
        assert len(out["reel"]) == 1 and out["head"] and not out["filters"], out
        out, said = quiet(dv.graphics, {"visuals": ["neonsign", "colorpop"]}, td, duration=40)  # nothing was said: no words are made up
        assert [r[0] for r in out["reel"]] == ["colorpop"] and "no words" in said, out


if __name__ == "__main__":
    test_lists()
    test_planned_like_graphics()
    with tempfile.TemporaryDirectory() as folder:
        source = clip(os.path.join(folder, "clip.mp4"))
        real = rx.draw_clip  # the stand-in follows whichever head a test uses
        rx.draw_clip = lambda *a, **k: real(*a, **{**k, "cut": k.get("cut") or (rx.cutter() if rx.cutter is not cutter_ else Person(k["head"]))})
        cutter_ = rx.cutter
        test_every_effect(source)
        test_colors_stay(source, folder)
        test_never_stops_a_render(source, folder)
    print("Reel effects: all 20 draw, keep to their time and their place, and never stop a render.")
