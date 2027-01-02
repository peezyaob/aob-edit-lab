"""The sounds and effects the Director placed by itself (Peezy, 2026-12-30: "I want the director to place them by hisself").

room-cut decides what and when (supabase/functions/_shared/touches.ts); every time is already a second of the finished cut. The same code the
editor uses draws and plays them: worker/fx/draw.ts runs app/src/lib/reelfx.ts and soundfx.ts, so a finished video matches the editor.

One that can't be made is left out and named in `missed`, so the Lab never shows it as placed. The video renders either way.
"""
import json
import os
import shutil
import subprocess

import director_reelfx as rf
import director_visuals as dv

W, H = dv.W, dv.H
HERE = os.path.dirname(os.path.abspath(__file__))
DRAW = os.path.join(os.path.dirname(HERE), "worker", "fx", "draw.ts")
WORDS = {"word-slam", "one-word", "typewriter", "marker", "underline", "circle-it", "letter-drop", "wave", "decode", "gold-shine", "fill-up", "line-reveal", "neon", "glitch-words",
         "ticker", "count-up", "cross-out", "cut-paper"}
#: Drawn over the captions, as in the editor. Everything else changes the picture under them. `blur-box` needs the picture, so it goes under.
OVER = WORDS | {"name-tag", "chapter-card", "text-message", "sticky-note", "checklist", "countdown", "draw-arrow", "scribble-circle", "burst", "confetti", "stamp"}
#: They point at a spot seen in the raw footage.
SPOTS = {"spotlight", "magnifier", "draw-arrow", "scribble-circle", "burst", "blur-box"}
MOST = 45.0  # seconds of effects in one video; each second takes a few seconds to draw


def node(*args):
    exe = os.getenv("DIRECTOR_NODE") or shutil.which("node")
    if not exe:
        raise RuntimeError("node isn't here")
    return [exe, "--experimental-strip-types", "--no-warnings", DRAW, *args]


def wanted(plan, kind):
    rows = (plan.get("touches") or {}).get(kind) if isinstance(plan.get("touches"), dict) else None
    # A `visual.` is one of the Director's own scenes: director_visuals.py draws it, from the moments director_room.with_scenes made.
    return [t for t in rows or [] if isinstance(t, dict) and not t.get("off") and not str(t.get("id") or "").startswith("visual.")]


def _upright(source):
    try:
        from director_join import display_size
        w, h = display_size(source)
        return abs(w / h - 9 / 16) < 0.02
    except Exception:
        return False


def _place(row, secs, head, captions):
    """Where words sit, off his face and the captions: (y, (top, low))."""
    keep = [[int(band[0]), int(band[1])] for band in ((head[1], head[3]) if head else None, captions) if band]
    job = {"effect": row["id"], "W": W, "H": H, "fps": 30, "n": 1, "secs": secs, "text": row.get("text") or "", "keepOff": keep}
    got = json.loads(subprocess.run(node("box", json.dumps(job)), capture_output=True, text=True, check=True, timeout=60).stdout)
    if got.get("y") is None:
        raise RuntimeError("there is no room for its words")
    return got["y"], tuple(got["box"])


def _clip(source, vf, row, a, n, fps, path, y=None):
    over = row["id"] in OVER
    job = {"effect": row["id"], "W": W, "H": H, "fps": fps, "n": n, "secs": n / fps, "clear": over, **({"text": row["text"]} if row.get("text") else {}),
           **({"x": row["x"], "y": row["y"]} if row["id"] in SPOTS else {"y": y} if y is not None else {})}
    raw = ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{W}x{H}", "-r", f"{fps:g}"]
    code = (["-c:v", "qtrle", "-pix_fmt", "argb"] if over else
            ["-vf", "scale=in_range=pc:out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p", "-c:v", "libx264", *rf.FEW, "-preset", "veryfast", "-crf", "12"])
    b, read, draw, write = a + n / fps, None, None, None
    try:
        if not over:
            seek = max(0.0, a - 0.25)
            look = ",".join([rf._look(vf, seek), f"fps={fps:g}:start_time={a:.4f}", f"trim=start={a - 0.001:.4f}:end={b + 0.5:.4f}",
                             f"scale={W}:{H}:in_color_matrix=bt709:in_range=tv:out_range=pc:flags=bicubic+accurate_rnd+full_chroma_int", "format=rgba"])
            read = subprocess.Popen([*rf.QUIET, "-filter_threads", "2", "-filter_complex_threads", "2", *rf.FEW, "-ss", f"{seek:.3f}", "-t", f"{b - seek + 0.6:.3f}", "-i", source, "-an", "-vf", look,
                                     "-frames:v", str(n), "-f", "rawvideo", "-pix_fmt", "rgba", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        draw = subprocess.Popen(node("frames", json.dumps(job)), stdin=read.stdout if read else subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if read:
            read.stdout.close()
        write = subprocess.Popen([*rf.QUIET, *raw, "-i", "-", *code, path], stdin=draw.stdout, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        draw.stdout.close()
        if write.wait(timeout=60 + 5 * n) or draw.wait(timeout=30):
            raise RuntimeError((draw.stderr.read() or b"the clip could not be made").decode(errors="replace").strip()[-200:])
    finally:
        for p in (read, draw, write):
            if p and p.poll() is None:
                p.kill()
                p.wait()
        if draw:
            draw.stderr.close()


def effects(plan, tempdir, vf, *, source, duration, head=None, captions=lambda a, b: None):
    """{"under": filters for the picture, "over": filters over everything, "windows": where words are, "missed": keys}. Never raises."""
    got = {"under": [], "over": [], "windows": [], "missed": []}
    rows, used, fps = wanted(plan, "effects"), 0.0, None
    for i, row in enumerate(rows):
        try:
            a, b = max(0.0, float(row["start"])), min(duration, float(row["end"]))
            if row["id"] in SPOTS and not _upright(source):
                raise RuntimeError("the footage isn't upright, so the spot would be off")
            if used + b - a > MOST:
                raise RuntimeError(f"this video already has {used:.0f} seconds of them")
            fps = fps or rf._rate(source)
            a, over, y = round(a * fps) / fps, row["id"] in OVER, None
            n = max(4, int(round((b - a) * fps)))
            b, zone = a + n / fps, None
            if over and row.get("text"):
                y, zone = _place(row, n / fps, head, captions(a, b))
            path = os.path.join(tempdir, f"touch-{i}.{'mov' if over else 'mp4'}")
            _clip(source, vf, row, a, n, fps, path, y)
            step = rf.overlay(path, a, b, f"t{i}", "format=yuva444p" if over else rf._tags(source))
            dv._works([step])
            got["over" if over else "under"].append(step)
            if zone:
                got["windows"].append((row["id"], round(a, 2), round(b, 2), zone))
            used += b - a
        except Exception as exc:
            print(f"Effect left out ({row.get('id')}): {str(exc)[:200]}")
            got["missed"].append(str(row.get("key")))
    if rows:
        print(f"The Director's effects: {len(rows) - len(got['missed'])} of {len(rows)} made.")
    return got


def sounds(plan, tempdir, voice, speed, length):
    """The finished sound with the Director's sounds under it: (file, missed keys). `voice` is None for a silent video. Never raises."""
    rows = wanted(plan, "sounds")
    if not rows:
        return voice, []
    try:
        subprocess.run(node("sounds", tempdir, *sorted({str(r["id"]) for r in rows})), check=True, capture_output=True, text=True, timeout=120)
        inputs, parts, names = [], [], []
        for i, r in enumerate(rows):
            at, secs, gain = float(r["start"]) / speed, (float(r["end"]) - float(r["start"])) / speed, max(0.0, min(1.0, float(r.get("gain", 0.5))))
            whole = os.path.join(tempdir, f"{r['id']}.wav")
            loops = secs > _seconds(whole) + 0.05  # only a background is longer than its sound
            inputs += [*(["-stream_loop", "-1"] if loops else []), "-i", whole]
            fade = min(0.5 if secs >= 3 else 0.03, secs / 4)
            parts.append(f"[{i + 1}:a]atrim=0:{secs:.3f},asetpts=PTS-STARTPTS,aresample=48000,afade=t=out:st={secs - fade:.3f}:d={fade:.3f},volume={gain:.3f},adelay={int(at * 1000)}:all=1[s{i}]")
            names.append(f"[s{i}]")
        # One voice in the middle goes to both sides at full strength; FFmpeg's own way would make it 3 dB quieter.
        wide = "pan=stereo|c0=c0|c1=c0" if voice and _channels(voice) == 1 else "aformat=channel_layouts=stereo"
        base = ["-i", voice] if voice else ["-f", "lavfi", "-t", f"{length:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
        graph = ";".join([*parts, f"[0:a]aresample=48000,{wide}[v]",
                          f"[v]{''.join(names)}amix=inputs={len(names) + 1}:normalize=0:duration=first,alimiter=limit=0.95:attack=5:release=60:level=false[out]"])
        path = os.path.join(tempdir, "with-sounds.flac")
        subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", *base, *inputs, "-filter_complex", graph, "-map", "[out]", "-ar", "48000", "-c:a", "flac", "-sample_fmt", "s32", path],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, timeout=600)
        print(f"The Director's sounds: {len(rows)} in.")
        return path, []
    except Exception as exc:
        why = getattr(exc, "stderr", "") or exc
        print(f"The Director's sounds were left out: {str(why)[-300:]}")
        return voice, [str(r.get("key")) for r in rows]


def _seconds(path):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True, check=True, timeout=30).stdout)


def _channels(path):
    return int(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels", "-of", "csv=p=0", path], capture_output=True, text=True, check=True, timeout=30).stdout.strip().strip(","))
