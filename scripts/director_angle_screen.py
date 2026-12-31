"""Conservative source/result geometry screen for alternate-angle requests.

A high similarity under a single flat 2D transform at four of five times is
reason to HOLD the result, not proof of an incorrect camera angle. All other
findings are inconclusive, never automatic visual approval. No network/AI calls.
The existing source-edit runner must invoke this on its exact local files.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image

W, H = 96, 170
FRACTIONS = (.14, .32, .50, .68, .86)
CROP = (slice(20, -20), slice(10, -10))


def sha256(file):
    h = hashlib.sha256()
    with open(file, "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def duration(file):
    value = float(subprocess.check_output([
        "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe", "-show_entries", "format=duration",
        "-of", "default=nw=1:nk=1", str(file)
    ], timeout=20))
    if not math.isfinite(value) or not .5 <= value <= 30:
        raise ValueError("Invalid source-edit duration")
    return value


def frame(file, at):
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-ss", str(at), "-protocol_whitelist", "file,pipe", "-i", str(file),
        "-frames:v", "1", "-vf", f"scale={W}:{H}", "-pix_fmt", "rgb24",
        "-f", "rawvideo", "-"
    ], timeout=25)
    if len(raw) != W * H * 3:
        raise ValueError("Could not decode sample frame")
    return np.frombuffer(raw, dtype=np.uint8).reshape(H, W, 3)


def gradient(g):
    return np.abs(g[1:-1, 2:] - g[1:-1, :-2]) + np.abs(g[2:, 1:-1] - g[:-2, 1:-1])


def matrix(p):
    rotation, scale, tx, ty = p
    c = math.cos(math.radians(rotation)) / scale
    d = math.sin(math.radians(rotation)) / scale
    cx, cy = W / 2, H / 2
    return c, -d, cx-c*(cx+tx)+d*(cy+ty), d, c, cy-d*(cx+tx)-c*(cy+ty)


def warp(image, p):
    return np.asarray(image.transform((W,H), Image.Transform.AFFINE, matrix(p),
                  resample=Image.Resampling.BILINEAR))


def flat_match(source, result):
    """Compare matched frame content; unknown/low-texture scenes return False."""
    if source.shape != (H,W,3) or result.shape != source.shape:
        return False
    image = Image.fromarray(source)
    target = result[CROP].astype(np.float32)
    gray = target.mean(axis=2)
    edge = gradient(gray)
    # Do not infer camera geometry from flat colors or a single little object.
    quadrants = [a for row in np.array_split(edge, 2, axis=0)
                 for a in np.array_split(row, 2, axis=1)]
    if gray.std() < 12 or (edge > 12).mean() < .025 or sum((x > 12).mean() > .015 for x in quadrants) < 3:
        return False

    def score(p):
        rot, scale, tx, ty = p
        if not (-40 <= rot <= 40 and .68 <= scale <= 1.45 and abs(tx) <= 16 and abs(ty) <= 24):
            return 999.
        img = warp(image, p)[CROP].astype(np.float32)
        g = gradient(img.mean(axis=2))
        bias = np.clip(np.mean(img-target, axis=(0,1)), -8, 8)
        return float(np.mean(np.abs(img-target-bias))/255 + .15*np.mean(np.abs(g-edge))/(np.mean(g+edge)+1e-5))

    # Fixed, bounded coarse-to-fine search: rotation, scale, horizontal/vertical
    # shift. Evaluation at low resolution avoids high memory and long jobs.
    candidates = [(score((r,s,0,0)), (r,s,0,0)) for r in range(-36,37,6)
                  for s in (.8,.9,1.,1.1,1.2,1.3,1.4)]
    steps = (4,.07,5,7)
    for _ in range(3):
        top = sorted(candidates)[:3]
        candidates = list(top)
        for _, p in top:
            for axis, step in enumerate(steps):
                for d in (-2,-1,1,2):
                    q=list(p);q[axis]+=d*step;q=tuple(q)
                    candidates.append((score(q),q))
    for factor in (1.,.5,.25,.125):
        for _ in range(3):
            p=min(candidates)[1]
            candidates=[min(candidates)]
            for axis, step in enumerate(steps):
                for d in (-1,1):
                    q=list(p);q[axis]+=d*step*factor;q=tuple(q)
                    candidates.append((score(q),q))

    p=min(candidates)[1]
    img=warp(image,p)[CROP].astype(np.float32)
    support=warp(Image.fromarray(np.full((H,W),255,dtype=np.uint8)),p)[CROP]>250
    if support.mean()<.85:
        return False
    # Ignore undefined borders only. Require near-identical color and edge
    # structure across most of the actual picture, not just a high overall SSIM.
    bias=np.clip(np.mean((img-target)[support],axis=0),-8,8)
    diff=np.abs(img-target-bias)[support]
    valid=support[1:-1,1:-1]&support[:-2,1:-1]&support[2:,1:-1]&support[1:-1,:-2]&support[1:-1,2:]
    predicted=gradient(img.mean(2))
    err=float(np.mean(np.abs(predicted-edge)[valid])/(np.mean((predicted+edge)[valid])+1e-5))
    return bool(diff.mean()<=3.5 and np.percentile(diff,90)<=8 and err<=.33)


def screen(source, result):
    source, result = Path(source).resolve(), Path(result).resolve()
    if not source.is_file() or not result.is_file():
        raise ValueError("Use local prepared video files")
    report={"version":1,"sourceSha256":sha256(source),"resultSha256":sha256(result),
            "verdict":"inconclusive","samples":0,"matched":0}
    try:
        a,b=duration(source),duration(result)
        if abs(a-b)>.12:
            return report
        for fraction in FRACTIONS:
            at=min(a,b)*fraction
            original,generated=frame(source,at),frame(result,at)
            report["samples"]+=1
            if flat_match(original,generated):
                report["matched"]+=1
    except (OSError,ValueError,subprocess.SubprocessError):
        return report
    if sha256(source)!=report["sourceSha256"] or sha256(result)!=report["resultSha256"]:
        raise ValueError("Video bytes changed during geometry verification")
    if report["samples"]==len(FRACTIONS) and report["matched"]>=4:
        report["verdict"]="flat-transform"
    return report


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source")
    cli.add_argument("result")
    args=cli.parse_args()
    print(json.dumps(screen(args.source,args.result),separators=(",",":")))
