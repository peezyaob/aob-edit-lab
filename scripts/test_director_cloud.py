#!/usr/bin/env python3
"""Offline checks for the cloud worker additions (no network, no paid calls, no models)."""
import os
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
os.environ["DIRECTOR_ANALYSIS"] = "0"
import director_cloud as dc  # noqa: E402

# Analysis switched off -> renderer behaves exactly as before.
assert dc.footage_analysis("missing.mp4") == (None, None)
assert dc.caption_placement(None) is None
# Captions sit above Instagram's bottom buttons by default...
assert dc.caption_placement({"captionZone": {"band": "above-face", "yTop": 0.11}, "face": {"median": {"y": 0.3, "h": 0.12}}}) == (2, 422)
# ...and move under the hook area only when the face sits low enough to be covered.
assert dc.caption_placement({"captionZone": {"band": "above-face", "yTop": 0.11}, "face": {"median": {"y": 0.6, "h": 0.2}}})[0] == 8
# Behind-the-head only when the face was found often enough.
assert dc.real_behind("x.mp4", "CREDIT", "/tmp", {"hints": {"behindHeadPossible": False}}) is None
# A failed paid effect is reported once and never retried by the worker.
calls = []
def request(p, token=None):
    calls.append(p["action"])
    if p["action"] == "fx-fail":
        assert p["charged"] is False, "a blocked effect must not be marked as charged"
    if p["action"] == "fx-claim":
        return {"jobs": [{"id": "j", "provider": "runway", "model": "gen4.5", "seconds": 2, "start_seconds": 0,
                          "prompt": "x", "quote_usd": 0.24, "workerToken": "L", "source": {"url": "x"},
                          "output": {"path": "p", "uploadUrl": "u"}}]}
    return {"ok": True}
os.environ.pop("RUNWAYML_API_SECRET", None)
dc.run_fx_batch(request, lambda *a, **k: None)
assert calls == ["fx-claim", "fx-fail"], calls
# ---- Pause removal ----
import shutil, subprocess, tempfile  # noqa: E402
keep = [[0.0, 2.08], [3.92, 6.0]]
assert dc.remap_time(1.0, keep) == 1.0
assert dc.remap_time(3.0, keep) == 2.08          # inside the cut -> start of the next kept part
assert dc.remap_time(5.0, keep) == 3.16          # 2.08 + (5.0 - 3.92)
if shutil.which("ffmpeg"):
    with tempfile.TemporaryDirectory() as td:
        src = os.path.join(td, "s.mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=540x960:d=6:r=30",
                        "-f", "lavfi", "-i", "sine=f=440:d=6", "-af", "volume='if(between(t,2,4),0,1)':eval=frame",
                        "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", src], check=True)
        analysis = {"keep": keep, "hints": {"secondsCut": 1.84}}
        os.environ["DIRECTOR_PAUSE_CUTS"] = "1"
        job = {"plan_snapshot": {"renderFamily": "impact", "pacing": "tight cuts",
                                 "captionCues": [{"start": 0.5, "end": 1.8, "text": "first"},
                                                 {"start": 2.3, "end": 3.6, "text": "said in the pause"},
                                                 {"start": 4.2, "end": 5.5, "text": "second"}],
                                 "moments": [{"at": 4.0, "until": 5.8, "visual": "statement"}]}}
        out = dc.pause_cut(job, src, td, analysis)
        assert out.endswith("tightened.mp4"), out
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out],
                                   capture_output=True, text=True, check=True).stdout)
        assert 3.9 < dur < 4.5, dur
        for st in ("v:0", "a:0"):
            sd = float(subprocess.run(["ffprobe", "-v", "error", "-select_streams", st, "-show_entries", "stream=duration",
                                       "-of", "csv=p=0", out], capture_output=True, text=True, check=True).stdout)
            assert 3.9 < sd < 4.5, (st, sd)
        cues = job["plan_snapshot"]["captionCues"]
        assert [c["text"] for c in cues] == ["first", "second"], cues
        assert cues[1]["start"] == 2.36 and cues[1]["end"] == 3.66, cues
        m = job["plan_snapshot"]["moments"][0]
        assert m["at"] == 2.16 and m["until"] == 3.96, m
        # Raw treatments keep every pause.
        raw = {"plan_snapshot": {"renderFamily": "raw"}}
        assert dc.pause_cut(raw, src, td, analysis) == src
        keep_words = {"plan_snapshot": {"renderFamily": "cinematic", "pacing": "retain authentic pauses"}}
        assert dc.pause_cut(keep_words, src, td, analysis) == src
        # Switched off -> untouched.
        os.environ["DIRECTOR_PAUSE_CUTS"] = "0"
        assert dc.pause_cut({"plan_snapshot": {"renderFamily": "impact"}}, src, td, analysis) == src
        print(f"pause removal checks passed ({dur:.2f}s from 6.00s)")
print("director cloud checks passed")
