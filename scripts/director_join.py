#!/usr/bin/env python3
"""Join several uploaded clips into one source video (owner, 2026-12-19).

The Lab can upload up to 30 clips for one video. Before the Director renders it, the worker
brings every clip to the first clip's frame size (as shown on the phone, rotation included)
and 30 fps, gives a silent track to any clip without sound so the audio stays in sync,
and puts them end to end in the order he picked them. Each clip is converted in its own
FFmpeg run, so memory stays low on the cloud worker, and each upload is deleted as soon as it is
converted: nine 4K clips once needed about 3 GB of disk here and the worker was killed every time.
Since 2026-12-30 each upload is also fetched only when its turn comes: an iPhone sends clips as they were filmed,
and thirty of those don't fit on the machine together.
"""
from __future__ import annotations

import json
import os
import subprocess
import urllib.request

FPS = 30
MAX_SIDE = 1920
# The most the converted clips of one video may take together. On the cloud worker files appear to count toward
# its 2 GB of memory: at 600 a 4.5-minute video needed 2,003 of 2,048 MB just before the end, where it stopped (2026-12-26).
WORK_MB = 400
# A single clip past this is read over the network while it is converted, and never kept here.
HUGE_MB = 500


def web(path) -> bool:
    return str(path).startswith(("http://", "https://"))


def net(path) -> list[str]:
    """What FFmpeg needs before a clip it reads over the network: carry on after a dropped connection."""
    return ["-reconnect", "1", "-reconnect_on_network_error", "1", "-reconnect_delay_max", "30"] if web(path) else []


def size_of(url: str) -> int | None:
    """How big the clip behind this address is, in bytes. None when it can't be told."""
    if not web(url):
        return None
    try:
        ask = urllib.request.Request(url, headers={"Range": "bytes=0-0", "User-Agent": "AOB-Director-Renderer/2.0"})
        with urllib.request.urlopen(ask, timeout=60) as r:
            return int(r.headers.get("Content-Range", "/0").rsplit("/", 1)[1]) if r.status == 206 else None
    except (OSError, ValueError):
        return None


def huge(url: str) -> bool:
    """Whether the clip behind this address is too big to keep on the machine. Unknown counts as no."""
    return (size_of(url) or 0) > HUGE_MB * 1_000_000


def fits(url: str, room: int) -> int | None:
    """The clip's size when it fits in `room` bytes, None when it doesn't. An unknown size counts as fitting, with nothing taken."""
    size = size_of(url) or 0
    return size if size <= room else None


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


def seconds_of(path: str) -> float:
    try:
        return max(0.0, float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                                       "-of", "csv=p=0", path], text=True, timeout=60).strip()))
    except (ValueError, subprocess.SubprocessError):
        return 0.0


def work_rate(path: str, total: float = 0.0) -> list[str]:
    """A ceiling for a working copy: three times the clip's own data rate, 16 to 50 Mbit/s. At CRF 12 grain in
    night footage could otherwise make a copy many times larger than the clip and fill the cloud machine.
    `total` is the length of the whole video in seconds: past about 64 s the ceiling comes down so all
    copies together stay near WORK_MB, but never under 8 Mbit/s."""
    try:
        mbit = os.path.getsize(path) * 8 / 1e6 / seconds_of(path)
    except (ZeroDivisionError, OSError):
        mbit = 50.0
    rate = int(min(50, max(16, round(mbit * 3))))
    if total > 0:
        rate = int(max(8, min(rate, WORK_MB * 8 / total)))
    return ["-maxrate", f"{rate}M", "-bufsize", f"{rate * 2}M"]


def cut_rate(total: float) -> list[str]:
    """The same ceiling for a copy with only the chosen parts, `total` seconds long: grain can't make it fill the machine."""
    rate = int(max(8, min(50, WORK_MB * 8 / max(1.0, total))))
    return ["-maxrate", f"{rate}M", "-bufsize", f"{rate * 2}M"]


def normalize(path: str, out: str, width: int, height: int, lut: str | None = None,
              total: float = 0.0, fps=FPS, color: str = "") -> None:
    """`color`: filters from director_color, which also fixes the color tags. One clip at the shared size, 30 fps unless told otherwise, H.264 + stereo AAC 48 kHz (near-lossless working copy)."""
    grade = ""
    if lut:  # numpy is only needed when a match grade is applied
        from director_grade import lut_filter
        grade = lut_filter(lut)
    import director_color
    normal = director_color.normal(path, os.path.dirname(os.path.abspath(out)), width, height)  # before his own color
    # Made smaller before the color goes on: on 4K footage coloring every pixel first was most of the work (2027-01-01).
    small = f"scale={width}:{height}:force_original_aspect_ratio=decrease:flags=lanczos," if (color or grade) and not normal else ""
    picture = (f"{normal}{small}{color}{grade}scale={width}:{height}:force_original_aspect_ratio=decrease:flags=lanczos,"
               f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps={fps},format=yuv420p")
    # Two threads each way: left alone, FFmpeg opens one 4K decoder per core of the shared machine.
    cmd = ["ffmpeg", "-v", "error", "-y", "-threads", "2",
           *net(path), "-i", path]
    if has_audio(path):
        cmd += ["-map", "0:v:0", "-map", "0:a:0"]
    else:
        # Silence as long as the clip. "-shortest" would hold ten seconds of full-size pictures in memory.
        length = seconds_of(path)
        cmd += [*(["-t", f"{length:.3f}"] if length else []), "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
                "-map", "0:v:0", "-map", "1:a:0", *([] if length else ["-shortest"])]
    cmd += ["-vf", picture, "-c:v", "libx264", "-preset", "superfast", "-crf", "12", "-threads", "2", *work_rate(path, total),
            *(["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"] if color or normal else []),
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
            "-video_track_timescale", "15360", "-movflags", "+faststart", out]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=1800)


def clips_file(joined: str) -> str:
    return joined + ".clips.json"


def clips_of(joined) -> list[dict]:
    """[{"start", "end"}] of every clip in a joined video, or [] when it isn't known."""
    try:
        with open(clips_file(joined), encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, TypeError, ValueError):
        return []


def join_clips(parts: list[str], out: str, workdir: str, luts: list[str | None] | None = None,
               drop: bool = False, color=None, fetch=None, total: float = 0.0) -> str:
    """Join local clip files, in order, into one MP4 at `out`. `color(path)` gives a clip's color filters. `drop` deletes each one once it is converted.
    `fetch(index)` brings a clip here just before its turn and says where it is; `total` is then the length of all of them, read beforehand."""
    if len(parts) < 2:
        raise ValueError("Joining needs at least two clips.")
    total = total or (0.0 if fetch else sum(seconds_of(part) for part in parts))
    width = height = 0
    ready = []
    for index, part in enumerate(parts, start=1):
        part = fetch(index) if fetch else part
        if not width:
            width, height = display_size(part)
        fixed = os.path.join(workdir, f"joined-part-{index:02d}.mp4")
        normalize(part, fixed, width, height, luts[index - 1] if luts and index - 1 < len(luts) else None, total,
                  **({"color": color(part)} if color else {}))
        ready.append(fixed)
        if web(part) and seconds_of(fixed) < seconds_of(part) - 1:  # a lost connection can end it early without an error
            raise RuntimeError("A clip stopped arriving halfway.")
        if drop and not web(part):
            os.remove(part)
        print(f"Clip {index} of {len(parts)} ready.", flush=True)
    # Where each clip sits in the joined video, so the Director can tell a cutaway from a talking clip.
    spots, at = [], 0.0
    for fixed in ready:
        spots.append({"start": round(at, 3), "end": round(at + seconds_of(fixed), 3)})
        at = spots[-1]["end"]
    with open(clips_file(out), "w", encoding="utf-8") as handle:
        json.dump(spots, handle)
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


def join_from_urls(urls: list[str], workdir: str, download, grade=None, color=None) -> str:
    """Download each part in order, join them, and return the joined file's path."""
    local = [os.path.join(workdir, f"part-{index:02d}") for index in range(1, len(urls) + 1)]
    luts = None
    if grade and not color:
        from director_grade import part_luts
        luts = part_luts(grade, len(local), workdir)
    # Their lengths come from the start of each file, over the network. One that can't be read that way counts as the longest seen.
    lengths = [seconds_of(url) for url in urls]
    total = sum(n or max(max(lengths), 30.0) for n in lengths)

    def fetch(index):
        url, target = urls[index - 1], local[index - 1]
        if huge(url):
            return url
        download(url, target)
        return target
    return join_clips(local, os.path.join(workdir, "joined-source.mp4"), workdir, luts, drop=True, color=color,
                      fetch=fetch, total=total)
