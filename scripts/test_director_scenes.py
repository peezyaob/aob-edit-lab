#!/usr/bin/env python3
"""Synthetic-only scene detection and synchronized audio/video xfade regression."""
import hashlib
import os
import pathlib
import shutil
import subprocess
import tempfile

from director_scenes import (
    build_scene_audio_graph, build_scene_transition_graph, detect_scene_boundaries,
)


def probe(path, entries):
    return subprocess.check_output([
        "ffprobe", "-v", "error", *entries, "-of", "default=noprint_wrappers=1:nokey=1", path
    ], text=True).strip()


def run():
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise SystemExit("ffmpeg and ffprobe are required for the synthetic scene test")
    with tempfile.TemporaryDirectory(prefix="aob-scene-test-") as td:
        source = os.path.join(td, "three-scenes.mp4")
        output = os.path.join(td, "crossfaded-scenes.mp4")
        subprocess.run([
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", "color=c=red:s=540x960:r=30:d=1.6",
            "-f", "lavfi", "-i", "color=c=blue:s=540x960:r=30:d=1.6",
            "-f", "lavfi", "-i", "color=c=green:s=540x960:r=30:d=1.6",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=4.8",
            "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[v]",
            "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-preset", "ultrafast",
            "-pix_fmt", "yuv420p", "-c:a", "aac", source
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120)
        original = hashlib.sha256(pathlib.Path(source).read_bytes()).hexdigest()
        duration = float(probe(source, ["-show_entries", "format=duration"]))
        cuts = detect_scene_boundaries(source, duration, threshold=0.25, min_gap=0.5, max_cuts=5)
        if len(cuts) != 2:
            raise AssertionError(f"Expected two actual scene cuts, detected {cuts!r}")
        built = build_scene_transition_graph(
            ["scale=540:960"], duration, cuts, 1.0, "fade", fade_edges=False
        )
        if not built:
            raise AssertionError("Scene transition graph was not created")
        graph, expected_duration, overlap = built
        audio_graph = build_scene_audio_graph(duration, cuts, overlap, "anull")
        if not audio_graph:
            raise AssertionError("Synchronized audio transition graph was not created")
        subprocess.run([
            "ffmpeg", "-y", "-i", source, "-filter_complex", graph + ";" + audio_graph,
            "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "ultrafast",
            "-pix_fmt", "yuv420p", "-c:a", "aac", output
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120)
        dimensions = probe(output, ["-select_streams", "v:0", "-show_entries", "stream=width,height"])
        video_duration = float(probe(output, ["-select_streams", "v:0", "-show_entries", "stream=duration"]))
        audio_duration = float(probe(output, ["-select_streams", "a:0", "-show_entries", "stream=duration"]))
        if "540" not in dimensions or "960" not in dimensions:
            raise AssertionError(f"Unexpected transitioned dimensions: {dimensions!r}")
        if abs(video_duration - expected_duration) > 0.12:
            raise AssertionError(f"Unexpected video duration: {video_duration} vs {expected_duration}")
        if abs(video_duration - audio_duration) > 0.08:
            raise AssertionError(f"Audio/video drift after transitions: {audio_duration} vs {video_duration}")
        if hashlib.sha256(pathlib.Path(source).read_bytes()).hexdigest() != original:
            raise AssertionError("Scene transition pass modified the original source")
    print("PASS: two synthetic scene cuts detected; video and audio crossfaded in sync; source preserved.")


if __name__ == "__main__":
    run()
