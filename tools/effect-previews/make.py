#!/usr/bin/env python3
"""A short clip of every Director effect, drawn by the real renderer (scripts/render_director_jobs.py), so a preview is what a video gets.

python3 tools/effect-previews/make.py OUT_FOLDER PERSON.mp4 [MORE.mp4 ...] [--only statement,hook-slam] [--jobs 3] [--width 360]

PERSON is a clip of one person looking at the camera, 5 seconds or more. More clips give variety, and the effects that show other moments
of a video (storyboard, clones, replay) use them. Files come out as <kind>-<id>.mp4, with a still beside each (.webp). The ones in app/src/fx show a stock clip, because this
repo is public: never put Peezy's own footage there.
"""
import argparse
import contextlib
import io
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "scripts"))
for key in ("DIRECTOR_RENDER_URL", "DIRECTOR_RENDER_TOKEN"):
    os.environ.setdefault(key, "http://localhost/none")  # the worker asks for them when it loads; nothing is ever sent from here
AT, LONG = 1.3, 3.5  # where an effect starts in its clip (the worker draws none in the first 1.2 seconds), and how long it gets
LINES = ["Read your credit report.", "Find one mistake.", "Send one letter."]  # made up, for graphics that show what is said

HOOKS = {"bar": "Read this first", "behind": "Credit", "slam": "Stop guessing now", "burst": "Three quick steps", "card": "Check your report", "doodle": "Look right here",
         "replay": "How it ends", "zoom": "Focus", "split": "Stop guessing", "count": "Three steps", "typeswap": "Read your report", "stamp": "Denied"}
SAY = {"equation": "Plan\nPatience\nProgress", "beforeafter": "Guessing\nReading it first", "checklist": "Get the report\nFind one mistake\nSend one letter", "pinned": "Get the report\nFind one mistake\nSend one letter",
       "window": "Your report\nTwo accounts to check", "magazine": "The credit issue\nRead it first\nOne small step", "step": "Step one", "sticky": "Read it twice", "chat": "How do I start?\nRead your report\nFind one mistake",
       "click": "Get my report", "commentbar": "GUIDE", "commentthread": "GUIDE", "keywordpill": "GUIDE", "email": "Your free guide", "dm": "Here is your guide", "inbox": "Your free guide",
       "statement": "Read it before you sign", "board": "Three small steps", "scribble": "Read the fine print", "neonsign": "Keep going", "wordbehind": "FOCUS", "orbit": "One step at a time",
       "papercutout": "Your move", "polaroid": "Day one", "highlighter": "Read it\nFix it\nSend it", "glasstype": "Focus", "alerts": "Report is ready\nLetter sent\nReminder set", "storydeck": "", "walkthrough": "Read your report"}
LOOKS = ("natural", "warm", "punchy", "cool", "film", "mono", "golden", "night")
MIXES = {"signature": "warm", "impact": "punchy", "cinematic": "film", "explainer": "natural", "raw": "natural"}
OTHERS = {"storydeck", "clonesplit", "pullback", "replay", "burst"}  # they show other moments of the same video


def every():
    import director_visuals
    return [("hook", h) for h in HOOKS] + [("visual", v) for v in (*director_visuals.SCENES, *director_visuals.REEL)] + [("color", x) for x in LOOKS] + [("mix", m) for m in MIXES]


def plan_of(kind, name, seconds):
    hook = HOOKS[name] if kind == "hook" else "Read this first" if kind == "mix" and name != "raw" else ""
    plan = {"room": "preview", "archetype": "cinematic", "renderFamily": "cinematic", "color": "original", "sound": "voice clarity", "captionStyle": "none", "captionCues": [],
            "palette": {"main": "#6B2438", "text": "#FFFFFF", "accent": "#E3C37E"}, "hookWord": hook, "hookFx": name if kind == "hook" else {"impact": "slam", "signature": "bar", "explainer": "card"}.get(name, "") if kind == "mix" else "",
            "recipe": {"look": name if kind == "color" else MIXES.get(name, "natural"), "frame": {"cinematic": "letterbox"}.get(name, name) if kind == "mix" else "full", "captions": "none",
                       "captionSize": "medium", "captionColor": "white", "pace": "calm", "camera": "drift", "transition": "cut"}, "edits": [], "animations": [], "visuals": [], "moments": [], "touches": {"effects": [], "sounds": []}}
    plan["captionCues"] = [{"start": i * 1.5, "end": i * 1.5 + 1.4, "text": x} for i, x in enumerate(LINES * 4) if i * 1.5 + 1.4 < seconds]
    if kind == "mix":
        plan["recipe"]["captions"] = {"signature": "lower-clean", "impact": "word-pop", "cinematic": "film-subtitle", "explainer": "top-box", "raw": "lower-clean"}[name]
        plan.pop("captionStyle")
    if name == "split":  # the two sides it compares
        plan["moments"] = [{"visual": "beforeafter", "items": ["Guessing", "Reading it first"], "at": 90, "until": 93}]
    if kind == "visual":
        long = {"glitchcut": 1.0, "vhsrewind": 2.0}.get(name, LONG)
        plan["touches"]["effects"] = [{"key": "e0", "id": "visual." + name, "start": AT, "end": AT + long, "why": "", "text": SAY.get(name, "")}]
    return plan


def make(kind, name, person, rest, out, width):
    import director_cloud
    import director_room
    import render_director_jobs as rj
    target, said = os.path.join(out, f"{kind}-{name}.mp4"), io.StringIO()
    with tempfile.TemporaryDirectory() as td, contextlib.redirect_stdout(said):
        # A moving picture with no sound. Only effects that show other moments get the other clips after it.
        source, seconds = os.path.join(td, "in.mp4"), 3.6 if kind == "hook" else 4.9 if kind == "visual" else 3.2
        clips = [person, *rest] if name in OTHERS else [person]
        cmd = ["ffmpeg", "-v", "error", "-y"]
        for c in clips:
            cmd += ["-stream_loop", "-1", "-t", str(seconds if c is person else 2.6), "-i", c]  # over 8 seconds together: shorter videos have no later moments
        shape = "fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1"
        graph = ";".join(f"[{i}:v]{shape}[v{i}]" for i in range(len(clips))) + ";" + "".join(f"[v{i}]" for i in range(len(clips))) + f"concat=n={len(clips)}:v=1:a=0[v]"
        subprocess.run([*cmd, "-filter_complex", graph, "-map", "[v]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", source], check=True)
        plan = director_room.with_scenes(plan_of(kind, name, seconds))
        job = {"id": name, "version_index": 0, "plan_snapshot": plan, "source": {"title": ""}, "output": {}}
        job["_analysis"] = (director_cloud.footage_analysis(source) or (None,))[0]
        if name == "behind":
            behind = director_cloud.real_behind(source, plan["hookWord"], td, job["_analysis"], None)
            if behind:
                source, job["_behind_source"] = behind, True
        full = os.path.join(td, "out.mp4")
        rj.render(source, full, job, td)
        start = AT - 0.5 if kind == "visual" else 0
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(start), "-t", str(seconds - start), "-i", full, "-an", "-vf", f"scale={width}:-2:flags=lanczos,fps=24", "-c:v", "libx264", "-preset", "slow",
                        "-crf", "29" if width < 500 else "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", target], check=True)
    still = {"glitchcut": 0.25, "zoom": 0.25, "count": 0.3, "burst": 0.12, "split": 0.5, "replay": 0.15, "vhsrewind": 0.3}.get(name, 0.62) * (seconds - start)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{still:.2f}", "-i", target, "-frames:v", "1", "-vf", "scale=240:-2", "-c:v", "libwebp", "-quality", "72", target[:-3] + "webp"], check=True)
    missed = job.get("_missed") or [] or ("unavailable" in said.getvalue() and "drawn" in said.getvalue().lower())
    return kind, name, bool(missed), said.getvalue()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("out"); p.add_argument("clips", nargs="+"); p.add_argument("--only", default=""); p.add_argument("--jobs", type=int, default=3); p.add_argument("--width", type=int, default=360)
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    only, todo = set(filter(None, a.only.split(","))), every()
    todo = [(k, n) for k, n in todo if not only or n in only or f"{k}-{n}" in only]
    bad = 0
    with ProcessPoolExecutor(a.jobs) as pool:
        # The first two clips take turns. The first stays the one for effects that need several.
        runs = [pool.submit(make, k, n, a.clips[0] if n in OTHERS else a.clips[i % min(2, len(a.clips))], a.clips[1:], a.out, a.width) for i, (k, n) in enumerate(todo)]
        for (k, n), r in zip(todo, runs):
            try:
                _, _, missed, said = r.result()
                bad += missed
                print(f"{k}-{n}: {'NOT DRAWN' if missed else 'made'}", *([said] if missed or os.getenv("SAY") else []), flush=True)
            except Exception as exc:
                bad += 1
                print(f"{k}-{n}: FAILED {str(getattr(exc, 'stderr', '') or exc)[-600:]}", flush=True)
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
