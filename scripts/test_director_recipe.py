#!/usr/bin/env python3
"""Synthetic test: the three roles (clean, hype, cinematic) render, and render visibly differently.

Set DIRECTOR_RECIPE_STILLS=<folder> to keep a side-by-side still of the three versions.
"""
import importlib.util
import os
import pathlib
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
os.environ["DIRECTOR_RENDER_URL"] = "https://example.invalid/functions/v1/aob-director-render"
os.environ["DIRECTOR_RENDER_TOKEN"] = "synthetic-test-token"
for key, value in (("DIRECTOR_AUTO_CAPTIONS", "0"), ("DIRECTOR_SCENE_TRANSITIONS", "0"),
                   ("DIRECTOR_SUBJECT_FRAMING", "0"), ("DIRECTOR_FINAL_PRESET", "veryfast")):
    os.environ.setdefault(key, value)
spec = importlib.util.spec_from_file_location("render_director_jobs", ROOT / "scripts" / "render_director_jobs.py")
renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renderer)
import director_recipe as dr  # noqa: E402
import director_scenes  # noqa: E402

SECONDS = 8
CUES = [{"start": 0.3, "end": 2.0, "text": "Your credit report has three parts"},
        {"start": 2.1, "end": 4.0, "text": "most people only check one"},
        {"start": 4.1, "end": 6.0, "text": "here is the one that matters"},
        {"start": 6.1, "end": 7.8, "text": "save this for later"}]
RECIPES = {
    "clean": {"look": "warm", "frame": "border", "captions": "lower-clean", "captionSize": "small", "captionColor": "cream",
              "pace": "steady", "camera": "drift", "transition": "cut"},
    "hype": {"look": "punchy", "frame": "full", "captions": "word-pop", "captionSize": "large", "captionColor": "gold",
             "pace": "fast", "camera": "punch", "transition": "flash"},
    "cinematic": {"look": "film", "frame": "letterbox", "captions": "film-subtitle", "captionSize": "medium",
                  "captionColor": "cream", "pace": "calm", "camera": "handheld", "transition": "black"},
}
EXTRA = {
    "clean": {"edits": [{"at": 4.2, "until": 5.8, "type": "punch-in"}], "animations": [{"at": 2.2, "until": 2.9, "type": "gold-sweep"}]},
    "hype": {"edits": [{"at": 1.2, "until": 2.0, "type": "hard-punch"}],
             "animations": [{"at": 2.1, "until": 2.2, "type": "flash"}, {"at": 4.1, "until": 4.8, "type": "shake"},
                            {"at": 3.0, "until": 3.9, "type": "word-pop", "text": "only one"}]},
    "cinematic": {"edits": [{"at": 6.1, "until": 7.5, "type": "mono"}], "animations": []},
}


def run(cmd):
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=300)


def frame(path, t, size="108x192"):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", path, "-frames:v", "1", "-s", size,
                          "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout
    return raw


def diff(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / max(1, len(a))


def main():
    with tempfile.TemporaryDirectory(prefix="recipe-test-") as td:
        src = os.path.join(td, "src.mp4")
        run(["ffmpeg", "-y", "-f", "lavfi", "-i", f"testsrc2=size=720x1280:rate=30:duration={SECONDS}",
             "-f", "lavfi", "-i", f"sine=frequency=330:duration={SECONDS}", "-shortest",
             "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", src])
        analysis = {"shots": [2.0, 4.0, 6.0], "hints": {"zoomAt": [3.1, 5.2]}, "face": {"median": {"centerX": 0.5, "centerY": 0.4}}}
        outs = {}
        for idx, role in enumerate(dr.ROLES):
            plan = {"archetype": role, "recipe": RECIPES[role], "captionCues": CUES, "hookWord": "Credit", "hookFx": "bar",
                    **EXTRA[role]}
            assert dr.recipe_of(plan, idx) == (role, RECIPES[role]), "recipe was not read exactly"
            out = os.path.join(td, f"{role}.mp4")
            job = {"plan_snapshot": plan, "version_index": idx, "_analysis": analysis}
            renderer.render(src, out, job, td)
            renderer.verify_render(out, expect_audio=True)
            outs[role] = out
        # Fast pace is quicker; calm and steady keep the length.
        lengths = {r: renderer.probe_duration(p) for r, p in outs.items()}
        assert lengths["hype"] < lengths["clean"] - 0.3, lengths
        assert abs(lengths["cinematic"] - SECONDS) < 0.3, lengths
        # Every pair of versions looks clearly different at the same words.
        for t in (1.5, 3.4, 5.0):
            stills = {r: frame(p, t if r != "hype" else t / 1.07) for r, p in outs.items()}
            for a, b in (("clean", "hype"), ("clean", "cinematic"), ("hype", "cinematic")):
                d = diff(stills[a], stills[b])
                assert d > 6, f"{a} and {b} look alike at {t}s (difference {d:.1f})"
        # Cinematic has black letterbox bars; clean has none.
        top = frame(outs["cinematic"], 3.0, "1080x1920")[: 1080 * 200]
        assert sum(top) / len(top) < 12, "cinematic letterbox missing"
        top = frame(outs["clean"], 3.0, "1080x1920")[1080 * 60: 1080 * 200]
        assert sum(top) / len(top) > 40, "clean frame is unexpectedly black at the top"
        # The cinematic mono moment is grey; before it, it has colour.
        def chroma(path, t):
            raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", path, "-frames:v", "1", "-s", "54x96",
                                  "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
            px = [raw[i:i + 3] for i in range(0, len(raw), 3)]
            return sum(max(p) - min(p) for p in px) / len(px)
        assert chroma(outs["cinematic"], 6.8) < 6 < chroma(outs["cinematic"], 3.0), "mono moment missing"
        # The punch-in also works inside the scene-transition graph, and enlarges only while a zoom lasts.
        punch = dr.punch_graph([(1.0, 2.0, 1.12), (3.0, 4.0, 1.25)])
        assert punch.count("scale=") == 1 and "split" not in punch, "every zoom size enlarges the whole video again"
        raw = lambda *vf: subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-vf", ",".join(["scale=1080:1920", *vf, "fps=10:round=near"]), "-an",
                                          "-f", "framemd5", "-"], capture_output=True, text=True, check=True).stdout.splitlines()
        plain, zoomed = raw("null"), raw(punch)
        changed = [float(a.split(",")[2]) / 10 for a, b in zip(plain, zoomed) if a != b]
        assert changed and all(0.85 <= t <= 2.15 or 2.85 <= t <= 4.15 for t in changed), changed
        graph = director_scenes.build_scene_transition_graph(
            ["scale=1080:1920", punch], SECONDS, [4.0], 1.0, "fade")
        run(["ffmpeg", "-y", "-i", src, "-filter_complex", graph[0], "-map", "[vout]", "-f", "null", "-"])
        # Music video: no speed change, flashes on the shots.
        music = {"plan_snapshot": {"archetype": "hype", "recipe": RECIPES["hype"], "captionCues": CUES}, "version_index": 1,
                 "_analysis": analysis, "source": {"music": True}}
        mout = os.path.join(td, "music.mp4")
        renderer.render(src, mout, music, td)
        assert abs(renderer.probe_duration(mout) - SECONDS) < 0.3, "music video changed length"
        flash = frame(mout, 4.03)
        assert sum(flash) / len(flash) > 150, "no flash on the shot change"
        keep = os.getenv("DIRECTOR_RECIPE_STILLS")
        if keep:
            os.makedirs(keep, exist_ok=True)
            for t in (1.5, 3.4, 5.0, 6.8):
                inputs = []
                for r in dr.ROLES:
                    inputs += ["-ss", str(t if r != "hype" else t / 1.07), "-i", outs[r]]
                run(["ffmpeg", "-y", *inputs, "-filter_complex",
                     "[0:v]scale=360:640[a];[1:v]scale=360:640[b];[2:v]scale=360:640[c];[a][b][c]hstack=inputs=3",
                     "-frames:v", "1", os.path.join(keep, f"versions-{t:.1f}s.png")])
    print("PASS: clean, hype and cinematic render with their own look, captions, pace, punch-ins, flashes and frame.")


if __name__ == "__main__":
    main()
