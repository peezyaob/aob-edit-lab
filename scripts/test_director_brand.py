#!/usr/bin/env python3
"""A client's video never carries AOB's gold, burgundy, cream or words; AOB's own video keeps every one of them."""
import importlib.util
import os
import pathlib
import re
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
os.environ["DIRECTOR_RENDER_URL"] = "https://example.invalid/functions/v1/aob-director-render"
os.environ["DIRECTOR_RENDER_TOKEN"] = "synthetic-test-token"
for key, value in (("DIRECTOR_AUTO_CAPTIONS", "0"), ("DIRECTOR_SCENE_TRANSITIONS", "0"),
                   ("DIRECTOR_SUBJECT_FRAMING", "0"), ("DIRECTOR_FINAL_PRESET", "ultrafast")):
    os.environ[key] = value
spec = importlib.util.spec_from_file_location("render_director_jobs", ROOT / "scripts" / "render_director_jobs.py")
renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renderer)
import director_brand as brand  # noqa: E402
import director_recipe as dr  # noqa: E402

AOB = re.compile(r"B89A55|6B2438|F3EBDD|559AB8|38246B|DDEBF3", re.I)
BLUE = {"accent": "#2E9BFF", "main": "#0B3D91", "text": "#EAF4FF"}
HOOKS = ["bar", "behind", "slam", "burst", "card", "replay", "zoom", "split", "count", "typeswap", "stamp", "doodle", ""]
VISUALS = ["step", "sticky", "statement", "scribble", "chatframe", "commentbar", "phonefan", "papercut", "magazine"]
CUES = [{"start": 0.2, "end": 1.8, "text": "Fresh bread every morning"}]
RECIPES = [
    {"look": "warm", "frame": "border", "captions": "top-box", "captionSize": "small", "captionColor": "cream",
     "pace": "steady", "camera": "steady", "transition": "cut"},
    {"look": "natural", "frame": "full", "captions": "word-pop", "captionSize": "large", "captionColor": "gold",
     "pace": "steady", "camera": "steady", "transition": "cut"},
]


def job(palette, **plan):
    source = {} if palette is None else {"palette": palette}
    return {"plan_snapshot": {"hookWord": "BREAD", "captionCues": CUES, **plan}, "version_index": 0, "source": source}


def graph(j):
    """Everything the encoder is told to draw, without encoding."""
    seen = {}

    def keep(cmd, *_a, **_k):
        seen["cmd"] = " ".join(map(str, cmd))
        pathlib.Path(cmd[-1]).write_bytes(b"0" * 20_000)
    real = renderer.run_encode, renderer.probe_duration, renderer.render_budget, renderer._upscale_sharpen, renderer._has_audio_stream
    renderer.run_encode, renderer.probe_duration = keep, lambda *_a: 6.0
    renderer.render_budget, renderer._upscale_sharpen, renderer._has_audio_stream = (lambda *_a: ("ultrafast", 60)), (lambda *_a: []), (lambda *_a: False)
    try:
        with tempfile.TemporaryDirectory() as td:
            renderer.render("synthetic.mp4", os.path.join(td, "out.mp4"), j, td)
            words = "\n".join(p.read_text(encoding="utf-8") for p in sorted(pathlib.Path(td).iterdir()) if p.suffix in (".ass", ".txt"))
            return seen["cmd"].replace(td, "TD") + "\n" + words.replace(td, "TD")
    finally:
        renderer.run_encode, renderer.probe_duration, renderer.render_budget, renderer._upscale_sharpen, renderer._has_audio_stream = real


def every_plan():
    for hook in HOOKS:
        yield {"hookFx": hook, "visuals": VISUALS}
    for family in ("raw", "explainer", "cinematic", "impact", "signature"):
        yield {"renderFamily": family}
    for words in ("bold gold captions", "burgundy captions", "cream captions"):
        yield {"captionStyle": words}
    for recipe in RECIPES:
        yield {"archetype": "clean", "recipe": recipe, "visuals": VISUALS,
               "animations": [{"at": 1, "until": 1.6, "type": "gold-sweep"}, {"at": 2, "until": 2.6, "type": "word-pop", "text": "Fresh"}]}


def main():
    gold = 0
    for plan in every_plan():
        ours, theirs, plain = graph(job(None, **plan)), graph(job(BLUE, **plan)), graph(job({}, **plan))
        gold += bool(AOB.search(ours))
        for name, text in (("client", theirs), ("client without colors", plain)):
            assert not AOB.search(text), (name, plan, AOB.findall(text))
            assert "AOB" not in text and "JOIN THE CONVERSATION" not in text, (name, plan)
        if "visuals" in plan:
            assert "AOB  /  KEY POINT" in ours and "JOIN THE CONVERSATION" in ours, "AOB's own graphics changed"
            assert "2E9BFF" in theirs and "D9D9D9" in plain, plan
    assert gold >= len(HOOKS) + 5, "AOB's own videos lost their colors"

    # Unreadable choices are corrected: dark words, a dark pop color, and ink that suits the note.
    dark = brand.colors_of({"source": {"palette": {"accent": "#101010", "main": "#FFFF00", "text": "#000000"}}})
    assert dark["text"] == "FFFFFF" and dark["pop"] == "FFFFFF" and dark["on_accent"] == "FFFFFF" and dark["on_main"] == "191919", dark
    assert brand.colors_of({"source": {"palette": {"accent": "red; drawbox"}}})["accent"] == "D9D9D9", "a bad code reached the filters"
    assert brand.colors_of({"source": {}}) is None and brand.colors_of({}) is None
    same = ["drawbox=color=0xB89A55@0.9"]
    assert brand.paint(same, None) is same
    # A client whose main color is AOB's gold gets it once, not repainted as the accent.
    swap = brand.colors_of({"source": {"palette": {"accent": "#00FF00", "main": "#B89A55", "text": "#FFFFFF"}}})
    assert brand.paint(["a=0x6B2438 b=0xB89A55"], swap) == ["a=0xB89A55 b=0x00FF00"]
    assert dr.caption_file({"captionCues": []}, RECIPES[0], "/tmp", None, dark) is None

    # Real frames: the note is blue for the client and gold for AOB.
    with tempfile.TemporaryDirectory() as td:
        src = os.path.join(td, "src.mp4")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=540x960:r=24:d=3", "-f", "lavfi", "-i",
                        "sine=frequency=220:duration=3", "-shortest", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", src], check=True)
        px = {}
        for name, palette in (("aob", None), ("client", BLUE)):
            out, work = os.path.join(td, name + ".mp4"), os.path.join(td, name)
            os.makedirs(work)
            renderer.render(src, out, job(palette, archetype="clean", recipe=RECIPES[1], hookFx="slam", visuals=["sticky"]), work)
            raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", "2.4", "-i", out, "-frames:v", "1", "-vf", "crop=8:8:960:360", "-f", "rawvideo",
                                  "-pix_fmt", "rgb24", "-"], check=True, capture_output=True).stdout
            px[name] = [sum(raw[i::3]) / (len(raw) // 3) for i in range(3)]
        assert px["aob"][0] > px["aob"][2] + 50, px
        assert px["client"][2] > px["client"][0] + 100, px
    print("PASS: client videos use the client's colors and none of AOB's; AOB's own videos keep theirs.", px)


if __name__ == "__main__":
    main()
