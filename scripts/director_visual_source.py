"""Prepare/verify one already-authorized local Cinematic excerpt for source editing.

This is a filesystem-only helper for the existing runner. It never fetches media,
uploads, calls Higgsfield, authorizes credits, or reads lab_docs. The runner must
resolve and re-check the authorized current project, upload, beat and source
identity, and retain the receipt in its trusted private storage.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile

TOLERANCE = .12
MAX_SOURCE = 360  # existing Cinematic upload limit, seconds
DURATIONS = (5, 8, 10)
FORMATS = ("yuv420p", "yuvj420p")
HDR = ("arib-std-b67", "smpte2084")


def local_file(path):
    p = Path(path).resolve(strict=True)
    if not p.is_file():
        raise ValueError("A local regular video file is required")
    return p


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def finite_seconds(value):
    try:
        n = float(value)
    except (TypeError, ValueError):
        raise ValueError("Invalid video timing") from None
    if not math.isfinite(n):
        raise ValueError("Invalid video timing")
    return n


def interval(start, seconds):
    # Do not silently round input or expand the authorized duration.
    if isinstance(start, bool) or isinstance(seconds, bool):
        raise ValueError("Invalid excerpt range")
    start, seconds = finite_seconds(start), finite_seconds(seconds)
    if start < 0 or seconds not in DURATIONS or start + seconds > MAX_SOURCE:
        raise ValueError("Choose 5, 8 or 10 seconds within the Cinematic source")
    return start, seconds


def probe(path):
    # Force the MOV/MP4 demuxer, disallow network protocols and external media
    # references. No user-supplied URL, playlist or arbitrary FFmpeg argument.
    raw = subprocess.check_output(
        ["ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe",
         "-f", "mov", "-enable_drefs", "0", "-show_streams", "-show_format",
         "-of", "json", str(path)], timeout=25)
    data = json.loads(raw)
    streams = data.get("streams", [])
    video = [v for v in streams if v.get("codec_type")=="video"
             and not v.get("disposition", {}).get("attached_pic")]
    audio = [a for a in streams if a.get("codec_type")=="audio"]
    if len(video)!=1 or len(audio)>1:
        raise ValueError("Expected one picture stream and at most one soundtrack")
    v = video[0]
    width, height = int(v["width"]), int(v["height"])
    rotation = float(next((x["rotation"] for x in v.get("side_data_list", [])
                           if "rotation" in x), v.get("tags", {}).get("rotate", 0)))
    if not math.isfinite(rotation) or abs(rotation-round(rotation/90)*90)>.01:
        raise ValueError("Unsupported source rotation")
    quarter = round(rotation/90) % 4
    if quarter % 2:
        width, height = height, width
    if min(width, height)<2 or abs(width/height-9/16)>.008:
        raise ValueError("Choose an already-portrait 9:16 source; no automatic crop")
    if v.get("sample_aspect_ratio", "1:1") not in ("1:1", "N/A", "0:1"):
        raise ValueError("Non-square source pixels require a separately verified conversion")
    duration = finite_seconds(v.get("duration") or data.get("format", {}).get("duration"))
    container = finite_seconds(data.get("format", {}).get("duration"))
    if duration <= 0 or container <= 0:
        raise ValueError("Could not read the video clock")
    colors = {k: v.get(k, "unknown") for k in ("color_space", "color_primaries", "color_transfer", "color_range")}
    # This helper does not silently flatten HDR, D-Log/high-bit-depth or wide-gamut footage.
    if (v.get("pix_fmt") not in FORMATS or colors["color_transfer"] in HDR
            or colors["color_primaries"] in ("bt2020", "smpte431", "smpte432")
            or colors["color_space"] in ("bt2020nc", "bt2020c", "ictcp")):
        raise ValueError("Use the existing verified SDR conversion before requesting this source edit")
    return dict(duration=duration, container=container, width=width, height=height,
                rotation=quarter, videoIndex=v["index"], audioIndex=audio[0]["index"] if audio else None,
                codec=v.get("codec_name"), pixelFormat=v.get("pix_fmt"), colors=colors)


def inspect(path, seconds, source):
    p = probe(path)
    if (p["codec"]!="h264" or p["rotation"] or (p["width"],p["height"])!=(source["width"],source["height"])
            or (p["audioIndex"] is not None)!=(source["audioIndex"] is not None)
            or abs(p["duration"]-seconds)>TOLERANCE or abs(p["container"]-seconds)>TOLERANCE):
        raise ValueError("Excerpt did not preserve the requested clock, portrait view or soundtrack")
    # Decode the entire short clip, not only a valid first frame.
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror",
                    "-protocol_whitelist", "file,pipe", "-f", "mov", "-enable_drefs", "0",
                    "-i", str(path), "-map", f"0:{p['videoIndex']}",
                    *([] if p["audioIndex"] is None else ["-map",f"0:{p['audioIndex']}"]),
                    "-f", "null", "-"], check=True, timeout=90)
    return p


def make_receipt(original_hash, excerpt_hash, start, seconds, src, out):
    return {"version":1, "originalSha256":original_hash, "sha256":excerpt_hash,
            "startSeconds":start, "duration":seconds, "seconds":out["duration"],
            "width":out["width"], "height":out["height"], "audio":out["audioIndex"] is not None,
            "sourceColor":src["colors"], "excerptColor":out["colors"]}


def prepare(source, output, start, seconds):
    start, seconds = interval(start, seconds)
    src_path = local_file(source)
    # Never replace a source, existing file or symlink. The runner controls a
    # private staging directory. Use an exclusive temporary file and link only
    # after validation, without an overwrite race.
    dest = Path(output).absolute()
    if os.path.lexists(dest) or not dest.parent.is_dir():
        raise ValueError("Choose a new output file in the private staging directory")
    original_hash = sha256(src_path)
    src = probe(src_path)
    if src["duration"] > MAX_SOURCE+TOLERANCE or start+seconds > min(src["duration"],src["container"])+.001:
        raise ValueError("Requested excerpt exceeds the actual picture clock")
    fd, name = tempfile.mkstemp(prefix=".source-excerpt-", suffix=".mp4", dir=dest.parent)
    os.close(fd)
    tmp = Path(name)
    try:
        # Accurate input seek decodes from the preceding keyframe; H.264 re-encode
        # retains the true requested interval instead of a keyframe-only copy.
        # FFmpeg auto-rotates a declared 90-degree display rotation, not a new angle.
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-y",
               "-protocol_whitelist", "file,pipe", "-f", "mov", "-enable_drefs", "0",
               "-ss", str(start), "-i", str(src_path), "-t", str(seconds),
               "-map",f"0:{src['videoIndex']}"]
        if src["audioIndex"] is not None:
            cmd += ["-map",f"0:{src['audioIndex']}","-c:a","aac","-b:a","160k","-ar","48000"]
        cmd += ["-map_metadata","-1","-map_chapters","-1","-c:v","libx264","-preset","fast",
                "-crf","14","-threads","4","-pix_fmt",src["pixelFormat"],"-fps_mode","passthrough"]
        # FFmpeg carries known SDR tags through; never guess unknown color.
        # Set VUI explicitly for fully tagged Rec.709 to support affected runtimes.
        colors = src["colors"]
        if all(colors[k]=="bt709" for k in ("color_space","color_primaries","color_transfer")):
            cmd += ["-x264-params","colorprim=bt709:transfer=bt709:colormatrix=bt709",
                    "-colorspace","bt709","-color_primaries","bt709","-color_trc","bt709"]
        if colors["color_range"] in ("tv","pc"):
            cmd += ["-color_range",colors["color_range"]]
        cmd += ["-movflags","+faststart+write_colr","-f","mp4",str(tmp)]
        subprocess.run(cmd, check=True, timeout=180)
        out = inspect(tmp, seconds, src)
        if sha256(src_path)!=original_hash:
            raise ValueError("Original changed during excerpt preparation")
        for k in ("color_space","color_primaries","color_transfer","color_range"):
            if colors[k] not in ("unknown","unspecified","reserved") and out["colors"][k]!=colors[k]:
                raise ValueError("Excerpt color metadata changed; use a verified SDR source")
        receipt=make_receipt(original_hash,sha256(tmp),start,seconds,src,out)
        os.link(tmp,dest)
        return receipt
    finally:
        tmp.unlink(missing_ok=True)


def verify(source, excerpt, receipt, start, seconds):
    """Compare to the trusted private receipt kept when this media was quoted."""
    start, seconds = interval(start,seconds)
    if not isinstance(receipt,dict) or receipt.get("version")!=1:
        raise ValueError("A trusted source receipt is required")
    if receipt.get("startSeconds")!=start or receipt.get("duration")!=seconds:
        raise ValueError("The authorized interval changed")
    src_path, clip_path = local_file(source), local_file(excerpt)
    if os.path.samefile(src_path,clip_path):
        raise ValueError("The prepared excerpt must be separate from the original")
    original_hash, clip_hash = sha256(src_path), sha256(clip_path)
    if original_hash!=receipt.get("originalSha256") or clip_hash!=receipt.get("sha256"):
        raise ValueError("Original or quoted excerpt bytes changed")
    src=probe(src_path)
    if src["duration"] > MAX_SOURCE+TOLERANCE or start+seconds>min(src["duration"],src["container"])+.001:
        raise ValueError("The authorized interval is no longer available")
    out=inspect(clip_path,seconds,src)
    if make_receipt(original_hash,clip_hash,start,seconds,src,out)!=receipt:
        raise ValueError("Excerpt receipt does not match decoded media")
    if sha256(src_path)!=original_hash or sha256(clip_path)!=clip_hash:
        raise ValueError("Media changed during verification")
    return receipt


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    modes=parser.add_subparsers(dest="mode",required=True)
    for mode in ("prepare","verify"):
        sub=modes.add_parser(mode)
        sub.add_argument("source")
        sub.add_argument("excerpt")
        sub.add_argument("--start",type=float,required=True)
        sub.add_argument("--seconds",type=float,required=True)
        if mode=="verify":
            sub.add_argument("--receipt",type=Path,required=True)
    a=parser.parse_args()
    try:
        result=prepare(a.source,a.excerpt,a.start,a.seconds) if a.mode=="prepare" else verify(
            a.source,a.excerpt,json.loads(a.receipt.read_text()),a.start,a.seconds)
    except (ValueError,OSError,KeyError,subprocess.SubprocessError) as exc:
        parser.exit(1,f"Source edit blocked: {type(exc).__name__}\n")
    print(json.dumps(result,separators=(",",":")))


if __name__=="__main__":
    main()
