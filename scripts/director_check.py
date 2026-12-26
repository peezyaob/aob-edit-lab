#!/usr/bin/env python3
"""The final check (owner, 2026-12-26): words over words and cut-off faces are fixed before the video is made.

It runs on the finished layout just before the long encode, so a problem costs seconds, not a second render.
Words: every text layer is drawn on an empty frame, four times a second through the whole video, and compared.
Faces: people found in the footage are compared with the part of the picture the framing would show.
Never raises: when a check can't run, the video renders as planned.
"""
from __future__ import annotations

import math
import os
import re
import subprocess

RATE, SW, SH = 4, 270, 480
KEEP = ("title", "timeline", "graphics", "captions", "pops")  # when two meet, the later one in this list gives way


def on():
    return os.getenv("DIRECTOR_FINAL_CHECK", "1").strip().lower() not in ("0", "false", "no")


def _spread(mask):
    """The mask three pixels wider each way (about 12 on the full frame), so words that nearly touch count too."""
    for axis in (0, 1):
        wide = mask.copy()
        for d in (1, 2, 3):
            for step in (d, -d):
                moved = mask.copy()
                moved[:] = False
                a, b = [slice(None)] * 2, [slice(None)] * 2
                a[axis], b[axis] = (slice(d, None), slice(None, -d)) if step > 0 else (slice(None, -d), slice(d, None))
                moved[tuple(a)] = mask[tuple(b)]
                wide |= moved
        mask = wide
    return mask


def _drawn(filters, duration):
    """Each frame's mask of what these filters draw."""
    import numpy as np
    proc = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-f", "lavfi", "-i",
                             f"color=c=0x808080:s={SW}x{SH}:r={RATE}:d={duration:.3f}", "-vf", ",".join(filters) + ",format=gray", "-f", "rawvideo", "-"],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        while True:
            raw = proc.stdout.read(SW * SH)
            if len(raw) < SW * SH:
                return
            frame = np.frombuffer(raw, np.uint8).reshape(SH, SW).astype(np.int16)
            mask = abs(frame - 127) > 24
            # A flash or a dimmed screen isn't words: then the words are what stands out from it.
            yield mask if mask.mean() < 0.6 else abs(frame - int(np.median(frame))) > 24
    finally:
        proc.stdout.close()
        proc.kill()
        proc.wait()


def clashes(layers, duration, skip=()):
    """[(time, kept layer, layer in its way)] wherever two layers of words land on each other. `skip`: (start, end) of full-screen cards."""
    names = [n for n in KEEP if layers.get(n)]
    if len(names) < 2:
        return []
    out, streams = [], [_drawn(layers[n], duration) for n in names]
    try:
        for i, masks in enumerate(zip(*streams)):
            t = i / RATE
            if any(a - 0.3 <= t <= b + 0.3 for a, b in skip):
                continue
            there = [(n, m, int(m.sum())) for n, m in zip(names, masks) if m.any()]
            for k, (keep, m, size) in enumerate(there):
                for lose, other, most in there[k + 1:]:
                    if int((_spread(m) & other).sum()) > max(30, 0.02 * min(size, most)):
                        out.append((t, keep, lose))
    finally:
        for s in streams:
            s.close()
    # Something sliding past on its way in or out isn't an overlap: it has to last half a second.
    at = {(t, k, l) for t, k, l in out}
    return [(t, k, l) for t, k, l in out if (t - 1 / RATE, k, l) in at or (t + 1 / RATE, k, l) in at]


_ROW = re.compile(r"^Dialogue: \d+,([\d:.]+),([\d:.]+),([^,]*),")
_seconds = lambda x: sum(float(v) * k for v, k in zip(x.split(":"), (3600, 60, 1)))


def _rows(path, style=None):
    """(line, start, end) for each line of a subtitle file; start is None for a line that isn't shown or has another style."""
    for line in open(path, encoding="utf-8").read().split("\n"):
        m = _ROW.match(line)
        yield (line, _seconds(m[1]), _seconds(m[2])) if m and (style is None or m[3] == style) else (line, None, None)


def only(path, style, out):
    """A copy of a caption file with one style's lines. None when it has none."""
    found, lines = False, []
    for line in open(path, encoding="utf-8").read().split("\n"):
        m = _ROW.match(line)
        if m and m[3] != style:
            continue
        found = found or bool(m)
        lines.append(line)
    if not found:
        return None
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    return out


def take_out(path, times, spans=(), style=None):
    """Remove what is on screen at these times: the whole span (a graphic) it belongs to, or else just the lines themselves."""
    spans = list(spans)
    hit = [(a, b) for a, b in spans if any(a - 0.2 <= t <= b + 0.2 for t in times)]
    out, gone = [], 0
    for line, a, b in _rows(path, style):
        if a is not None and (any(x - 0.02 <= a and b <= y + 0.02 for x, y in hit) or not spans and any(a - 0.01 <= t < b + 0.01 for t in times)):
            gone += 1
            continue
        out.append(line)
    if gone:
        with open(path, "w", encoding="utf-8") as f:
            f.write("\n".join(out))
    return gone


def fix_words(tempdir, filters, duration, windows=()):
    """Look at every text layer together and take out whatever lands on something more important. Returns what was done.

    `filters` are the picture's filters; the layers are the subtitle files among them. `windows`: director_visuals' (name, start, end, (top, low))."""
    if not on():
        return []
    try:
        file = {n: os.path.join(tempdir, f) for n, f in (("captions", "captions.ass"), ("title", "hook.ass"), ("timeline", "timeline.ass"), ("graphics", "graphics.ass"))}
        used = {n: next((f for f in filters if f"filename='{p}'" in f and f.startswith("subtitles=")), None) for n, p in file.items()}
        layers = {n: [f] for n, f in used.items() if f}
        if "title" not in layers:
            layers["title"] = [f for f in filters if f.startswith("drawtext=")]
        if used["captions"]:
            for name, style in (("captions", "Cap"), ("pops", "Pop")):
                part = only(file["captions"], style, os.path.join(tempdir, f"check-{name}.ass"))
                layers[name] = [used["captions"].replace(file["captions"], part)] if part else []
        full = [(a, b) for _, a, b, (top, low) in windows if low - top >= 1900]
        spans = [(a, b) for _, a, b, (top, low) in windows if low - top < 1900]
        done = []
        for _ in range(3):  # taking one thing out can't cause a new clash; the later passes confirm
            found = clashes(layers, duration, full)
            if not found:
                break
            for name in KEEP[1:]:
                times = [t for t, _keep, lose in found if lose == name]
                if not times:
                    continue
                why = f"{name} on the {next(k for t, k, lose in found if lose == name)} at {times[0]:.1f}s"
                if name == "pops":
                    gone = take_out(file["captions"], times, style="Pop") and take_out(os.path.join(tempdir, "check-pops.ass"), times)
                elif name == "captions":
                    gone = take_out(file["captions"], times, style="Cap") and take_out(os.path.join(tempdir, "check-captions.ass"), times)
                elif name == "timeline":  # half a timeline would look broken, so all of it goes
                    gone = take_out(file[name], [0.0], [(0.0, duration + 1)])
                else:
                    gone = take_out(file[name], times, spans)
                if gone:
                    done.append(why)
        print("Final check, words: " + ("taken out: " + "; ".join(done) + "." if done else "nothing overlaps."))
        return done
    except Exception as exc:
        print(f"Final check of the words unavailable: {str(exc)[:200]}")
        return []


def _value(expression, t, width, height, out_w, out_h):
    """A crop position as FFmpeg would work it out at time t."""
    text = str(expression).replace("\\,", ",").replace("if(", "iff(")
    names = {"t": t, "in_w": width, "in_h": height, "iw": width, "ih": height, "out_w": out_w, "out_h": out_h, "ow": out_w, "oh": out_h, "sin": math.sin, "cos": math.cos,
             "max": max, "min": min, "abs": abs, "lt": lambda a, b: a < b, "gt": lambda a, b: a > b, "between": lambda x, a, b: a <= x <= b,
             "iff": lambda c, a, b=0: a if c else b}
    return float(eval(text, {"__builtins__": {}}, names))  # our own crop expressions only (director_subject_framing, director_recipe)


def cut_faces(samples, size, zoom, crop_x, crop_y, tall=1920):
    """(seconds with a clear face, seconds where one is cut by the frame's edge). `samples`: [(t, [(x, y, w, h)])] in shares of the picture."""
    sw, sh = size
    k = max(1080 * zoom / sw, tall * zoom / sh)
    fw, fh = sw * k, sh * k
    seen, cut = [], []
    for t, faces in samples:
        big = max((f[2] for f in faces), default=0)
        faces = [f for f in faces if f[2] * fw >= 110 and f[2] >= big * 0.5]  # people in the background may be cut
        if not faces:
            continue
        seen.append(t)
        left = min(max(_value(crop_x, t, fw, fh, 1080, tall), 0), fw - 1080)
        top = min(max(_value(crop_y, t, fw, fh, 1080, tall), 0), fh - tall)
        for x, y, w, h in faces:
            wide = min((x + w) * fw, left + 1080) - max(x * fw, left)
            high = min((y + h) * fh, top + tall) - max(y * fh, top)
            if wide < 0.88 * w * fw or high < 0.88 * h * fh:
                cut.append(t)
                break
    return seen, cut


def find_faces(source, every=1.0):
    """[(t, [(x, y, w, h)])] in shares of the picture."""
    import cv2  # noqa: F401 - the worker's own package needs it
    from aob_worker import vision
    _engine, find = vision._face_detector()
    out = []
    for t, frame in vision._frames(source, every, 960):
        h, w = frame.shape[:2]
        out.append((t, [(b[0] / w, b[1] / h, b[2] / w, b[3] / h) for b in find(frame)]))
    if hasattr(find, "close"):
        find.close()
    return out


def cuts_faces(source, duration, zoom, crop_x, crop_y, tall=1920):
    """Would this framing cut people off? True when it does in at least a tenth of the seconds that show someone (and two of them)."""
    if not on():
        return False
    try:
        from director_join import display_size
        from director_transcription import isolate_steps, run_isolated
        every = max(0.5, duration / 120)
        faces = run_isolated(find_faces, source, every) if isolate_steps() else find_faces(source, every)
        seen, cut = cut_faces(faces, display_size(source), zoom, crop_x, crop_y, tall)
        print(f"Final check, faces: clear in {len(seen) - len(cut)} of {len(seen)} looks." if seen else "Final check, faces: none found.")
        return len(cut) >= max(2, 0.1 * len(seen))
    except Exception as exc:
        print(f"Final check of the faces unavailable: {str(exc)[:200]}")
        return False
