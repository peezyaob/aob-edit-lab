#!/usr/bin/env python3
"""Best moments, whole framing and the story timeline (owner, 2026-12-26).

What the creator picks at upload travels on every version as `wants` {"seconds": 30|60|90, "framing": "whole"|"fill",
"timeline": true}. The AI Director answers with `story` {"keep": [{"start","end","score"}], "chapters": [{"at","name"}]}
in seconds of the original footage. A plan without `wants` renders exactly as before.
"""
from __future__ import annotations

import base64
import math
import os
import re
import subprocess

W, H = 1080, 1920
LENGTHS = (30, 60, 90)
BAR_TOP, BAR_LOW = 225, 335  # where the timeline sits; titles and graphics start under it
UNDER_BAR = 360
ROOM_FOR = 1000  # a clip shown taller than this leaves no space of its own for words, so they go over it as usual


def wants(plan):
    """{"seconds", "framing", "timeline"} of a plan, each falsy when it wasn't asked for."""
    raw = (plan or {}).get("wants")
    raw = raw if isinstance(raw, dict) else {}
    seconds = raw.get("seconds")
    return {"seconds": seconds if seconds in LENGTHS and not isinstance(seconds, bool) else 0,
            "framing": raw.get("framing") if raw.get("framing") in ("whole", "fill") else "",
            "timeline": raw.get("timeline") is True}


# ---- Best moments ----
def _cues(plan):
    out = []
    for c in plan.get("captionCues") or []:
        try:
            a, b = float(c["start"]), float(c["end"])
        except (KeyError, TypeError, ValueError):
            continue
        if 0 <= a < b:
            out.append((a, b))
    return sorted(out)


def snap(a, b, cues, duration):
    """Move a cut off the middle of a spoken line: a line mostly inside is kept whole, one mostly outside is left out."""
    for s, e in cues:
        if s < a < e:
            a = s - 0.1 if min(e, b) - a >= (e - s) / 2 else e + 0.05
    for s, e in cues:
        if s < b < e:
            b = e + 0.15 if b - max(s, a) >= (e - s) / 2 else s - 0.05
    return max(0.0, a), min(duration, b)


def _tidy(rows, cues, duration):
    """[(start, end, score)] in time order, on whole lines, never overlapping, none under a second."""
    out = []
    for a, b, score in sorted(rows):
        a, b = snap(max(0.0, a), min(duration, b), cues, duration)
        if out and a < out[-1][1] + 0.25:
            if b > out[-1][1]:
                out[-1] = [out[-1][0], b, max(score, out[-1][2])]
            continue
        if b - a >= 1.0:
            out.append([a, b, score])
    return out


def _best_part(a, b, cues, hits, size):
    """The `size` seconds between a and b with the most talk, then the most emphasis."""
    size = min(size, b - a)
    spots = [a + i * 0.5 for i in range(int((b - a - size) / 0.5) + 1)] or [a]

    def worth(t):
        talk = sum(max(0.0, min(e, t + size) - max(s, t)) for s, e in cues)
        return talk + 0.6 * sum(1 for h in hits if t <= h <= t + size), -abs(t + size / 2 - (a + b) / 2)
    best = max(spots, key=worth)
    return best, best + size, worth(best)[0]


def best_moments(plan, duration, analysis=None):
    """The parts of the footage to keep, [[start, end]], close to the length asked for. None: keep it all."""
    target = wants(plan)["seconds"]
    if not target or duration <= target * 1.1:
        return None
    cues = _cues(plan)
    hits = [float(h) for h in ((analysis or {}).get("hints") or {}).get("zoomAt") or []]
    rows = []
    story = plan.get("story") if isinstance(plan.get("story"), dict) else {}
    for r in (story.get("keep") or [])[:80]:
        try:
            a, b, score = float(r["start"]), float(r["end"]), float(r.get("score") or 5)
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        if math.isfinite(a) and math.isfinite(b) and 0 <= a < b and a < duration:
            rows.append((a, b, score))
    rows = _tidy(rows, cues, duration)
    total = lambda: sum(b - a for a, b, _ in rows)
    if total() < target * 0.6:
        # No answer, or far too little: the most talkative part of every stretch of the video, so the story runs start to end.
        print("Best moments: the Director gave too few, so the worker picks the rest." if rows else "Best moments: picked by the worker.")
        n = max(4, round(target / 5))
        size, step = (target - total()) / n, duration / n
        extra = []
        for i in range(n):
            a, b, score = _best_part(i * step, (i + 1) * step, cues, hits, max(2.0, size))
            if not any(a < y and x < b for x, y, _ in rows):
                extra.append((a, b, min(4.0, score)))
        rows = _tidy([tuple(r) for r in rows] + extra, cues, duration)
    # Too long: the weakest moments go first, then the longest one is shortened. The first and the last keep the story whole.
    while total() > target * 1.05 and len(rows) > 3:
        inner = min(rows[1:-1], key=lambda r: (r[2], r[0] - r[1]))
        if total() - (inner[1] - inner[0]) < target * 0.8:
            break
        rows.remove(inner)
    for _ in range(40):
        over = total() - target
        if over <= target * 0.03:
            break
        long = max(rows, key=lambda r: r[1] - r[0])
        end = snap(long[0], long[1] - min(over, (long[1] - long[0]) * 0.4), cues, duration)[1]
        if end - long[0] < 1.0 or end > long[1] - 0.05:
            end = max(long[0] + 1.0, long[1] - min(over, (long[1] - long[0]) * 0.4))
        if end >= long[1]:
            break
        long[1] = end
    return [[round(a, 3), round(b, 3)] for a, b, _ in rows] or None


def cut_analysis(analysis, keep):
    """The same measurements on the shorter copy's clock, for what the renderer times by them."""
    if not analysis:
        return analysis
    from director_cloud import remap_time
    inside = lambda t: any(a <= t <= b for a, b in keep)
    move = lambda rows: [remap_time(float(t), keep) for t in rows or [] if inside(float(t))]
    hints = dict(analysis.get("hints") or {})
    hints["zoomAt"] = sorted(move(hints.get("zoomAt")))
    return {**analysis, "hints": hints, "shots": sorted(move(analysis.get("shots")))}


def chapters(plan, duration):
    """[(start, name)] of the chapters that made it into the finished video, or [] when there is no story to show."""
    story = plan.get("story") if isinstance(plan.get("story"), dict) else {}
    rows = []
    for c in story.get("chapters") or []:
        try:
            at, name = float(c["at"]), re.sub(r"\s+", " ", str(c["name"])).strip()[:18].strip()
        except (KeyError, TypeError, ValueError):
            continue
        if name and 0 <= at < duration - 0.5:
            rows.append((at, name))
    out = []
    for at, name in sorted(rows, key=lambda r: r[0]):
        if out and at - out[-1][0] < 1.0:  # nothing of the chapter before was kept
            out[-1] = (out[-1][0], name)
        else:
            out.append((at, name))
    if len(out) < 2:
        return []
    return [(0.0, out[0][1])] + out[1:7]


def stills(source, duration, most=36, clips=()):
    """Small pictures through the whole video, so the Director sees all of it before it decides anything."""
    each = [(c["start"] + c["end"]) / 2 for c in clips[:40]] if len(clips) > 1 else []  # every clip is seen at least once, however short
    n = int(max(8, min(most, 60 - len(each), duration / 1.5)))  # room-cut looks at 60
    out = []
    times = [duration * (i + 0.5) / n for i in range(n)]
    for at in sorted(times + each):
        raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-ss", f"{at:.2f}", "-i", source, "-frames:v", "1",
                              "-vf", "scale=320:320:force_original_aspect_ratio=decrease:force_divisible_by=2", "-q:v", "7", "-c:v", "mjpeg", "-f", "image2pipe", "-"],
                             capture_output=True, timeout=60).stdout
        if raw:
            out.append({"at": round(at, 1), "image": base64.b64encode(raw).decode()})
    return out


def loudness(source, duration, most=120):
    """How loud the sound is all through the video: {"every": seconds, "levels": [dB]}, or None without sound."""
    import numpy as np
    if duration <= 0:
        return None
    every, rate = max(0.5, math.ceil(duration / most * 2) / 2), 8000
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-i", source, "-map", "0:a:0", "-ac", "1", "-ar", str(rate), "-t", "3600", "-f", "s16le", "-"],
                         capture_output=True, timeout=180).stdout
    size, sound = int(every * rate), np.frombuffer(raw[:len(raw) // 2 * 2], dtype=np.int16)
    if len(sound) < size:
        return None
    levels = [max(-60, round(20 * math.log10(max(1e-3, float(np.sqrt(np.mean((sound[i:i + size] / 32768.0) ** 2))))))) for i in range(0, len(sound) - size // 2, size)]
    return {"every": every, "levels": levels[:most + 1]}


def whole_video(source, clips=()):
    """What the Director watches and listens to before the edit: pictures and loudness from start to end. Never stops a render."""
    from render_director_jobs import probe_duration
    out = {}
    try:
        length = out["duration"] = probe_duration(source)
        out["stills"] = stills(source, length, clips=clips)
        if len(clips) > 1:
            out["clips"] = list(clips)
        sound = loudness(source, length)
        if sound:
            out["loudness"] = sound
    except Exception as exc:
        print(f"Watching the whole video skipped: {str(exc)[:200]}")
    return out


# ---- Cutaways (owner, 2026-12-28) ----
FPS = 30  # the rate every joined video has


def cutaways(plan, duration):
    """([(at, until, from)], [[start, end]]): when another clip's picture covers the voice, and the clips it comes from."""
    raw = (plan or {}).get("cutaways")
    raw = raw if isinstance(raw, dict) else {}

    def spans(rows, *keys):
        out = []
        for r in (rows if isinstance(rows, list) else [])[:40]:
            try:
                row = [float(r[k]) for k in keys]
            except (KeyError, TypeError, ValueError):
                continue
            if all(math.isfinite(v) for v in row) and 0 <= row[0] < row[1] <= duration + 0.1:
                out.append(row)
        return sorted(out)
    out, show = spans(raw.get("out"), "start", "end"), []
    for at, until, start in spans(raw.get("show"), "at", "until", "from"):
        if (not show or at >= show[-1][1] - 0.01) and any(a - 0.05 <= start and start + until - at <= b + 0.1 for a, b in out):
            show.append((at, until, start))
    return (show, out) if show and out else ([], [])


def without(out, duration):
    """The parts of the video left when these are taken out."""
    keep, at = [], 0.0
    for a, b in out:
        if a - at > 0.1:
            keep.append([at, a])
        at = max(at, b)
    return keep + ([[at, duration]] if duration - at > 0.1 else [])


def _both(one, two):
    """The parts that are in both lists."""
    rows = [[max(a, c), min(b, d)] for a, b in one for c, d in two]
    return sorted([round(a, 3), round(b, 3)] for a, b in rows if b - a > 0.15)


def _original(rows, keep):
    """Parts of the shorter copy, back on the original clock."""
    out, base = [], 0.0
    for a, b in keep:
        for x, y in rows:
            c, d = max(x, base) - base + a, min(y, base + b - a) - base + a
            if d - c > 0.15:
                out.append([round(c, 3), round(d, 3)])
        base += b - a
    return sorted(out)


def keep_with_cutaways(plan, duration, analysis, pauses=None):
    """What to keep when some clips are only pictures for the cutaways: never those clips by themselves, and the best moments
    or the pauses taken out of the rest."""
    from director_cloud import _remap_plan, remap_time
    rest = without(cutaways(plan, duration)[1], duration)
    length = sum(b - a for a, b in rest)
    short = _remap_plan(plan, rest)
    if isinstance(short.get("story"), dict):
        rows = []
        for r in short["story"].get("keep") or []:
            try:
                rows.append({**r, "start": remap_time(float(r["start"]), rest), "end": remap_time(float(r["end"]), rest)})
            except (KeyError, TypeError, ValueError):
                continue
        short["story"] = {**short["story"], "keep": rows}
    best = best_moments(short, length, cut_analysis(analysis, rest))
    if best:
        return _original(best, rest)
    return (_both(rest, pauses) if pauses else None) or rest


def placed(plan):
    """Whether the Director moved clips or laid any over the voice."""
    plan = plan or {}
    story = plan.get("story") if isinstance(plan.get("story"), dict) else {}
    return bool(plan.get("cutaways") or plan.get("order") or story.get("order"))


def playing_order(plan, duration):
    """[[start, end]] in the order the Director wants them to play, off the middle of spoken lines, or [] when nothing moves."""
    story = plan.get("story") if isinstance(plan.get("story"), dict) else {}
    raw, cues, out = story.get("order") or plan.get("order"), _cues(plan), []
    for r in (raw if isinstance(raw, list) else [])[:80]:
        try:
            a, b = float(r["start"]), float(r["end"])
        except (KeyError, TypeError, ValueError):
            continue
        if math.isfinite(a) and math.isfinite(b) and 0 <= a < b <= duration + 0.5:
            a, b = snap(a, min(b, duration), cues, duration)
            if b - a >= 0.5:
                out.append([a, b])
    return out if out != sorted(out) else []


def arrange(keep, order):
    """The kept parts in playing order. Whatever the Director left out of the order stays next to what it was filmed with."""
    if not order:
        return keep
    rows, before = [], -1.0
    for a, b in sorted(keep):
        edges = [a] + sorted({t for o in order for t in o if a < t < b}) + [b]
        pieces = []
        for c, d in zip(edges, edges[1:]):
            at = next((i for i, (x, y) in enumerate(order) if x <= (c + d) / 2 <= y), None)
            pieces.append([c, d, at])
        for i, (c, d, at) in enumerate(pieces):
            if at is None:
                left = next((p[2] for p in reversed(pieces[:i]) if p[2] is not None), None)
                right = next((p[2] for p in pieces[i + 1:] if p[2] is not None), None)
                spot = left + 0.25 if left is not None else right - 0.25 if right is not None else before + 0.5
            else:
                spot = before = float(at)
            rows.append((spot, c, d))
    out = []
    for _, c, d in sorted(rows):
        if out and abs(c - out[-1][1]) < 0.02:
            out[-1][1] = d
        else:
            out.append([c, d])
    # A sliver that ended up alone would only flash by.
    return [[round(c, 3), round(d, 3)] for c, d in out if d - c >= 0.4] or keep


def lay_cutaways(source, keep, show, tempdir, name):
    """A copy with only these parts, where the cutaways cover the picture and the voice goes on underneath. Everything sits on
    whole frames, so picture and sound stay together. One short piece at a time, to keep memory low."""
    grid = lambda t: round(t * FPS)
    run = lambda cmd: subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", *cmd], check=True, timeout=900, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    parts = [(grid(a), grid(b)) for a, b in keep if grid(b) > grid(a)]
    covers = [[grid(a), grid(b), grid(start)] for a, b, start in show if grid(b) > grid(a)]
    pictures = []  # (first frame, frames)
    for a, b in parts:
        t = a
        for c in covers:
            s, e = max(t, c[0]), min(b, c[1])
            if s >= e:
                continue
            if s > t:
                pictures.append((t, s - t))
            pictures.append((c[2], e - s))
            c[2] += e - s  # after a cut in the voice the cutaway goes on where it was, without a jump
            t = e
        if b > t:
            pictures.append((t, b - t))
    from director_join import cut_rate
    files, sounds, rate = [], [], cut_rate(sum(frames for _, frames in pictures) / FPS)
    for i, (first, frames) in enumerate(pictures):
        files.append(os.path.join(tempdir, f"cover-{i:03d}.mov"))
        run(["-threads", "2", "-ss", f"{max(0.0, first / FPS - 0.005):.4f}", "-i", source, "-map", "0:v:0", "-an", "-vf", f"fps={FPS},tpad=stop_mode=clone:stop_duration=1",
             "-frames:v", str(frames), "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "18", *rate, "-video_track_timescale", "15360", files[-1]])
    for i, (a, b) in enumerate(parts):
        long = (b - a) / FPS
        sounds.append(os.path.join(tempdir, f"voice-{i:03d}.wav"))
        run(["-ss", f"{a / FPS:.4f}", "-i", source, "-t", f"{long:.4f}", "-map", "0:a:0", "-vn", "-af", f"aresample=48000:async=1:first_pts=0,apad=whole_dur={long:.4f},atrim=end={long:.4f},"
             f"afade=t=in:d=0.03,afade=t=out:st={max(0.0, long - 0.03):.4f}:d=0.03", "-ac", "2", "-c:a", "pcm_s16le", sounds[-1]])
    lists = []
    for kind, rows in (("cover", files), ("voice", sounds)):
        lists.append(os.path.join(tempdir, kind + ".txt"))
        with open(lists[-1], "w", encoding="utf-8") as f:
            f.write("".join(f"file '{p}'\n" for p in rows))
    out = os.path.join(tempdir, name)
    run(["-f", "concat", "-safe", "0", "-i", lists[0], "-f", "concat", "-safe", "0", "-i", lists[1], "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
         "-movflags", "+faststart", out])
    for p in files + sounds + lists:
        os.remove(p)
    if not os.path.exists(out) or os.path.getsize(out) < 10_000:
        raise RuntimeError("the copy with cutaways is empty")
    return out


# ---- Whole framing ----
def whole_box(source, plan):
    """{"x","y","w","h"} of the clip inside the 1080x1920 frame, or None when the plan doesn't ask for whole clips."""
    if wants(plan)["framing"] != "whole":
        return None
    from director_join import display_size
    sw, sh = display_size(source)
    k = min(W / sw, H / sh)
    w, h = int(round(sw * k / 2)) * 2, int(round(sh * k / 2)) * 2
    if w >= W * 0.96 and h >= H * 0.96:  # filmed upright: it already fills the frame
        w, h = W, H
    return {"x": (W - w) // 2, "y": (H - h) // 4 * 2, "w": w, "h": h}


def whole_filters(box, dark=False):
    """The whole clip over a soft, darker copy of itself. Nothing is cropped and nothing moves."""
    if box["w"] == W and box["h"] == H:
        return [f"scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos,crop={W}:{H}"]
    return [f"split[whb][whf];[whb]scale=108:192:force_original_aspect_ratio=increase:flags=area,crop=108:192,gblur=sigma=7,"
            f"scale={W}:{H}:flags=bilinear,lutyuv=y=val*{0.16 if dark else 0.5}[whg];"
            f"[whf]scale={box['w']}:{box['h']}:flags=lanczos[whc];[whg][whc]overlay={box['x']}:{box['y']}"]


def caption_lift(box, style):
    """MarginV that puts this caption style just under a whole clip, or None where the usual place is right."""
    if not box or box["h"] > ROOM_FOR:
        return None
    bottom = min(1560, box["y"] + box["h"] + 170)
    return H - bottom - {"word-pop": 260, "lyric-line": 60}.get(style, 0)


# ---- Story timeline ----
def timeline(plan, duration, tempdir, colors=None):
    """The bar with the chapter names, as one subtitle filter, or None without at least two chapters."""
    rows = chapters(plan, duration)
    if not rows:
        return None
    import director_brand
    import director_visuals as dv
    c = director_brand.palette(colors)
    accent = c["accent"] if director_brand._contrast(c["accent"], c["ink"]) >= 3 else c["text"]
    n, x0, x1, y = len(rows), 150, 930, BAR_TOP + 34
    xs = [x0 + (x1 - x0) * i / (n - 1) for i in range(n)]
    ends = [r[0] for r in rows[1:]] + [duration]
    stamp = lambda t: dv._stamp(round(t * 100))
    path = lambda points: " ".join(p[0] + " " + " ".join(dv._n(v) for v in p[1:]) for p in points)
    f, out = dv.face("bold"), []

    def shape(layer, a, b, x, y, points, color, alpha=1.0, more=""):
        fade = f"\\alpha&H{round(255 * (1 - alpha)):02X}&"
        out.append(f"Dialogue: {layer},{stamp(a)},{stamp(b)},G,,0,0,0,,{{\\an7\\pos({x:.1f},{y:.1f})\\1c{dv.ass_color(color)}{fade}{more}\\p4}}m 0 0 {path(points)}{{\\p0}}")
    line = dv.rounded(x1 - x0, 7, 3.5)
    shape(0, 0, duration, 80, BAR_TOP, dv.rounded(920, BAR_LOW - BAR_TOP, 30), c["ink"], 0.72)
    shape(1, 0, duration, x0, y - 3.5, line, "FFFFFF", 0.35)
    for i, ((at, name), end) in enumerate(zip(rows, ends)):
        left, right = xs[i], xs[i + 1] if i + 1 < n else x1
        ms = round((end - at) * 1000)
        clip = f"\\clip(0,0,{left:.0f},{H})\\t(0,{ms},\\clip(0,0,{right:.0f},{H}))"
        shape(2, at, end, x0, y - 3.5, line, accent, more=clip)
        for k, x in enumerate(xs):
            r = 14 if k == i else 9
            shape(3, at, end, x - r, y - r, dv.rounded(2 * r, 2 * r, r), accent if k <= i else "B0AAAA")
        em = 40
        while f.width(name, em) > 820:
            em -= 2
        rest = min(0.35, (end - at) / 5)  # a dissolve blends both sides of a cut, so two names never share it
        out.append(f"Dialogue: 4,{stamp(at + rest * (i > 0))},{stamp(end - rest * (i + 1 < n))},G,,0,0,0,,{{\\an5\\pos({W // 2},{BAR_TOP + 79})\\1c{dv.ass_color(c['text'])}\\fad(120,120)"
                   f"\\fn{f.family}\\b{f.weight}\\i{f.slant}\\fs{em * (f.asc + f.desc) / f.upem:.1f}}}{dv.safe(name)}")
    made = dv._ass_file(os.path.join(tempdir, "timeline.ass"), out)
    dv._works([made])
    print("Story timeline: " + ", ".join(f"{name} {at:.1f}s" for at, name in rows) + ".")
    return made
