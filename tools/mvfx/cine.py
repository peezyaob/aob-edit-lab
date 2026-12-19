#!/usr/bin/env python3
"""Clean cinematic music video finish (AOB Edit Lab effects kit, Peezy's chosen direction).

Built from the reference Peezy picked on Dec 19 2026 (EBK Young Joc "Need Love", dir. Ordinary Visions):
crushed blacks and high contrast, alternating warm-amber and cold-night palettes, bloom and star glints
on jewelry, light gold dust in the air, cinema bars, hard cuts with a zoom push on the beat and a white
flash when the palette changes. No cutouts, no templates.

Usage: python3 cine.py INPUT.mp4 BEATS.json OUTPUT.mp4 [--skip-until SEC] [--insert still.png@SEC]
       [--lyrics lyrics.json] [--bars 0.075]
lyrics.json: [{"start":s,"end":s,"text":"...","words":[{"w":"word","s":s,"e":s}, ...]}, ...]
Audio is copied untouched.
"""
import argparse, json, subprocess
import numpy as np, cv2

def probe(p):
    o = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                        "-of", "csv=p=0", p], capture_output=True, text=True).stdout.strip().split(",")
    n, d = o[2].split("/"); return int(o[0]), int(o[1]), float(n) / float(d)

def recent(t, ev, win):
    if not len(ev): return None, 0.0
    i = np.searchsorted(ev, t, side="right") - 1
    if i < 0 or t - ev[i] > win: return None, 0.0
    x = 1 - (t - ev[i]) / win; return i, x * x

def curve(points):
    xs, ys = zip(*points); return np.clip(np.interp(np.arange(256), xs, ys), 0, 255).astype(np.uint8)

# per-channel LUTs (B, G, R): crushed blacks, strong S-curve
WARM = [curve([(0, 0), (40, 4), (128, 105), (200, 190), (255, 235)]),
        curve([(0, 0), (35, 8), (128, 122), (200, 210), (255, 248)]),
        curve([(0, 2), (30, 14), (128, 150), (200, 232), (255, 255)])]
COLD = [curve([(0, 6), (40, 30), (128, 150), (200, 222), (255, 250)]),
        curve([(0, 0), (40, 16), (128, 130), (200, 208), (255, 245)]),
        curve([(0, 0), (45, 6), (128, 112), (200, 196), (255, 238)])]

def grade(img, luts, sat):
    out = cv2.merge([cv2.LUT(c, l) for c, l in zip(cv2.split(img), luts)])
    hsv = cv2.cvtColor(out, cv2.COLOR_BGR2HSV)
    hsv[..., 1] = cv2.convertScaleAbs(hsv[..., 1], alpha=sat)
    return cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)

def bloom_glints(img, k_glint):
    h, w = img.shape[:2]; q = cv2.resize(img, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
    g = cv2.cvtColor(q, cv2.COLOR_BGR2GRAY)
    hi = cv2.threshold(g, 215, 255, cv2.THRESH_TOZERO)[1]
    bl = cv2.GaussianBlur(hi, (0, 0), 6)
    glow = cv2.merge([(bl * 0.55).astype(np.uint8), (bl * 0.8).astype(np.uint8), bl])
    if k_glint > 0:
        pts = cv2.threshold(g, 240, 255, cv2.THRESH_TOZERO)[1]
        hk = np.zeros((1, 41), np.float32); hk[0, :] = np.exp(-np.abs(np.arange(41) - 20) / 6)
        st = cv2.filter2D(pts, -1, hk / hk.sum() * 6) + cv2.filter2D(pts, -1, hk.T / hk.sum() * 6)
        st = (st.astype(np.float32) * k_glint).clip(0, 255).astype(np.uint8)
        glow = cv2.add(glow, cv2.merge([st, st, st]))
    return cv2.add(img, cv2.resize(glow, (w, h), interpolation=cv2.INTER_LINEAR))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src"); ap.add_argument("beats"); ap.add_argument("dst")
    ap.add_argument("--skip-until", type=float, default=0); ap.add_argument("--insert", default="")
    ap.add_argument("--lyrics", default=""); ap.add_argument("--bars", type=float, default=0.075)
    a = ap.parse_args()
    B = json.load(open(a.beats)); W, H, fps = probe(a.src)
    bars = np.array([b for b in B["bars"] if b >= a.skip_until]); snares = np.array(B["snares"])
    hits = np.array(B["hits"]); cuts = np.array([c for c in B.get("cuts", []) if c >= a.skip_until])
    beat = float(np.median(np.diff(B["beats"])))
    pal_starts = bars[::8]                       # palette flips every 8 bars, white flash on the flip
    pushes = np.unique(np.round(np.concatenate([cuts, bars[::2]]), 3))
    ins = None
    if a.insert:
        p, s = a.insert.rsplit("@", 1); im = cv2.imread(p); sc = max(W / im.shape[1], H / im.shape[0])
        im = cv2.resize(im, (int(im.shape[1] * sc + .5), int(im.shape[0] * sc + .5)))
        y0 = (im.shape[0] - H) // 2; x0 = (im.shape[1] - W) // 2; ins = (im[y0:y0 + H, x0:x0 + W].copy(), float(s))
    lyr = json.load(open(a.lyrics)) if a.lyrics else []
    if lyr:
        from PIL import Image, ImageDraw, ImageFont
        font = ImageFont.truetype("/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf", int(W * 0.058))
    bh = int(H * a.bars)
    yy, xx = np.mgrid[0:H, 0:W]
    vig = np.clip(1.1 - 0.5 * (((xx - W / 2) / (W * .62)) ** 2 + ((yy - H / 2) / (H * .62)) ** 2), .45, 1).astype(np.float32)[..., None]
    del yy, xx
    rng = np.random.default_rng(11)
    P = 70; px = rng.uniform(0, W, P); py = rng.uniform(0, H, P); pr = rng.uniform(1.5, 5, P); pv = rng.uniform(8, 30, P); pa = rng.uniform(.3, 1, P)
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", a.src, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-",
                            "-i", a.src, "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21",
                            "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", a.dst],
                           stdin=subprocess.PIPE)
    fsz = W * H * 3; n = 0; counts = {"push": set(), "flash": set(), "glint": set()}
    while True:
        buf = dec.stdout.read(fsz)
        if len(buf) < fsz: break
        t = n / fps; n += 1
        img = np.frombuffer(buf, np.uint8).reshape(H, W, 3).copy()
        if t >= a.skip_until:
            if ins and ins[1] <= t < ins[1] + 2 * beat:
                pp = (t - ins[1]) / (2 * beat); k = 1 + .1 * pp
                img = cv2.warpAffine(ins[0], np.float32([[k, 0, (1 - k) * W / 2], [0, k, (1 - k) * H / 2]]), (W, H))
            pi = int(np.searchsorted(pal_starts, t, side="right") - 1)
            warm = (pi % 2 == 0)
            img = grade(img, WARM if warm else COLD, 1.22 if warm else 0.85)
            gi, gx = recent(t, hits, .35)
            if gi is not None: counts["glint"].add(gi)
            img = bloom_glints(img, gx * 1.4)
            # dust in the air (warm sections only), drawn at quarter size
            if warm:
                q = np.zeros((H // 4, W // 4), np.uint8)
                yy_ = (py - pv * t * 3) % H; xx_ = (px + 12 * np.sin(t * .7 + py)) % W
                for i in range(P):
                    cv2.circle(q, (int(xx_[i] / 4), int(yy_[i] / 4)), max(1, int(pr[i] / 2)), int(180 * pa[i]), -1, cv2.LINE_AA)
                q = cv2.resize(cv2.GaussianBlur(q, (0, 0), 1.2), (W, H))
                img = cv2.add(img, cv2.merge([(q * .35).astype(np.uint8), (q * .7).astype(np.uint8), q]))
            img = (img.astype(np.float32) * vig).astype(np.uint8)
            # zoom push into cuts and every other bar
            pi2, px2 = recent(t, pushes, .3)
            if pi2 is not None:
                counts["push"].add(pi2); k = 1 + .09 * px2
                img = cv2.warpAffine(img, np.float32([[k, 0, (1 - k) * W / 2], [0, k, (1 - k) * H / 2]]), (W, H), borderMode=cv2.BORDER_REFLECT)
            si, sx = recent(t, snares, .12)
            if sx > .5:
                k = 1 + .025 * sx
                img = cv2.warpAffine(img, np.float32([[k, 0, (1 - k) * W / 2], [0, k, (1 - k) * H / 2]]), (W, H), borderMode=cv2.BORDER_REFLECT)
            fi, fx = recent(t, pal_starts, 3 / fps)
            if fi is not None:
                counts["flash"].add(fi); img = cv2.addWeighted(img, 1 - .85 * fx, np.full_like(img, 255), .85 * fx, 0)
            noise = rng.integers(-5, 6, size=(H // 2, W // 2), dtype=np.int16)
            img = np.clip(img.astype(np.int16) + cv2.resize(noise, (W, H), interpolation=cv2.INTER_NEAREST)[..., None], 0, 255).astype(np.uint8)
        # cinema bars on every frame (opening included) so the whole video matches
        img[:bh] = 0; img[H - bh:] = 0
        # lyrics: line appears with a small pop, the word being said turns gold
        for L in lyr:
            if L["start"] - .05 <= t <= L["end"] + .25:
                from PIL import Image, ImageDraw
                words = L.get("words") or [{"w": L["text"], "s": L["start"], "e": L["end"]}]
                line = " ".join(x["w"] for x in words)
                canvas = Image.new("RGBA", (W, int(W * .3)), (0, 0, 0, 0)); d = ImageDraw.Draw(canvas)
                tw = d.textlength(line, font=font); scale = min(1, (W * .9) / max(tw, 1))
                x = (W - tw * scale) / 2 if scale < 1 else (W - tw) / 2
                f2 = font if scale >= 1 else font.font_variant(size=int(font.size * scale))
                x = (W - d.textlength(line, font=f2)) / 2; y = int(W * .05)
                for wd in words:
                    s = wd["w"] + " "; col = (232, 196, 92, 255) if wd["s"] <= t <= wd["e"] + .08 else (255, 255, 255, 255)
                    d.text((x, y), s, font=f2, fill=col, stroke_width=5, stroke_fill=(0, 0, 0, 230)); x += d.textlength(s, font=f2)
                arr = np.array(canvas); age = t - L["start"]; k = 1 + .12 * max(0, 1 - age / .15)
                if k > 1: arr = cv2.resize(arr, None, fx=k, fy=k)[:arr.shape[0], int((arr.shape[1] * k - W) / 2):][:, :W]
                y0 = H - bh - arr.shape[0] - int(H * .02)
                al = arr[..., 3:4].astype(np.float32) / 255; reg = img[y0:y0 + arr.shape[0], :arr.shape[1]]
                img[y0:y0 + arr.shape[0], :arr.shape[1]] = (reg * (1 - al) + arr[..., [2, 1, 0]] * al).astype(np.uint8)
                break
        enc.stdin.write(img.tobytes())
    enc.stdin.close(); enc.wait(); dec.wait()
    print(json.dumps({"seconds": round(n / fps, 2), "pushes": len(counts["push"]), "flashes": len(counts["flash"]), "glints": len(counts["glint"])}))

if __name__ == "__main__":
    main()
