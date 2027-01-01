#!/usr/bin/env python3
"""Music videos: line every clip up with the song and cut them into one video (owner, 2026-12-19).

He uploads the song and 1 to 10 clips. Takes filmed with the song playing out loud are matched to
the song by their sound, so each take lands exactly where it was filmed and the lips stay in sync.
Clips without the song in them are B-roll. The worker then:
- cuts between the takes on the bar lines (about every two bars), never showing the same take
  twice in a row when another one covers that moment, favouring sharp, well-lit takes;
- fills any part of the song no take covers with B-roll, or with a take shown away from its own
  timing when there is no B-roll;
- runs the full length of the song and puts the original song under the picture.
The result is written to one MP4 and becomes the video's source, like a joined upload.
Clips are read one stretch at a time straight into that file, so memory stays low on the cloud worker.
"""
from __future__ import annotations

import os
import subprocess
import tempfile
import threading

import numpy as np

import director_mv
from director_grade import write_cube
from director_join import display_size, net, work_rate

FPS = 30
SR = 11025            # analysis sample rate
HOP = 256             # envelope hop: about 23 ms
MAX_SONG_SECONDS = 600
MIN_MATCH = 0.25      # band correlation needed to call a clip a synced take (song through a phone
                      # speaker scores about 0.6; a clip without the song about 0.1)
CLEAR_MATCH = (0.17, 1.8)   # a quieter match counts too when no other place in the song comes close: a take at 0.244
                            # with 2.5 times the runner-up was shown out of sync as filler (2026-12-24)


def _audio(path: str, seconds: float | None = None) -> np.ndarray:
    cmd = ["ffmpeg", "-v", "error", *net(path), "-i", path, "-vn", "-ac", "1", "-ar", str(SR)]
    if seconds:
        cmd += ["-t", f"{seconds:.3f}"]
    cmd += ["-f", "f32le", "-"]
    raw = subprocess.run(cmd, capture_output=True, timeout=900).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def duration_of(path: str) -> float:
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                   "-of", "csv=p=0", path], text=True, timeout=60).strip()
    return float(out or 0)


def _envelope(y: np.ndarray) -> np.ndarray:
    """Per-band onset features (bands x frames) in the 300 Hz to 5 kHz range a phone speaker plays.

    Many bands, not one summed envelope: a drum loop sounds the same every bar, but the notes and
    the voice don't, and that is what pins a take to one place in the song.
    """
    if y.size < HOP * 8:
        return np.zeros((0, 0), dtype=np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(y, 1024)[::HOP] * np.hanning(1024).astype(np.float32)
    spec = np.abs(np.fft.rfft(frames, axis=1))
    freqs = np.fft.rfftfreq(1024, 1.0 / SR)
    edges = np.geomspace(300, 5000, 25)
    bands = np.stack([spec[:, (freqs >= lo) & (freqs < hi)].sum(axis=1) for lo, hi in zip(edges[:-1], edges[1:])], axis=0)
    bands = np.log1p(bands * 50.0)
    flux = np.maximum(0.0, np.diff(bands, axis=1, prepend=bands[:, :1]))
    flux = flux - flux.mean(axis=1, keepdims=True)
    std = flux.std(axis=1, keepdims=True)
    return (flux / np.where(std > 1e-6, std, 1.0)).astype(np.float32)


def match_offset(song_env: np.ndarray, clip_env: np.ndarray) -> tuple[float, float, float]:
    """Where the clip sits in the song: (song seconds at clip start, score, peak ratio).

    Score is the average per-band correlation over the overlap: about 1.0 for a clean copy,
    0.3 to 0.6 through a phone speaker in a room, and near 0 for a clip without the song.
    """
    if clip_env.size == 0 or song_env.size == 0 or clip_env.shape[1] < 40 or song_env.shape[1] < 40:
        return 0.0, 0.0, 0.0
    ns, nc = song_env.shape[1], clip_env.shape[1]
    n = 1 << int(np.ceil(np.log2(ns + nc)))
    corr = np.fft.irfft((np.fft.rfft(song_env, n, axis=1) * np.conj(np.fft.rfft(clip_env, n, axis=1))).sum(axis=0), n)
    corr /= song_env.shape[0]
    # corr[k] = sum_t song[t + k] * clip[t]; negative lags wrap to the end.
    lags = np.concatenate([np.arange(0, ns), np.arange(-(nc - 1), 0)])
    values = np.concatenate([corr[:ns], corr[n - (nc - 1):]])
    overlap = np.minimum(ns, lags + nc) - np.maximum(0, lags)
    valid = overlap >= max(40, int(0.5 * nc))  # at least half the clip inside the song
    if not valid.any():
        return 0.0, 0.0, 0.0
    norm = np.where(valid, values / np.maximum(overlap, 1), -np.inf)
    best = int(np.argmax(norm))
    guard = int(0.6 * SR / HOP)
    others = norm.copy()
    others[max(0, best - guard): best + guard + 1] = -np.inf
    second = float(np.max(others)) if np.isfinite(others).any() else 0.0
    score = float(norm[best])
    ratio = score / second if second > 1e-6 else (99.0 if score > 0 else 0.0)
    return float(lags[best]) * HOP / SR, score, ratio


def refine_offset(song: np.ndarray, clip: np.ndarray, coarse: float, search: float = 0.08) -> float:
    """Sharpen the match to a few milliseconds with phase correlation on the waveform."""
    start = int(round(coarse * SR))
    span = min(len(clip), int(20 * SR))
    pad = int(search * SR)
    lo = max(0, start - pad)
    hi = min(len(song), start + span + pad)
    if hi - lo < span // 2 or span < SR:
        return coarse
    piece, seg = song[lo:hi], clip[:span]
    n = 1 << int(np.ceil(np.log2(len(piece) + len(seg))))
    x = np.fft.rfft(piece, n) * np.conj(np.fft.rfft(seg, n))
    r = np.fft.irfft(x / (np.abs(x) + 1e-9), n)[: len(piece)]
    window = slice(max(0, start - lo - pad), min(len(r), start - lo + pad + 1))
    if window.stop <= window.start:
        return coarse
    best = window.start + int(np.argmax(r[window]))
    return (lo + best) / SR


def sharpness(path: str, length: float) -> float:
    """Mean detail of a few frames (Laplacian variance), used to prefer clear takes."""
    try:
        import cv2
        cap = cv2.VideoCapture(path)
        values = []
        for k in range(5):
            cap.set(cv2.CAP_PROP_POS_MSEC, 1000.0 * length * (k + 0.5) / 5)
            ok, frame = cap.read()
            if not ok:
                continue
            gray = cv2.cvtColor(cv2.resize(frame, (270, 480)), cv2.COLOR_BGR2GRAY)
            values.append(float(cv2.Laplacian(gray, cv2.CV_64F).var()) * (0.4 + 0.6 * min(1.0, gray.mean() / 90.0)))
        cap.release()
        return float(np.mean(values)) if values else 0.0
    except Exception:
        return 0.0


# Working copies are near-lossless (owner, 2026-12-21: "keep the original quality"). Only the final
# render decides the delivered quality, so these steps must not soften the footage first.
WORK_CRF = "12"
# At the same CRF, superfast keeps at least the detail of "fast" in about a quarter of the time; the file is
# larger. On the small cloud machine "fast" took over an hour for four clips, near the two-hour lease (2026-12-23).
WORK_PRESET = "superfast"


def _picture(width: int, height: int, lut: str | None) -> str:
    from director_grade import lut_filter
    # The color goes on after the picture is made smaller. On 4K footage that is four times fewer pixels to color,
    # and it was most of the work: 40 s against 17 s for six seconds of a 4K clip on one core (2027-01-01).
    return (f"scale={width}:{height}:force_original_aspect_ratio=decrease:flags=lanczos,{lut_filter(lut)}"
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps={FPS}:start_time=0,format=yuv420p")


def picture_seconds(path: str) -> float:
    """Length of the picture alone (the sound in a phone clip can run a little longer)."""
    out = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration",
                                   "-of", "csv=p=0", path], text=True, timeout=60).strip().strip(",")
    try:
        return float(out)
    except ValueError:
        return duration_of(path)


def _runs(cuts: list[dict]) -> list[dict]:
    """The shots as stretches to read: shots that carry on in the same clip are read in one go, not opened again each time."""
    runs: list[dict] = []
    for c in cuts:
        first, last = int(round(c["start"] * FPS)), int(round(c["end"] * FPS))
        if last <= first:
            continue
        old = runs[-1] if runs else None
        if old and not c.get("loop") and not old["loop"] and old["clip"] == c["clip"] \
                and abs(old["from"] + old["frames"] / FPS - c["from"]) < 0.75 / FPS:
            old["frames"] += last - first
        else:
            runs.append({"clip": c["clip"], "from": c["from"], "frames": last - first, "loop": bool(c.get("loop"))})
    return runs


def _read(src: str, start: float, frames: int, loop: bool, picture: str) -> list[str]:
    """FFmpeg arguments for exactly `frames` plain pictures from `start` of the uploaded clip. If the clip runs out,
    its last frame holds, so every later cut stays on the song's beat."""
    return ["ffmpeg", "-v", "error", "-nostdin", *(["-stream_loop", "-1"] if loop else []), *net(src), "-threads", "2",
            "-ss", f"{max(0.0, start):.3f}", "-i", src, "-map", "0:v:0", "-vf", picture + ",tpad=stop_mode=clone:stop_duration=2",
            "-frames:v", str(frames), "-an", "-r", str(FPS), "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"]


def _color_tags(path: str) -> list[str]:
    """The clip's own color labels. Plain pictures don't carry them, and a player would then guess."""
    raw = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                   "stream=color_range,color_space,color_transfer,color_primaries", "-of", "default=nw=1", path], text=True, timeout=60)
    found = dict(line.split("=", 1) for line in raw.split() if "=" in line)
    flags = {"color_range": "-color_range", "color_space": "-colorspace", "color_transfer": "-color_trc", "color_primaries": "-color_primaries"}
    return [x for key, flag in flags.items() if found.get(key) not in (None, "unknown", "reserved", "N/A", "gbr") for x in (flag, found[key])]


def film(runs: list[dict], parts: list[str], pictures: list[str], size: tuple[int, int], out: str, rate: list[str],
         song: str | None = None, length: float = 0.0, comment: str = "") -> None:
    """Every stretch, one after the other, straight into one file. Nothing is kept in between: on the cloud worker files
    count toward its memory, and a file for every shot plus the joined copy stopped it at the end of a song, each time
    after 40 minutes of work (2027-01-01)."""
    width, height = size
    frame = width * height * 3 // 2
    tags = _color_tags(parts[0])
    write = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", f"{width}x{height}", "-r", str(FPS), *tags, "-i", "-",
             *(["-i", song, "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2", "-t", f"{length:.3f}"] if song else []),
             "-c:v", "libx264", "-preset", WORK_PRESET, "-crf", WORK_CRF, *rate, "-g", str(FPS), "-threads", "2", *tags,
             "-video_track_timescale", "15360", *(["-metadata", "comment=" + comment] if comment else []), "-movflags", "+faststart", out]
    with tempfile.TemporaryFile() as said:
        writer = subprocess.Popen(write, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=said)
        reader = None
        try:
            for run in runs:
                reader = subprocess.Popen(_read(parts[run["clip"]], run["from"], run["frames"], run["loop"], pictures[run["clip"]]),
                                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
                # A reader that stops giving pictures would otherwise hold the render for good.
                watch = threading.Timer(300 + run["frames"] * 2, reader.kill)
                watch.start()
                got = 0
                try:
                    while chunk := reader.stdout.read(1 << 20):
                        writer.stdin.write(chunk)
                        got += len(chunk)
                finally:
                    watch.cancel()
                    reader.stdout.close()
                reader.wait()
                # One picture too few would put every later shot off the beat.
                if got != run["frames"] * frame:
                    raise RuntimeError(f"Clip {run['clip'] + 1} stopped early ({got // frame} of {run['frames']} frames).")
            writer.stdin.close()
            if writer.wait(timeout=900):
                raise OSError("the encoder stopped")
        except OSError:  # the encoder went away: its own words say why
            writer.kill()
            writer.wait()
            said.seek(0)
            raise RuntimeError("The music video could not be written. " + said.read().decode(errors="replace")[-400:]) from None
        finally:
            for proc in (reader, writer):
                if proc and proc.poll() is None:
                    proc.kill()
                    proc.wait()


def build_music_video(parts: list[str], song_path: str, out: str, workdir: str,
                      luts: list[str | None] | None = None, apart=None) -> dict:
    """Make one MP4 at `out`: the clips cut to the song, with the song as the sound. `apart` runs the listening and
    looking in a process of its own, so what it loaded is gone from memory before the long part starts."""
    args = (parts, song_path, workdir, luts)
    plan = apart(plan_music_video, *args) if apart else plan_music_video(*args)
    film(plan["runs"], parts, plan["pictures"], plan["size"], out, plan["rate"], song_path, plan["length"], plan["comment"])
    print(f"Music video: {plan['report']['cuts']} cuts read in {len(plan['runs'])} stretch(es), {os.path.getsize(out) // 10**6} MB.", flush=True)
    return plan["report"]


def plan_music_video(parts: list[str], song_path: str, workdir: str, luts: list[str | None] | None = None) -> dict:
    """Where every clip sits in the song, its color, and the shot list."""
    if not parts:
        raise ValueError("A music video needs at least one clip.")
    length = min(duration_of(song_path), MAX_SONG_SECONDS)
    if length < 3:
        raise ValueError("The song file is too short or could not be read.")
    song = _audio(song_path, length)
    song_env = _envelope(song)
    width, height = display_size(parts[0])

    takes, broll, report, looks = [], [], [], []
    for i, part in enumerate(parts):
        # Nothing is converted whole: only the seconds that are used get encoded, straight from the upload.
        # Full-length copies of every clip stopped the cloud machine partway, twice (2026-12-23).
        dur = max(0.0, min(duration_of(part), picture_seconds(part)) - 1.0 / FPS)
        sharp = sharpness(part, dur)
        clip = _audio(part)
        offset, score, ratio = match_offset(song_env, _envelope(clip))
        # A repeated chorus can match two places equally well; either one keeps the lips in sync.
        if score >= MIN_MATCH or (score >= CLEAR_MATCH[0] and ratio >= CLEAR_MATCH[1]):
            offset = refine_offset(song, clip, max(0.0, offset)) if offset >= 0 else offset
            takes.append({"i": i, "offset": offset, "dur": dur, "sharp": sharp})
            report.append({"clip": i + 1, "kind": "take", "at": round(offset, 3), "score": round(score, 3), "ratio": round(ratio, 2)})
        else:
            broll.append({"i": i, "dur": dur, "sharp": sharp})
            report.append({"clip": i + 1, "kind": "broll", "score": round(score, 3)})

        looks.append(director_mv.look_at(part, dur))

    # Every clip is balanced to the same skin and exposure, so the places match. A saved match grade wins.
    luts = [*(luts or []), *[None] * len(parts)][:len(parts)]
    for i, look in enumerate(looks):
        params = None if luts[i] else director_mv.balance(look)
        if params:
            luts[i] = write_cube(params, os.path.join(workdir, f"balance-{i + 1:02d}.cube"))
    print(f"Color balance on {sum(1 for l in luts if l)} of {len(parts)} clip(s).", flush=True)
    beat_map = director_mv.song_map(song, SR, HOP, length)
    cuts = director_mv.plan_shots(length, takes, broll, beat_map, looks)
    synced = sum(1 for c in cuts if c["synced"])
    timeline = [{"start": round(c["start"], 2), "end": round(c["end"], 2), "clip": c["clip"] + 1, "synced": c["synced"]} for c in cuts]
    # One ceiling for the whole file: the highest any of its clips would get.
    rate = max((work_rate(part, length) for part in parts), key=lambda r: int(r[1].rstrip("M")))
    return {"runs": _runs(cuts), "pictures": [_picture(width, height, lut) for lut in luts], "size": (width, height), "rate": rate,
            "length": length, "comment": director_mv.notes(cuts, beat_map, looks),
            "report": {"clips": report, "cuts": len(cuts), "syncedCuts": synced, "seconds": round(length, 2), "timeline": timeline}}
