#!/usr/bin/env python3
"""Best moments, whole framing, the story timeline, the final check and the stronger speech reader. Offline, synthetic footage."""
import os
import pathlib
import subprocess
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
os.environ.setdefault("DIRECTOR_RENDER_URL", "https://example.invalid")
os.environ.setdefault("DIRECTOR_RENDER_TOKEN", "test")
import director_check as dk  # noqa: E402
import director_cloud as dc  # noqa: E402
import director_story as ds  # noqa: E402
import director_transcription as dt  # noqa: E402

# Nothing picked: nothing changes.
assert ds.wants({}) == {"seconds": 0, "framing": "", "timeline": False} == ds.wants({"wants": {"seconds": 45, "framing": "tight", "timeline": 1}})
assert ds.best_moments({"captionCues": []}, 300) is None and ds.whole_box("missing.mp4", {}) is None
assert dc.story_cut({"plan_snapshot": {}}, "missing.mp4", "/tmp", None) is None

# The Director's moments: whole lines, in order, close to the length, the weakest leaves first.
cues = [{"start": s, "end": s + 2, "text": "a line"} for s in range(0, 200, 5)]
keep = [{"start": s + 1, "end": s + 7, "score": 9} for s in range(0, 200, 20)] + [{"start": 91, "end": 96, "score": 1}]
plan = {"wants": {"seconds": 60}, "captionCues": cues, "story": {"keep": keep}}
got = ds.best_moments(plan, 200)
assert abs(sum(b - a for a, b in got) - 60) <= 4 and got == sorted(got) and all(b <= c for (_, b), (c, _) in zip(got, got[1:])), got
assert not any(a <= 93 <= b for a, b in got)
assert not any(c["start"] < edge < c["end"] for part in got for edge in part for c in cues), "a cut lands inside a spoken line"
# No answer from the Director: the worker still covers the whole story. Short enough already: nothing is cut.
for seconds in ds.LENGTHS:
    own = ds.best_moments({"wants": {"seconds": seconds}, "captionCues": cues}, 200)
    assert seconds * 0.75 <= sum(b - a for a, b in own) <= seconds * 1.08 and own[0][0] < 50 and own[-1][1] > 150, (seconds, own)
assert ds.best_moments({"wants": {"seconds": 60}}, 64) is None
assert ds.best_moments({"wants": {"seconds": 30}, "story": {"keep": [{"start": "x"}, None, 4]}}, 200)

# Chapters move with the cut; one that lost all its footage gives its place to the next.
moved = dc._remap_plan({"story": {"keep": [], "chapters": [{"at": 0, "name": "One"}, {"at": 50, "name": "Gone"}, {"at": 60, "name": "Two"}]}}, [[0, 10], [60, 80]])
assert ds.chapters(moved, 30) == [(0.0, "One"), (10.0, "Two")], ds.chapters(moved, 30)
assert ds.chapters({"story": {"chapters": [{"at": 0, "name": "Only"}]}}, 30) == []
cut = ds.cut_analysis({"hints": {"zoomAt": [5, 40, 65]}, "shots": [7]}, [[0, 10], [60, 80]])
assert cut["hints"]["zoomAt"] == [5, 15] and cut["shots"] == [7]

# Faces: a face at the side is cut by filling the frame from a wide clip, one in the middle isn't, small ones behind don't count.
middle, side = "(in_w-out_w)/2", [(t, [(0.05, 0.3, 0.12, 0.2)]) for t in range(4)]
assert dk.cut_faces(side, (1920, 1080), 1.0, middle, middle.replace("w", "h"))[1] == [0, 1, 2, 3]
assert dk.cut_faces([(0, [(0.44, 0.3, 0.12, 0.2), (0.01, 0.3, 0.03, 0.05)])], (1920, 1080), 1.0, middle, "(in_h-out_h)/2") == ([0], [])

# The stronger reader's word pieces become timed words; guesses and stray sounds are left out.
words = dt.token_words([" I", " need", " to", " ea", "t", ".", " Hm"], [0.1, 0.4, 0.6, 0.8, 0.9, 3.0, 5.0], 20, 6, [0, 0, 0, 0, 0, -1, -2])
assert [w["text"] for w in words] == ["I", "need", "to", "eat.", "Hm"] and words[0]["start"] == 20.1 and words[3]["end"] < 21.5, words
assert [w["text"] for w in dt.clear_lines(words)] == ["I", "need", "to", "eat."]
w = lambda a, b, t: {"start": a, "end": b, "text": t}
assert [x["text"] for x in dt.fill_gaps([w(1, 2, "first")], [w(1.1, 2, "other"), w(5, 5.4, "new"), w(5.5, 6, "line"), w(9, 9.2, "stray")])] == ["first", "new", "line"]
os.environ["DIRECTOR_STRONG_SPEECH"] = "/nowhere"
assert dt._strong_folder() is None  # not stored here: the small model listens, as before

with tempfile.TemporaryDirectory() as td:
    wide = os.path.join(td, "wide.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=48", "-f", "lavfi", "-i", "sine=440:d=48",
                    "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", wide], check=True)
    # A wide clip keeps its shape; an upright one fills the frame.
    box = ds.whole_box(wide, {"wants": {"framing": "whole"}})
    assert box == {"x": 0, "y": 656, "w": 1080, "h": 608}, box
    pictures = ds.stills(wide, 48)
    assert len(pictures) == 32 and pictures[0]["at"] == 0.8 and pictures[-1]["at"] > 46 and len(pictures[0]["image"]) < 120_000
    sound = ds.loudness(wide, 48)
    assert sound["every"] == 0.5 and 94 <= len(sound["levels"]) <= 97 and all(-60 <= x <= 0 for x in sound["levels"]), sound
    seen = ds.whole_video(wide)
    assert len(seen["stills"]) == 32 and seen["loudness"] == sound and abs(seen["duration"] - 48) < 0.2
    assert ds.whole_video(os.path.join(td, "missing.mp4")).get("stills") in (None, []), "a problem never stops the render"
    # The cut copy is as long as the parts kept, and picture and sound end together.
    job = {"plan_snapshot": {"wants": {"seconds": 30}, "story": {"keep": [{"start": s, "end": s + 5, "score": 5} for s in range(0, 48, 8)]}}}
    short = dc.story_cut(job, wide, td, None)
    lengths = [float(x) for x in subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=duration", "-of", "csv=p=0", short], capture_output=True, text=True).stdout.split()]
    assert len(lengths) == 2 and all(abs(x - 30) < 0.2 for x in lengths), lengths
    assert job["_keep"] and not [f for f in os.listdir(td) if f.startswith("keep-")]

    # Cutaways: a clip without talking covers the voice, which goes on. Clips: 0-10 red talks, 10-16 blue, 16-20 green stays, 20-30 red talks.
    joined, rate = os.path.join(td, "joined.mp4"), 48000
    subprocess.run(["ffmpeg", "-y", "-v", "error", *sum((["-f", "lavfi", "-i", f"color={c}:s=360x640:r=30:d={d}"] for c, d in (("red", 10), ("blue", 6), ("green", 4), ("red", 10))), []),
                    "-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*(200+40*floor(t))*t)':s=48000:d=30", "-filter_complex", "[0][1][2][3]concat=n=4[v]", "-map", "[v]", "-map", "4:a",
                    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", joined], check=True)
    CUT = {"show": [{"at": 2, "until": 5, "from": 11}, {"at": 22, "until": 24, "from": 14}, {"at": 26, "until": 29, "from": 15}, {"at": "x"}], "out": [{"start": 10, "end": 16}]}
    assert ds.cutaways({"cutaways": CUT}, 30) == ([(2, 5, 11), (22, 24, 14)], [[10, 16]]), "one that runs past its clip is left out"
    assert ds.cutaways({}, 30) == ([], []) == ds.cutaways({"cutaways": {"show": CUT["show"]}}, 30) == ds.cutaways({"cutaways": "x"}, 30)
    lines = [{"start": s, "end": s + 0.9, "text": "word"} for s in [*range(0, 10), *range(20, 30)]]

    def look(path, t):
        r, g, b = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", path, "-frames:v", "1", "-vf", "scale=1:1:flags=area", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], capture_output=True).stdout[:3]
        return "red" if r > 150 else "blue" if b > 150 else "green" if g > 80 else "?"

    def hear(path, t):
        import numpy as np
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-t", "0.4", "-i", path, "-map", "0:a:0", "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"], capture_output=True).stdout
        wave = np.frombuffer(raw, dtype=np.int16)
        return round(float(np.argmax(np.abs(np.fft.rfft(wave * np.hanning(len(wave))))) * rate / len(wave)))
    job = {"plan_snapshot": {"cutaways": CUT, "captionCues": lines, "moments": [{"at": 22, "until": 24, "visual": "sticky"}]}}
    laid = dc.arrange_cut(job, joined, td, None)
    lengths = [float(x) for x in subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=duration", "-of", "csv=p=0", laid], capture_output=True, text=True).stdout.split()]
    assert job["_keep"] == [[0, 10], [16, 30]] and all(abs(x - 24) < 0.05 for x in lengths), (job["_keep"], lengths)
    assert [look(laid, t) for t in (1, 1.95, 2.05, 4.9, 5.05, 9, 11, 13.9, 15, 16.05, 17.9, 18.05, 23)] == ["red", "red", "blue", "blue", "red", "red", "green", "green", "red", "blue", "blue", "red", "red"]
    for t, was in ((1.3, 1.3), (3.3, 3.3), (4.3, 4.3), (11.3, 17.3), (17.3, 23.3), (22.3, 28.3)):
        assert abs(hear(laid, t) - hear(joined, was)) <= 4, (t, hear(laid, t), hear(joined, was))
    assert job["plan_snapshot"]["moments"][0]["at"] == 16 and job["plan_snapshot"]["captionCues"][10]["start"] == 14 and not [f for f in os.listdir(td) if f.startswith(("cover", "voice"))]
    # With a length picked, the best moments come from what is left, on the original clock, and never from a clip used as a cutaway.
    kept = ds.keep_with_cutaways({"wants": {"seconds": 30}, "cutaways": {"show": [{"at": 2, "until": 5, "from": 41}], "out": [{"start": 40, "end": 60}]}, "captionCues": cues,
                                  "story": {"keep": [{"start": s, "end": s + 7, "score": 5} for s in (0, 20, 41, 100, 150)]}}, 200, None)
    assert 24 <= sum(b - a for a, b in kept) <= 32 and not any(a < 60 and b > 40 for a, b in kept) and kept[-1][0] >= 145, kept
    # Pauses still go, and a cutaway that goes on over a cut doesn't jump.
    assert ds.keep_with_cutaways({"cutaways": CUT}, 30, None, [[0, 3], [4, 12], [18, 30]]) == [[0, 3], [4, 10], [18, 30]]
    assert dc.arrange_cut({"plan_snapshot": {"cutaways": CUT}}, os.path.join(td, "missing.mp4"), td, None) is None
    seen = ds.whole_video(joined, [{"start": 0, "end": 10}, {"start": 10, "end": 16}])
    assert len(seen["clips"]) == 2 and len(seen["stills"]) == 22 and 13.0 in [x["at"] for x in seen["stills"]]
    many = ds.stills(joined, 90, clips=[{"start": i / 2, "end": i / 2 + 0.4} for i in range(30)])
    assert len(many) <= 60 and len([x for x in many if x["at"] <= 15]) >= 30, "thirty clips: every one is seen, and never more than room-cut looks at"

    # The Director's own order: the end opens, the beginning closes, the voice moves with its picture. A missing clip stays by its neighbor.
    assert ds.playing_order({"order": [{"start": 0, "end": 9}, {"start": 9, "end": 20}]}, 30) == [] == ds.playing_order({"order": "x"}, 30)
    assert ds.arrange([[0, 30]], [[20, 30], [0, 10]]) == [[20, 30], [0, 20]] and ds.arrange([[0, 3], [4, 10], [18, 30]], [[20, 30], [0, 10]]) == [[18, 30], [0, 3], [4, 10]]
    assert ds.arrange([[0, 10], [10, 16], [16, 20]], [[16, 20], [0, 5], [5, 10]]) == [[16, 20], [0, 16]]
    moving = {"order": [{"start": 20, "end": 30}, {"start": 16, "end": 20}, {"start": 0, "end": 10}], "captionCues": lines,
              "moments": [{"at": 20.2, "until": 23, "visual": "sticky"}, {"at": 4, "until": 6, "visual": "click"}], "edits": [{"at": 1, "until": 2, "type": "mono"}]}
    away = [[20, 30], [0, 10]]
    assert dc.remap_span(8, 24, away) == (0, 4) and dc.remap_span(9.5, 10.5, away) == (19.5, 20) and dc.remap_span(12, 14, away) == (0, 0) and dc.remap_span(2, 4, [[0, 3], [5, 9]]) == (2, 3)
    job = {"plan_snapshot": {**moving, "cutaways": CUT}}
    laid = dc.arrange_cut(job, joined, td, None)
    assert job["_keep"] == [[20, 30], [16, 20], [0, 10]], job["_keep"]
    assert [look(laid, t) for t in (1, 2.05, 3.95, 4.05, 6.05, 8.9, 9.5, 10.5, 13.9, 15, 16.05, 18.9, 19.1, 23)] == ["red", "blue", "blue", "red", "red", "red", "red", "green", "green", "red", "blue", "blue", "red", "red"]
    for t, was in ((0.3, 20.3), (9.3, 29.3), (11.3, 17.3), (14.3, 0.3), (22.3, 8.3)):
        assert abs(hear(laid, t) - hear(joined, was)) <= 4, (t, hear(laid, t), hear(joined, was))
    done = job["plan_snapshot"]
    assert [m["at"] for m in done["moments"]] == [1.5, 18] and done["edits"][0]["at"] == 15 and all(0 <= c["start"] < c["end"] <= 24 for c in done["captionCues"]) and done["captionCues"][0]["start"] == 0, done
    job = {"plan_snapshot": dict(moving)}  # the same without cutaways: every clip plays, in the new order
    plain = dc.arrange_cut(job, joined, td, None)
    assert job["_keep"] == [[20, 30], [16, 20], [0, 16]] and [look(plain, t) for t in (1, 12, 15, 25, 29)] == ["red", "green", "red", "blue", "blue"], job["_keep"]
    # With a length: the picked moments play in the Director's order, and stay close to that length.
    picked = [{"start": 150, "end": 157, "score": 9}, {"start": 0, "end": 7, "score": 8}, {"start": 100, "end": 107, "score": 8}, {"start": 40, "end": 47, "score": 7}]
    plan = {"wants": {"seconds": 30}, "captionCues": cues, "story": {"keep": sorted(picked, key=lambda k: k["start"]), "order": picked}}
    ours = ds.arrange(ds.keep_with_cutaways(plan, 200, None), ds.playing_order(plan, 200))
    assert [round(a / 50) for a, _ in ours] == [3, 0, 2, 1] and 24 <= sum(b - a for a, b in ours) <= 32, ours

    # Words over words: the caption under the title goes, the one that is clear of it stays.
    head = ("[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, Alignment, BorderStyle\n"
            "Style: {0},DejaVu Sans,90,&H00FFFFFF,5,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
    line = "Dialogue: 0,0:00:0{0}.00,0:00:0{1}.00,{2},,0,0,0,,{{\\pos(540,{3})}}{4}\n"
    files = {"hook.ass": head.format("G") + line.format(0, 2, "G", 900, "BIG TITLE"),
             "captions.ass": head.format("Cap") + line.format(1, 2, "Cap", 920, "on top of it") + line.format(3, 5, "Cap", 920, "all clear")}
    for name, text in files.items():
        pathlib.Path(td, name).write_text(text, encoding="utf-8")
    filters = [f"subtitles=filename='{os.path.join(td, n)}'" for n in files]
    done = dk.fix_words(td, filters, 6)
    left = pathlib.Path(td, "captions.ass").read_text()
    assert done and "on top of it" not in left and "all clear" in left, (done, left)
    assert dk.fix_words(td, filters, 6) == []
    os.environ["DIRECTOR_FINAL_CHECK"] = "0"
    pathlib.Path(td, "captions.ass").write_text(files["captions.ass"], encoding="utf-8")
    assert dk.fix_words(td, filters, 6) == [] and "on top of it" in pathlib.Path(td, "captions.ass").read_text()
print("director story: all checks passed")
