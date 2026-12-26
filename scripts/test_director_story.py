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
