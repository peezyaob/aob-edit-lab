"""Small FFmpeg/ffprobe helpers shared by every worker step."""
from __future__ import annotations

import json
import re
import subprocess
from fractions import Fraction
from pathlib import Path


def run(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, check=check)


def probe(path: str | Path) -> dict:
    """Duration, size, frame rate and whether the clip has sound."""
    out = run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)]).stdout
    info = json.loads(out)
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    rate = Fraction(v.get("avg_frame_rate") or v.get("r_frame_rate") or "30/1")
    if rate == 0:
        rate = Fraction(30, 1)
    rot = 0
    for sd in v.get("side_data_list", []) or []:
        if "rotation" in sd:
            rot = int(sd["rotation"])
    w, h = int(v["width"]), int(v["height"])
    if abs(rot) in (90, 270):
        w, h = h, w
    return {
        "duration": float(info["format"].get("duration") or v.get("duration") or 0),
        "width": w,
        "height": h,
        "fps": float(rate),
        "fpsRational": f"{rate.numerator}/{rate.denominator}",
        "hasAudio": any(s["codec_type"] == "audio" for s in info["streams"]),
    }


def extract_wav(path: str | Path, out: str | Path, sr: int = 22050) -> Path:
    run(["ffmpeg", "-y", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", str(sr), str(out)])
    return Path(out)


def silences(path: str | Path, noise_db: float = -35.0, min_len: float = 0.35) -> list[tuple[float, float]]:
    """Quiet stretches (start, end) found by FFmpeg silencedetect."""
    err = run(["ffmpeg", "-v", "info", "-i", str(path), "-vn", "-af", f"silencedetect=noise={noise_db}dB:d={min_len}",
               "-f", "null", "-"], check=False).stderr
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", err)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", err)]
    pairs = []
    for i, s in enumerate(starts):
        e = ends[i] if i < len(ends) else None
        pairs.append((max(0.0, s), e))
    return pairs


def loudness(path: str | Path) -> dict | None:
    """Integrated loudness (LUFS) and true peak, measured, not changed."""
    err = run(["ffmpeg", "-v", "info", "-i", str(path), "-vn", "-af", "loudnorm=print_format=json", "-f", "null", "-"],
              check=False).stderr
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", err, re.S)
    if not m:
        return None
    d = json.loads(m.group(0))
    return {"lufs": float(d["input_i"]), "truePeak": float(d["input_tp"]), "range": float(d["input_lra"])}
