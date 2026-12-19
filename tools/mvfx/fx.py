#!/usr/bin/env python3
"""Beat-synced heavy effects for music video edits (AOB Edit Lab effects kit).

Usage: python3 fx.py INPUT.mp4 BEATS.json OUTPUT.mp4 [--grade street|tape|none] [--skip-until SEC]
       [--strength 1.0] [--report report.json]

Reads the picture frame by frame, applies effects tied to the beat map from beatmap.py,
and copies the original audio untouched (timing never changes, so lip sync holds).

Effects and what triggers them (strength 1.0):
  punch-in    every snare: scale 1.08 easing back over 0.25 s; every bar start: 1.14
  shake       every kick: up to 16 px, decays over 0.18 s
  flash       bar starts and the strongest hits: white at 55 percent for 2 frames
  rgb split   the strongest hits: red and blue pulled 12 px apart, decays over 0.15 s
  zoom blur   picture cuts and every 4th bar: 3-frame radial blur into the new shot
  stutter     every 8th bar: the frame holds for 3 frames (audio keeps running)
  grade       street: crushed blacks, more contrast, richer color, light vignette and grain
Effects before --skip-until seconds are left off (for an AI opening that already has its own look).
"""
import argparse, json, subprocess, sys
import numpy as np
import cv2

def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height,r_frame_rate", "-of", "csv=p=0", path], capture_output=True, text=True).stdout
    w, h, r = out.strip().split(",")[:3]
    n, d = r.split("/")
    return int(w), int(h), float(n) / float(d)

def env(t, events, decay):
    """Strength 0-1 of the most recent event within decay seconds (linear ease out)."""
    if not len(events):
        return 0.0, None
    i = np.searchsorted(events, t, side="right") - 1
    if i < 0:
        return 0.0, None
    dt = t - events[i]
    if dt > decay:
        return 0.0, None
    x = 1.0 - dt / decay
    return x * x, i

def build_lut(kind):
    x = np.arange(256, dtype=np.float32) / 255.0
    if kind == "street":
        y = np.clip((x - 0.06) / 0.94, 0, 1)            # crush the blacks
        y = y + 0.18 * np.sin(np.pi * y) * (y - 0.5) * 2  # S-curve
    elif kind == "tape":
        y = 0.05 + 0.9 * x
        y = y + 0.12 * np.sin(np.pi * y) * (y - 0.5) * 2
    else:
        y = x
    return np.clip(y * 255, 0, 255).astype(np.uint8)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src"); ap.add_argument("beats"); ap.add_argument("dst")
    ap.add_argument("--grade", default="street"); ap.add_argument("--skip-until", type=float, default=0.0)
    ap.add_argument("--strength", type=float, default=1.0); ap.add_argument("--report", default="")
    a = ap.parse_args()
    B = json.load(open(a.beats))
    W, H, fps = probe(a.src)
    S = a.strength
    snares = np.array(B["snares"]); kicks = np.array(B["kicks"]); bars = np.array(B["bars"])
    hits = np.array(B["hits"]); cuts = np.array(B.get("cuts", []))
    bars4 = bars[::4]; bars8 = bars[::8]
    zoomev = np.unique(np.round(np.concatenate([cuts, bars4]), 3))
    flashev = np.unique(np.round(np.concatenate([bars, hits]), 3))
    lut = build_lut(a.grade)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    vig = 1.0 - 0.35 * (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2) / 2
    vig = np.clip(vig, 0.6, 1.0)[..., None].astype(np.float32)
    rng = np.random.default_rng(7)
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", a.src, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                           stdout=subprocess.PIPE)
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}",
                            "-r", str(fps), "-i", "-", "-i", a.src, "-map", "0:v", "-map", "1:a?", "-c:v", "libx264",
                            "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "copy",
                            "-movflags", "+faststart", a.dst], stdin=subprocess.PIPE)
    fsz = W * H * 3
    counts = {"punch": 0, "shake": 0, "flash": 0, "rgb": 0, "zoomblur": 0, "stutter": 0}
    seen = {k: set() for k in counts}
    held = None; hold_left = 0
    n = 0
    while True:
        buf = dec.stdout.read(fsz)
        if len(buf) < fsz:
            break
        t = n / fps; n += 1
        img = np.frombuffer(buf, np.uint8).reshape(H, W, 3).copy()
        if t < a.skip_until:
            enc.stdin.write(img.tobytes()); continue
        # stutter: hold a frame for 3 frames on every 8th bar
        e, i = env(t, bars8, 3.0 / fps)
        if i is not None and i not in seen["stutter"]:
            seen["stutter"].add(i); counts["stutter"] += 1; held = img.copy(); hold_left = 3
        if hold_left > 0 and held is not None:
            img = held.copy(); hold_left -= 1
        # grade
        if a.grade != "none":
            img = cv2.LUT(img, lut)
            hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
            hsv[..., 1] = cv2.multiply(hsv[..., 1], np.array([1.18 if a.grade == "street" else 1.05]))
            img = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
            img = (img.astype(np.float32) * vig).astype(np.uint8)
        # punch-in and shake share one affine transform
        scale = 1.0; dx = dy = 0.0
        e1, i1 = env(t, snares, 0.25)
        if i1 is not None:
            scale = max(scale, 1 + 0.08 * S * e1)
            if i1 not in seen["punch"]: seen["punch"].add(i1); counts["punch"] += 1
        e2, i2 = env(t, bars, 0.35)
        if i2 is not None:
            scale = max(scale, 1 + 0.14 * S * e2)
        e3, i3 = env(t, kicks, 0.18)
        if i3 is not None:
            amp = 16 * S * e3
            ang = (i3 * 2.399) % (2 * np.pi)
            dx, dy = amp * np.cos(ang + t * 40), amp * np.sin(ang + t * 33)
            if i3 not in seen["shake"]: seen["shake"].add(i3); counts["shake"] += 1
        if scale > 1.0005 or abs(dx) + abs(dy) > 0.5:
            s = max(scale, 1.0 + (abs(dx) + abs(dy)) * 2 / min(W, H))
            M = np.float32([[s, 0, (1 - s) * W / 2 + dx], [0, s, (1 - s) * H / 2 + dy]])
            img = cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        # zoom blur into cuts and every 4th bar
        e4, i4 = env(t, zoomev, 3.0 / fps)
        if i4 is not None:
            if i4 not in seen["zoomblur"]: seen["zoomblur"].add(i4); counts["zoomblur"] += 1
            acc = img.astype(np.float32)
            k = 5
            for j in range(1, k):
                s = 1 + 0.035 * j * e4 * S
                M = np.float32([[s, 0, (1 - s) * W / 2], [0, s, (1 - s) * H / 2]])
                acc += cv2.warpAffine(img, M, (W, H), borderMode=cv2.BORDER_REFLECT).astype(np.float32)
            img = (acc / k).astype(np.uint8)
        # rgb split on the strongest hits
        e5, i5 = env(t, hits, 0.15)
        if i5 is not None:
            sh = int(round(12 * S * e5))
            if sh > 0:
                b, g, r = cv2.split(img)
                r = np.roll(r, sh, axis=1); b = np.roll(b, -sh, axis=1)
                img = cv2.merge([b, g, r])
            if i5 not in seen["rgb"]: seen["rgb"].add(i5); counts["rgb"] += 1
        # flash on bar starts and hits (2 frames)
        e6, i6 = env(t, flashev, 2.0 / fps)
        if i6 is not None:
            img = cv2.addWeighted(img, 1 - 0.55 * e6, np.full_like(img, 255), 0.55 * e6, 0)
            if i6 not in seen["flash"]: seen["flash"].add(i6); counts["flash"] += 1
        # grain
        if a.grade != "none":
            noise = rng.integers(-7, 8, size=(H // 2, W // 2, 1), dtype=np.int16)
            noise = cv2.resize(noise.astype(np.float32), (W, H), interpolation=cv2.INTER_NEAREST)[..., None]
            img = np.clip(img.astype(np.int16) + noise.astype(np.int16), 0, 255).astype(np.uint8)
        enc.stdin.write(img.tobytes())
    enc.stdin.close(); enc.wait(); dec.wait()
    dur = n / fps
    rep = {"seconds": round(dur, 2), "counts": counts,
           "per_bar": round(sum(counts.values()) / max(1, len(bars)), 2)}
    print(json.dumps(rep))
    if a.report:
        json.dump(rep, open(a.report, "w"), indent=1)

if __name__ == "__main__":
    main()
