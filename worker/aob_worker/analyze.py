"""One call that reads a clip and returns everything the AI Director needs to plan the edit.

Output (analysis.json) is plain data: it never changes the footage. The Director reads it
instead of guessing from 6 still frames.
"""
from __future__ import annotations

import json
import tempfile
from pathlib import Path

from . import audio, media, vision


def keep_segments(duration: float, quiet: list[tuple[float, float | None]], pad: float = 0.08,
                  min_cut: float = 0.45) -> list[list[float]]:
    """The parts worth keeping once long pauses are cut (a short breath is left in)."""
    keep, cursor = [], 0.0
    for s, e in quiet:
        e = duration if e is None else e
        if e - s < min_cut:
            continue
        cut_start, cut_end = s + pad, e - pad
        if cut_start > cursor:
            keep.append([round(cursor, 3), round(cut_start, 3)])
        cursor = max(cursor, cut_end)
    if duration - cursor > 0.05:
        keep.append([round(cursor, 3), round(duration, 3)])
    return keep


def analyze(path: str | Path, out_dir: str | Path | None = None) -> dict:
    path = str(path)
    info = media.probe(path)
    result: dict = {"source": Path(path).name, "video": info, "tools": {}}

    # One decode of the picture for both (owner, 2026-12-19); it used to be decoded twice.
    result["shots"], face = vision.scan(path)
    result["tools"]["shots"] = "opencv"

    result["face"] = {"engine": face["engine"], "median": face["median"], "samples": face["samples"]}
    result["tools"]["face"] = face["engine"]
    result["captionZone"] = vision.caption_zone(face["median"])

    if info["hasAudio"]:
        quiet = media.silences(path)
        result["silences"] = [[round(s, 3), None if e is None else round(e, 3)] for s, e in quiet]
        result["keep"] = keep_segments(info["duration"], quiet)
        result["loudness"] = media.loudness(path)
        with tempfile.TemporaryDirectory() as td:
            wav = media.extract_wav(path, Path(td) / "a.wav")
            result["audio"] = audio.analyze_audio(str(wav))
        result["tools"]["audio"] = "librosa+ffmpeg"
    else:
        result["keep"] = [[0.0, round(info["duration"], 3)]]

    kept = sum(e - s for s, e in result["keep"])
    result["hints"] = {
        "trimmedDuration": round(kept, 2),
        "secondsCut": round(info["duration"] - kept, 2),
        # Zoom where the voice hits hardest, but only inside kept speech.
        "zoomAt": [t for t in result.get("audio", {}).get("emphasis", [])
                   if any(s <= t <= e for s, e in result["keep"])],
        "zoomCenter": ({"x": face["median"]["centerX"], "y": face["median"]["centerY"]}
                       if face["median"] else {"x": 0.5, "y": 0.4}),
        "behindHeadPossible": bool(face["median"] and face["median"]["coverage"] >= 0.6),
        "loudnessFix": (round(-14 - result["loudness"]["lufs"], 1)
                        if result.get("loudness") else None),
    }

    if out_dir:
        Path(out_dir).mkdir(parents=True, exist_ok=True)
        (Path(out_dir) / "analysis.json").write_text(json.dumps(result, indent=2))
    return result
