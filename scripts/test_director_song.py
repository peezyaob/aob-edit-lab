#!/usr/bin/env python3
"""New Lab music videos (2026-12-31), on a made-up song and clips: every run-through inside a long clip is found to the frame, the drop is heard,
and the shots the real planner lays (supabase/functions/_shared/song.ts, run with Node) come out as a wide and a tall file with the lips on time.
`python3 scripts/test_director_song.py [folder]` keeps the two videos and a still of each to look at.
"""
import json
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np

os.environ.setdefault("DIRECTOR_RENDER_URL", "https://example.invalid/functions/v1/aob-director-render")
os.environ.setdefault("DIRECTOR_RENDER_TOKEN", "synthetic-test-token")
os.environ.setdefault("DIRECTOR_FINAL_PRESET", "ultrafast")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import director_song as song  # noqa: E402
import director_songfx as songfx  # noqa: E402
import director_transcription  # noqa: E402
from render_director_jobs import verify_render  # noqa: E402

SR, LENGTH, DROP = 44100, 48.0, 9.6
rng = np.random.default_rng(5)


def make_song():
    """100 beats a minute. Quiet for four bars, then the drop. The same hook, sample for sample, at 19.2 and 38.4."""
    y, beat = np.zeros(int(LENGTH * SR)), 0.6
    n = np.arange(int(0.25 * SR))
    kick, snare = np.sin(2 * np.pi * 55 * n / SR) * np.exp(-n / SR * 12), rng.normal(0, 0.5, len(n)) * np.exp(-n / SR * 25)

    def add(at, sig):
        i = int(round(at * SR))
        y[i:i + len(sig)] += sig[: max(0, len(y) - i)]
    for k in range(int(LENGTH / beat)):
        at, on = k * beat, k * beat >= DROP - 0.01
        add(at, (1.6 if on else 0.12) * (kick if k % 2 == 0 or on and k % 4 == 3 else snare))
        m = np.arange(int(rng.uniform(0.15, beat) * SR))
        add(at + rng.uniform(0, beat / 2), 0.22 * np.sign(np.sin(2 * np.pi * 220 * 2 ** (rng.integers(0, 14) / 12) * m / SR)) * np.minimum(1, m / SR * 30))
    hook = y[int(19.2 * SR): int(28.8 * SR)].copy()
    y[int(38.4 * SR): int(38.4 * SR) + len(hook)] = hook
    return y / (np.abs(y).max() * 1.1)


def phone(y):
    f, fr = np.fft.rfft(y), np.fft.rfftfreq(len(y), 1 / SR)
    y = np.fft.irfft(f * ((fr > 300) & (fr < 5000)), len(y))
    ir = rng.normal(0, 1, int(0.2 * SR)) * np.exp(-np.arange(int(0.2 * SR)) / SR * 14)
    ir[0] = 8
    y = np.fft.irfft(np.fft.rfft(y, 2 * len(y)) * np.fft.rfft(ir, 2 * len(y)))[: len(y)]
    return 0.45 * y / np.abs(y).max() + rng.normal(0, 0.02, len(y))


def write_wav(path, y):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes())


def clip(path, sound, seconds, color, zero=None, size="640x360", fps=24):
    """A plain color. With `zero`, a white bar crosses it every 8 seconds of the SONG, so a frame tells which second was filmed."""
    h = int(size.split("x")[1])
    source = f"color=c={color}:s={size}:r={fps}:d={seconds}"
    if zero is not None:
        source += f"[a];color=c=white:s=24x{h // 10 // 2 * 2}:r={fps}:d={seconds}[b];[a][b]overlay=x='(W-24)*mod(t-({zero})+80\\,8)/8':y=H*0.45:format=yuv420"
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", source]
    if sound is not None:
        write_wav(path + ".wav", sound)
        cmd += ["-i", path + ".wav", "-c:a", "aac"]
    subprocess.run([*cmd, "-c:v", "libx264", "-preset", "ultrafast", "-g", "24", "-pix_fmt", "yuv420p", "-t", str(seconds), path], check=True)
    return path


def frame(path, t, w, h):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", path, "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(h, w, 3).astype(int)


PLANNER = """
import { cleanWork, modeOf } from "./supabase/functions/_shared/room.ts"; import { checkSong, cleanSongHeard, cleanTold, planSong, songPrompt } from "./supabase/functions/_shared/song.ts";
let s = ""; for await (const x of process.stdin) s += x; const { body, answer, way, song } = JSON.parse(s), mode = modeOf("music"), w = cleanWork({ song }, mode), h = cleanSongHeard(body), told = cleanTold(answer, h, w), { plan, laid } = planSong(told, h, w, [], false, way);
console.log(JSON.stringify({ told, plan, checks: checkSong(told, laid, h, w.song, way).map(c => c.says), prompt: songPrompt("T", mode, w, [], h, body.stills.length, null) }));
"""


def check_clones():
    """Two more of the artist step out beside them on the beat, as big as they are and each in their own space, and without other moments that fit the shot stays as filmed."""
    size = (480, 270)

    def filmed(row, count, size=None, rate=None, first=False):  # a gray room and a block for a person, whose color tells the second
        w, h = size or (480, 270)
        for k in range(count if not rate else int(count / 24 * rate) + 2):
            im = np.full((h, w, 3), 90, np.uint8)
            im[int(h * 0.3):, int(w * 0.42):int(w * 0.58)] = (0, 0, 200 if row["sync"] else 255)
            yield im

    def cut(im, box=None, sure=False):
        m = (im[..., 2] > 150).astype(np.float32)
        y, x = np.nonzero(m)
        return (m, None, (None, None, None)) if not len(x) else (m, (x.min(), y.min(), x.max() + 1, y.max() + 1), (float(x.mean()), y.min() + 0.1 * len(im), 0.1 * len(im)))
    real, songfx.cutout, songfx.fine, songfx.can_cut = (songfx.cutout, songfx.fine, songfx.can_cut), cut, lambda im, rough, box: rough, lambda: True
    try:
        cutter = song.Cutter([{"seconds": 40.0, "size": (1920, 1080), "fps": 24}], 24, size, [], None, 0, False, [])
        cutter.frames = filmed
        row, e = {"clip": 0, "from": 12.0, "sync": True, "zoom": 1, "speed": 1}, {"id": "clones", "start": 5.0, "end": 7.0, "hits": [5.5, 6.0]}
        out = list(cutter.shot(row, 48, 5.0, 1, [e], None, None))
        wide = [int((f[200, :, 2] > 180).sum()) for f in out]
        assert len(out) == 48 and all(f.shape == (270, 480, 3) for f in out)
        assert wide[6] < 90 and wide[20] > wide[6] * 1.6 and wide[40] > wide[6] * 2.4, wide
        assert (out[40][200, 235:245, 2] == 200).all(), "the artist stays in front"
        assert (out[40][268, :, 2] > 180).sum() > wide[6] * 2.4, "nobody floats above the lower edge"
        row_of = (out[40][200, :, 2] > 180).astype(int)
        assert (np.diff(np.concatenate([[0], row_of, [0]])) == 1).sum() == 3, "three people with room between them"
        tall = song.Cutter([{"seconds": 40.0, "size": (1920, 1080), "fps": 24}], 24, (270, 480), [], None, 0, False, [])
        tall.frames = filmed
        up = list(tall.shot(row, 48, 5.0, 1, [e], None, None))
        assert all(f.shape == (480, 270, 3) for f in up) and up[2][5].mean() > 50 and not up[40][5].any() and not up[40][-5].any() and up[40][240].mean() > 50, "a tall video opens up between black bars"
        assert [[round(v, 1) for v in songfx.places(m, 200, 1920)] for m in (960, 400, 100)] == [[-652.8, 652.8], [625.6, 1251.2], [775.6, 1551.2]] and not songfx.places(540, 600, 1080)
        cutter.clips[0]["seconds"] = 3.0
        assert all((a == b).all() for a, b in zip(cutter.shot({**row, "from": 0.5}, 48, 5.0, 1, [e], None, None), filmed(row, 48))), "nothing to copy from: the shot stays as it was filmed"
    finally:
        songfx.cutout, songfx.fine, songfx.can_cut = real


def check_effects():
    """Every effect he picked changes the picture, keeps its size, never fails and always draws the same thing."""
    y, x = np.mgrid[0:270, 0:480]
    scene = np.stack([x % 256, y % 256, (x + y) % 256], -1).astype(np.uint8)
    real, songfx.person = songfx.person, lambda im, _b=None: ((((np.mgrid[0:im.shape[0], 0:im.shape[1]][1] / im.shape[1] - 0.5) ** 2) < 0.02).astype(np.float32)[..., None], None)
    try:
        for pic in (scene, scene.transpose(1, 0, 2).copy()):
            size = pic.shape[1::-1]
            for name, draw in songfx.FX.items():
                e = {"id": name, "start": 10.0, "end": 11.0, "at": 10.5, "hits": [10.0, 10.5], "word": "BLOCK"}
                runs = []
                for _ in range(2):
                    shot = songfx.Shot(size, 24, 10.0, 11.0, 1, lambda: np.roll(pic, 40, 1), np.roll(pic, 90, 1))
                    runs.append([draw(np.roll(pic, k * 3, 1).copy(), 10 + k / 24, e, shot) for k in range(24)])
                assert all(f.shape == pic.shape and f.dtype == np.uint8 for f in runs[0]), name
                assert any(np.abs(f.astype(int) - np.roll(pic, k * 3, 1)).mean() > 2 for k, f in enumerate(runs[0])), f"{name} does nothing"
                assert all((a == b).all() for a, b in zip(*runs)), f"{name} isn't the same twice"
            assert songfx.panels([np.full((h, w, 3), 200, np.uint8) for w, h in [songfx.panel_size(size)] * 3], 11, 10, 0.5, size).mean() > 190
        plain = songfx.Shot((480, 270), 24, 10.0, 11.0)
        assert all((songfx.whip(scene, t, {"at": 10.0}, plain) == scene).all() for t in (9.9, 10.1)), "a whip with no neighbour leaves the shot alone"
        ramp = [int(f[0, 0, 0]) for f in songfx.ramped((np.full((4, 4, 3), k, np.uint8) for k in range(200)), 60, 2.0, 48, 24)]
        steps = np.diff(ramp)
        assert len(ramp) == 48 and steps.min() >= 0 and steps[2:10].mean() > 3 * steps[20:32].mean() and steps[-6:].mean() > 3 * steps[20:32].mean(), ramp
    finally:
        songfx.person = real
    check_clones()
    beat = np.zeros(11025 * 6, np.float32)
    n = np.arange(2200) / 11025
    for k in range(8):
        beat[int((0.5 + k * 0.6) * 11025):][:2200] += (np.sin(2 * np.pi * 55 * n) * np.exp(-n * 14)).astype(np.float32)
    kicks = songfx.kicks_in(beat, 11025, 1.0, 4.0)
    assert len(kicks) == 5 and all(abs((k - 0.5) / 0.6 - round((k - 0.5) / 0.6)) * 0.6 < 0.04 for k in kicks), kicks


def main():
    check_effects()
    keep = sys.argv[1] if len(sys.argv) > 1 else None
    if not keep or "small" in sys.argv:  # a quarter of the picture says as much about the timing, sooner
        song.SIZES = {"wide": (960, 540), "tall": (540, 960)}
    with tempfile.TemporaryDirectory() as td:
        made = make_song()
        path = os.path.join(td, "song.wav")
        write_wav(path, made)
        out = lambda n: os.path.join(td, n)
        noise = lambda s: rng.normal(0, 0.03, int(s * SR))
        # One long clip: 3 seconds of nothing, the whole song, 5 seconds of nothing, then the song again from its middle.
        long = np.concatenate([noise(3), phone(made), noise(5), phone(made[int(20 * SR):])])
        clips = [clip(out("a.mp4"), long, round(len(long) / SR, 2), "0x803020", 3), clip(out("b.mp4"), np.concatenate([noise(1.5), phone(made)]), 49.5, "0x205080", 1.5, size="360x640"),
                 clip(out("c.mp4"), None, 9, "0x207030", fps=60), clip(out("d.mp4"), noise(8), 8, "0x707020"), clip(out("e.mp4"), noise(7), 7, "0x602070", size="1280x720")]

        # The speech reader isn't here: words are given, a little wrong, as it hears a song.
        said = [{"start": 9.7 + i * 0.4, "end": 10.0 + i * 0.4, "text": t} for i, t in enumerate("made up words for this test song another line that nobody ever raps".split())]
        director_transcription.transcribe_audio = lambda _p, sung=False: {"words": said, "cues": director_transcription.group_word_timestamps(said)}
        lyrics = "[Verse 1]\nMade up words for this test song\nAnother line that nobody ever raps\n"
        asked = []

        def ask(body):
            asked.append(body)
            answer = {"drop": 9.5, "sections": [{"bar": 1, "part": "title", "pace": "steady", "takes": [], "away": "lots", "why": ""}, {"bar": 5, "part": "verse1", "pace": "steady", "takes": [1, 3], "away": "some", "why": ""},
                                                {"bar": 9, "part": "hook", "pace": "fast", "takes": [2, 1, 3], "away": "some", "why": ""}], "rolls": [], "hard": [2], "reel": {"bar": 9, "until": 14, "why": ""}, "look": "film", "effects": [{"effect": e, "at": t, "word": "", "why": ""} for e, t in (("whip", 14.4), ("panels", 24), ("zoomchain", 29.5), ("shake", 33.7), ("bars", 0), ("grain", 0))], "note": "", "missing": ""}
            told = json.loads(subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", PLANNER], cwd=os.path.dirname(HERE), text=True, check=True, stdout=subprocess.PIPE,
                                             input=json.dumps({"body": body, "answer": answer, "way": body["way"], "song": {"artist": "Test Artist", "title": "Made up song", "words": lyrics, "show": "all"}})).stdout)
            asked.append(told)
            return {"plan": told["plan"]}

        drawn, cut_fx = [], song.Cutter.cut_fx

        def watched(self, row, name, frames, start, shown, begin, n, events, *rest):
            tail = cut_fx(self, row, name, frames, start, shown, begin, n, events, *rest)
            drawn.append((row, frames, {e["id"] for e in events} | ({"panels"} if row.get("panels") else set())))
            return tail
        song.Cutter.cut_fx = watched
        kept, copy = {}, lambda a, b: __import__("shutil").copyfile(a, b)
        for way, size in enumerate(song.SIZES.values()):
            file, work = out(f"out{way}.mp4"), tempfile.mkdtemp(dir=td)
            job = {"id": "j", "content_video_id": "v", "source": {"join": {"song": path, "parts": clips}}, "plan_snapshot": {"room": "p", "lyrics": lyrics}}
            assert song.make(job, file, work, kept, td, lambda b: ask({**b, "way": way}), copy, lambda _s: None) == size
            body, told = asked[-2:]
            plan, spans = told["plan"], [c["spans"] for c in body["clips"]]
            if not way:
                print("takes", spans, "drops", body["song"]["drops"], "bar", body["song"]["bars"][:3])
                assert [len(s) for s in spans] == [2, 1, 0, 0, 0], spans
                for got, zero in ((spans[0][0], 3), (spans[0][1], 36), (spans[1][0], 1.5)):  # song second = clip second - zero
                    assert abs(got["at"] - (got["start"] - zero)) < 1 / 48, (got, zero)
                assert spans[0][0]["end"] > 49 and spans[0][1]["start"] < 58, "the whole take, not only its middle"
                assert abs(body["song"]["drops"][0] - DROP) < 0.35, body["song"]["drops"]
                assert [l["text"] for l in body["song"]["lines"]] == ["Made up words for this test song", "Another line that nobody ever raps"] and body["song"]["lines"][1]["cues"][0]["start"] > 12
                assert {s["clip"] for s in body["stills"]} == {1, 2, 3, 4, 5} and [c["tall"] for c in body["clips"]] == [False, True, False, False, False]
                assert any("clip 2 upright" in c for c in told["checks"]), told["checks"]
            frames = verify_render(file, expect_audio=True, size=size)
            assert abs(frames / 24 - (plan["to"] - plan["from"])) < 0.05, frames
            if keep:
                copy(file, os.path.join(keep, f"song-{'tall' if way else 'wide'}.mp4"))
            seen = 0
            for row in plan["rows"]:
                if not row["sync"] or row["clip"] != 0 or row["zoom"] != 1 or way or row.get("panels") or any(e["start"] < row["end"] and e["end"] > row["start"] for e in plan["fx"] if e["id"] not in ("bars", "grain")):
                    continue
                t = round((row["start"] + row["end"]) * 12) / 24  # a whole frame
                bright = np.flatnonzero(frame(file, t - 0.01, *size)[size[1] // 2].min(axis=1) > 140)
                want = ((t + (33 if row["from"] > 56 else 0)) % 8) / 8 * (640 - 24) * size[0] / 640 + 12 * size[0] / 640
                want = size[0] / 2 + (want - size[0] / 2) * 1.012  # film grain moves the picture a hair, so it is a hair bigger
                if not 0.05 < want / size[0] < 0.95:  # half out of the picture
                    continue
                if keep:
                    print(f"lips {(bright.mean() - want) / size[0] * 8:+.3f} s", end=" ")
                assert len(bright) and abs(bright.mean() - want) < size[0] / 8 * 0.07, (row, bright.mean() if len(bright) else None, want)
                seen += 1
            assert way or seen >= 3, "no synced shot was checked"
            # The song comes out as it went in.
            heard = song._audio(file)
            part = song._audio(path)[int(plan["from"] * 11025):][:len(heard)]
            n = min(len(heard), len(part)) - 6000
            assert np.corrcoef(heard[3000:n], part[3000:n])[0, 1] > 0.98, "the sound moved or changed"
            if keep:
                for name, t in (("title", 1.2), ("words", 11 if not way else 1.5), ("hard", 13 if not way else 5)):
                    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", file, "-frames:v", "1", os.path.join(keep, f"{'tall' if way else 'wide'}-{name}.jpg")], check=True)
            made, asked_for = set().union(*(d[2] for d in drawn)), {e["id"] for e in plan["fx"]} - {"bars", "grain"}
            assert asked_for <= made and (way or asked_for == {"whip", "panels", "zoomchain", "shake"}), (asked_for, made)
            assert frame(file, 5, *size)[:4].max() < 40 and frame(file, 5, *size)[-4:].max() < 40, "the bars stay"
            drawn.clear()
        song.Cutter.cut_fx = cut_fx
        # A shot that goes through the effects comes out in the same colors as one that doesn't.
        look, _grain = songfx.look_filters("dark", td)
        color = [{"url": clip(out("color.mp4"), None, 2, "0xB07040"), "seconds": 2.0, "size": (640, 360), "fps": 24.0, "color": "", "own": "", "lut": None, "look": {"faces": []}}]
        cutter = song.Cutter(color, 24, (640, 360), look, None, 0, False, ["-preset", "ultrafast", "-crf", "12"])
        row = {"clip": 0, "from": 0.2, "speed": 1, "sync": False, "start": 0, "end": 1}
        cutter.cut(row, out("p.mp4"), 24, 0, False)
        cutter.cut_fx(row, out("q.mp4"), 24, 0, False, 0, 0, [], None, None)
        a, b = (frame(out(n), 0.5, 640, 360) for n in ("p.mp4", "q.mp4"))
        assert np.abs(a - b).mean() < 1.5, (a[180, 320], b[180, 320])
        assert len(kept) == 1, "the clips were looked at twice"
    print("Music video test passed.")


if __name__ == "__main__":
    main()
