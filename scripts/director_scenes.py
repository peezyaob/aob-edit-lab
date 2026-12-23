#!/usr/bin/env python3
"""Detect real shot boundaries and build FFmpeg transitions between source scenes."""
from __future__ import annotations

import hashlib
import os
import re
import subprocess

_SCENE_CACHE = {}


def detect_scene_boundaries(media_path, duration, *, threshold=None, min_gap=None, max_cuts=None):
    """Return scene-cut timestamps detected from actual frames in the source video."""
    digest = hashlib.sha256()
    with open(media_path, "rb") as media:
        for chunk in iter(lambda: media.read(1024 * 1024), b""):
            digest.update(chunk)
    threshold = float(threshold if threshold is not None else os.getenv("DIRECTOR_SCENE_THRESHOLD", "0.32"))
    min_gap = float(min_gap if min_gap is not None else os.getenv("DIRECTOR_SCENE_MIN_GAP", "0.9"))
    max_cuts = int(max_cuts if max_cuts is not None else os.getenv("DIRECTOR_SCENE_MAX_CUTS", "7"))
    key = (digest.hexdigest(), threshold, min_gap, max_cuts)
    if key in _SCENE_CACHE:
        return list(_SCENE_CACHE[key])
    if not 0.05 <= threshold <= 0.95:
        raise ValueError("Scene threshold must be between 0.05 and 0.95")
    if min_gap < 0.25 or max_cuts < 1:
        raise ValueError("Invalid scene detection limits")

    result = subprocess.run([
        "ffmpeg", "-hide_banner", "-nostats", "-i", media_path,
        "-vf", f"select='gt(scene,{threshold:.3f})',showinfo",
        "-an", "-f", "null", "-",
    ], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, timeout=240)
    # FFmpeg returns non-zero for a missing/unsupported video stream. Do not cache failures.
    if result.returncode:
        raise RuntimeError("FFmpeg scene detection failed: " + result.stderr[-500:])

    candidates = [float(value) for value in re.findall(r"pts_time:([0-9]+(?:\.[0-9]+)?)", result.stderr)]
    cuts = []
    for value in sorted(candidates):
        if value <= 0.55 or value >= float(duration) - 0.55:
            continue
        if not cuts or value - cuts[-1] >= min_gap:
            cuts.append(round(value, 3))
        if len(cuts) >= max_cuts:
            break
    _SCENE_CACHE[key] = cuts
    return list(cuts)


def transition_name(direction):
    text = str(direction or "").lower()
    if any(term in text for term in ("hard cut", "hard-cut", "cut only", "no transition")):
        return None
    if "wipe" in text:
        return "wipeleft"
    if "slide" in text or "push" in text:
        return "smoothleft"
    if "flash" in text:
        return "fadewhite"
    if "black" in text or "cinematic" in text:
        return "fadeblack"
    if "dissolve" in text:
        return "dissolve"
    if "radial" in text or "circle" in text:
        return "circleopen"
    if "soft" in text or "fade" in text:
        return "fade"
    return "fade"


def build_scene_transition_graph(base_filters, duration, cuts, speed=1.0, transition="fade",
                                 *, transition_duration=0.18, fade_edges=False):
    """Build an xfade chain that overlaps only adjacent, detected source scenes.

    Returns (filter_graph, output_duration), or None when there are not enough
    well-separated scenes to support a safe transition.
    """
    if not cuts or not transition:
        return None
    boundaries = [0.0]
    for value in sorted(float(x) for x in cuts):
        if value > boundaries[-1] + 0.55 and value < float(duration) - 0.55:
            boundaries.append(value)
    boundaries.append(float(duration))
    lengths = [boundaries[i + 1] - boundaries[i] for i in range(len(boundaries) - 1)]
    if len(lengths) < 2 or any(length < 0.65 for length in lengths):
        return None

    overlap = min(float(transition_duration), min(lengths) * 0.22)
    if overlap < 0.08:
        return None
    count = len(lengths)
    graph = [f"[0:v]{','.join(base_filters)},fps=30,setsar=1,format=yuv420p,split={count}"
             + "".join(f"[src{i}]" for i in range(count))]
    for i, (start, end) in enumerate(zip(boundaries, boundaries[1:])):
        graph.append(f"[src{i}]trim=start={start:.3f}:end={end:.3f},setpts=PTS-STARTPTS,fps=30,setsar=1,format=yuv420p[v{i}]")

    current = "v0"
    elapsed = lengths[0]
    for i in range(1, count):
        offset = max(0.0, elapsed - overlap * i)
        output = f"x{i}"
        graph.append(
            f"[{current}][v{i}]xfade=transition={transition}:"
            f"duration={overlap:.3f}:offset={offset:.3f}[{output}]"
        )
        current = output
        elapsed += lengths[i]

    out_duration = sum(lengths) - overlap * (count - 1)
    tail = []
    if fade_edges:
        tail.extend(["fade=t=in:st=0:d=0.22",
                     f"fade=t=out:st={max(0.1, out_duration - 0.24):.3f}:d=0.22"])
    tail.append(f"setpts=PTS/{max(0.5, min(2.0, float(speed))):.4f}")
    graph.append(f"[{current}]{','.join(tail)}[vout]")
    return ";".join(graph), out_duration, overlap


def build_scene_audio_graph(duration, cuts, overlap, audio_filters):
    """Crossfade the matching source-audio segments so dialogue stays in sync."""
    boundaries = [0.0]
    for value in sorted(float(x) for x in cuts):
        if value > boundaries[-1] + 0.55 and value < float(duration) - 0.55:
            boundaries.append(value)
    boundaries.append(float(duration))
    lengths = [boundaries[i + 1] - boundaries[i] for i in range(len(boundaries) - 1)]
    if len(lengths) < 2 or any(length < 0.65 for length in lengths):
        return None
    count = len(lengths)
    # A clip's sound can start late or stop before the picture. Silence fills the gaps: a crossfade given an
    # empty piece never ends, or stops the whole render (2026-12-23).
    graph = [f"[0:a]aresample=48000:async=1:first_pts=0,apad=whole_dur={float(duration):.3f},asplit={count}" +
             "".join(f"[asrc{i}]" for i in range(count))]
    for i, (start, end) in enumerate(zip(boundaries, boundaries[1:])):
        graph.append(
            f"[asrc{i}]atrim=start={start:.3f}:end={end:.3f},"
            f"asetpts=PTS-STARTPTS[a{i}]"
        )
    current = "a0"
    for i in range(1, count):
        output = f"ax{i}"
        graph.append(
            f"[{current}][a{i}]acrossfade=d={float(overlap):.3f}:"
            f"c1=tri:c2=tri[{output}]"
        )
        current = output
    graph.append(f"[{current}]{audio_filters}[aout]")
    return ";".join(graph)
