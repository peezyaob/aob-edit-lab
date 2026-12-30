#!/usr/bin/env python3
"""His own color on the raw clips (Peezy, 2026-12-30), before the Director watches them.

A new Lab job may carry `plan_snapshot.clipColor`: {camera, look, log}. `camera` turns D-Log M into normal color, `look` is his own
LUT. The tables come from room-cut. Each clip is judged alone and nothing is ever converted twice:
- A clip is flat log when its darkest points never get near black (BLACK, the same rule as app/src/room/color.ts).
- A look made for log goes on a flat clip instead of the conversion, and is left off every other clip.
- Any other look goes on after the conversion.
- HDR clips and clips from a phone are never D-Log M.
"""
import base64
import json
import os
import subprocess
import tempfile

import numpy as np

SIZE = 33
BLACK = 0.04
HDR = ("arib-std-b67", "smpte2084")


def write_table(data, path):
    """A packed table (16-bit steps, red fastest) as the .cube file FFmpeg reads."""
    values = np.frombuffer(base64.b64decode(data), "<u2")
    if values.size != SIZE ** 3 * 3:
        raise ValueError("A color file is damaged.")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(f"LUT_3D_SIZE {SIZE}\n")
        np.savetxt(handle, values.reshape(-1, 3) / 65535.0, fmt="%.6f")
    return path


def about(path):
    """(matrix tag, transfer tag, whether a phone filmed it)."""
    raw = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                              "stream=color_space,color_transfer:stream_tags:format_tags", "-of", "json", path], text=True, timeout=60))
    stream = (raw.get("streams") or [{}])[0]
    tags = {k.lower(): str(v).lower() for k, v in {**(raw.get("format", {}).get("tags") or {}), **(stream.get("tags") or {})}.items()}
    phone = tags.get("com.apple.quicktime.make") == "apple" or any(k.startswith("com.android") for k in tags)
    return stream.get("color_space") or "", stream.get("color_transfer") or "", phone


def flat(path, seconds):
    """Whether the darkest half percent of the picture, over the whole clip, never gets near black."""
    seen = []
    for part in (0.1, 0.3, 0.5, 0.7, 0.9):
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{seconds * part:.2f}", "-i", path, "-frames:v", "1", "-vf", "scale=160:-2,format=rgb24",
                              "-f", "rawvideo", "-"], capture_output=True, timeout=120).stdout
        if raw:
            seen.append(np.frombuffer(raw, np.uint8)[:len(raw) // 3 * 3].reshape(-1, 3))
    if not seen:
        return False
    light = np.concatenate(seen) @ np.array([0.2126, 0.7152, 0.0722]) / 255.0
    return float(np.quantile(light, 0.005)) >= BLACK


def fetch(job, ask, folder):
    """A function that gives the color filters for one clip. A failed fetch stops the job: he never gets the wrong color quietly."""
    from director_grade import lut_filter
    answer = ask({"action": "color", "jobId": job["id"]})
    work = tempfile.mkdtemp(prefix="color-", dir=folder)
    camera = write_table(answer["camera"], os.path.join(work, "camera.cube")) if answer.get("camera") else None
    look = write_table(answer["look"], os.path.join(work, "look.cube")) if answer.get("look") else None
    for_log = bool(answer.get("log"))

    def filters(path):
        from director_join import seconds_of
        matrix, transfer, phone = about(path)
        log = transfer not in HDR and not phone and flat(path, seconds_of(path))
        luts = [look] if log and look and for_log else [log and camera, None if for_log else look]
        luts = [x for x in luts if x]
        print(f"Color: {'flat log' if log else 'normal'} clip, {len(luts)} table(s).", flush=True)
        if not luts:
            return ""
        # Said out loud, because FFmpeg guesses the old TV matrix for clips without a tag, which shifts reds and greens.
        known = "" if matrix not in ("", "unknown") else "in_color_matrix=bt709:"
        return (f"scale={known}flags=accurate_rnd+full_chroma_int,format=gbrp16le," + "".join(lut_filter(x) for x in luts)
                + "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p,")
    return filters


def colored(source, folder, filters):
    """One clip with its color on, at the finished size and its own frame rate."""
    import director_join
    from render_director_jobs import output_rate, verify_length
    out = os.path.join(tempfile.mkdtemp(prefix="light-", dir=folder), "source.mp4")
    director_join.normalize(source, out, *director_join.display_size(source), None, director_join.seconds_of(source), output_rate(source, 1.0), filters)
    verify_length(source, out)
    return out
