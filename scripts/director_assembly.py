"""Assemble local shot selections into a private working copy for the Director.

Run with python scripts/director_assembly.py shots.json assembled.mp4.
The JSON list uses file, start and end (seconds), and optional gain (0–2).
File paths are relative to the manifest. No remote media is accepted.
"""
import argparse
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile


def number(value, field):
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError(f"{field} must be a finite number")
    return value


def inspect(path):
    raw = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries",
        "format=duration:stream=codec_type,duration:stream_disposition=attached_pic",
        "-of", "json", str(path)
    ], timeout=60)
    streams = json.loads(raw)
    video = next((s for s in streams["streams"] if s["codec_type"] == "video"
                  and not s["disposition"]["attached_pic"]), None)
    if video is None:
        raise ValueError(f"{path.name} has no video")
    duration = float(video.get("duration") or streams["format"]["duration"])
    return duration, any(s["codec_type"] == "audio" for s in streams["streams"])


def visual_settings(shot):
    framing = shot.get("framing", "fit")
    motion = shot.get("motion", "still")
    grade = shot.get("grade", "original")
    caption = shot.get("caption", "")
    if framing not in ("fit", "fill") or motion not in ("still", "push", "pull"):
        raise ValueError("Unknown shot framing or motion")
    if grade not in ("original", "mono") or not isinstance(caption, str) or len(caption) > 32:
        raise ValueError("Invalid grade or caption")
    distances = {"subtle": 0.08, "standard": 0.18, "strong": 0.35}
    anchors = {"center": (0.5, 0.5), "left": (0.2, 0.5), "right": (0.8, 0.5),
               "top": (0.5, 0.2), "bottom": (0.5, 0.8)}
    distance = shot.get("distance", "standard")
    focus = shot.get("focus", "center")
    timing = shot.get("timing", "linear")
    if distance not in distances or focus not in anchors or timing not in ("linear", "smooth"):
        raise ValueError("Invalid zoom distance, focus or timing")
    fade = shot.get("fade", "cut")
    if fade not in ("cut", "in", "out", "both"):
        raise ValueError("Invalid shot fade")
    return framing, motion, grade, caption, distances[distance], anchors[focus], timing, fade


def fade_filters(mode, length, audio=False):
    ramp = min(0.4, length / 2)
    effect = "afade" if audio else "fade"
    filters = []
    if mode in ("in", "both"):
        filters.append(f"{effect}=t=in:st=0:d={ramp:.6f}")
    if mode in ("out", "both"):
        filters.append(f"{effect}=t=out:st={length-ramp:.6f}:d={ramp:.6f}")
    return filters


def video_filters(settings, length, temp, index):
    framing, motion, grade, caption, distance, (x, y), timing, fade = settings
    fit = "max" if framing == "fill" else "min"
    filters = [
        f"scale=w='trunc({fit}(1080,1920*dar)/2)*2':h='trunc({fit}(1920,1080/dar)/2)*2'",
        "setsar=1",
        "crop=1080:1920" if framing == "fill" else "pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
        "fps=30",
    ]
    if motion != "still":
        progress = f"min(on/{max(1, round(length*30)-1)},1)"
        if timing == "smooth":
            progress = f"({progress}*{progress}*(3-2*{progress}))"
        amount = progress if motion == "push" else f"(1-{progress})"
        filters.append(f"zoompan=z='1+{distance}*{amount}':x='{x}*(iw-iw/zoom)':"
                       f"y='{y}*(ih-ih/zoom)':d=1:s=1080x1920:fps=30")
    if grade == "mono":
        filters.append("hue=s=0")
    if caption:
        name = f"caption-{index}.txt"
        (temp / name).write_text(caption, encoding="utf-8")
        fonts = (Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
                 Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf"))
        font = next((path for path in fonts if path.is_file()), None)
        if font is None:
            raise ValueError("Caption rendering requires DejaVu Sans Bold or Arial Bold")
        filters.extend(["drawbox=x=54:y=1508:w=972:h=96:color=black@0.8:t=fill",
                        f"drawtext=fontfile='{font}':textfile={name}:expansion=none:fontsize=32:"
                        "fontcolor=white:x=(w-tw)/2:y=1556-th/2"])
    return ",".join(filters + fade_filters(fade, length) + ["format=yuv420p"])


def assemble(shots, directory, output):
    if not isinstance(shots, list) or not 1 <= len(shots) <= 32:
        raise ValueError("Select between 1 and 32 shots")
    if output.exists():
        raise FileExistsError(output)
    root = directory.resolve()
    selected = []
    metadata = {}
    total = 0
    for shot in shots:
        source = (root / shot["file"]).resolve(strict=True)
        if not source.is_relative_to(root) or not source.is_file():
            raise ValueError("Select a file in the project folder")
        if source not in metadata:
            metadata[source] = inspect(source)
        duration, audio = metadata[source]
        start = number(shot["start"], "start")
        end = number(shot["end"], "end")
        gain = number(shot.get("gain", 1), "gain")
        if not 0 <= start < end <= duration or end-start < 1/30 or not 0 <= gain <= 2:
            raise ValueError(f"Invalid trim or gain for {source.name}")
        total += end-start
        if total > 600:
            raise ValueError("Selection exceeds ten minutes")
        selected.append((source, start, end-start, gain, audio, visual_settings(shot)))

    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        temp = Path(temp).resolve()
        for index, (source, start, length, gain, audio, settings) in enumerate(selected):
            cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-ss", str(start),
                   "-i", str(source)]
            if not audio:
                cmd += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
            audio_filters = ["aresample=48000", f"volume={gain}", "apad"] + fade_filters(settings[-1], length, audio=True)
            cmd += ["-map", "0:V:0", "-map", "0:a:0" if audio else "1:a:0",
                    "-t", str(length), "-vf",
                    video_filters(settings, length, temp, index),
                    "-af", ",".join(audio_filters), "-ac", "2",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                    "-c:a", "pcm_s16le", str(temp / f"{index}.mkv")]
            subprocess.run(cmd, cwd=temp, check=True, timeout=900)
        listing = temp / "shots.txt"
        listing.write_text("".join(f"file '{i}.mkv'\n" for i in range(len(selected))))
        result = temp / "assembly.mp4"
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-f", "concat",
                        "-safe", "1", "-i", str(listing), "-c:v", "copy", "-c:a", "aac",
                        "-b:a", "160k", "-movflags", "+faststart", str(result)],
                       check=True, timeout=900)
        # Publish only the complete derivative, failing if another job won the race.
        os.link(result, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    assemble(json.loads(args.manifest.read_text()), args.manifest.parent, args.output)
