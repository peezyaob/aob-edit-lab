#!/usr/bin/env python3
"""Music videos in the new Lab (Peezy, 2026-12-31): a finished song, four or five full run-throughs and B-roll in, a wide video of the whole
song and a tall one of its hardest part out.

One look at every clip gives its sound, small pictures and where the face is. Each stretch with the song playing is matched to the song by that
sound, so one long clip may hold several takes with other things between them. The Director (room-cut) answers with the shots, in seconds of the
song. Every shot is then encoded once, straight from the upload, at its final size and quality, with its color and words on it. Nothing is
joined first and no clip is ever copied here: files count toward this small machine's memory, and 20 minutes of phone footage doesn't fit.
"""
from __future__ import annotations

import base64
import itertools
import os
import re
import subprocess

import numpy as np

import director_mv
import director_songfx as songfx
from director_music import HOP, MAX_SONG_SECONDS, SR, _audio, _envelope, duration_of, match_offset, picture_seconds, refine_offset

FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts")
SIZES = {"wide": (1920, 1080), "tall": (1080, 1920)}
WINDOW, STEP = 24, 12   # seconds of a clip matched at a time
SURE = 0.17             # how much a few seconds of a clip must sound like that place in the song. Without the song it's about 0.05
LEAST = 4.0             # a shorter take is no use
LEAD = 0.02             # the picture a hair ahead of the sound reads as tight; behind it reads as wrong
GRAIN = 11              # film grain, when the video has it
PICTURES = 90           # the most small pictures the Director is sent


# ---- Where the song is in a clip ----
def _alike(song_env, clip_env, lag, smooth):
    """How much each moment of the clip sounds like the song when it starts `lag` steps into it, averaged over a few seconds."""
    n = clip_env.shape[1]
    out = np.zeros(n, dtype=np.float32)
    a, b = max(0, -lag), min(n, song_env.shape[1] - lag)
    if b - a > smooth:
        raw = np.zeros(n, dtype=np.float32)
        raw[a:b] = (song_env[:, a + lag:b + lag] * clip_env[:, a:b]).mean(axis=0)
        total = np.concatenate([[0.0], np.cumsum(raw, dtype=np.float64)])
        lo, hi = np.clip(np.arange(n) - smooth // 2, a, b), np.clip(np.arange(n) + smooth // 2, a, b)
        out = np.where(hi - lo > smooth // 3, (total[hi] - total[lo]) / np.maximum(hi - lo, 1), 0.0)
    return out


def takes_in(song, clip, song_env=None):
    """Every stretch of the clip with the song playing: [{start, end, at}] in clip seconds, `at` the song's second at `start`."""
    song_env = _envelope(song) if song_env is None else song_env
    env = _envelope(clip)
    if env.size == 0 or song_env.size == 0 or env.shape[1] * HOP / SR < LEAST:
        return []
    per = SR / HOP
    n, size, votes = env.shape[1], int(WINDOW * per), {}
    for a in range(0, max(1, n - size // 2), int(STEP * per)):
        offset, score, _ratio = match_offset(song_env, env[:, a:a + size])
        if score >= SURE:
            lag = int(round(offset * per)) - a
            near = next((k for k in votes if abs(k - lag) <= 4), lag)
            votes[near] = votes.get(near, 0) + score
    if not votes:
        return []
    lags = sorted(votes, key=votes.get, reverse=True)[:12]
    hop = 10  # about a quarter of a second
    match = np.stack([_alike(song_env, env, lag, int(5 * per)) for lag in lags])[:, ::hop] - SURE
    # The best path through the clip, one place in the song at a time. A hook that comes back fits two places equally well, and moving
    # to another place costs, so a take stays where it is. It also stays through a moment that doesn't match, like a shout over the song.
    gain = np.vstack([np.zeros(match.shape[1]), match])
    cost = np.full((len(gain), len(gain)), 5.0)  # [from][to]; row 0 is "no song playing"
    cost[0], cost[:, 0] = 1.5, 1.5
    np.fill_diagonal(cost, 0)
    total, came = np.zeros(len(gain)), np.zeros(gain.shape, dtype=np.int16)
    for k in range(gain.shape[1]):
        ways = total[:, None] - cost
        came[:, k] = ways.argmax(axis=0)
        total = ways.max(axis=0) + gain[:, k]
    path = np.zeros(gain.shape[1], dtype=int)
    path[-1] = int(np.argmax(total))
    for k in range(len(path) - 1, 0, -1):
        path[k - 1] = came[path[k], k]
    out, k = [], 0
    while k < len(path):
        e = k
        while e < len(path) and path[e] == path[k]:
            e += 1
        if path[k]:
            lag = lags[path[k] - 1]
            a, b = max(k * hop, -lag), min(e * hop, n, song_env.shape[1] - lag)
            if (b - a) / per >= LEAST:
                start, end = a / per, b / per
                at = refine_offset(song, clip[int(start * SR):int(end * SR)], (a + lag) / per)
                out.append({"start": round(start, 3), "end": round(end, 3), "at": round(at, 3)})
        k = e
    return out


# ---- The song ----
def drops_in(song, grid):
    """Beats where the sound jumps, the biggest first, as (beat number, size): the low end and the whole mix, two bars after against two before."""
    beats = np.array([*grid["beats"], len(song) / SR])
    if len(beats) < 20:
        return []
    spec = np.fft.rfft(song)
    spec[int(len(spec) * 160 / (SR / 2)):] = 0
    low = np.fft.irfft(spec, len(song))
    level = lambda y: np.array([20 * np.log10(max(1e-3, float(np.sqrt(np.mean(y[max(0, int(a * SR)):max(1, int(b * SR))] ** 2))))) for a, b in zip(beats - 0.08, beats[1:] - 0.08)])  # a beat is written a little after its hit
    loud = 0.6 * level(low) + 0.4 * level(song)
    side = lambda i, w: float(loud[i:i + w].mean() - loud[max(0, i - w):i].mean())
    jump = [(side(i, 8) + 0.5 * side(i, 2), i) for i in range(4, len(loud) - 4)]
    out = []
    for size, i in sorted(jump, reverse=True):
        if size > 3 and all(abs(i - j) > 8 for j, _ in out) and len(out) < 5:
            out.append((i, size))
    return out


_TAG = re.compile(r"^\s*(?:[\[(].*[\])]|(?:intro|verse|hook|chorus|pre-?chorus|bridge|outro|refrain|interlude)\b[\s\d]*:?)\s*$", re.I)


def timed_lines(words, lyrics):
    """The typed lyrics line by line, each with short pieces timed to the song. A line that can't be found has none."""
    from director_transcription import group_word_timestamps, lyric_words
    lines = [" ".join(line.split()) for line in str(lyrics or "").replace("\r", "\n").split("\n")]
    lines = [line for line in lines if line and not _TAG.match(line)][:400]
    timed, at, out = lyric_words(words, "\n".join(lines)), 0, []
    for line in lines:
        n = len(line.split())
        mine = timed[at:at + n]
        at += n
        span = mine[-1]["end"] - mine[0]["start"] if mine else 0
        # Timed only by the lines around it: fine when it has a natural length, else it would stand in the wrong place.
        found = bool(mine) and (sum(w["heard"] for w in mine) >= max(1, 0.3 * n) or 0.1 * n <= span <= 0.8 * n) and span <= 1.6 * n + 2
        cues = group_word_timestamps([{k: w[k] for k in ("start", "end", "text")} for w in mine if w["end"] > w["start"]], max_words=6, max_chars=30) if found else []
        out.append({"text": line, "cues": [{k: c[k] for k in ("start", "end", "text")} for c in cues]})
    return out


def hear_song(path, lyrics):
    """Beats, bars, how loud each is, where it drops, and when every lyric is said."""
    from director_transcription import transcribe_audio
    seconds = min(duration_of(path), MAX_SONG_SECONDS)
    if seconds < 8:
        raise ValueError("The song file is too short or could not be read.")
    song = _audio(path, seconds)
    grid = director_mv.song_map(song, SR, 512, seconds)
    drops = drops_in(song, grid)
    if drops and drops[0][1] > 6:  # a real drop lands on the first beat of a bar, which tells where the bars are
        old, first = grid["bars"], drops[0][0] % 4
        bars = grid["beats"][first::4]
        grid = {**grid, "bars": bars, "energy": [grid["energy"][max(0, int(np.searchsorted(old, bar + grid["beat"])) - 1)] for bar in bars]}
    try:
        audio = transcribe_audio(path, sung=True)
    except Exception as exc:  # the video is still made, without words on it
        print(f"The song's words could not be heard: {str(exc)[:200]}")
        audio = {}
    keep = lambda c: {"start": float(c["start"]), "end": float(c["end"]), "text": str(c["text"])}
    r3 = lambda l: [round(float(t), 3) for t in l]
    return {"song": song, "facts": {"seconds": round(seconds, 3), "beats": r3(grid["beats"]), "bars": r3(grid["bars"]), "energy": list(grid["energy"]), "drops": r3(grid["beats"][i] for i, _ in drops),
                                    "lines": timed_lines(audio.get("words") or [], lyrics) if lyrics else [], "heard": [keep(c) for c in audio.get("cues") or []]}}


# ---- One look at a clip ----
def _reading(url):
    from director_join import web
    return ["-reconnect", "1", "-reconnect_on_network_error", "1", "-reconnect_delay_max", "30"] if web(url) else []


def look_through(url, folder, color, own_look=False):
    """The clip's sound, pictures and faces from one pass over it, reading only the frames a player could jump to."""
    import cv2
    from director_color import normal
    from director_grade import apply as grade, write_cube
    from director_join import display_size, has_audio
    from render_director_jobs import output_rate
    wide, high = display_size(url)
    seconds, k = max(0.1, min(duration_of(url), picture_seconds(url)) - 1 / 30), 640 / max(wide, high)
    w, h, rate = int(wide * k) // 2 * 2, int(high * k) // 2 * 2, 2 if seconds < 90 else 1
    hdr, own = normal(url, folder, "{w}", "{h}"), color(url) if color else ""
    sound = os.path.join(folder, "clip.raw") if has_audio(url) else None
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-y", "-threads", "2", "-skip_frame", "nokey", *_reading(url), "-i", url, "-map", "0:v:0", "-vf",
           f"fps={rate}:start_time=0,{hdr.replace('{w}', str(w)).replace('{h}', str(h))}scale={w}:{h}:flags=area,{own}format=bgr24", "-f", "rawvideo", "-",
           *(["-map", "0:a:0", "-ac", "1", "-ar", str(SR), "-f", "s16le", sound] if sound else [])]
    proc, small, casts = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL), [], []

    def frames():
        while len(data := proc.stdout.read(w * h * 3)) == w * h * 3:
            frame = np.frombuffer(data, np.uint8).reshape(h, w, 3)
            small.append(cv2.imencode(".jpg", cv2.resize(frame, (w // 2, h // 2), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 72])[1].tobytes())
            casts.append(frame[::12, ::12, ::-1].reshape(-1, 3).copy())
            yield frame

    look = director_mv.look_at(url, seconds, frames=(source := frames()), rate=rate)
    for _ in source:  # the finder stopped early: the rest of the sound is still needed
        pass
    proc.stdout.close()
    if proc.wait() or not small:
        raise RuntimeError("A clip could not be read.")
    level = None if own_look else director_mv.balance(look)
    lut = write_cube(level, os.path.join(folder, f"clip-{abs(hash(url))}.cube")) if level else None
    casts = [director_mv.cast_of(np.clip(grade(f / 255.0, level), 0, 1) if level else f / 255.0) for f in casts]  # as it looks once the clips match
    heard = np.fromfile(sound, dtype="<i2").astype(np.float32) / 32768 if sound else np.zeros(0, dtype=np.float32)
    if sound:
        os.remove(sound)
    return {"url": url, "seconds": seconds, "size": (wide, high), "fps": float(output_rate(url, 1.0)), "color": hdr, "own": own, "lut": lut, "look": {"faces": look["faces"]}, "sound": heard,
            "small": small, "rate": rate, "casts": casts}


def pictures(clips, most=PICTURES):
    """Small pictures for the Director: a few of every take, and the start, middle and end of everything else."""
    want = []
    for i, clip in enumerate(clips):
        for t in clip["spans"]:
            want += [(k, i, t["start"] + (t["end"] - t["start"]) * p, "take") for k, p in enumerate((0.5, 0.1, 0.9, 0.3, 0.7))]
        edges = [0.0, *[e for t in sorted(clip["spans"], key=lambda t: t["start"]) for e in (t["start"], t["end"])], clip["seconds"]]
        for a, b in zip(edges[::2], edges[1::2]):
            if b - a >= (3.5 if clip["spans"] else 0.8):
                want += [(k, i, a + (b - a) * p, "roll") for k, p in enumerate((0.5, 0.12, 0.88) if b - a > 6 else (0.5,))]
    out = []
    for _rank, i, at, kind in sorted(sorted(want, key=lambda x: x[0])[:most], key=lambda x: (x[1], x[2])):
        clip = clips[i]
        k = min(len(clip["small"]) - 1, int(round(at * clip["rate"])))
        out.append({"clip": i + 1, "at": round(k / clip["rate"], 1), "kind": kind, "image": base64.b64encode(clip["small"][k]).decode()})
    return out


# ---- Words on the picture ----
def _clock(t):
    c = max(0, int(round(t * 100)))
    return f"{c // 360000}:{c // 6000 % 60:02d}:{c // 100 % 60:02d}.{c % 100:02d}"


def _safe(text):
    return re.sub(r"[{}\\\n\r]", " ", str(text)).strip()


def _bgr(color):
    return f"&H00{color[5:7]}{color[3:5]}{color[1:3]}".upper()


def _fit(text, size, room, per=0.43):
    """Smaller letters for longer words, so a line never leaves the picture. `per`: a letter's width for its height."""
    return int(min(size, room / max(1, len(text) * per)))


def write_words(plan, path, zero):
    """The artist and title at the start, then the lyrics. The hardest bars are bigger, in capitals and in the accent color."""
    wide, high = SIZES[plan["size"]]
    tall, card = plan["size"] == "tall", plan.get("card") or {}
    line, loud = (54, 132) if tall else (50, 128)
    way = plan.get("style")
    bars = next((e for e in plan.get("fx") or [] if e["id"] == "bars" and not e.get("off")), None)
    bar = int(high * (0.11 if tall else 0.125))
    low, up = (int(high * 0.25), int(high * 0.27)) if tall else (int(high * 0.085), int(high * 0.10))  # a Reel's own buttons cover its bottom
    if bars and not tall:  # the lyrics sit in the bar, as in a film, and the hardest ones stand on it
        low, up = int((bar - line) / 2), bar + 18
    shade = "&H64000000"
    # Each style has its own lettering: small film subtitles, huge capitals, or small and neat.
    face, tone, hard_face, hard_tone = "DM Sans", "&H00FFFFFF", "Barlow Condensed ExtraBold", _bgr(plan["accent"])
    if way == "cinematic":
        line, loud = (62, 72) if tall else (38, 46)
        face = hard_face = "DejaVu Serif"
        tone = "&H00DDEBF3"
        up = low
    elif way == "hype":
        line, loud = (132, 190) if tall else (92, 176)
        face = "Barlow Condensed ExtraBold"
        low = up = int(high * (0.25 if tall else 0.09))
    elif way == "clean":
        line, loud = (62, 72) if tall else (36, 44)
        hard_face, up = "DM Sans", low
    style = lambda name, font, size, color, align, bottom, bold=0, space=0: f"Style: {name},{font},{size},{color},{color},&H28000000,{shade},{bold},0,0,0,100,100,{space},0,1,1.6,2.4,{align},70,70,{bottom},1"
    head = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {wide}", f"PlayResY: {high}", "WrapStyle: 0", "ScaledBorderAndShadow: yes", "", "[V4+ Styles]",
            "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
            style("Line", face, line, tone, 2, low, bold=int(way is None), space=1 if way == "clean" else 0), style("Loud", hard_face, loud, hard_tone, 2, up, bold=int(way == "clean")),
            style("Name", "DM Sans", 46, "&H00FFFFFF", 5, 0, bold=1, space=9), style("Title", "Barlow Condensed ExtraBold", 250, "&H00FFFFFF", 5, 0, space=2),
            "", "[Events]", "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text"]
    say = lambda name, a, b, text, layer=0: head.append(f"Dialogue: {layer},{_clock(a - zero)},{_clock(b - zero)},{name},,0,0,0,,{text}")
    if bars:  # close in once, then stay
        begin, still = float(plan["from"]), float(plan["from"]) + 0.7
        for y, away in ((0, -bar), (high - bar, high)):
            shape = f"{{\\an7\\bord0\\shad0\\1c&H000000&\\1a&H00&\\p1%s}}m 0 0 l {wide} 0 {wide} {bar} 0 {bar}"
            say("Line", begin, still, shape % f"\\move(0,{away},0,{y})", 0)
            say("Line", still, float(plan["to"]) + 1, shape % f"\\pos(0,{y})", 0)
    if card.get("end", 0) > card.get("start", 0) and (card.get("title") or card.get("artist")):
        title, name = _safe(card.get("title", "")).upper(), _safe(card.get("artist", "")).upper()
        room, middle = wide * 0.86, int(high * (0.27 if tall else 0.5))
        size = _fit(title, 300 if tall else 320, room)
        rows = [title]
        if size < 150 and " " in title:  # two lines, split near the middle
            cut = min((i for i, c in enumerate(title) if c == " "), key=lambda i: abs(i - len(title) / 2))
            rows = [title[:cut], title[cut + 1:]]
            size = _fit(max(rows, key=len), 230, room)
        quiet = {"cinematic": "\\fnDejaVu Serif\\fsp10", "clean": "\\fnDM Sans\\b1\\fsp6"}.get(way, "")
        if quiet:
            size = _fit(max(rows, key=len), 110, room, 0.95)
        say("Title", card["start"], card["end"], f"{{{quiet}\\pos({wide // 2},{middle})\\fs{size}\\fad(260,220)\\fscx106\\fscy106\\t(0,2400,\\fscx100\\fscy100)}}" + "\\N".join(rows), 3)
        say("Name", card["start"], card["end"], f"{{\\pos({wide // 2},{middle - int(size * 0.5 * len(rows)) - 34})\\fs{_fit(name, 46, room, 0.85)}\\fad(260,220)}}{name}", 3)
    words = sorted(plan.get("words") or [], key=lambda c: c["start"])
    for cue, after in zip(words, [*words[1:], None]):
        end = max(cue["end"], min(cue["end"] + 0.35, after["start"] if after else plan["to"]))  # stays until the next one, so nothing blinks
        if after:
            end = min(end, max(after["start"], cue["start"] + 0.1))
        text = _safe(cue["text"])
        if way in ("cinematic", "clean"):
            say("Loud" if cue.get("hard") else "Line", cue["start"], end, ("{\\i1\\fad(200,160)}" if way == "cinematic" else "{\\fad(120,90)}") + text, 1)
        elif way == "hype" and not cue.get("hard"):
            text = text.upper()
            say("Line", cue["start"], end, f"{{\\fs{_fit(text, line, (wide - 140) * (1.9 if tall else 1.0))}\\fscx118\\fscy118\\t(0,90,\\fscx100\\fscy100)}}{text}", 1)
        elif cue.get("hard"):
            text = text.upper()
            say("Loud", cue["start"], end, f"{{\\fs{_fit(text, loud, (wide - 140) * (1.9 if tall else 1.0))}\\fscx112\\fscy112\\t(0,110,\\fscx100\\fscy100)}}{text}", 2)
        else:
            say("Line", cue["start"], end, f"{{\\fad(60,40)}}{text}", 1)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write("\n".join(head) + "\n")
    return path


# ---- The shots ----
def rate_of(clips):
    """One speed for the video: what most of the performance was filmed at. Phones' 60 becomes 30."""
    time = {24: 0.0, 25: 0.0, 30: 0.0}
    for clip in clips:
        fps = clip["fps"] / 2 if clip["fps"] > 45 else clip["fps"]
        time[min(time, key=lambda k: abs(k - fps))] += sum(s["end"] - s["start"] for s in clip["spans"]) + 0.01
    return max(time, key=time.get)


def frame_for(row, clip, size, seconds, loose=1.0):
    """(scaled size, crop x, crop y): the picture filled edge to edge with the face where it belongs. Inside a shot it only eases along."""
    wide, high = size
    cw, ch = clip["size"]
    fill = max(wide / cw, high / ch) * float(row.get("zoom") or 1) * loose
    sw, sh = int(np.ceil(cw * fill / 2)) * 2, int(np.ceil(ch * fill / 2)) * 2
    length = seconds * float(row.get("speed") or 1)
    a, b = (director_mv.face_at(clip["look"], row["from"] + length * p) for p in (0.15, 0.85))
    a, b = a or b, b or a
    if not a:
        return (sw, sh), str((sw - wide) // 2), str(int((sh - high) * 0.4))
    place = lambda f: min(sw - wide, max(0.0, f[0] * sw - wide / 2))
    x0, x1 = place(a), place(b)
    x1 = x0 + max(-160 * seconds, min(160 * seconds, x1 - x0))
    y = min(sh - high, max(0.0, (a[1] + b[1]) / 2 * sh - high * (0.38 if high > wide else 0.42)))
    return (sw, sh), f"{x0:.1f}+{x1 - x0:.1f}*min(1\\,t/{max(0.1, seconds):.3f})" if abs(x1 - x0) > 6 else f"{x0:.0f}", f"{y:.0f}"


def _run(cmd):
    for turn in range(3):  # the clip comes over the network, so one bad read isn't the end of the video
        try:
            return subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=900)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if turn == 2:
                raise


class Cutter:
    """Cuts the shots of one video, each to its own file at the final size and quality."""
    clean = False  # the clean style takes the room's color cast out of each shot

    def __init__(self, clips, fps, size, look, words, grain, weave, code):
        self.clips, self.fps, self.size, self.look, self.words, self.grain, self.weave, self.code = clips, fps, size, look, words, grain, weave, code

    def uncast(self, clip, begin, seconds):
        seen, rate = clip.get("casts") or [], clip.get("rate") or 1
        part = seen[int(begin * rate): int((begin + seconds) * rate) + 1] or seen[-1:]
        return director_mv.uncast_filter(*director_mv.uncast(*np.median(part, axis=0))) if part else []

    def reading(self, row, frames, size=None, rate=None):
        """(FFmpeg's input, its filters): one shot in its final color and frame. With `rate`, its pictures as filmed, for a speed ramp."""
        from director_grade import lut_filter
        clip, size, seconds, speed = self.clips[row["clip"]], size or self.size, frames / self.fps, float(row.get("speed") or 1)
        (sw, sh), x, y = frame_for(row, clip, size, seconds, 1.012 if self.weave else 1.0)
        if self.weave:  # film moves a hair in the gate
            hair = min(size) / 576
            x, y = (f"max(0\\,min({room}\\,{v}+{far * hair:.2f}*sin(n*{turn})))" for v, room, far, turn in ((x, sw - size[0], 0.7, 1.7), (y, sh - size[1], 1.1, 2.3)))
        begin = min(max(0.0, row["from"] + (LEAD if row.get("sync") else 0)), max(0.0, clip["seconds"] - 0.1))
        steps = [clip["color"].replace("{w}", str(sw)).replace("{h}", str(sh)).rstrip(","), f"scale={sw}:{sh}:flags=lanczos", clip["own"].rstrip(","), lut_filter(clip["lut"]).rstrip(","), *(self.uncast(clip, begin, seconds * speed) if self.clean else []),
                 "setpts=PTS-STARTPTS" if rate else f"setpts=(PTS-STARTPTS)/{speed}", f"fps={rate or self.fps}:start_time=0", f"crop={size[0]}:{size[1]}:x='{x}':y='{y}'", *self.look,
                 "tpad=stop=-1:stop_mode=clone"]  # a clip that runs out holds its last picture, so every later cut stays on the beat
        return [*_reading(clip["url"]), "-ss", f"{begin:.3f}", "-t", f"{seconds * speed + 0.5:.3f}", "-i", clip["url"], "-map", "0:v:0"], [s for s in steps if s]

    def finish(self, start, words):
        """What goes on top of the finished picture, and how it is saved."""
        steps = [f"setpts=PTS+{start:.4f}/TB", f"subtitles=filename='{self.words}':fontsdir='{FONTS}'", "setpts=PTS-STARTPTS"] if words else []
        steps += ["setsar=1", "format=yuv420p", *([f"noise=c0s={self.grain}:c0f=t"] if self.grain else []), "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"]
        return steps, ["-an", "-c:v", "libx264", *self.code, "-threads", "2", "-pix_fmt", "yuv420p", "-video_track_timescale", "90000"]

    def cut(self, row, out, frames, start, words):
        """A shot without effects: FFmpeg alone. Exactly `frames` frames. `start` is its second in the video, for the words on it."""
        source, steps = self.reading(row, frames)
        top, save = self.finish(start, words)
        _run(["ffmpeg", "-v", "error", "-nostdin", "-y", "-threads", "2", *source, "-vf", ",".join(steps + top), "-frames:v", str(frames), *save, out])
        return out

    def frames(self, row, count, size=None, rate=None, first=False):
        """The shot's pictures, one at a time, or only its first."""
        (w, h), (source, steps) = size or self.size, self.reading(row, count, size, rate)
        want = 1 if first else count if not rate else int(count / self.fps * float(row.get("speed") or 1) * rate) + 2
        proc = subprocess.Popen(["ffmpeg", "-v", "error", "-nostdin", "-threads", "2", *source, "-vf", ",".join([*steps, "format=bgr24"]), "-frames:v", str(want), "-an", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
        try:
            for _ in range(want):
                data = proc.stdout.read(w * h * 3)
                if len(data) < w * h * 3:
                    raise RuntimeError("A clip could not be read.")
                yield np.frombuffer(bytearray(data), np.uint8).reshape(h, w, 3)
        finally:
            proc.stdout.close()
            proc.kill()
            proc.wait()

    def cloned(self, row, count, begin, event):
        """The shot with the artist in it two more times, or None when no other seconds of the clip will do. The copies come from the same clip, so the
        room matches, and each does something else. It looks through the clip around the shot, small and three times a second."""
        (W, H), clip, length, rate = self.size, self.clips[row["clip"]], count / self.fps, 3
        if not songfx.can_cut():
            print("Clones: the cut-out models are missing, so the shot plays plain.")
            return None
        cw, ch = clip["size"]
        full = (int(round(H * cw / ch / 2)) * 2, H) if cw / ch > W / H else (W, H)  # all that was filmed, so nobody's arm is cut
        open_up = H > W and full[0] >= 2 * W
        stage = (full[0] if open_up else W, H)
        even, big = lambda size: tuple(int(round(v * songfx.SMALL / H / 2)) * 2 for v in size), H / songfx.SMALL
        seen = songfx.watch(self.frames(row, count, even(stage)), 4)
        if sum(s is not None and s[5] is not None for s in seen) < len(seen) * 0.4:
            return None
        me = songfx.follow(seen, 4 / self.fps, count, self.fps, big)
        body = float(np.percentile([s[2] - s[0] for s in seen if s], 75)) * big  # the space they need when they are closest
        if open_up:  # only as wide as three people need: the picture in a tall video stays as big as it can
            mid, was = float(np.median(me[1])), stage[0]
            wide = int(np.clip(3.1 * body, 2 * W, was) / 2) * 2
            left = int(np.clip(mid - wide / 2, 0, was - wide))
            stage, me = (wide, H), (me[0], me[1] - left, me[2])
        offs = songfx.places(float(np.median(me[1])), body, stage[0])
        first = max(0.0, min(row["from"] - 24, clip["seconds"] - 48))
        span = min(48.0, clip["seconds"] - first - 0.2)
        around = songfx.watch(self.frames({**row, "from": first, "sync": False, "zoom": 1, "speed": 1}, int(span * self.fps), even(full), rate), 1) if offs else []
        good = []
        for n in range(len(around) - int(length * rate) - 1):
            t, they = first + n / rate, around[n:n + int(length * rate) + 2]
            if abs(t - row["from"]) > length + 0.5 and songfx.whole(they, *even(full)):
                path = songfx.follow(they, 1 / rate, count, self.fps, big)
                # A head as big as the artist's the whole way, or it looks like somebody else.
                good.append((float(np.percentile(np.abs(np.log(songfx.grown(me, path, H) * path[2] / me[2])), 85)), t, path))
        picks = []
        for g in sorted(good, key=lambda g: g[0]):
            if g[0] < 0.3 and len(picks) < 8 and all(abs(g[1] - o[1]) > length * 0.9 for o in picks):
                picks.append(g)

        def at(r, k, size, cut):  # (how clean the cut is, the pose) in one picture of a moment
            im = next(self.frames({**r, "from": r["from"] + k * length, "sync": False, "zoom": 1, "speed": 1}, 1, size, first=True))
            m, box, spot = songfx.cutout(im, None, cut)
            if box is None or spot[0] is None:
                return None
            m = songfx.fine(im, m, box) if cut else m
            return songfx.clean(m), songfx.pose(m, spot, H)
        moments = (0.3, 0.6, 0.9)
        mine, looked = [at({**row, "from": row["from"] + (LEAD if row.get("sync") else 0)}, k, full if open_up else stage, False) for k in moments], []
        for g in picks:
            looks = [at({**row, "from": g[1]}, k, full, True) for k in moments]
            if None not in looks:
                looked.append((g, max(l[0] for l in looks), [l[1] for l in looks]))
        apart = lambda a, b: float(np.mean([songfx.unlike(x, y) for x, y in zip(a, b)])) if all(v is not None for v in (*a, *b)) else 0.3
        me_pose, cost = [m and m[1] for m in mine], lambda c: 2 * c[0][0] + 2 * c[1]
        neat = [c for c in looked if c[1] < 0.35]
        sets = [(sum(cost(c) for c in s) / len(s) - 1.2 * min([apart(c[2], me_pose) for c in s] + [apart(x[2], y[2]) for x, y in itertools.combinations(s, 2)]), s)
                for s in itertools.combinations(neat, min(len(offs), 2, len(neat)))] if neat else []
        two = [c[0] for c in min(sets, key=lambda s: s[0])[1]] if sets else []
        print("Clones: " + (", ".join(f"{g[1]:.1f} s (off by {g[0]:.2f})" for g in two) or "no other moments show the artist whole and as near, or there is no room beside them"))
        if not two:
            return None
        hits = (event.get("hits") or [])[:2] or [begin, begin]
        offs = offs if len(two) == len(offs) else [max(offs, key=abs)]
        placed = [(songfx.stand(me, g[2], stage, off), off) for g, off in zip(two, offs)]
        rows = [{**row, "from": g[1], "sync": False, "zoom": 1, "speed": 1} for g in two]

        def draw():
            state = {}
            pics = zip(self.frames(row, count, full if open_up else stage), *(self.frames(r, count, full) for r in rows))
            for n, (im, *others) in enumerate(pics):
                t = begin + n / self.fps
                im = songfx.clones(im[:, left:left + stage[0]] if open_up else im, [(o, p[0][n], hits[min(j, len(hits) - 1)], p[1]) for j, (o, p) in enumerate(zip(others, placed))], t, state)
                yield songfx.opened(im, t, hits[0], self.size) if open_up else im
        return draw()

    def shot(self, row, count, begin, n, events, after, behind):
        """The shot's finished pictures, effects and all. `after`: the next shot and its frames, for what crosses the cut. `self.tail` keeps the
        last picture without its effects, which a whip on the next shot starts from."""
        shot = songfx.Shot(self.size, self.fps, begin, begin + count / self.fps, n, (lambda: next(self.frames(*after, first=True), None)) if after else None, behind)
        if row.get("panels"):
            size = songfx.panel_size(self.size)
            three = zip(*(self.frames({**row, **p, "zoom": 1}, count, size) for p in row["panels"]))
            source = (songfx.panels(p, begin + k / self.fps, begin, count / self.fps / 4, self.size) for k, p in enumerate(three))
        elif any(e["id"] == "ramp" for e in events):
            rate = int(min(60, round(self.clips[row["clip"]]["fps"])))
            source = songfx.ramped(self.frames(row, count, rate=rate), rate, count / self.fps * float(row["speed"]), count, self.fps)
        elif two := next((self.cloned(row, count, begin, e) for e in events if e["id"] == "clones"), None):
            source = two
        else:
            source = self.frames(row, count)
        for k, im in enumerate(source):
            self.tail = im
            yield songfx.draw(im, begin + k / self.fps, events, shot)

    def cut_fx(self, row, out, count, start, words, begin, n, events, after, behind):
        """A shot with effects, drawn picture by picture between two FFmpegs."""
        top, save = self.finish(start, words)
        (w, h), done = self.size, 0
        proc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", str(self.fps), "-i", "-", "-vf", ",".join(top), "-frames:v", str(count), *save, out], stdin=subprocess.PIPE)
        try:
            for im in self.shot(row, count, begin, n, events, after, behind):
                proc.stdin.write(np.ascontiguousarray(im).tobytes())
                done += 1
        finally:
            proc.stdin.close()
            code = proc.wait()
        if code or done != count:
            raise RuntimeError(f"A shot with effects came out wrong ({done} of {count} frames).")
        return self.tail


def on_frames(plan, fps, song):
    """The effects with their times on whole frames, so nothing spills over a cut. The bass shake gets its kicks from the song."""
    begin = float(plan["from"])
    whole = lambda t: begin + round((float(t) - begin) * fps) / fps
    out = []
    for e in plan.get("fx") or []:
        if e.get("off"):  # he took it off after watching
            continue
        e = {**e, **{k: whole(e[k]) for k in ("start", "end", "at") if e.get(k) is not None}, "hits": [whole(t) for t in e.get("hits") or []]}
        if e["id"] == "shake":
            e["hits"] = songfx.kicks_in(song(), SR, e["start"], e["end"]) or [e["start"]]
        out.append(e)
    return out


def build(plan, clips, song, out, folder, stage=lambda _name: None):
    """The finished file: every shot, then the song under them exactly as it was sent."""
    from render_director_jobs import final_rate
    begin, end, size, fps = float(plan["from"]), float(plan["to"]), SIZES[plan["size"]], rate_of(clips)
    at = lambda t: int(round((t - begin) * fps))
    stage("cutting")
    plan = {**plan, "rows": [dict(r) for r in plan["rows"]]}
    events = on_frames(plan, fps, lambda: _audio(song, min(duration_of(song), MAX_SONG_SECONDS)))
    covers, events = {e["id"] for e in events if e["id"] in ("grain", "bars")}, [e for e in events if e["id"] not in ("grain", "bars")]
    words = write_words(plan, os.path.join(folder, "words.ass"), begin)
    busy = [(c["start"], c["end"] + 0.4) for c in [plan.get("card") or {"start": 0, "end": 0}, *(plan.get("words") or [])]] + ([(begin, end)] if "bars" in covers else [])
    look, grain = songfx.look_filters(plan.get("look") or "natural", folder)
    preset = os.getenv("DIRECTOR_FINAL_PRESET") or ("veryfast" if end - begin > 60 else "medium")
    cutter = Cutter(clips, fps, size, look, words, GRAIN if "grain" in covers else grain, "grain" in covers, ["-preset", preset, "-crf", os.getenv("DIRECTOR_FINAL_CRF", "17"), *final_rate(end - begin)])
    cutter.clean = plan.get("style") == "clean" and plan.get("look") == "bright"
    gone = {(round(float(e["start"]), 2), e["id"]) for e in plan.get("fx") or [] if e.get("off")}
    for row in plan["rows"]:  # an effect he took off leaves the shot as it would have been
        if (round(float(row["start"]), 2), "panels") in gone:
            row.pop("panels", None)
        if (round(float(row["start"]), 2), "slow") in gone:
            row["speed"] = 0.5
    rows = [r for r in plan["rows"] if at(r["end"]) - at(r["start"]) >= 1]
    names, behind, lost = [], None, 0
    for n, row in enumerate(rows):
        frames, start = at(row["end"]) - at(row["start"]), at(row["start"]) / fps
        if n == len(rows) // 2:
            stage("rendering")
        name, shown = os.path.join(folder, f"shot-{n:04d}.mp4"), any(a < row["end"] and b > row["start"] for a, b in busy)
        a, b = begin + start, begin + start + frames / fps
        mine = [e for e in events if e["start"] < b - 1e-4 and e["end"] > a + 1e-4 and e["id"] != "slow"]
        try:
            if mine or row.get("panels"):
                behind = cutter.cut_fx(row, name, frames, start, shown, a, n, mine, (rows[n + 1], at(rows[n + 1]["end"]) - at(rows[n + 1]["start"])) if n + 1 < len(rows) else None, behind)
            else:
                cutter.cut(row, name, frames, start, shown)
                behind = None
        except Exception as exc:  # an effect is a bonus: the shot goes in without it
            if not mine and not row.get("panels"):
                raise
            print(f"Effects {[e['id'] for e in mine]} on shot {n + 1} failed, cut without them: {type(exc).__name__}: {str(exc)[:200]}")
            cutter.cut({**row, "speed": min(1.0, float(row.get("speed") or 1))}, name, frames, start, shown)
            behind, lost = None, lost + 1
        names.append(name)
    listing = os.path.join(folder, "shots.txt")
    with open(listing, "w", encoding="utf-8") as handle:
        handle.writelines(f"file '{name}'\n" for name in names)
    length = at(end) / fps
    fades = ["-af", f"afade=t=in:d=0.02,afade=t=out:st={max(0, length - 0.4):.3f}:d=0.4"] if plan["size"] == "tall" else []
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", "-f", "concat", "-safe", "0", "-i", listing, "-ss", f"{begin:.3f}", "-t", f"{length:.3f}", "-i", song, "-map", "0:v:0", "-map", "1:a:0",
                    "-c:v", "copy", *fades, "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", out],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=900)
    for name in names:
        os.remove(name)
    print(f"Music video: {len(names)} shots, {length:.1f} s, {size[0]}x{size[1]} at {fps}, {len(events)} effects" + (f", {lost} shots without theirs." if lost else "."))
    return size


def make(job, out, folder, kept, keep_dir, ask, download, stage):
    """One of the two videos. `kept` holds what was learned about the clips, so the second video doesn't look again."""
    plan, join, video = job["plan_snapshot"], (job.get("source") or {}).get("join") or {}, str(job.get("content_video_id") or "")
    if not join.get("song") or not join.get("parts"):
        raise RuntimeError("The song or the clips are missing.")
    key = f"{video}:music:{plan.get('clipColor')}"
    known = kept.get(key)
    if not known:
        for old in [k for k in kept if ":music:" in str(k)]:  # pictures of another video only take up memory
            del kept[old]
        song = os.path.join(keep_dir, f"song-{video}")
        download(join["song"], song)
        known = kept[key] = {"song": song, "clips": []}
        color = None
        if plan.get("clipColor"):
            import director_color
            color = director_color.fetch(job, ask, keep_dir)
        for url in join["parts"]:
            known["clips"].append(look_through(url, keep_dir, color, bool((plan.get("clipColor") or {}).get("look"))))
        sound = _audio(song, min(duration_of(song), MAX_SONG_SECONDS))
        shape = _envelope(sound)
        for n, clip in enumerate(known["clips"], start=1):
            clip["spans"] = takes_in(sound, clip.pop("sound"), shape)
            print(f"Clip {n}: {clip['seconds']:.0f} s, " + (", ".join(f"song from {s['at']:.2f} at {s['start']:.1f}-{s['end']:.1f}" for s in clip["spans"]) or "no song in it"))
    for clip, url in zip(known["clips"], join["parts"]):
        clip["url"] = url  # a signed address lasts two hours, so every job brings its own
    if not plan.get("rows"):
        stage("transcribing")
        lyrics = str(plan.get("lyrics") or "")
        if known.get("lyrics") != lyrics or "facts" not in known:
            known.update(lyrics=lyrics, facts=hear_song(known["song"], lyrics)["facts"])
        stage("directing")
        answer = ask({"action": "cut", "jobId": job["id"], "song": known["facts"], "stills": pictures(known["clips"]),
                      "clips": [{"seconds": round(c["seconds"], 2), "fps": round(c["fps"], 2), "tall": c["size"][1] > c["size"][0], "spans": c["spans"]} for c in known["clips"]]})
        plan = job["plan_snapshot"] = answer.get("plan") or {}
        if not plan.get("rows"):
            raise RuntimeError("The Director returned no cut.")
    return build(plan, known["clips"], known["song"], out, folder, stage)
