#!/usr/bin/env python3
"""Music videos (owner, 2026-12-24): clips are matched in colour, each version has a real look, the cuts
land on the beat, and nothing from a talking Reel gets on screen."""
import os
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import director_grade as grade  # noqa: E402
import director_mv as mv  # noqa: E402

rng = np.random.default_rng(3)
SKIN = np.array([0.62, 0.455, 0.35])


def clip(tint, light, faces=True):
    """What look_at gives for the same person under another lamp."""
    scene = np.clip(rng.uniform(0.02, 0.9, (4000, 1)) * np.ones(3) * tint * light, 0, 1)
    skin = np.clip(np.tile(SKIN * tint * light, (9, 1)), 0, 1) if faces else np.zeros((0, 3))
    return {"colours": scene, "skin": skin, "faces": [(float(t), 0.5, 0.35, 0.2) for t in range(60)], "seconds": 60}


def check_balance():
    a, b = clip(np.array([1.0, 1.0, 0.55]), 0.62), clip(np.array([0.92, 1.0, 1.12]), 1.15)
    before = np.abs(a["skin"][0] - b["skin"][0]).max()
    done = [grade.apply(c["skin"][:1], mv.balance(c))[0] for c in (a, b)]
    assert np.abs(done[0] - done[1]).max() < before * 0.5, (before, done)
    assert all(abs(float(d @ mv.LUMA) - mv.FACE_LUMA) < 0.08 for d in done), done
    assert grade.valid(mv.balance(clip(np.ones(3), 0.8, faces=False))), "a clip without a face is still balanced"
    assert mv.balance({"colours": np.zeros((0, 3)), "skin": np.zeros((0, 3))}) is None


def check_looks():
    ramp = np.stack([np.linspace(0, 1, 60)] * 3, 1)
    seen = []
    for name in mv.LOOKS:
        out = mv.grade_colours(ramp, name)
        assert (np.diff(out @ mv.LUMA) > -0.003).all(), f"{name} must never turn light into dark"
        seen.append(mv.grade_colours(np.array([[0.2, 0.2, 0.22], [0.7, 0.68, 0.2], SKIN]), name))
    for i, a in enumerate(seen):
        assert all(np.abs(a - b).max() > 0.03 for b in seen[:i]), "every look is its own"
    skin = mv.grade_colours(SKIN[None], "punchy")[0]
    assert skin[0] > skin[1] > skin[2], "skin stays skin"


def check_shots():
    beat = 0.6
    beats = [0.3 + beat * k for k in range(166)]
    bars = beats[::4]
    energy = [0] * 8 + [1] * 16 + [2] * (len(bars) - 24)
    song = {"beats": beats, "bars": bars, "energy": energy, "beat": beat}
    takes = [{"i": 0, "offset": 3.0, "dur": 80.0, "sharp": 5}, {"i": 1, "offset": -2.0, "dur": 70.0, "sharp": 9}, {"i": 2, "offset": 5.0, "dur": 90.0, "sharp": 3}]
    looks = [clip(np.ones(3), 1) for _ in range(4)]
    shots = mv.plan_shots(100.0, takes, [{"i": 3, "dur": 7.0, "sharp": 1}], song, looks)
    assert shots[0]["start"] == 0 and shots[-1]["end"] == 100.0
    assert all(a["end"] == b["start"] for a, b in zip(shots, shots[1:])), "no gap and no overlap"
    lengths = [s["end"] - s["start"] for s in shots]
    assert min(lengths) > 0.2 and 1.0 < np.mean(lengths) < 1.8, (min(lengths), np.mean(lengths))
    calm = np.mean([d for s, d in zip(shots, lengths) if s["end"] < bars[7]])
    loud = np.mean([d for s, d in zip(shots, lengths) if s["start"] > bars[24]])
    assert calm > loud * 1.3, (calm, loud)
    ends = {round(t["offset"] + k, 3) for t in takes for k in (0, t["dur"])}
    for s in shots[1:]:
        off = min(abs((s["start"] - b) % (beat / 2)) for b in beats[:1])
        assert min(off, beat / 2 - off) < 0.01 or round(s["start"], 3) in ends, f"off the beat at {s['start']}"
    for s in shots:
        if s["synced"]:
            take = takes[s["clip"]]
            assert abs(s["from"] - (s["start"] - take["offset"])) < 1e-6 and 0 <= s["from"] <= take["dur"], "lips stay with the voice"
    middle = [s["clip"] for s in shots if 6 < s["start"] < 66]
    assert set(middle) == {0, 1, 2} and all(a != b for a, b in zip(middle, middle[1:])), middle
    assert len({tuple(middle[k:k + 3]) for k in range(len(middle) - 3)}) > 4, "not the same turn over and over"
    return shots, song, looks


def check_file(shots, song, looks):
    """The shot list survives inside the file, and FFmpeg accepts the framing of a very long song."""
    with tempfile.TemporaryDirectory() as td:
        path = os.path.join(td, "a.mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=10:d=3",
                        "-metadata", "comment=" + mv.notes(shots, song, looks), path], check=True)
        cut = mv.read_notes(path)
        assert cut and len(cut["shots"]) == len(shots) and cut["shots"][5][2] == shots[5]["clip"], cut
        cut["shots"] = [[k * 0.25, k * 0.25 + 0.25, 0, 0.2 + 0.6 * (k % 2), 0.3 + 0.4 * (k % 2), 0.4, 0.2] for k in range(480)]
        for tall in (1920, 1420):
            x, y = mv.framing(cut, 1920, 1080, 1.07, tall)
            look = ",".join(mv.look_filters("film", td))
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-vf",
                            f"scale=1156:{int(tall * 1.07)}:force_original_aspect_ratio=increase,crop=1080:{tall}:{x}:{y},{look}",
                            "-frames:v", "3", "-f", "null", "-"], check=True)
        plain = os.path.join(td, "b.mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=10:d=1", plain], check=True)
        assert mv.read_notes(plain) is None


def check_words():
    reel = {"visuals": ["scribble"], "moments": [{"at": 1}], "edits": [{"at": 2}], "animations": [{"at": 3}], "hookWord": "BEYOND",
            "captionCues": [{"start": 1, "end": 2, "text": "every days sunshade"}]}
    out = mv.own_words(reel, "", "IMG 2956")
    assert not any(out[k] for k in ("visuals", "moments", "edits", "animations", "captionCues", "hookWord")), out
    assert reel["visuals"], "the saved plan itself is untouched"
    timed = [{"start": 1, "end": 2, "text": "Everyday sunshine"}]
    out = mv.own_words({**reel, "hookWord": "RAIN"}, "Everyday sunshine but when it rains\nrain", "song", timed)
    assert out["captionCues"] == timed and out["hookWord"] == "RAIN"
    assert mv.own_words(reel, "Everyday sunshine", "x")["captionCues"] == [], "wrongly heard words never show"
    assert mv.own_words({**reel, "revisions": [{"at": "now"}]}, "", "x")["edits"], "a change he asked for stays"


def check_styles():
    """Three styles of one shot list are three different edits, and no cut between clips moves (the mouths stay on the song)."""
    beat = 0.5
    shots = [[k * 1.0, k * 1.0 + 1.0, k // 6, 0.4, 0.5, 0.4, 0.2] for k in range(24)]
    cut = {"shots": shots, "loud": [12.0, 14.0], "parts": [0.0, 12.0], "beat": beat}
    made = {role: mv.recut(cut, role)["cuts"] for role in ("cinematic", "hype", "clean")}
    counts = {role: len(c) for role, c in made.items()}
    assert counts["cinematic"] * 1.5 <= counts["clean"] and counts["clean"] * 2 <= counts["hype"], counts
    for role, cuts in made.items():
        assert cuts[0]["a"] == 0 and cuts[-1]["b"] == 24 and all(abs(a["b"] - b["a"]) < 1e-6 for a, b in zip(cuts, cuts[1:])), role
        for s in cuts:  # every moment still shows the clip the song was lined up with
            inside = [x for x in shots if x[0] < s["b"] - 0.01 and x[1] > s["a"] + 0.01]
            assert {x[2] for x in inside} == {s["clip"]}, (role, s)
            assert s["zoom"] * s["size"] <= 0.47, "never closer than the whole face"
    assert {s["zoom"] for s in made["cinematic"]} == {1.0} and len({s["zoom"] for s in made["hype"]}) >= 3
    assert len({mv.DRESS[r]["look"] for r in made}) == len({mv.DRESS[r]["captions"] for r in made}) == len({mv.DRESS[r]["frame"] for r in made}) == 3
    kept = {"look": "warm", "captions": "none"}
    assert mv.dress(kept, "hype", True) == kept and mv.dress(kept, "hype", False)["look"] == "dark"
    with tempfile.TemporaryDirectory() as td:
        path = os.path.join(td, "yellow.mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=0xC8B478:s=320x180:r=5:d=24", path], check=True)
        cast = mv.neutral(path, {"cuts": made["clean"]})
        assert len(cast) == 1 and float(cast[0].split("bl=")[1].split(":")[0]) > 0, cast  # blue against the yellow
        assert mv.uncast(-0.4, 0.4) == (0.06, -0.06) and mv.uncast_filter(0.0, 0.0) == [], "never more than a small move"
        for role in made:
            x, y = mv.framing(mv.recut(cut, role), 1920, 1080, 1.0, 1920)
            vf = ",".join([f"scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920:{x}:{y}", mv.moves(mv.recut(cut, role), role),
                           *mv.beat_filters(cut, role), *(cast if role == "clean" else [])])
            size = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", vf + ",showinfo", "-frames:v", "20", "-f", "null", "-"], capture_output=True, text=True)
            assert size.returncode == 0, size.stderr[-400:]


if __name__ == "__main__":
    check_styles()
    check_balance()
    check_looks()
    check_file(*check_shots())
    check_words()
    print("PASS: clips match, looks differ, cuts land on the beat, and no talking-Reel graphics or guessed lyrics.")
