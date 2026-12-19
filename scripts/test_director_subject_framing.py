#!/usr/bin/env python3
"""Synthetic-only tests for face-aware crop math and FFmpeg expression parsing."""
import shutil
import subprocess

from director_subject_framing import build_subject_crop_expressions, smooth_subject_track


def run():
    samples = [
        {"time": 0.0, "center_x": 0.76, "center_y": 0.34},
        {"time": 1.0, "center_x": 0.64, "center_y": 0.36},
        {"time": 2.0, "center_x": 0.38, "center_y": 0.40},
        {"time": 3.0, "center_x": 0.24, "center_y": 0.42},
    ]
    crop = build_subject_crop_expressions(
        samples, source_width=1280, source_height=720, zoom=1.0,
        output_width=540, output_height=960,
    )
    if not crop or crop["sample_count"] != 4:
        raise AssertionError(f"Expected four valid crop samples: {crop!r}")
    if "if(lt(t\\," not in crop["x"] or "if(lt(t\\," not in crop["y"]:
        raise AssertionError("Crop coordinates are not smoothly interpolated")
    if not (crop["scaled_width"] > 540 and crop["scaled_height"] >= 960):
        raise AssertionError(f"Unexpected scaled dimensions: {crop!r}")
    noisy_track = [
        {"time": 0.0, "center_x": 0.50, "center_y": 0.40},
        {"time": 0.5, "center_x": 0.54, "center_y": 0.42},
        {"time": 1.0, "center_x": 0.98, "center_y": 0.02},  # detector jump
        {"time": 1.5, "center_x": 0.60, "center_y": 0.44},
        {"time": 1.5, "center_x": 0.10, "center_y": 0.90},  # duplicate timestamp
        {"time": 2.0, "center_x": 0.64, "center_y": 0.46},
    ]
    stable = smooth_subject_track(noisy_track)
    if len(stable) != 5:
        raise AssertionError(f"Expected the duplicate timestamp to be dropped while retaining the clamped detector jump: {stable!r}")
    if abs(stable[2]["center_x"] - stable[1]["center_x"]) > 0.08:
        raise AssertionError(f"Detector jump caused unstable framing: {stable!r}")
    if not (stable[1]["center_x"] < stable[2]["center_x"] < stable[3]["center_x"]):
        raise AssertionError(f"Smoothed tracking should follow deliberate subject movement: {stable!r}")
    long_gap = smooth_subject_track(
        [{"time": 0.0, "center_x": .4, "center_y": .4},
         {"time": 4.5, "center_x": .6, "center_y": .4}],
        max_gap_seconds=2.0,
    )
    if long_gap:
        raise AssertionError(f"Long detection gaps must trigger center-crop fallback: {long_gap!r}")
    invalid = build_subject_crop_expressions(
        [{"time": -1, "center_x": .5, "center_y": .5},
         {"time": 2, "center_x": float("nan"), "center_y": .5}],
        source_width=1280, source_height=720, output_width=540, output_height=960,
    )
    if invalid is not None:
        raise AssertionError(f"Invalid face samples should be ignored: {invalid!r}")

    if shutil.which("ffmpeg"):
        # Verify FFmpeg accepts the escaped, time-varying crop expressions.
        vf = (
            "scale=trunc(540/2)*2:trunc(960/2)*2:force_original_aspect_ratio=increase,"
            f"crop=540:960:'{crop['x']}':'{crop['y']}',format=yuv420p"
        )
        subprocess.run([
            "ffmpeg", "-v", "error", "-f", "lavfi", "-i",
            "testsrc2=s=1280x720:r=10:d=3.2", "-vf", vf,
            "-frames:v", "1", "-f", "null", "-"
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=30)
    print("PASS: face crop coordinates interpolate, clamp safely, reject invalid samples, and parse in FFmpeg.")


if __name__ == "__main__":
    run()
