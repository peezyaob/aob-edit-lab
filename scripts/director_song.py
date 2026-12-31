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
import os
import re
import subprocess

import numpy as np

import director_mv
from director_music import HOP, MAX_SONG_SECONDS, SR, _audio, _envelope, duration_of, match_offset, picture_seconds, refine_offset

FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts")
SIZES = {"wide": (1920, 1080), "tall": (1080, 1920)}
WINDOW, STEP = 24, 12   # seconds of a clip matched at a time
SURE = 0.17             # how much a few seconds of a clip must sound like that place in the song. Without the song it's about 0.05
LEAST = 4.0             # a shorter take is no use
LEAD = 0.02             # the picture a hair ahead of the sound reads as tight; behind it reads as wrong
PICTURES = 90           # the most small pictures the Director is sent
#: Effects for one shot, by the ids in supabase/functions/_shared/songEffects.ts: a function (frames a second) -> FFmpeg filters. None picked yet.
FX: dict = {}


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
    from director_grade import write_cube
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
    proc, small = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL), []

    def frames():
        while len(data := proc.stdout.read(w * h * 3)) == w * h * 3:
            frame = np.frombuffer(data, np.uint8).reshape(h, w, 3)
            small.append(cv2.imencode(".jpg", cv2.resize(frame, (w // 2, h // 2), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 72])[1].tobytes())
            yield frame

    look = director_mv.look_at(url, seconds, frames=(source := frames()), rate=rate)
    for _ in source:  # the finder stopped early: the rest of the sound is still needed
        pass
    proc.stdout.close()
    if proc.wait() or not small:
        raise RuntimeError("A clip could not be read.")
    level = None if own_look else director_mv.balance(look)
    lut = write_cube(level, os.path.join(folder, f"clip-{abs(hash(url))}.cube")) if level else None
    heard = np.fromfile(sound, dtype="<i2").astype(np.float32) / 32768 if sound else np.zeros(0, dtype=np.float32)
    if sound:
        os.remove(sound)
    return {"url": url, "seconds": seconds, "size": (wide, high), "fps": float(output_rate(url, 1.0)), "color": hdr, "own": own, "lut": lut, "look": {"faces": look["faces"]}, "sound": heard,
            "small": small, "rate": rate}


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
    low, up = (int(high * 0.25), int(high * 0.27)) if tall else (int(high * 0.085), int(high * 0.10))  # a Reel's own buttons cover its bottom
    shade = "&H64000000"
    style = lambda name, font, size, color, align, bottom, bold=0, space=0: f"Style: {name},{font},{size},{color},{color},&H28000000,{shade},{bold},0,0,0,100,100,{space},0,1,1.6,2.4,{align},70,70,{bottom},1"
    head = ["[Script Info]", "ScriptType: v4.00+", f"PlayResX: {wide}", f"PlayResY: {high}", "WrapStyle: 0", "ScaledBorderAndShadow: yes", "", "[V4+ Styles]",
            "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
            style("Line", "DM Sans", line, "&H00FFFFFF", 2, low, bold=1), style("Loud", "Barlow Condensed ExtraBold", loud, _bgr(plan["accent"]), 2, up),
            style("Name", "DM Sans", 46, "&H00FFFFFF", 5, 0, bold=1, space=9), style("Title", "Barlow Condensed ExtraBold", 250, "&H00FFFFFF", 5, 0, space=2),
            "", "[Events]", "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text"]
    say = lambda name, a, b, text, layer=0: head.append(f"Dialogue: {layer},{_clock(a - zero)},{_clock(b - zero)},{name},,0,0,0,,{text}")
    if card.get("end", 0) > card.get("start", 0) and (card.get("title") or card.get("artist")):
        title, name = _safe(card.get("title", "")).upper(), _safe(card.get("artist", "")).upper()
        room, middle = wide * 0.86, int(high * (0.27 if tall else 0.5))
        size = _fit(title, 300 if tall else 320, room)
        rows = [title]
        if size < 150 and " " in title:  # two lines, split near the middle
            cut = min((i for i, c in enumerate(title) if c == " "), key=lambda i: abs(i - len(title) / 2))
            rows = [title[:cut], title[cut + 1:]]
            size = _fit(max(rows, key=len), 230, room)
        say("Title", card["start"], card["end"], f"{{\\pos({wide // 2},{middle})\\fs{size}\\fad(260,220)\\fscx106\\fscy106\\t(0,2400,\\fscx100\\fscy100)}}" + "\\N".join(rows), 2)
        say("Name", card["start"], card["end"], f"{{\\pos({wide // 2},{middle - int(size * 0.5 * len(rows)) - 34})\\fs{_fit(name, 46, room, 0.85)}\\fad(260,220)}}{name}", 2)
    words = sorted(plan.get("words") or [], key=lambda c: c["start"])
    for cue, after in zip(words, [*words[1:], None]):
        end = max(cue["end"], min(cue["end"] + 0.35, after["start"] if after else plan["to"]))  # stays until the next one, so nothing blinks
        if after:
            end = min(end, max(after["start"], cue["start"] + 0.1))
        text = _safe(cue["text"])
        if cue.get("hard"):
            text = text.upper()
            say("Loud", cue["start"], end, f"{{\\fs{_fit(text, loud, (wide - 140) * (1.9 if tall else 1.0))}\\fscx112\\fscy112\\t(0,110,\\fscx100\\fscy100)}}{text}", 1)
        else:
            say("Line", cue["start"], end, f"{{\\fad(60,40)}}{text}")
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


def frame_for(row, clip, size, seconds):
    """(scaled size, crop x, crop y): the picture filled edge to edge with the face where it belongs. Inside a shot it only eases along."""
    wide, high = size
    cw, ch = clip["size"]
    fill = max(wide / cw, high / ch) * float(row.get("zoom") or 1)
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


def cut_shot(row, clip, out, frames, fps, size, start, look, words, rate, preset):
    """One shot, finished: exactly `frames` frames. `start` is its second in the video, for the words on it."""
    from director_grade import lut_filter
    seconds, speed = frames / fps, float(row.get("speed") or 1)
    (sw, sh), x, y = frame_for(row, clip, size, seconds)
    begin = min(max(0.0, row["from"] + (LEAD if row.get("sync") else 0)), max(0.0, clip["seconds"] - 0.1))
    steps = [clip["color"].replace("{w}", str(sw)).replace("{h}", str(sh)).rstrip(","), f"scale={sw}:{sh}:flags=lanczos", clip["own"].rstrip(","), lut_filter(clip["lut"]).rstrip(","),
             f"setpts=(PTS-STARTPTS)/{speed}", f"fps={fps}:start_time=0", f"crop={size[0]}:{size[1]}:x='{x}':y='{y}'", *look, *(FX[row["fx"]](fps) if row.get("fx") in FX else []),
             "tpad=stop=-1:stop_mode=clone"]  # a clip that runs out holds its last picture, so every later cut stays on the beat
    if words:
        steps += [f"setpts=PTS+{start:.4f}/TB", f"subtitles=filename='{words}':fontsdir='{FONTS}'", "setpts=PTS-STARTPTS"]
    steps += ["setsar=1", "format=yuv420p", "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"]
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-y", "-threads", "2", *_reading(clip["url"]), "-ss", f"{begin:.3f}", "-t", f"{seconds * speed + 0.5:.3f}", "-i", clip["url"], "-map", "0:v:0",
           "-vf", ",".join(s for s in steps if s), "-frames:v", str(frames), "-an", "-c:v", "libx264", "-preset", preset, "-crf", os.getenv("DIRECTOR_FINAL_CRF", "17"), *rate, "-threads", "2",
           "-pix_fmt", "yuv420p", "-video_track_timescale", "90000", out]
    for turn in range(3):  # the clip comes over the network, so one bad read isn't the end of the video
        try:
            subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=900)
            return out
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if turn == 2:
                raise


def build(plan, clips, song, out, folder, stage=lambda _name: None):
    """The finished file: every shot, then the song under them exactly as it was sent."""
    from render_director_jobs import final_rate
    begin, end, size, fps = float(plan["from"]), float(plan["to"]), SIZES[plan["size"]], rate_of(clips)
    at = lambda t: int(round((t - begin) * fps))
    stage("cutting")
    words = write_words(plan, os.path.join(folder, "words.ass"), begin)
    busy = [(c["start"], c["end"] + 0.4) for c in [plan.get("card") or {"start": 0, "end": 0}, *(plan.get("words") or [])]]
    look = director_mv.look_filters(plan.get("look") or "natural", folder)
    preset = os.getenv("DIRECTOR_FINAL_PRESET") or ("veryfast" if end - begin > 60 else "medium")
    names = []
    for n, row in enumerate(plan["rows"]):
        frames = at(row["end"]) - at(row["start"])
        if frames < 1:
            continue
        if n == len(plan["rows"]) // 2:
            stage("rendering")
        shown = words if any(a < row["end"] and b > row["start"] for a, b in busy) else None
        names.append(cut_shot(row, clips[row["clip"]], os.path.join(folder, f"shot-{n:04d}.mp4"), frames, fps, size, at(row["start"]) / fps, look, shown, final_rate(end - begin), preset))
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
    print(f"Music video: {len(names)} shots, {length:.1f} s, {size[0]}x{size[1]} at {fps}.")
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
