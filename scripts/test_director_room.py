#!/usr/bin/env python3
"""The new Lab's cut: raw clips and the Director's rows in, one finished video out. Offline, synthetic footage.
It goes through the worker's real loop; only the claim, the speech reader and the Director's answer are made up."""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
os.environ.setdefault("DIRECTOR_RENDER_URL", "https://example.invalid/functions/v1/aob-director-render")
os.environ.setdefault("DIRECTOR_RENDER_TOKEN", "test")
import director_room as room  # noqa: E402
import director_transcription as dt  # noqa: E402
import render_director_jobs as rj  # noqa: E402

w = lambda a, b, t: {"start": a, "end": b, "text": t}
words = [w(1, 1.4, "Call"), w(1.4, 1.7, "miss"), w(1.7, 2.2, "Lea."), w(5, 5.4, "Then"), w(5.4, 5.8, "it"), w(5.8, 6.4, "changed.")]

# Misheard words are put right, with their time and their full stop.
right = room.fixed(words, [{"heard": "miss lea", "right": "Miss Leigh"}, {"heard": "", "right": "x"}, {"heard": "never said", "right": "x"}])
assert [x["text"] for x in right[:3]] == ["Call", "Miss", "Leigh."] and right[2]["end"] == 2.2 and len(right) == len(words), right
assert [x["text"] for x in room.fixed(words, [{"heard": "Then it", "right": "Now"}])][3:] == ["Now", "changed."]

# Captions follow the cut, also when the pieces play in another order, and only for what is heard.
rows = [{"start": 4.9, "end": 6.5, "picture": 10.0, "move": "cut"}, {"start": 0.9, "end": 2.3, "picture": -1, "move": "blur"}]
cues = room.captions(words, rows)
assert " ".join(c["text"] for c in cues) == "Then it changed. Call miss Lea." and abs(cues[0]["start"] - 0.1) < 0.01 and abs(cues[1]["start"] - 1.7) < 0.01, cues
assert room.blurs(rows) == [1.6] and room.blurs([rows[1]]) == []
many = room.move_filters({"blurs": [2.0, 9.0, 14.5]})  # two filters however many cuts: one pair per cut ran a long yap out of memory
assert len(many) == 2 and all(f.count("between(") == 3 for f in many) and room.move_filters({}) == [], many
# A yap: every word has a caption, a punchline stands alone and is marked, and a muted word shows only its first letter.
yap = room.yap_captions(words, rows, [{"start": 5.8, "end": 6.4}])
assert [(c["text"], bool(c.get("loud"))) for c in yap] == [("Then it", False), ("changed.", True), ("Call miss Lea.", False)], yap
assert [x["text"] for x in room.starred(words, [{"start": 5.8, "end": 6.4}])][-1] == "c***."
assert not room.is_room({"plan_snapshot": {"recipe": {}}}) and room.is_room({"plan_snapshot": {"room": "p1"}})
assert rj.ROOM_CUT_API.endswith("/functions/v1/room-cut")


def pixel(path, at):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(at), "-i", path, "-frames:v", "1", "-vf", "crop=200:200:440:500,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], check=True, capture_output=True).stdout
    return tuple(raw[:3])


with tempfile.TemporaryDirectory() as td:
    raw, done = os.path.join(td, "raw.mp4"), os.path.join(td, "done.mp4")
    # A red clip with a voice (0 to 8), then a blue one that is only a picture (8 to 14).
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=0xB03020:s=1080x1920:r=30:d=8", "-f", "lavfi", "-i", "color=0x2040B0:s=1080x1920:r=30:d=6",
                    "-f", "lavfi", "-i", "sine=300:d=14", "-filter_complex", "[0][1]concat=n=2:v=1:a=0[v]", "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", raw], check=True)
    asked, told = [], []
    plan = {"room": "p1", "archetype": "cinematic", "renderFamily": "cinematic", "color": "original", "sound": "voice clarity", "palette": {"main": "#191919", "text": "#FFFFFF", "accent": "#E3C37E"},
            "recipe": {"look": "night", "frame": "full", "captions": "lower-clean", "captionSize": "medium", "captionColor": "white", "pace": "calm", "camera": "drift", "transition": "cut"},
            "hookWord": "", "hookFx": "", "rows": rows, "edits": [], "animations": [], "visuals": [], "moments": [], "fixes": [{"heard": "Lea", "right": "Leigh"}],
            # What the Director placed by itself, already on the finished video's clock. One doesn't exist: it is left out and reported.
            "touches": {"effects": [{"key": "e0", "id": "shutter", "start": 1.3, "end": 1.9, "why": ""}, {"key": "e1", "id": "gone", "start": 2.2, "end": 2.6, "why": ""}], "sounds": [{"key": "s0", "id": "whip-pan", "start": 1.4, "end": 1.78, "gain": 0.7, "why": ""}]}}

    def request(body, token=None, endpoint=None, timeout=90):
        if body["action"] == "cut":
            asked.append((body, endpoint, token))
            if fail:
                raise RuntimeError("The Director could not finish the cut")
            return {"ok": True, "plan": plan}
        if body["action"] == "missed":
            assert endpoint == rj.ROOM_CUT_API and token == "t"
            missed.append(body["keys"])
        told.append(body)
        return {"ok": True}
    missed = []
    rj.request = request
    rj.report_result = lambda body, token: told.append(body)
    rj.get_source = lambda job, source, joined, join_dir: shutil.copy(raw, source)
    rj.upload = lambda url, path, *_: shutil.copy(path, done)
    dt.transcribe_audio = lambda *_a, **_k: {"transcript": "x", "words": words, "cues": [], "signals": {}}
    job = lambda: {"id": "j1", "content_video_id": "v1", "version_index": 0, "workerToken": "t", "plan_snapshot": {"room": "p1"}, "source": {"title": "T"}, "output": {"uploadUrl": "u", "path": "p"}}

    fail, one = False, job()
    rj._render_each([one], set(), set(), {}, {}, td)
    assert told[-1]["action"] == "complete", told[-1]
    body, endpoint, token = asked[0]
    assert endpoint == rj.ROOM_CUT_API and token == "t" and body["jobId"] == "j1" and len(body["stills"]) > 5 and body["words"] == words and abs(body["duration"] - 14) < 0.2
    assert abs(rj.probe_duration(done) - 3.0) < 0.12, rj.probe_duration(done)
    r, _, b = pixel(done, 0.8)
    assert b > r + 30, ("the picture covers the voice", r, b)
    assert max(pixel(done, 1.6)) < 40 and missed == [["e1"]], ("the Director's shutter is shut on the cut", pixel(done, 1.6), missed)
    r, _, b = pixel(done, 2.4)
    assert r > b + 30, ("then the row's own picture", r, b)
    assert [c["text"] for c in one["plan_snapshot"]["captionCues"]][-1].endswith("Leigh.")

    # A yap goes through the same loop: the muted word is silent in the finished file, the words around it are not.
    plan = {**plan, "archetype": "yap", "yap": True, "touches": None, "rows": [{"start": 0.9, "end": 2.3, "picture": -1, "move": "cut"}, {"start": 4.9, "end": 6.5, "picture": -1, "move": "cut"}],
            "punches": [{"start": 5.0, "end": 5.4}], "hush": [{"start": 5.4, "end": 5.8}]}
    two = job()
    rj._render_each([two], set(), set(), {}, {}, td)
    assert told[-1]["action"] == "complete", told[-1]

    def loud(a, b):
        said = subprocess.run(["ffmpeg", "-nostats", "-ss", str(a), "-t", str(b - a), "-i", done, "-af", "volumedetect", "-f", "null", "-"], check=True, capture_output=True, text=True).stderr
        return float(said.split("mean_volume:")[1].split("dB")[0])
    assert loud(1.98, 2.2) < -45 < -35 < loud(1.55, 1.8) and loud(2.4, 2.7) > -35, (loud(1.98, 2.2), loud(1.55, 1.8), loud(2.4, 2.7))
    cues = two["plan_snapshot"]["captionCues"]
    assert [c["text"] for c in cues if c.get("loud")] == ["Then"] and any("i***" in c["text"] for c in cues), cues

    # No cut from the Director: the job fails and says so. He never gets his raw clips back as a finished video.
    fail = True
    os.remove(done)
    try:
        rj._render_each([job()], set(), set(), {}, {}, td)
        raise AssertionError("it should have failed")
    except RuntimeError:
        pass
    assert told[-1]["action"] == "fail" and not os.path.exists(done), told[-1]

# One list (2027-01-02): a `visual.` the Director placed becomes a graphic the worker draws at its time, and one that couldn't be drawn is told.
import director_room
import director_touches
e = lambda key, name, start, **x: {"key": key, "id": name, "start": start, "end": start + 3, "why": "", **x}
plan = {"visuals": [], "moments": [], "touches": {"effects": [e("e0", "tilt", 1), e("e1", "visual.statement", 5, text="Read it"), e("e2", "visual.beforeafter", 9, text="Old way\nNew way"), e("e3", "visual.colorpop", 13), e("e4", "visual.orbit", 17, off=True)], "sounds": []}}
made = director_room.with_scenes(plan)
assert made["visuals"] == ["statement", "beforeafter", "colorpop"] and [(m["at"], m["until"], m.get("text"), m.get("items")) for m in made["moments"]] == [(5.0, 8.0, "Read it", None), (9.0, 12.0, None, ["Old way", "New way"]), (13.0, 16.0, None, None)], made
assert [t["id"] for t in director_touches.wanted(made, "effects")] == ["tilt"] and plan["moments"] == []
assert director_room.unmade(made, [("statement", 5, 8, (0, 1)), ("colorpop", 13, 16, (0, 1))]) == ["e2"]
print("director_room: all checks passed")
