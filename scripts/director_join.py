#!/usr/bin/env python3
"""Join several uploaded clips into one source video (owner, 2026-12-19).

The Lab can upload up to 10 clips for one video. Before the Director renders it, the worker
brings every clip to the first clip's frame size (as shown on the phone, rotation included)
and 30 fps, gives a silent track to any clip without sound so the audio stays in sync,
and puts them end to end in the order he picked them. Each clip is converted in its own
FFmpeg run, so memory stays low on the cloud worker.
"""
from __future__ import annotations

import json
import os
import subprocess

FPS = 30
MAX_SIDE = 1920


def _even(value: float) -> int:
    return max(2, int(round(value / 2.0)) * 2)


def display_size(path: str) -> tuple[int, int]:
    """Width and height as the clip is shown, after any phone rotation."""
    raw = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height:stream_tags=rotate:stream_side_data=rotation",
        "-of", "json", path,
    ], text=True, stderr=subprocess.PIPE, timeout=60)
    streams = json.loads(raw).get("streams") or []
    if not streams:
        raise ValueError("One of the clips has no video picture.")
    stream = streams[0]
    width, height = int(stream.get("width") or 0), int(stream.get("height") or 0)
    if width <= 0 or height <= 0:
        raise ValueError("One of the clips has no readable picture size.")
    rotation = 0
    try:
        rotation = int(float((stream.get("tags") or {}).get("rotate") or 0))
    except (TypeError, ValueError):
        rotation = 0
    for side in stream.get("side_data_list") or []:
        if "rotation" in side:
            try:
                rotation = int(float(side["rotation"]))
            except (TypeError, ValueError):
                pass
    if abs(rotation) % 180 == 90:
        width, height = height, width
    scale = min(1.0, MAX_SIDE / max(width, height))
    return _even(width * scale), _even(height * scale)


def has_audio(path: str) -> bool:
    raw = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "a:0",
        "-show_entries", "stream=index", "-of", "csv=p=0", path,
    ], text=True, stderr=subprocess.PIPE, timeout=60).strip()
    return bool(raw)


def work_rate(path: str) -> list[str]:
    """A ceiling for a working copy: three times the clip's own data rate, 16 to 50 Mbit/s. At CRF 12 grain in
    night footage could otherwise make a copy many times larger than the clip and fill the cloud machine."""
    try:
        seconds = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                                 "-of", "csv=p=0", path], text=True, timeout=60).strip())
        mbit = os.path.getsize(path) * 8 / 1e6 / seconds
    except (ValueError, ZeroDivisionError, OSError, subprocess.SubprocessError):
        mbit = 50.0
    rate = int(min(50, max(16, round(mbit * 3))))
    return ["-maxrate", f"{rate}M", "-bufsize", f"{rate * 2}M"]


def normalize(path: str, out: str, width: int, height: int, lut: str | None = None) -> None:
    """One clip at the shared size, 30 fps, H.264 + stereo AAC 48 kHz (near-lossless working copy)."""
    grade = ""
    if lut:  # numpy is only needed when a match grade is applied
        from director_grade import lut_filter
        grade = lut_filter(lut)
    picture = (f"{grade}scale={width}:{height}:force_original_aspect_ratio=decrease:flags=lanczos,"
               f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps={FPS},format=yuv420p")
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", path]
    if has_audio(path):
        cmd += ["-map", "0:v:0", "-map", "0:a:0"]
    else:
        cmd += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-map", "0:v:0", "-map", "1:a:0", "-shortest"]
    cmd += ["-vf", picture, "-c:v", "libx264", "-preset", "superfast", "-crf", "12", *work_rate(path),
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
            "-video_track_timescale", "15360", "-movflags", "+faststart", out]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=1800)


def join_clips(parts: list[str], out: str, workdir: str, luts: list[str | None] | None = None) -> str:
    """Join local clip files, in order, into one MP4 at `out`."""
    if len(parts) < 2:
        raise ValueError("Joining needs at least two clips.")
    width, height = display_size(parts[0])
    ready = []
    for index, part in enumerate(parts, start=1):
        fixed = os.path.join(workdir, f"joined-part-{index:02d}.mp4")
        normalize(part, fixed, width, height, luts[index - 1] if luts and index - 1 < len(luts) else None)
        ready.append(fixed)
    listing = os.path.join(workdir, "joined-parts.txt")
    with open(listing, "w", encoding="utf-8") as handle:
        for fixed in ready:
            handle.write("file '" + fixed.replace("'", "'\\''") + "'\n")
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", listing,
        "-c", "copy", "-movflags", "+faststart", out,
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=900)
    for fixed in ready:
        os.remove(fixed)
    return out


def join_from_urls(urls: list[str], workdir: str, download, grade=None) -> str:
    """Download each part in order, join them, and return the joined file's path."""
    local = []
    for index, url in enumerate(urls, start=1):
        target = os.path.join(workdir, f"part-{index:02d}")
        download(url, target)
        local.append(target)
    luts = None
    if grade:
        from director_grade import part_luts
        luts = part_luts(grade, len(local), workdir)
    joined = join_clips(local, os.path.join(workdir, "joined-source.mp4"), workdir, luts)
    for target in local:
        os.remove(target)
    return joined
