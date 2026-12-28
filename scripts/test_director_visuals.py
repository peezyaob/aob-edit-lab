#!/usr/bin/env python3
"""Every graphic draws its own picture from real words, one at a time, off the face and captions, and never stops a render."""
import contextlib
import io
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
os.environ.setdefault("DIRECTOR_RENDER_URL", "https://example.invalid/functions/v1/aob-director-render")
os.environ.setdefault("DIRECTOR_RENDER_TOKEN", "synthetic-test-token")
import director_brand as brand  # noqa: E402
import director_recipe as dr  # noqa: E402
import director_visuals as dv  # noqa: E402

CUES = [{"start": i * 2.0, "end": i * 2.0 + 1.9, "text": t} for i, t in enumerate(
    ["Fresh bread every morning,", "and the oven never cools.", "Knead it twice.", "Let it rest an hour.", "Then bake it hot."] * 8)]
FACE = {"face": {"median": {"x": .32, "y": .2, "w": .36, "h": .22}}}
REC = {**dr.DEFAULTS["clean"], "captions": "lower-clean", "captionSize": "medium"}
WORDS = {"text": "Bake the bread hot", "items": ["Old cold oven", "Hot new oven", "Good bread"]}


def quiet(fn, *a, **k):
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        out = fn(*a, **k)
    return out, said.getvalue()


def drawn(plan, tempdir, **k):
    out, said = quiet(dv.graphics, {"captionCues": CUES, "hookWord": "BREAD", **plan}, tempdir, **{"duration": 60, "analysis": FACE, "rec": REC, **k})
    path = pathlib.Path(tempdir) / "graphics.ass"
    return out, said, path.read_text(encoding="utf-8") if out["filters"] and path.exists() else ""


def spoken(ass):
    """The words in the file, without tags and shapes."""
    lines = [x.split(",", 9)[9] for x in ass.splitlines() if x.startswith("Dialogue:")]
    return " ".join(re.sub(r"\{[^}]*\}", "", x) for x in lines if not re.search(r"\\p[1-9]", x))


def test_catalog_matches():
    text = (ROOT / "app/src/lib/catalog.ts").read_text(encoding="utf-8")
    ids = re.findall(r'\["([a-z]+)","[^"]+","[^"]+"\]', text[text.index("export const VIS"):text.index("export const NOT_IN_RENDERS")])
    drawn_ = set(dv.SCENES) | set(dv.REEL)  # the reel effects are drawn by director_reelfx.py
    assert set(ids) == drawn_ and len(ids) == 44, set(ids) ^ drawn_
    tools = {t["id"][7:]: t["status"] for t in json.loads((ROOT / "docs/director-4/tool-registry.json").read_text())["tools"] if t["id"].startswith("visual.")}
    assert tools == dict.fromkeys(ids, "working"), tools


def test_schedule():
    plan = {"captionCues": CUES, "visuals": list(dv.SCENES)[:8], "moments": [{"at": 10, "until": 14, "visual": "step"}, {"at": 13, "until": 16, "visual": "checklist"},
            {"at": "x", "until": 3, "visual": "step"}, None, {"at": 20, "until": 22, "visual": "pullback"}]}
    for length in (6, 9, 15, 60, 90):
        rows, _ = quiet(dv.schedule, plan, length)
        assert all(a >= 1.2 and b <= length and b - a >= 0.7 for _v, a, b, _m in rows), (length, rows)
        assert all(x[2] <= y[1] + 0.001 for x, y in zip(rows, rows[1:])), ("overlap", length, rows)
    rows, _ = quiet(dv.schedule, plan, 60)
    assert {r[0] for r in rows} == set(plan["visuals"]) and ("step", 10.0, 13.0) in [r[:3] for r in rows], rows
    assert all(3 <= b - a <= 3.6 for v, a, b, _m in rows if v not in ("step", "checklist")), rows
    assert quiet(dv.schedule, {}, 60)[0] == [] and quiet(dv.schedule, {"visuals": ["nope"]}, 60)[0] == []
    long, _ = quiet(dv.schedule, {"visuals": ["statement"], "moments": [{"at": 5, "until": 12, "visual": "statement"}]}, 60)
    assert long[0][2] == 9, "a full-screen line stayed over the picture too long"


def test_every_graphic(td):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=270x480:rate=10:duration=12", "-pix_fmt", "yuv420p", f"{td}/src.mp4"], check=True)
    looks, blank = {}, brand.palette(None)
    for name in dv.SCENES:
        plan = {"visuals": [name], "moments": [{"at": 5, "until": 8.5, "visual": name, **WORDS}]}
        out, said, ass = drawn(plan, td, source=f"{td}/src.mp4")
        assert [w[0] for w in out["windows"]] == [name], (name, said)
        looks[name] = re.sub(r"\d+:\d\d:\d\d\.\d\d", "", ass)
        lines = [x for x in ass.splitlines() if x.startswith("Dialogue:")]
        assert len({x.split(",")[1] for x in lines}) >= 5, (name, "does not move")
        assert all("0:00:04.9" <= x.split(",")[1] and x.split(",")[2] <= "0:00:08.60" for x in lines), (name, "outside its time")
        y0, y1 = out["windows"][0][3]
        if (y0, y1) != (0, 1920) and name != "magazine":
            assert y0 >= 200 and y1 <= 1920 - 340, (name, y0, y1)
            head, band = out["head"], dv.caption_band({"captionCues": CUES}, REC, None, 5, 8.5, 0)
            assert y0 >= head[3] - 1 or y1 <= head[1] + 130, (name, "on the face", (y0, y1), head)
            assert not band or y1 <= band[0] + 1 or y0 >= band[1] - 1, (name, "on the captions", (y0, y1), band)
        client, _, theirs = drawn(plan, td, source=f"{td}/src.mp4", colors=brand.colors_of({"source": {"palette": {"accent": "#2E9BFF", "main": "#0B3D91", "text": "#EAF4FF"}}}))
        assert client["windows"] and "AOB" not in spoken(ass) + spoken(theirs), name
        assert not re.search(r"559AB8|38246B|DDEBF3", theirs, re.I), (name, "AOB's colors in a client's video")
    assert len(set(looks.values())) == len(dv.SCENES) and blank


def test_only_real_words(td):
    said = set(re.findall(r"[a-z0-9]+", " ".join(c["text"] for c in CUES).lower())) | {"bread"} | {str(n) for n in range(1, 13)}
    for name in dv.SCENES:
        if name in ("pullback",):
            continue
        out, note, ass = drawn({"visuals": [name]}, td)
        assert out["windows"], (name, note)
        extra = {w for w in re.findall(r"[a-z0-9]+", spoken(ass).lower().replace("\\h", " ").replace("\\n", " ")) if not any(x.startswith(w) for x in said)}
        assert not extra, (name, "words nobody said", extra)
    out, note = quiet(dv.graphics, {"visuals": ["checklist", "papercut"]}, td, duration=20, analysis=None, rec=REC)
    assert [w[0] for w in out["windows"]] == ["papercut"] and "no words" in note, (out, note)


def test_words_and_shortening():
    w = dv.Words({}, {"captionCues": [{"start": 5, "end": 6, "text": "Send it today"}, {"start": 6, "end": 7, "text": "That is the move"}]}, 5, 8)
    assert w.title == "Send it today", w.title  # two separate thoughts aren't run together
    w = dv.Words({}, {"captionCues": CUES}, 0, 4)
    assert w.title == "Fresh bread every morning, and the oven never cools", w.title
    assert dv.short("one two three", 9) == "one two" and len(dv.clean("x" * 90, 60)) == 60


def test_odd_characters_and_failures(td):
    odd = {"at": 5, "until": 8, "visual": "checklist", "text": "It's 50%, right: \"now\" {x} \\N", "items": ["a:b;c \\ d", "[in] = 'out'", "{\\b1}100%"]}
    out, note, ass = drawn({"visuals": ["checklist"], "moments": [odd]}, td)
    assert out["windows"], note
    assert "{\\b1}100" not in ass, "a viewer's word reached the file as a command"
    for bad in ({"visuals": 7}, {"visuals": ["step"], "moments": 3}, {"visuals": ["step"], "moments": [{"at": 5, "until": 8, "visual": "step", "items": {"a": 1}, "text": 9}]}, {"visuals": ["step"], "captionCues": [{"text": None}]}):
        quiet(dv.graphics, bad, td, duration=20)
    keep = dv.SCENES["step"], dv._works
    try:
        dv.SCENES["step"] = lambda _s: 1 / 0
        out, note, _ = drawn({"visuals": ["step", "sticky"]}, td)
        assert [w[0] for w in out["windows"]] == ["sticky"] and "Graphic skipped (step" in note, note
        dv._works = lambda _f: (_ for _ in ()).throw(RuntimeError("refused"))
        out, note, _ = drawn({"visuals": ["sticky"]}, td)
        assert out["filters"] == [] and "rendering without them: refused" in note, note
    finally:
        dv.SCENES["step"], dv._works = keep


def test_plain_font(td):
    code = ("import sys,json; sys.path.insert(0, %r); import director_visuals as dv; d=%r; "
            "print(json.dumps(len(dv.graphics({'visuals':['checklist','statement'],'hookWord':'BREAD'}, d, duration=20)['windows']))); print('Inter' in open(d+'/graphics.ass').read())") % (str(ROOT / "scripts"), td)
    out = subprocess.run([sys.executable, "-c", code], env={**os.environ, "DIRECTOR_PLAIN_FONT": "1"}, capture_output=True, text=True, check=True).stdout.split("\n")
    assert out[-3:-1] == ["2", "False"], out


def test_hooks_and_pops(td):
    for effect in dv.HOOKS:
        assert quiet(dv.hook_opener, effect, {"hookWord": "BREAD"}, td)[0], effect
    assert dv.hook_opener("nope", {"hookWord": "BREAD"}, td) is None and dv.hook_opener("zoom", {}, td) is None
    path = pathlib.Path(td) / "pops.ass"
    line = "Dialogue: 0,0:00:0{},0:00:0{},Pop,,0,0,0,,WORD"
    path.write_text("\n".join([line.format("2.00", "3.00"), line.format("6.00", "7.00")]))
    quiet(dv.clear_pops, str(path), {"windows": [("statement", 5, 8, (0, 1920))], "head": (300, 300, 700, 800)})
    assert path.read_text().count("WORD") == 1 and "0:00:02.00" in path.read_text()


def opened(effect, hook, td, until=None, **more):
    plan = {"hookWord": hook, "captionCues": CUES, **more.pop("plan", {})}
    out, said = quiet(dv.hook_opener, effect, plan, td, more.pop("colors", None), analysis=FACE, until=until, **more)
    return out, said, (pathlib.Path(td) / "hook.ass").read_text(encoding="utf-8")


def test_hook_openings(td):
    """Each opening is its own moving picture with only the hook's words, inside the safe area, off the face and gone by 3.2 seconds."""
    looks, blue = {}, brand.colors_of({"source": {"palette": {"accent": "#2E9BFF", "main": "#0B3D91", "text": "#EAF4FF"}}})
    head = dv.face_box(FACE)
    for effect in dv.HOOKS:
        for hook in ("WHY BREAD GOES STALE", "BREAD", "THE BEST BREAD IN TOWN X"):
            for until in (None, 1.2):
                out, said, ass = opened(effect, hook, td, until)
                assert out, (effect, hook, until, said)
                lines = [x for x in ass.splitlines() if x.startswith("Dialogue:")]
                assert len({x.split(",")[1] for x in lines}) >= 5, (effect, "does not move")
                assert all(x.split(",")[2] <= ("0:00:03.20" if until is None else "0:00:01.20") for x in lines), (effect, "stays too long")
                extra = set(re.findall(r"\w+", spoken(ass).upper())) - set(hook.split()) - ({"1", "2", "3"} if effect == "count" else set())
                assert not {w for w in extra if not any(x.startswith(w) for x in hook.split())}, (effect, "words that aren't the hook", extra)
        out, _, ass = opened(effect, "WHY BREAD GOES STALE", td)
        looks[effect] = re.sub(r"\d+:\d\d:\d\d\.\d\d", "", ass)
        if effect in ("zoom", "behind"):  # one flies past the camera; the other's big see-through word stands at head height
            continue
        rested = [x for x in ass.splitlines() if x.startswith("Dialogue:") and x.split(",")[1] <= "0:00:02.60" < x.split(",")[2] and not re.search(r"\\p[1-9]", x)]
        assert rested and "STALE" in " ".join(rested), (effect, "the hook is not up at 2.6 seconds")
        for x in rested:
            px, py = (float(v) for v in re.search(r"\\pos\(([-\d.]+),([-\d.]+)\)", x).groups())
            assert 60 <= px and 220 <= py <= 1570 and (py < head[1] or py > head[3] + 20), (effect, "outside the safe area or on the face", px, py)
        theirs = opened(effect, "WHY BREAD GOES STALE", td, colors=blue)[2]
        assert not re.search(r"559AB8|38246B|DDEBF3", theirs, re.I) and re.search("FF9B2E|913D0B", theirs), (effect, "not in the client's colors")
    assert looks.pop("replay") == looks["card"], "with no video to show, replay is the hook card"
    assert len(set(looks.values())) == len(dv.HOOKS) - 1


def test_what_each_opening_promises(td):
    at = lambda ass, sec: " ".join(re.sub(r"\{[^}]*\}", "", x.split(",", 9)[9]) for x in ass.splitlines() if x.startswith("Dialogue:") and not re.search(r"\\p[1-9]", x)
                                   and x.split(",")[1] <= f"0:00:0{sec:.2f}" < x.split(",")[2])
    ass = opened("slam", "WHY BREAD GOES STALE", td)[2]
    for i, word in enumerate("WHY BREAD GOES STALE".split()):
        assert set(at(ass, i * 0.52 + 0.3).split()) == {word}, ("slam shows one word at a time", at(ass, i * 0.52 + 0.3))
    assert at(opened("doodle", "WHY BREAD GOES STALE", td)[2], 0.2).strip(), "the first line of the note waits for the last one"
    ass = opened("count", "STALE BREAD", td)[2]
    assert [re.findall(r"\d", at(ass, t))[0] for t in (0.3, 1.0, 1.7)] == ["3", "2", "1"] and not re.findall(r"\d", at(ass, 2.8))
    ass = opened("count", "3 BREAD MISTAKES", td)[2]
    assert [re.findall(r"(?<!\S)\d(?!\S)", at(ass, t)).count(n) >= 1 for t, n in ((0.3, "1"), (1.0, "2"), (1.7, "3"))] == [True] * 3
    fonts = {f for x in opened("typeswap", "BREAD", td)[2].splitlines() for f in re.findall(r"\\fn[^\\]+\\b\d+\\i\d", x)}
    assert len(fonts) >= 4, fonts
    pair = {"visuals": ["beforeafter"], "moments": [{"at": 9, "until": 12, "visual": "beforeafter", "items": ["Old cold oven", "Hot new oven"]}]}
    said = spoken(opened("split", "BREAD", td, plan=pair)[2])
    assert "cold" in said and "Hot" in said, said
    assert set(spoken(opened("split", "BREAD", td)[2]).split()) == {"BREAD"}, "a made-up before and after"


def test_replay_is_a_real_later_moment(td):
    """Blue first, red later: the card shows red, the live start is blue, and the length and the sound stay."""
    import render_director_jobs as renderer
    src, out = f"{td}/two.mp4", f"{td}/replay.mp4"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=270x480:r=30:d=5", "-f", "lavfi", "-i", "color=c=red:s=270x480:r=30:d=5", "-f", "lavfi", "-i", "sine=frequency=220:duration=10",
                    "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]", "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", src], check=True)
    for effect, early in (("replay", "red"), ("burst", None)):
        film = quiet(dv.hook_opener, effect, {"hookWord": "BREAD"}, td, source=src, duration=10)[0]
        assert len(film) == 2 and "movie=" in film[0], effect
        job = {"plan_snapshot": {"hookWord": "BREAD", "hookFx": effect, "captionCues": [{"start": 0.2, "end": 1.8, "text": "Fresh bread"}], "archetype": "clean", "recipe": {**REC, "camera": "steady", "transition": "cut"}}, "version_index": 0, "source": {}}
        quiet(renderer.render, src, out, job, td)
        dot = lambda t: subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", out, "-frames:v", "1", "-vf", "crop=20:20:530:500,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], check=True, capture_output=True).stdout
        if early:
            r, _g, b = dot(0.5)
            assert r > b + 80, (effect, "the card does not show the later moment", r, b)
        r, _g, b = dot(2.4)
        assert b > r + 80, (effect, "it never cut back to the live start", r, b)
        assert abs(renderer.probe_duration(out) - renderer.probe_duration(src)) < 0.12, effect
        quiet(renderer.verify_render, out, expect_audio=True)
    # A big popped word set for the same seconds is moved off the opening title, or left out.
    plan = {"hookWord": "BREAD", "hookFx": "slam", "archetype": "clean", "recipe": {**REC, "camera": "steady", "transition": "cut"}, "animations": [{"at": 1, "until": 1.6, "type": "word-pop", "text": "fresh"}]}
    quiet(renderer.render, src, out, {"plan_snapshot": plan, "version_index": 0, "source": {}, "_analysis": FACE}, td)
    top, low = quiet(dv.hook_opener, "slam", plan, td, analysis=FACE, source=src, duration=10)[0].area
    popped = [x for x in (pathlib.Path(td) / "captions.ass").read_text().splitlines() if ",Pop,," in x and x.startswith("Dialogue")]
    ys = [float(re.search(r"\\pos\(540,(\d+)\)", x).group(1)) for x in popped]
    assert all(y + 85 < top or y - 85 > low for y in ys), ("a popped word on the title", ys, (top, low))
    short = quiet(dv.hook_opener, "replay", {"hookWord": "BREAD"}, td, source=src, duration=6)[0]
    assert len(short) == 1, "a very short video has no later moment to show"
    broken, note = quiet(dv.hook_opener, "replay", {"hookWord": "BREAD"}, td, source=f"{td}/missing.mp4", duration=30)
    assert broken is None and "plain one" in note, note


def test_several_moments_stay_small_in_memory(td):
    """The wall opened a 1080p video eight times at full tilt, took 2.4 GB and killed the worker (Rain - Ju, 2026-12-24)."""
    src, seen, run = f"{td}/long.mp4", [], subprocess.run
    run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=270x480:r=30:d=9", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", src], check=True)
    dv.subprocess.run = lambda cmd, *a, **k: (seen.append(cmd), run(cmd, *a, **k))[1]
    try:
        assert os.path.getsize(dv._wall(src, 8.0, td, 0, "6B2438", [])) > 5000
        quiet(dv.hook_opener, "burst", {"hookWord": "BREAD"}, td, source=src, duration=9)
    finally:
        dv.subprocess.run = run
    several = [c for c in seen if c.count(src) > 1]
    assert len(several) == 2, "the wall and the burst both read several moments"
    for cmd in several:
        for i in [i for i, x in enumerate(cmd) if x == src]:
            before = cmd[:i][-9:]
            assert before[before.index("-threads") + 1] == "1" and "-t" in before, cmd


def test_steps_and_swaps():
    for text, want in {"Step 2: Call them": (2, "Call them"), "step 3 send it": (3, "Send it"), "#4 Wait": (4, "Wait"), "2. Call them": (2, "Call them"), "1) call": (1, "Call"), "Step 5": (5, ""), "Step 1 of 3": (1, ""), "Step 1 of 3: Pull reports": (1, "Pull reports"), "Step 2 of 10 letters": (2, "Letters"),
                       "3.5% rate drop": (7, "3.5% rate drop"), "10,000 points": (7, "10,000 points"), "24/7 support": (7, "24/7 support"), "30 days left": (7, "30 days left"),
                       "2024 rules": (7, "2024 rules"), "Step 3.5 up": (7, "Step 3.5 up")}.items():
        assert dv._numbered(text, 7) == want, (text, dv._numbered(text, 7))
    swap = lambda text: dv._swap(dv.Words({"text": text}, {}, 0, 0))
    for word in ("only", "just", "simply", "merely"):
        assert swap(f"It is not {word} fast but safe") is None, word
    assert swap("Stop waiting, start asking") == ("waiting", "asking") and swap("A letter instead of a call") == ("a call", "A letter")
    for text in ("I'm not a lawyer but I know this works", "This is not legal advice but it got my file fixed", "Do not stop posting, start batching", "Don't stop posting, start batching", "Never stop posting, start batching"):
        assert swap(text) is None, text
    with tempfile.TemporaryDirectory() as td:
        end = lambda effect: quiet(dv.hook_opener, effect, {"hookWord": "BREAD"}, td)[0].windows
        assert end("zoom") == [("hook", 0, 1.5, (0, 1920))] and end("slam")[0][2] == 3.2, "a popped word is free again once the opening is over"


def main():
    test_steps_and_swaps()
    test_catalog_matches()
    test_schedule()
    test_words_and_shortening()
    with tempfile.TemporaryDirectory() as td:
        test_every_graphic(td)
        test_only_real_words(td)
        test_odd_characters_and_failures(td)
        test_plain_font(td)
        test_hooks_and_pops(td)
        test_hook_openings(td)
        test_what_each_opening_promises(td)
        test_replay_is_a_real_later_moment(td)
        test_several_moments_stay_small_in_memory(td)
    print(f"PASS: {len(dv.SCENES)} graphics each draw their own moving picture, one at a time, off the face and captions, in real words, and a failure never stops a render.")


if __name__ == "__main__":
    main()
