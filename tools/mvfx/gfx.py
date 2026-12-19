#!/usr/bin/env python3
"""Advanced music video graphics pass (AOB Edit Lab effects kit, level 2).

Usage: python3 gfx.py INPUT.mp4 BEATS.json OUTPUT.mp4 --seg selfie_segmenter.tflite
       [--skip-until SEC] [--word AOB] [--insert still.png@SEC] [--report gfx.json]

Cuts the artist out of every frame (MediaPipe selfie segmenter, about 6 ms a frame),
then changes the look every 4 bars, on the beat:
  cutout   background turns into a gold halftone print on burgundy; artist in full color
           with a white outline and gold glow that flashes on snares
  text     a huge word scrolls behind the artist (he stands in front of it)
  echo     colored ghost copies of the artist trail behind his moves
  mono     background black and white with scanlines, artist in color, light leak sweeps
  panels   three stacked panels: artist in the middle, mirrored tinted copies above and below
  freeze   every 8th bar: the frame freezes for 0.4 s, the artist pops out bigger on a gold
           burst while the song keeps playing
Every section change gets a 4-frame glitch (slices and color split). Snares punch in,
kicks shake. A still (for example a Higgsfield Angles shot) can be dropped in for 2 beats.
Audio is copied untouched.
"""
import argparse, json, subprocess, collections
import numpy as np, cv2

GOLD = (85, 154, 184)      # BGR of #B89A55
BURG = (56, 36, 107)       # BGR of #6B2438
CREAM = (221, 235, 243)

def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height,r_frame_rate", "-of", "csv=p=0", path], capture_output=True, text=True).stdout
    w, h, r = out.strip().split(",")[:3]; n, d = r.split("/")
    return int(w), int(h), float(n) / float(d)

def recent(t, ev, win):
    if not len(ev): return None, 0.0
    i = np.searchsorted(ev, t, side="right") - 1
    if i < 0 or t - ev[i] > win: return None, 0.0
    x = 1 - (t - ev[i]) / win
    return i, x * x

def text_strip(word, W, H):
    from PIL import Image, ImageDraw, ImageFont
    for f in ["/usr/share/fonts/truetype/google-fonts/Poppins-Black.ttf",
              "/usr/share/fonts/truetype/google-fonts/Poppins-ExtraBold.ttf",
              "/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf"]:
        try: font = ImageFont.truetype(f, int(W * 0.62)); break
        except OSError: continue
    rows = []
    for k in range(3):
        img = Image.new("L", (W * 3, int(W * 0.62 * 1.05)), 0)
        d = ImageDraw.Draw(img)
        x = 0
        while x < W * 3:
            d.text((x, -int(W * 0.1)), word + " ", font=font, fill=255)
            x += int(d.textlength(word + " ", font=font))
        rows.append(np.array(img))
    return rows

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src"); ap.add_argument("beats"); ap.add_argument("dst")
    ap.add_argument("--seg", required=True); ap.add_argument("--skip-until", type=float, default=0)
    ap.add_argument("--word", default="AOB"); ap.add_argument("--insert", default="")
    ap.add_argument("--report", default="")
    a = ap.parse_args()
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
        base_options=BaseOptions(model_asset_path=a.seg), output_confidence_masks=True))
    B = json.load(open(a.beats)); W, H, fps = probe(a.src)
    bars = np.array([b for b in B["bars"] if b >= a.skip_until]); snares = np.array(B["snares"])
    kicks = np.array(B["kicks"]); hits = np.array(B["hits"])
    beat = float(np.median(np.diff(B["beats"]))) if len(B["beats"]) > 2 else 0.65
    LOOKS = ["cutout", "text", "echo", "mono", "panels"]
    sec_starts = bars[::4]
    freezes = bars[8::8]
    ins_img, ins_t = None, None
    if a.insert:
        p, s = a.insert.rsplit("@", 1); ins_t = float(s)
        im = cv2.imread(p); sc = max(W / im.shape[1], H / im.shape[0])
        im = cv2.resize(im, (int(im.shape[1] * sc + 0.5), int(im.shape[0] * sc + 0.5)))
        y0 = (im.shape[0] - H) // 2; x0 = (im.shape[1] - W) // 2; ins_img = im[y0:y0 + H, x0:x0 + W].copy()
    # static layers
    yy, xx = np.mgrid[0:H, 0:W]
    cell = 14
    screen = (((np.cos(2 * np.pi * xx / cell) * np.cos(2 * np.pi * yy / cell)) + 1) * 127).astype(np.uint8)
    scan = np.where((yy // 3) % 2 == 0, 255, 200).astype(np.uint8)
    rows = text_strip(a.word, W, H)
    burst = np.zeros((H, W, 3), np.uint8); burst[:] = GOLD
    ang = (np.degrees(np.arctan2(yy - H * 0.45, xx - W / 2)) % 30) < 15
    burst[ang] = (60, 120, 150)
    vign = np.clip(1.15 - 0.55 * (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2), 0.35, 1).astype(np.float32)[..., None]
    del yy, xx
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", a.src, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(fps),
                            "-i", "-", "-i", a.src, "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast",
                            "-crf", "23", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-c:a", "copy",
                            "-movflags", "+faststart", a.dst], stdin=subprocess.PIPE)
    fsz = W * H * 3; n = 0; prev_m = None
    trail = collections.deque(maxlen=13)
    frozen = None; freeze_left = 0
    counts = collections.Counter(); rng = np.random.default_rng(3)
    sw, sh = 288, 512
    while True:
        buf = dec.stdout.read(fsz)
        if len(buf) < fsz: break
        t = n / fps; n += 1
        img = np.frombuffer(buf, np.uint8).reshape(H, W, 3).copy()
        if t < a.skip_until:
            enc.stdin.write(img.tobytes()); continue
        small = cv2.resize(img, (sw, sh), interpolation=cv2.INTER_AREA)
        r = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(small, cv2.COLOR_BGR2RGB)))
        m = r.confidence_masks[0].numpy_view().astype(np.float32)
        m = m if prev_m is None else 0.65 * m + 0.35 * prev_m; prev_m = m
        ms = cv2.GaussianBlur((m > 0.5).astype(np.uint8) * 255, (5, 5), 0)
        mask = cv2.resize(ms, (W, H), interpolation=cv2.INTER_LINEAR)
        trail.append((img, mask))
        si = int(np.searchsorted(sec_starts, t, side="right") - 1)
        look = LOOKS[si % len(LOOKS)] if si >= 0 else "cutout"
        a3 = (mask.astype(np.float32) / 255)[..., None]
        _, sn = recent(t, snares, 0.22); _, kk = recent(t, kicks, 0.16); hi, hx = recent(t, hits, 0.12)
        # outline from the small mask
        bin_s = (ms > 127).astype(np.uint8)
        edge_s = cv2.dilate(bin_s, np.ones((5, 5), np.uint8)) - bin_s
        # ---------- looks ----------
        if look == "cutout":
            g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            dots = (g > screen).astype(np.uint8)
            bg = np.empty_like(img); bg[:] = BURG; bg[dots.astype(bool)] = GOLD
            out = (img * a3 + bg * (1 - a3)).astype(np.uint8)
            glow = cv2.resize(cv2.GaussianBlur(edge_s.astype(np.float32) * 255, (0, 0), 4), (W, H))
            line = cv2.resize(edge_s * 255, (W, H), interpolation=cv2.INTER_LINEAR)
            k = 0.55 + 0.45 * sn
            out = cv2.add(out, (np.dstack([glow * 0.33, glow * 0.6, glow * 0.72]) * k).astype(np.uint8))
            out[line > 128] = (255, 255, 255)
        elif look == "text":
            bg = cv2.convertScaleAbs(img, alpha=0.45, beta=0)
            bg = cv2.cvtColor(cv2.cvtColor(bg, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)
            rh = rows[0].shape[0]; y = int(H * 0.08)
            for k, row in enumerate(rows):
                off = int((t * (220 if k % 2 == 0 else -220) * (1 + 0.6 * sn)) % W) + W
                strip = row[:, off - W // 2: off - W // 2 + W] if k % 2 else row[:, off - W: off]
                if strip.shape[1] < W: strip = np.pad(strip, ((0, 0), (0, W - strip.shape[1])))
                yy0 = y + k * int(rh * 0.92)
                if yy0 + rh > H: break
                reg = bg[yy0:yy0 + rh]
                col = np.array(GOLD if k != 1 else CREAM, np.float32)
                al = (strip.astype(np.float32) / 255)[..., None] * (0.95 if k != 1 else 0.85)
                bg[yy0:yy0 + rh] = (reg * (1 - al) + col * al).astype(np.uint8)
            out = (img * a3 + bg * (1 - a3)).astype(np.uint8)
        elif look == "echo":
            bg = cv2.convertScaleAbs(img, alpha=0.5, beta=0)
            out = bg.copy()
            tints = [(255, 80, 200), (255, 220, 60), (80, 200, 255)]
            for j, lag in enumerate([12, 8, 4]):
                if len(trail) > lag:
                    pim, pm = trail[-1 - lag]
                    pa = (pm.astype(np.float32) / 255 * (0.45 + 0.1 * j))[..., None]
                    tint = np.array(tints[j], np.float32)
                    ghost = pim.astype(np.float32) * 0.4 + tint * 0.6
                    out = (out * (1 - pa) + ghost * pa).astype(np.uint8)
            out = (img * a3 + out * (1 - a3)).astype(np.uint8)
        elif look == "mono":
            g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            g = cv2.LUT(g, np.clip((np.arange(256) - 30) * 1.35, 0, 255).astype(np.uint8))
            g = cv2.multiply(g, scan, scale=1 / 255)
            bg = cv2.cvtColor(g, cv2.COLOR_GRAY2BGR)
            out = (img * a3 + bg * (1 - a3)).astype(np.uint8)
            ph = ((t - sec_starts[max(si, 0)]) / (4 * beat)) % 1.0
            cx = int(-W * 0.5 + ph * W * 2)
            leak = np.zeros((H // 4, W // 4, 3), np.uint8)
            cv2.ellipse(leak, (cx // 4, H // 8), (W // 10, H // 5), 25, 0, 360, (60, 140, 255), -1)
            leak = cv2.resize(cv2.GaussianBlur(leak, (0, 0), 18), (W, H))
            out = cv2.add(out, leak)
        else:  # panels
            ph = H // 3
            mid = img[H // 2 - ph // 2: H // 2 - ph // 2 + ph]
            top = cv2.flip(mid, 1); bot = cv2.flip(mid, 1)
            top = cv2.addWeighted(top, 0.55, np.full_like(top, BURG), 0.45, 0)
            bot = cv2.addWeighted(bot, 0.55, np.full_like(bot, GOLD), 0.45, 0)
            out = np.vstack([top, mid, bot])
            if out.shape[0] < H: out = np.vstack([out, np.zeros((H - out.shape[0], W, 3), np.uint8)])
            for yb in (ph, 2 * ph): out[yb - 3: yb + 3] = (255, 255, 255)
            ib, bx = recent(t, snares, 0.2)
            if ib is not None and ib % 2 == 0:
                out[:ph], out[2 * ph:3 * ph] = out[2 * ph:3 * ph].copy(), out[:ph].copy()
        counts[look] += 1
        # ---------- freeze cutout every 8th bar ----------
        fi, _ = recent(t, freezes, 0.0001 + 1 / fps)
        if fi is not None and freeze_left == 0:
            freeze_left = int(0.4 * fps); frozen = (img.copy(), mask.copy()); counts["freeze"] += 1
        if freeze_left > 0:
            fim, fm = frozen; k = 1 + 0.15 * (1 - freeze_left / (0.4 * fps))
            M = np.float32([[k, 0, (1 - k) * W / 2], [0, k, (1 - k) * H * 0.45]])
            fim2 = cv2.warpAffine(fim, M, (W, H)); fm2 = cv2.warpAffine(fm, M, (W, H))
            fb = (cv2.dilate(fm2, np.ones((25, 25), np.uint8)) > 100)
            out = burst.copy(); out[fb] = (255, 255, 255)
            fa = (fm2.astype(np.float32) / 255)[..., None]
            out = (fim2 * fa + out * (1 - fa)).astype(np.uint8)
            freeze_left -= 1
        # ---------- still insert (2 beats) ----------
        if ins_img is not None and ins_t <= t < ins_t + 2 * beat:
            p = (t - ins_t) / (2 * beat); k = 1.0 + 0.12 * p
            M = np.float32([[k, 0, (1 - k) * W / 2], [0, k, (1 - k) * H / 2]])
            out = cv2.warpAffine(ins_img, M, (W, H)); counts["insert"] += 1
            if p < 0.08: out = cv2.addWeighted(out, 0.4, np.full_like(out, 255), 0.6, 0)
        # ---------- beat motion ----------
        s = 1 + 0.07 * sn; dx = dy = 0.0
        if kk > 0: dx, dy = 12 * kk * np.cos(t * 50), 12 * kk * np.sin(t * 37)
        if s > 1.001 or kk > 0:
            M = np.float32([[s, 0, (1 - s) * W / 2 + dx], [0, s, (1 - s) * H / 2 + dy]])
            out = cv2.warpAffine(out, M, (W, H), borderMode=cv2.BORDER_REFLECT)
        if hi is not None and hx > 0.3:
            sh_ = int(10 * hx); b, g_, r_ = cv2.split(out)
            out = cv2.merge([np.roll(b, -sh_, 1), g_, np.roll(r_, sh_, 1)])
        # ---------- glitch into each new section ----------
        gi, gx = recent(t, sec_starts, 4 / fps)
        if gi is not None:
            counts["glitch"] += 1
            for _ in range(9):
                y0 = int(rng.integers(0, H - 60)); hh = int(rng.integers(20, 140)); sx = int(rng.integers(-120, 120))
                out[y0:y0 + hh] = np.roll(out[y0:y0 + hh], sx, axis=1)
            out = cv2.addWeighted(out, 1 - 0.4 * gx, np.full_like(out, 255), 0.4 * gx, 0)
        out = (out.astype(np.float32) * vign).astype(np.uint8)
        enc.stdin.write(out.tobytes())
    enc.stdin.close(); enc.wait(); dec.wait()
    rep = {"seconds": round(n / fps, 2), "frames_by_look": dict(counts), "sections": int(len(sec_starts)), "freezes": int(len(freezes))}
    print(json.dumps(rep))
    if a.report: json.dump(rep, open(a.report, "w"), indent=1)

if __name__ == "__main__":
    main()
