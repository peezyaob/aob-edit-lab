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
Each FFmpeg step is its own short run so memory stays low on the cloud worker.
"""
from __future__ import annotations

import os
import subprocess

import numpy as np

import director_mv
from director_grade import write_cube
from director_join import display_size, work_rate

FPS = 30
SR = 11025            # analysis sample rate
HOP = 256             # envelope hop: about 23 ms
MAX_SONG_SECONDS = 600
MIN_MATCH = 0.25      # band correlation needed to call a clip a synced take (song through a phone
                      # speaker scores about 0.6; a clip without the song about 0.1)
CLEAR_MATCH = (0.17, 1.8)   # a quieter match counts too when no other place in the song comes close: a take at 0.244
                            # with 2.5 times the runner-up was shown out of sync as filler (2026-12-24)


def _audio(path: str, seconds: float | None = None) -> np.ndarray:
    cmd = ["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(SR)]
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
    return (f"{lut_filter(lut)}scale={width}:{height}:force_original_aspect_ratio=decrease:flags=lanczos,"
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps={FPS}:start_time=0,format=yuv420p")


def picture_seconds(path: str) -> float:
    """Length of the picture alone (the sound in a phone clip can run a little longer)."""
    out = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration",
                                   "-of", "csv=p=0", path], text=True, timeout=60).strip().strip(",")
    try:
        return float(out)
    except ValueError:
        return duration_of(path)


def _cut(src: str, start: float, frames: int, out: str, loop: bool, picture: str, rate: list[str]) -> None:
    """Exactly `frames` frames from `start` of the uploaded clip. If the clip runs out, its last frame holds,
    so every later cut stays on the song's beat."""
    cmd = ["ffmpeg", "-v", "error", "-y"]
    if loop:
        cmd += ["-stream_loop", "-1"]
    cmd += ["-threads", "2", "-ss", f"{max(0.0, start):.3f}", "-i", src, "-map", "0:v:0",
            "-vf", picture + ",tpad=stop_mode=clone:stop_duration=2", "-frames:v", str(frames), "-an",
            "-c:v", "libx264", "-preset", WORK_PRESET, "-crf", WORK_CRF, *rate, "-threads", "2", "-r", str(FPS),
            "-video_track_timescale", "15360", out]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=600)


def _drop(paths: list[str]) -> None:
    for path in paths:
        try:
            os.remove(path)
        except OSError:
            pass


def build_music_video(parts: list[str], song_path: str, out: str, workdir: str,
                      luts: list[str | None] | None = None) -> dict:
    """Make one MP4 at `out`: the clips cut to the song, with the song as the sound."""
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
    listing = os.path.join(workdir, "music-cuts.txt")
    pieces = []
    pictures = [_picture(width, height, lut) for lut in luts]
    rates = [work_rate(part, length) for part in parts]
    for k, c in enumerate(cuts):
        frames = int(round(c["end"] * FPS)) - int(round(c["start"] * FPS))
        if frames <= 0:
            continue
        piece = os.path.join(workdir, f"music-cut-{k:03d}.mp4")
        _cut(parts[c["clip"]], c["from"], frames, piece, bool(c.get("loop")), pictures[c["clip"]], rates[c["clip"]])
        pieces.append(piece)
    with open(listing, "w", encoding="utf-8") as handle:
        for piece in pieces:
            handle.write("file '" + piece.replace("'", "'\\''") + "'\n")
    print(f"Music video: {len(pieces)} cuts, {sum(os.path.getsize(p) for p in pieces) // 10**6} MB.", flush=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", listing, "-i", song_path,
                    "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000",
                    "-ac", "2", "-t", f"{length:.3f}", "-metadata", "comment=" + director_mv.notes(cuts, beat_map, looks),
                    "-movflags", "+faststart", out],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=900)
    _drop(pieces + [listing])
    synced = sum(1 for c in cuts if c["synced"])
    timeline = [{"start": round(c["start"], 2), "end": round(c["end"], 2), "clip": c["clip"] + 1, "synced": c["synced"]} for c in cuts]
    return {"clips": report, "cuts": len(cuts), "syncedCuts": synced, "seconds": round(length, 2), "timeline": timeline}
