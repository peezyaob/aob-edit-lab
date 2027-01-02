"""The 20 reel effects (2026-12-28): they change the picture itself, not only what is drawn on top of it.

director_visuals.py plans them like every other graphic (same schedule, same words, one at a time). For each one this file
takes that part of the finished picture (cropped and graded, before titles and captions), cuts the person out with
MediaPipe, draws the effect frame by frame, and hands back a short clip that FFmpeg lays over the same seconds.

Rules: the words are the plan's own or what is said then, never made up. The only fixed words are labels: BEFORE, AFTER and
REW. Nothing covers the eyes. An effect that can't be made (no person found, no words, anything failing) is left out and the
video renders without it.

By hand:  python scripts/director_reelfx.py IN.mp4 OUT.mp4 --effect spotlight --at 3 --until 6 [--text "One line"] [--item A --item B]
"""
import math
import os
import random
import re
import subprocess
import sys

import director_brand
import director_visuals as dv

try:
    import cv2
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
except ImportError:  # the render goes on without these effects
    cv2 = np = Image = ImageDraw = ImageFont = None

W, H = dv.W, dv.H
HERE = os.path.dirname(os.path.abspath(__file__))
MARKER = os.path.join(HERE, "fonts", "PermanentMarker-Regular.ttf")
MOST = 36.0  # seconds of these effects in one video; each second takes a few seconds to draw
ease, back, clamp = dv.ease, dv.back, dv.clamp
smooth = lambda x: clamp(x) ** 2 * (3 - 2 * clamp(x))


# ---- Small tools. Pictures are RGB uint8; `m` is the person, 0 to 1. ----
def rgb(hex6):
    return tuple(int(hex6[i:i + 2], 16) for i in (0, 2, 4))


def font(name, size):
    size = max(8, int(size))
    if name == "marker":
        return ImageFont.truetype(MARKER, size)
    inter, plain, _family, _weight = dv.FACES[name]
    found = dv.glob.glob(f"/usr/share/fonts/*/inter/{inter}.[ot]tf") if inter and os.getenv("DIRECTOR_PLAIN_FONT") != "1" else []
    return ImageFont.truetype(found[0] if found else f"{dv.DEJAVU}/{plain}.ttf", size)


def fitted(text, name, width, most, tall=None):
    """The font at the biggest size, up to `most`, at which the words fit this width (and height)."""
    size = most
    while size > 20:
        f = font(name, size)
        x0, y0, x1, y1 = f.getbbox(text)
        if x1 - x0 <= width and (tall is None or y1 - y0 <= tall):
            return f
        size = int(size * 0.94)
    return font(name, size)


def word(text, f, color, pad=0, stroke=0, edge=None):
    """Words as an RGBA picture, cut close."""
    x0, y0, x1, y1 = f.getbbox(text, stroke_width=stroke)
    img = Image.new("RGBA", (int(x1 - x0) + 2 * pad + 2, int(y1 - y0) + 2 * pad + 2), (*(edge or color), 0))
    ImageDraw.Draw(img).text((pad - x0 + 1, pad - y0 + 1), text, font=f, fill=(*color, 255), stroke_width=stroke, stroke_fill=(*(edge or color), 255))
    return np.array(img)


def panel(w, h, r, color, alpha=255, line=None, width=0):
    big = Image.new("RGBA", (int(w) * 2, int(h) * 2), (*color, 0))
    ImageDraw.Draw(big).rounded_rectangle((0, 0, int(w) * 2 - 1, int(h) * 2 - 1), r * 2, fill=(*color, alpha), outline=(*line, 255) if line else None, width=width * 2)
    return np.array(big.resize((int(w), int(h)), Image.LANCZOS))


def stick(base, top, x, y):
    """One RGBA picture onto another, in place."""
    under = Image.fromarray(base)
    under.alpha_composite(Image.fromarray(top), (int(x), int(y)))
    base[:] = np.array(under)
    return base


def framed(img, pad):
    """Clear space around an RGBA picture, so turned edges stay soft."""
    return cv2.copyMakeBorder(img, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=(0, 0, 0, 0))


def lay(img, top, cx, cy, k=1.0, turn=0.0, a=1.0, keep=None):
    """An RGBA picture centered on (cx, cy), scaled and turned. `keep`: where it may show, 0 to 1 (behind the person: 1 - m)."""
    if a <= 0.003 or k <= 0.003:
        return img
    if not img.flags.writeable:  # a picture straight from the video is never drawn on
        img = img.copy()
    h, w = top.shape[:2]
    c, s = math.cos(math.radians(turn)) * k, math.sin(math.radians(turn)) * k
    half_w, half_h = (abs(c) * w + abs(s) * h) / 2 + 2, (abs(s) * w + abs(c) * h) / 2 + 2
    x0, y0, x1, y1 = max(0, int(cx - half_w)), max(0, int(cy - half_h)), min(img.shape[1], int(cx + half_w) + 1), min(img.shape[0], int(cy + half_h) + 1)
    if x1 <= x0 or y1 <= y0:
        return img
    move = np.float32([[c, -s, cx - x0 - c * w / 2 + s * h / 2], [s, c, cy - y0 - s * w / 2 - c * h / 2]])
    got = cv2.warpAffine(top, move, (x1 - x0, y1 - y0), flags=cv2.INTER_AREA if k < 0.6 else cv2.INTER_LINEAR, borderValue=(0, 0, 0, 0))
    alpha = got[:, :, 3].astype(np.float32) * (a / 255)
    if keep is not None:
        alpha *= keep[y0:y1, x0:x1]
    spot = img[y0:y1, x0:x1]
    img[y0:y1, x0:x1] = cv2.blendLinear(got[:, :, :3].copy(), spot.copy(), alpha, 1 - alpha)
    return img


def mix(a, b, m):
    """`a` where m is 1, `b` where it is 0."""
    if np.isscalar(m):
        return a if m >= 0.999 else b if m <= 0.001 else cv2.addWeighted(a, float(m), b, 1 - float(m), 0)
    return cv2.blendLinear(a, b, m, 1 - m)


def dim(img, k, add=0):
    return cv2.convertScaleAbs(img, alpha=k, beta=add)


def grey(img, share=1.0):
    g = cv2.cvtColor(cv2.cvtColor(img, cv2.COLOR_RGB2GRAY), cv2.COLOR_GRAY2RGB)
    return mix(g, img, share)


def soft(img, r):
    """A wide blur, done small."""
    k = 8 if r >= 16 else 4
    s = cv2.resize(img, (img.shape[1] // k, img.shape[0] // k), interpolation=cv2.INTER_AREA)
    return cv2.resize(cv2.GaussianBlur(s, (0, 0), r / k), (img.shape[1], img.shape[0]), interpolation=cv2.INTER_LINEAR)


def grown(m, px):
    """The person with an even edge of this many pixels around them."""
    s = cv2.resize(m, (W // 4, H // 4), interpolation=cv2.INTER_AREA)
    s = (cv2.GaussianBlur(s, (0, 0), 1.5) > 0.5).astype(np.uint8)
    n, marks, stats, _ = cv2.connectedComponentsWithStats(s)
    for i in range(1, n):  # crumbs of the cut-out would each get an edge of their own
        if stats[i, cv2.CC_STAT_AREA] < 0.03 * max(1, stats[1:, cv2.CC_STAT_AREA].max()):
            s[marks == i] = 0
    r = max(1, round(px / 4))
    s = cv2.dilate(s, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
    big = cv2.resize(cv2.GaussianBlur(s.astype(np.float32), (0, 0), 1.6), (W, H), interpolation=cv2.INTER_CUBIC)
    return np.clip((big - 0.5) * 5 + 0.5, 0, 1).astype(np.float32)


def moved(img, k, cx, cy, x, y, turn=0.0, fill=None):
    """The whole picture scaled by k (and turned) so that its point (cx, cy) lands on (x, y)."""
    c, s = math.cos(math.radians(turn)) * k, math.sin(math.radians(turn)) * k
    move = np.float32([[c, -s, x - c * cx + s * cy], [s, c, y - s * cx - c * cy]])
    return cv2.warpAffine(img, move, (W, H), flags=cv2.INTER_LINEAR if k > 0.6 else cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT if fill is None else fill)


def paper(color, seed=1, rough=7):
    """A sheet with a light grain."""
    noise = np.random.default_rng(seed).normal(0, rough, (H // 2, W // 2)).astype(np.float32)
    noise = cv2.resize(cv2.GaussianBlur(noise, (0, 0), 0.8), (W, H))
    return np.clip(np.float32(color)[None, None] + noise[:, :, None], 0, 255).astype(np.uint8)


def scrap(w, h, color, seed):
    """A torn piece of colored paper with a pale edge, RGBA."""
    rnd = random.Random(seed)
    edge = lambda x0, y0, x1, y1, n: [(x0 + (x1 - x0) * i / n + rnd.uniform(-5, 5), y0 + (y1 - y0) * i / n + rnd.uniform(-5, 5)) for i in range(n)]
    ring = lambda q: edge(q, q, w - q, q, 26) + edge(w - q, q, w - q, h - q, 26) + edge(w - q, h - q, q, h - q, 26) + edge(q, h - q, q, q, 26)
    img = Image.new("RGBA", (int(w), int(h)), (255, 255, 255, 0))
    d = ImageDraw.Draw(img)
    d.polygon(ring(8), fill=(255, 255, 255, 255))
    d.polygon(ring(18), fill=(*color, 255))
    return np.array(img)


def shadowed(sprite, r=18, dy=14, a=0.45):
    """The same picture with a soft shadow under it."""
    p = r * 2 + dy
    top = framed(sprite, p)
    under = np.zeros_like(top)
    under[:, :, 3] = (cv2.GaussianBlur(np.roll(top[:, :, 3], dy, 0), (0, 0), r / 1.6) * a).astype(np.uint8)
    return stick(under, top, 0, 0)


def rows_of(text, f, width):
    out = []
    for w in text.split():
        if out and f.getlength(f"{out[-1]} {w}") <= width:
            out[-1] += " " + w
        else:
            out.append(w)
    return out


# ---- One effect on screen ----
class Shot:
    """What an effect knows: how long it lasts, its words, colors, the head, and the first picture with the person in it."""

    def __init__(self, d, fps, words, colors, head, band=None, top=dv.TOP):
        self.d, self.fps, self.words, self.head, self.band = d, fps, words, head, band
        self.c, self.place = {k: rgb(v) for k, v in colors.items()}, dv.Place(head, band, top)
        self.top, self.first, self.mask, self.stills, self.others, self.behind_us = top, None, None, [], [], []
        self.notes = []

    def on(self, t, a=0.35, b=0.28):
        """0 to 1 as it comes in and back to 0 as it leaves."""
        return min(smooth(t / a), smooth((self.d - t) / b))

    @property
    def big(self):
        """One strong word."""
        w = self.words
        own = w.text or (w.items[0] if w.items else "")
        if own and len(own) <= 14:
            return own.upper()
        if own or not w.hook:
            strong = [x.strip(".,!?;:\"'") for x in (own or w.title).split()]
            strong = [x for x in strong if x and x.lower() not in dv.WEAK] or strong
            return max(strong, key=len).upper()[:14] if strong else ""
        return w.hook.upper()

    def measure(self):
        """The top of the hair and the middle of the head, from the cut-out."""
        x0, y0, x1, y1 = self.head
        self.cx, self.face_w, self.face_h = (x0 + x1) / 2, (x1 - x0) / 1.24, (y1 - y0) / 1.38
        self.brow = y0 + 0.30 * self.face_h
        self.crown = max(40, y0)
        if self.mask is not None:
            strip = self.mask[:, max(0, int(self.cx - self.face_w * 0.35)):int(self.cx + self.face_w * 0.35)]
            rows = np.where(strip.mean(axis=1) > 0.5)[0]
            if len(rows) and self.brow - 1.2 * self.face_h < rows[0] < self.brow + 0.2 * self.face_h:
                self.crown = float(rows[0])

    def chest(self, tall):
        """The middle of a line this tall under the chin, clear of the captions. For a head with no room above it."""
        floor = (self.band[0] if self.band and self.band[0] > self.head[3] + tall else H - 380) - 30
        return min(self.head[3] + 40 + tall / 2, floor - tall / 2)


# Each effect is set up once (still layers are drawn there) and gives back draw(picture, person, second) -> picture.
def neonsign(s):
    f = fitted(s.big, "marker", 800, 330, 300)
    tube, pad = s.c["pop"], 110
    line = word(s.big, f, tuple(int(255 - (255 - x) * 0.25) for x in tube), pad)
    shape = line[:, :, 3]
    halo = np.zeros_like(line)
    halo[:, :, :3] = tube
    wide = cv2.GaussianBlur(shape, (0, 0), 34).astype(np.float32) * 1.5 + cv2.GaussianBlur(shape, (0, 0), 11).astype(np.float32) * 0.7
    halo[:, :, 3] = np.clip(wide, 0, 215).astype(np.uint8)
    sign = stick(halo, line, 0, 0)
    y = max(s.top + f.size * 0.45, s.crown - f.size * 0.12)
    front = y > s.crown + f.size * 0.1  # no room above the head: the sign hangs in front, under the chin
    if front:
        y = s.chest(f.size * 1.1)
    wall = np.zeros((H, W, 3), np.uint8)
    yy, xx = np.mgrid[0:H:8, 0:W:8].astype(np.float32)
    wash = np.exp(-(((xx - W / 2) / 520) ** 2 + ((yy - y) / 380) ** 2))[:, :, None] * np.float32(tube) * 0.34
    wall[:] = cv2.resize(wash, (W, H)).astype(np.uint8)

    def draw(f_, m, t):
        lit = 0.25 if t < 0.32 else 1.0 if t < 0.42 else 0.35 if t < 0.62 else min(1.0, 0.7 + (t - 0.62) * 2)  # two slow blinks, then steady
        p = s.on(t, 0.3)
        room = cv2.add(dim(f_, 1 - 0.74 * p), dim(wall, p * lit))
        her = cv2.add(dim(f_, 1 - 0.34 * p), dim(wall, 0.35 * p * lit))
        if front:
            return lay(mix(her, room, m), sign, W / 2, y, 1, 0, p * (0.25 + 0.75 * lit))
        return mix(her, lay(room, sign, W / 2, y, 1, 0, p * (0.25 + 0.75 * lit), 1 - m), m)
    s.zone = (y - f.size * 0.6, y + f.size * 0.6)
    return draw


def wordbehind(s):
    f = fitted(s.big, "heavy", W - 40, 700)
    sign = word(s.big, f, s.c["text"])
    want = max(sign.shape[0], min(430, sign.shape[0] * 1.9))  # a tall, narrow poster letter
    sign = cv2.resize(sign, (sign.shape[1], int(want)), interpolation=cv2.INTER_CUBIC)
    y = max(s.top + want / 2 - 20, s.crown + want * 0.12)
    front = y > s.crown + want * 0.22  # the head would hide the word: it stands in front, under the chin
    if front:
        want = sign.shape[0] * min(1.0, 260 / sign.shape[0])
        sign = cv2.resize(sign, (int(sign.shape[1] * want / sign.shape[0]), int(want)), interpolation=cv2.INTER_AREA)
        y = s.chest(want)

    def draw(f_, m, t):
        up, p = ease(t / 0.4), s.on(t, 0.12)
        return lay(f_.copy(), sign, W / 2, y + (1 - up) * want * 0.9, 1, 0, p, None if front else 1 - m)
    s.zone = (y - want / 2, y + want / 2)
    return draw


def orbit(s):
    text = (s.words.text or s.words.title or s.big).upper()
    text = dv.short(text, 26)
    f = font("heavy", 76)
    rx, ry = min(470, max(330, s.face_w * 1.15)), 74
    around = int(2 * math.pi * rx)
    piece = f.getlength(text + "  \u2022  ")
    n = max(1, round(around / piece))
    strip = Image.new("RGBA", (int(piece * n), 128), (*s.c["ink"], 0))
    d = ImageDraw.Draw(strip)
    for i in range(n):
        d.text((piece * i, 64), text + "  \u2022  ", font=f, fill=(*s.c["text"], 255), anchor="lm", stroke_width=5, stroke_fill=(*s.c["ink"], 255))
    strip = cv2.resize(np.array(strip), (around, 128), interpolation=cv2.INTER_AREA)
    strip = np.concatenate([strip, strip[:, :8]], 1)
    cy = s.crown + 10
    if cy < s.top + 90:  # no room above the head: the ring goes around the shoulders
        cy = s.chest(230)
    x0, x1, y0, y1 = max(0, int(s.cx - rx)), min(W, int(s.cx + rx)), int(cy - ry - 90), int(cy + ry + 90)
    xs = np.clip((np.arange(x0, x1) + 0.5 - s.cx) / rx, -0.999, 0.999)
    turn, deep = np.arcsin(xs), np.sqrt(1 - xs ** 2)
    ys = np.arange(y0, y1, dtype=np.float32)[:, None]

    def half(front, spin):
        # The near half passes over the hair, above the eyes. The far half sits lower, behind the head.
        mid = cy - ry * deep + 24 if front else cy + ry * deep
        size = 0.86 + 0.2 * deep if front else 0.86 - 0.2 * deep
        angle = turn if front else math.pi - turn
        u = np.mod((angle + spin) / (2 * math.pi), 1) * around
        mx = np.repeat(u[None].astype(np.float32), len(ys), 0)
        my = ((ys - mid[None]) / size[None] + 64).astype(np.float32)
        return cv2.remap(strip, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))

    def draw(f_, m, t):
        out, p, spin = f_.copy(), s.on(t, 0.4), t * 1.0 + (1 - ease(t / 0.6)) * 1.4
        far = half(False, spin)
        far[:, :, :3] = dim(far[:, :, :3], 0.62)
        lay(out, far, (x0 + x1) / 2, (y0 + y1) / 2, 1, 0, p, 1 - m)
        return lay(out, half(True, spin), (x0 + x1) / 2, (y0 + y1) / 2, 1, 0, p)
    s.zone = (y0 + 40, y1 - 40)
    return draw


def framebreak(s):
    ground, k = paper(s.c["deep"], 3, 3), 0.74
    left, wide = (W - W * k) / 2, W * k
    foot = 1500.0 if not s.band or s.band[0] > 1300 else 1420.0
    edge = 12

    def draw(f_, m, t):
        p = min(ease(t / 0.5), ease((s.d - t) / 0.35))
        kk = 1 - (1 - k) * p
        # The top edge of the window ends up across the forehead, so the head comes out over it.
        line = s.crown + (s.brow - s.crown) * 0.75
        top = (foot - 1040) * p
        shift = top - line * kk * p
        x0, x1, y1 = left * p, W - left * p, min(H + (foot - H) * p, shift + H * kk - 2 * p)  # never past the picture's own end
        small, cut = moved(f_, kk, 0, 0, (W - W * kk) / 2, shift), moved(m, kk, 0, 0, (W - W * kk) / 2, shift)
        out = ground.copy()
        a, b, c, d = int(round(x0)), int(round(x1)), int(round(max(0, top))), int(round(y1))
        if p > 0.02:
            e = int(round(edge * p))
            out[max(0, c - e):d + e, max(0, a - e):b + e] = s.c["text"]
        out[c:d, a:b] = small[c:d, a:b]
        up = cut.copy()
        up[c + 40:] = 0  # the body stays inside the window
        up[:, :a], up[:, b:] = 0, 0
        if c > 0:
            up[max(0, c):c + 40] *= np.linspace(1, 0, len(up[max(0, c):c + 40]), dtype=np.float32)[:, None]
        return mix(small, out, up)
    s.zone = (0, 0)
    return draw


def papercutout(s):
    ground = Image.fromarray(paper(s.c["paper"], 5)).convert("RGBA")
    ground = np.array(ground)
    for w, h, col, x, y, turn, seed in ((820, 900, "accent", 300, 880, -7, 4), (560, 720, "main", 840, 1330, 6, 9), (420, 300, "ink", 160, 1610, 9, 12)):
        piece = shadowed(scrap(w, h, s.c[col], seed), 14, 10, 0.35)
        sheet = ground[:, :, :3].copy()
        lay(sheet, piece, x, y, 1, turn)
        ground[:, :, :3] = sheet
    ground = ground[:, :, :3].copy()
    letters, faces = [], ["heavy", "serif", "mono", "slant", "marker"]
    text = s.big if s.words.any else ""
    if text:
        rnd, n = random.Random(text), len(text)
        size = int(min(150, 860 / max(1, n) * 1.05))
        looks = [("ink", "paper"), ("main", "text"), ("accent", "ink"), ("paper", "ink"), ("text", "main")]
        at = W / 2 - (n - 1) * size * 0.98 / 2 - 20
        y = max(s.top + size * 0.6, min(s.crown - size * 0.75, 420))
        if y + size * 0.7 > s.brow - 0.1 * s.face_h:  # never over the eyes
            y = s.chest(size * 1.4)
        for i, ch in enumerate(text):
            if ch != " ":
                back_, ink = looks[(i * 2 + rnd.randrange(2)) % len(looks)]
                if director_brand._contrast("%02X%02X%02X" % s.c[back_], "%02X%02X%02X" % s.c[ink]) < 3:
                    back_, ink = "ink", "paper"
                tile = panel(size * 0.96, size * rnd.uniform(1.05, 1.3), 3, s.c[back_])
                mark = word(ch, fitted(ch, faces[(i + rnd.randrange(2)) % 5], size * 0.72, size * 0.95), s.c[ink])
                stick(tile, mark, (tile.shape[1] - mark.shape[1]) / 2, (tile.shape[0] - mark.shape[0]) / 2) if mark.shape[0] <= tile.shape[0] and mark.shape[1] <= tile.shape[1] else None
                letters.append((shadowed(tile, 8, 6, 0.4), at + i * size * 0.98, y + rnd.uniform(-14, 14), rnd.uniform(-9, 9), 0.25 + i * 0.07))
        s.zone = (y - size * 0.8, y + size * 0.8)
    held = [None, None]

    def draw(f_, m, t):
        beat = int(t * 12)  # paper moves in steps, like stop motion
        if held[0] != beat:
            held[0], held[1] = beat, (f_, m, grown(m, 20))
        pic, mm, wide = held[1]
        wob = math.sin(beat * 2.4) * 0.5
        p = s.on(t, 0.22, 0.2)
        shade = cv2.GaussianBlur(cv2.resize(wide, (W // 8, H // 8)), (0, 0), 3)
        shade = np.roll(cv2.resize(shade, (W, H)), (16, 10), (0, 1)) * 0.42
        out = mix(np.zeros_like(ground), ground, shade)
        out = mix(np.full_like(ground, 250), out, wide)
        out = mix(dim(pic, 1.04), out, mm)
        for tile, x, y_, turn, at_ in letters:
            q = clamp((t - at_) / 0.16)
            if q > 0:
                lay(out, tile, x, y_, 1.35 - 0.35 * ease(q), turn + wob, q)
        return mix(out, f_, p)
    return draw


def _boil(points, seed, much):
    """The same line drawn again by hand."""
    rnd = np.random.default_rng(seed)
    n = max(4, len(points) // 5)
    off = rnd.normal(0, much, (n, 2)).astype(np.float32)
    off = cv2.resize(np.concatenate([off, off[:1]]), (2, len(points)), interpolation=cv2.INTER_CUBIC)
    return points + off


def _runs(flags):
    """Start and end of every stretch of True."""
    steps = np.flatnonzero(np.diff(np.concatenate([[0], flags.astype(np.int8), [0]])))
    return list(zip(steps[::2], steps[1::2]))


def _star(cx, cy, r, turn):
    return np.float32([[cx + (r if i % 2 == 0 else r * 0.45) * math.sin(math.radians(turn + i * 36)), cy - (r if i % 2 == 0 else r * 0.45) * math.cos(math.radians(turn + i * 36))] for i in range(11)])


def _heart(cx, cy, r):
    a = np.linspace(0, 2 * math.pi, 34)
    return np.stack([cx + r * np.sin(a) ** 3, cy - r / 16 * (13 * np.cos(a) - 5 * np.cos(2 * a) - 2 * np.cos(3 * a) - np.cos(4 * a))], 1).astype(np.float32)


def doodleboil(s):
    side = max(s.place.top + 70, s.crown - 40)
    left, right = max(110, s.cx - s.face_w * 1.25), min(W - 170, s.cx + s.face_w * 1.25)
    marks = [("accent", lambda: _star(right, side, 62, 8), 0.45), ("text", lambda: _heart(left, side + 20, 54), 0.6), ("text", lambda: _star(left + 40, side + 230, 34, -12), 0.75), ("accent", lambda: _heart(right + 20, side + 220, 34), 0.9)]
    held = [None, None]

    def outline(m):
        wide = cv2.resize(grown(m, 26), (W // 2, H // 2))
        found, _ = cv2.findContours((wide > 0.5).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        if not found:
            return []
        line = max(found, key=cv2.contourArea)[:, 0].astype(np.float32) * 2
        # The part along the frame's own edge isn't the person.
        inside = (line[:, 0] > 6) & (line[:, 0] < W - 8) & (line[:, 1] > 6) & (line[:, 1] < H - 8)
        if inside.all():
            return [line[::9]]
        start = int(np.argmin(inside))
        line, inside = np.roll(line, -start, 0), np.roll(inside, -start)
        # One stroke for each stretch between two edges, never a line across the picture.
        return [x[::9] for x in (line[a:b] for a, b in _runs(inside)) if len(x) > 90]

    def draw(f_, m, t):
        beat = int(t * 8)
        if held[0] != beat:
            held[0], held[1] = beat, outline(m)
        out, p = f_.copy(), s.on(t, 0.05, 0.15)
        for line in held[1]:
            shown = _boil(line, beat % 4, 6.5)[: max(3, int(len(line) * ease(t / 0.7)))]
            pts = [np.int32(shown * 8)]
            cv2.polylines(out, pts, False, tuple(int(x * 0.25) for x in s.c["ink"]), 19, cv2.LINE_AA, 3)
            cv2.polylines(out, pts, False, s.c["text"], 11, cv2.LINE_AA, 3)
        for i, (col, make, at_) in enumerate(marks):
            if t >= at_:
                shape = make()
                mid = shape.mean(0)
                shape = _boil((shape - mid) * back((t - at_) / 0.3) + mid, beat % 4 + i * 7, 2.6)
                cv2.polylines(out, [np.int32(shape * 8)], True, tuple(int(x * 0.25) for x in s.c["ink"]), 15, cv2.LINE_AA, 3)
                cv2.polylines(out, [np.int32(shape * 8)], True, s.c[col], 8, cv2.LINE_AA, 3)
        return mix(out, f_, p)
    return draw


def stickerpop(s):
    def draw(f_, m, t):
        p, k = s.on(t, 0.18, 0.18), 0.6 + 0.3 * back(t / 0.36)
        wide = grown(m, 26)
        room = dim(soft(f_, 44), 0.72)
        tilt = -5 + 0.8 * math.sin(t * 2)
        at = dict(cx=s.cx, cy=s.brow + s.face_h, x=W / 2, y=s.brow + s.face_h + 40)
        pic, cut, edge = (moved(x, k, turn=tilt, **at) for x in (f_, m, wide))
        shade = np.roll(cv2.resize(cv2.GaussianBlur(cv2.resize(edge, (W // 8, H // 8)), (0, 0), 3.5), (W, H)), (22, 8), (0, 1)) * 0.5
        out = mix(np.zeros_like(room), room, shade)
        out = mix(np.full_like(room, 252), out, edge)
        return mix(mix(pic, out, cut), f_, p)
    return draw


def _room_only(f_, m):
    """The room with the person painted out by the colors around them."""
    small = cv2.resize(f_, (W // 8, H // 8), interpolation=cv2.INTER_AREA).astype(np.float32)
    keep = 1 - np.clip(cv2.dilate(cv2.resize(m, (W // 8, H // 8), interpolation=cv2.INTER_AREA), np.ones((13, 13), np.uint8)) * 1.3, 0, 1)
    out, left = small * keep[:, :, None], keep.copy()
    fill, weight = np.zeros_like(small), np.zeros_like(keep)
    for r in (3, 7, 16, 36):
        a, b = cv2.GaussianBlur(out, (0, 0), r), cv2.GaussianBlur(left, (0, 0), r)
        more = np.clip(b * 6, 0, 1) * (1 - weight)
        fill += a / np.maximum(b, 1e-4)[:, :, None] * more[:, :, None]
        weight += more
    fill /= np.maximum(weight, 1e-3)[:, :, None]
    fill = cv2.resize(np.clip(fill, 0, 255).astype(np.uint8), (W, H), interpolation=cv2.INTER_LINEAR)
    hole = cv2.resize(1 - keep, (W, H), interpolation=cv2.INTER_LINEAR)
    return mix(fill, f_, np.clip(hole, 0, 1))


def vertigo(s):
    def draw(f_, m, t):
        p = min(smooth(t / (s.d * 0.75)), ease((s.d - t) / 0.25))
        k = 1 + 0.62 * p
        room = _room_only(f_, m)
        far = moved(room, k, s.cx, s.brow + s.face_h * 0.4, s.cx, s.brow + s.face_h * 0.4, fill=cv2.BORDER_REPLICATE)
        more = moved(room, k * 1.05, s.cx, s.brow + s.face_h * 0.4, s.cx, s.brow + s.face_h * 0.4, fill=cv2.BORDER_REPLICATE)
        return mix(f_, mix(more, far, 0.4 * p), m)
    return draw


def spotlight(s):
    y, x = np.mgrid[0:H:8, 0:W:8].astype(np.float32)
    cx, cy = s.cx, s.brow + s.face_h * 0.55
    pool = 1 / (1 + (((x - cx) / (s.face_w * 1.45 + 60)) ** 2 + ((y - cy - 120) / (s.face_h * 1.9 + 90)) ** 2) ** 2.6)
    spread = 70 + (y / max(cy, 1)) * (s.face_w * 1.0 + 40)
    beam = np.exp(-((x - cx) / spread) ** 4) * np.clip(1.15 - y / (cy + s.face_h), 0, 1) * 0.26
    light = cv2.resize(np.clip(0.07 + 0.98 * pool + beam * 0.6, 0, 1.06), (W, H), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    haze = cv2.resize(beam, (W, H), interpolation=cv2.INTER_CUBIC)
    haze = np.uint8(np.clip(haze[:, :, None] * np.float32([255, 238, 205]) * 0.5, 0, 255))

    def draw(f_, m, t):
        lit, p = smooth((t - 0.3) / 0.22), s.on(t, 0.22)
        level = (1 - p) + p * (0.07 + (light - 0.07) * lit)
        lay_ = cv2.merge([level] * 3)
        out = cv2.multiply(f_, lay_, dtype=cv2.CV_8U)
        return cv2.add(out, dim(haze, p * lit))
    return draw


def colorpop(s):
    def draw(f_, m, t):
        p = s.on(t, 0.45)
        room = dim(grey(f_), 0.9)
        her = cv2.addWeighted(f_, 1.12, grey(f_), -0.12, 0)
        return mix(mix(her, room, m), f_, p)
    return draw


def phonemockup(s):
    sw, sh, b = 600, 1066, 18
    body = panel(sw + 2 * b, sh + 2 * b, 84, (18, 18, 20), line=(92, 92, 98), width=3)
    hole = panel(sw, sh, 66, (0, 0, 0))[:, :, 3]
    isle = panel(170, 44, 22, (6, 6, 8))
    top = max(s.top + 20, 250)
    foot = min((s.band[0] if s.band and s.band[0] > 900 else 1560) - 30, top + sh + 2 * b)
    k = min(1.0, (foot - top) / (sh + 2 * b))
    cy = top + (sh + 2 * b) * k / 2

    def draw(f_, m, t):
        p = s.on(t, 0.3)
        up = back(t / 0.55) if t < 0.55 else 1
        out = mix(dim(soft(f_, 40), 0.5), f_, p)
        phone = body.copy()
        phone[b:b + sh, b:b + sw, :3] = mix(cv2.resize(f_, (sw, sh), interpolation=cv2.INTER_AREA), phone[b:b + sh, b:b + sw, :3].copy(), hole.astype(np.float32) / 255)
        stick(phone, isle, (sw + 2 * b - 170) / 2, b + 18)
        return lay(out, shadowed(phone, 30, 24, 0.55), W / 2, cy + (1 - up) * 1500 + (1 - ease((s.d - t) / 0.3)) * 1500, k, (1 - ease(t / 0.6)) * 7)
    return draw


def polaroid(s):
    size, side, foot = 640, 34, 150
    k = 0.9
    crop = int(min(W, s.face_h * 2.5 + 200))
    x0 = int(min(max(0, s.cx - crop / 2), W - crop))
    y0 = int(min(max(0, s.brow + s.face_h * 0.5 - crop * 0.45), H - crop))
    still = cv2.resize(s.first[y0:y0 + crop, x0:x0 + crop], (size, size), interpolation=cv2.INTER_AREA)
    card = panel(size + 2 * side, size + side + foot, 6, (250, 247, 240))
    card[side:side + size, side:side + size, :3] = cv2.convertScaleAbs(still, alpha=0.97, beta=8)
    line = dv.short(s.words.title.rstrip(".,;:"), 30) if s.words.title or s.words.items else ""
    if line:
        ink = word(line, fitted(line, "marker", size - 20, 74, 100), s.c["ink"])
        stick(card, ink, (card.shape[1] - ink.shape[1]) / 2, side + size + (foot - ink.shape[0]) / 2)
    card = shadowed(card, 26, 22, 0.5)
    top, low = s.top + 40, (s.band[0] if s.band and s.band[0] > 1000 else 1500) - 30
    cy = (top + low) / 2
    k = min(1.0, (low - top) / (size + side + foot + 60))

    def draw(f_, m, t):
        p = s.on(t, 0.16)
        held = f_ if t > 0.45 else s.first  # the picture stops for a moment, like a shutter
        out = mix(dim(soft(held, 40), 0.55), held, p)
        wink = max(0.0, 1 - t / 0.22) * 0.55
        if wink:
            out = mix(np.full_like(out, 255), out, wink)
        q = ease((t - 0.12) / 0.42)
        if t < 0.12:
            return out
        away = ease((0.3 - (s.d - t)) / 0.3) if s.d - t < 0.3 else 0
        return lay(out, card, W / 2, cy + 1300 * away, k * (1.75 - 0.75 * q), -6 + 16 * (1 - q) + 10 * away, clamp((t - 0.12) / 0.1))
    s.zone = (cy - 420 * k, cy + 420 * k)
    return draw


def highlighter(s):
    lines = s.words.list(3) if s.words.items else []
    if not lines:
        lines = rows_of(dv.short(s.words.title, 48), font("heavy", 92), 780)[:3]
    size = min([104] + [fitted(x, "heavy", 800, 104).size for x in lines])
    f, step_ = font("heavy", size), size * 1.42
    tall = step_ * len(lines)
    x_, y0, k = s.place.put(860, tall + 20, "above")
    rows = []
    for i, x in enumerate(lines):
        ink = word(x, f, s.c["on_accent"])
        w = ink.shape[1] + 56
        rnd = random.Random(i + len(x))
        mark = Image.new("RGBA", (w, int(size * 1.24)), (*s.c["accent"], 0))
        h = mark.size[1]
        edge = [(rnd.uniform(0, 14), 6)] + [(w * j / 8, rnd.uniform(0, 8)) for j in range(1, 8)] + [(w - rnd.uniform(0, 14), 4), (w - rnd.uniform(0, 10), h - 6)] + [(w * j / 8, h - rnd.uniform(0, 8)) for j in range(7, 0, -1)] + [(rnd.uniform(0, 10), h - 3)]
        ImageDraw.Draw(mark).polygon(edge, fill=(*s.c["accent"], 255))
        mark = np.array(mark)
        f0 = f.getbbox(x)
        cap = f.getbbox("H")
        stick(mark, ink, 28, max(0, (h - (cap[3] - cap[1])) / 2 + (f0[1] - cap[1])) if (h - (cap[3] - cap[1])) / 2 + (f0[1] - cap[1]) + ink.shape[0] <= h else max(0, h - ink.shape[0]))
        rows.append((mark, y0 + 10 + (i + 0.5) * step_ * k))
    gap = min(0.55, max(0.2, (s.d - 1.0) / max(1, len(rows))))

    def draw(f_, m, t):
        out, p = f_.copy(), clamp((s.d - t) / 0.2)
        for i, (mark, y) in enumerate(rows):
            q = ease((t - 0.05 - i * gap) / 0.32)
            shown = int(mark.shape[1] * q)
            if shown > 4:
                part = mark.copy()
                part[:, shown:, 3] = 0
                lay(out, part, W / 2, y, k, -1.2 + (i % 2) * 2.0, p)
        return out
    s.zone = (y0, y0 + (tall + 20) * k)
    return draw


def glasstype(s):
    f = fitted(s.big, "heavy", 780, 210, 190)
    ink = word(s.big, f, (255, 255, 255))
    w, h = ink.shape[1] + 110, ink.shape[0] + 92
    x_, y0, k = s.place.put(w, h, "above")
    behind = s.mask is not None and s.place.above and y0 < s.crown  # with no room over the head it sits on the chest, in front: behind him it couldn't be seen
    if behind:  # low enough for the hair to pass in front of it
        y0 = max(y0, min(s.crown - h * 0.62, s.brow - h * 1.05))
    k, x0, y0 = 1.0, int(W / 2 - w / 2), int(max(s.top - 10, y0))
    shape = panel(w, h, 44, (255, 255, 255))[:, :, 3].astype(np.float32) / 255
    rim = panel(w, h, 44, (255, 255, 255), 0, (255, 255, 255), 3)
    rim[:, :, 3] = (rim[:, :, 3] * np.linspace(0.95, 0.35, h)[:, None]).astype(np.uint8)
    gloss = np.linspace(0.26, 0.10, h, dtype=np.float32)[:, None] * np.ones((1, w), np.float32)

    def draw(f_, m, t):
        p, dy = s.on(t, 0.3), int((1 - ease(t / 0.4)) * 50)
        y = y0 + dy
        spot = f_[y:y + h, x0:x0 + w]
        blur = cv2.resize(cv2.GaussianBlur(cv2.resize(spot, (w // 6, h // 6), interpolation=cv2.INTER_AREA), (0, 0), 4), (w, h))
        glass = mix(np.full_like(blur, 255), dim(blur, 0.92), gloss)
        out = f_.copy()
        out[y:y + h, x0:x0 + w] = mix(glass, spot.copy(), shape * p)
        lay(out, rim, x0 + w / 2, y + h / 2, 1, 0, p)
        shade = framed(ink, 20)
        shade[:, :, :3], shade[:, :, 3] = 0, cv2.GaussianBlur(shade[:, :, 3], (0, 0), 7) // 3
        lay(out, shade, x0 + w / 2, y + h / 2 + 5, 1, 0, p)
        lay(out, ink, x0 + w / 2, y + h / 2, 1, 0, p * clamp((t - 0.15) / 0.2))
        return mix(f_, out, m) if behind else out
    s.zone = (y0, y0 + h)
    return draw


def glitchcut(s):
    rnd = random.Random(11)
    steps = [[(rnd.randrange(0, H - 200), rnd.randrange(30, 190), rnd.choice((-1, 1)) * rnd.randrange(40, 210)) for _ in range(9)] for _ in range(24)]

    def draw(f_, m, t):
        much = math.sin(math.pi * clamp(t / s.d)) ** 0.6
        beat = int(t * 14)
        if much < 0.05:
            return f_
        gap = int(26 * much * (0.6 + 0.4 * math.sin(beat * 2.1)))
        out = f_.copy()
        out[:, :, 0], out[:, :, 2] = np.roll(f_[:, :, 0], gap, 1), np.roll(f_[:, :, 2], -gap, 1)
        for y, h, dx in steps[beat % 24][: int(2 + 7 * much)]:
            out[y:y + h] = np.roll(out[y:y + h], int(dx * much), 1)
        return out
    return draw


def vhsrewind(s):
    label = Image.new("RGBA", (420, 110), (255, 255, 255, 0))
    d = ImageDraw.Draw(label)
    for x in (4, 58):
        d.polygon([(x + 50, 14), (x + 50, 86), (x, 50)], fill=(255, 255, 255, 235))
    d.text((132, 50), "REW", font=font("mono", 78), fill=(255, 255, 255, 235), anchor="lm")
    label = shadowed(np.array(label), 5, 3, 0.7)
    lines = np.ones((H, 1), np.float32)
    lines[::4], lines[1::4] = 0.80, 0.86
    lines = np.repeat(lines, W, 1)
    lines = cv2.merge([lines] * 3)
    back_ = s.behind_us

    def draw(f_, m, t):
        p = s.on(t, 0.06, 0.12)
        i = int(t / s.d * len(back_)) if back_ else 0
        pic = cv2.resize(back_[-1 - min(i, len(back_) - 1)], (W, H), interpolation=cv2.INTER_LINEAR) if back_ else f_
        beat = int(t * 24)
        rnd = np.random.default_rng(beat)
        y = cv2.cvtColor(pic, cv2.COLOR_RGB2YCrCb)
        bleed = cv2.blur(cv2.resize(y[:, :, 1:], (W // 4, H // 4), interpolation=cv2.INTER_AREA), (15, 1))
        y[:, :, 1:] = np.roll(cv2.resize(bleed, (W, H)), 14, 1)
        y[:, :, 0] = cv2.blur(y[:, :, 0], (5, 1))
        out = cv2.multiply(cv2.cvtColor(y, cv2.COLOR_YCrCb2RGB), lines, dtype=cv2.CV_8U)
        for band, tall in ((int(H * (1.15 - (t * 0.9) % 1.3)), 120), (int(H * (1.2 - (t * 0.9 + 0.55) % 1.3)), 64)):  # the tape's own tears roll upward
            a, b = max(0, band), min(H, band + tall)
            if b > a:
                out[a:b] = np.roll(out[a:b], int(rnd.integers(30, 90)), 1)
                snow = cv2.resize((rnd.random((max(1, (b - a) // 4), W // 18)) > 0.72).astype(np.uint8) * 190, (W, b - a), interpolation=cv2.INTER_NEAREST)
                out[a:b] = cv2.add(out[a:b], cv2.merge([snow] * 3))
        lay(out, label, 330, s.top + 80, 1, 0, 1.0)
        return mix(out, f_, p)
    s.zone = (s.top, s.top + 160)
    return draw


def storydeck(s):
    ground, cards = paper(s.c["paper"], 8, 5), []
    pics = s.stills or [(s.first, "")]
    for i, (pic, note) in enumerate(pics[:3]):
        w, h, foot = 440, 560, 150
        card = panel(w + 40, h + 20 + foot, 14, (255, 255, 255), line=tuple(int(x * 0.86) for x in s.c["paper"]), width=2)
        card[20:20 + h, 20:20 + w, :3] = cv2.resize(_portrait(pic, s, w / h), (w, h), interpolation=cv2.INTER_AREA)
        pin = panel(76, 76, 38, s.c["strong"])
        n = word(str(i + 1), font("heavy", 44), (255, 255, 255))
        stick(pin, n, (76 - n.shape[1]) / 2, (76 - n.shape[0]) / 2)
        stick(card, pin, 34, 34)
        if note:
            f = font("marker", 40)
            rows = rows_of(dv.short(note, 44), f, w - 10)[:2]
            if any(f.getlength(r) > w for r in rows):
                f = fitted(max(rows, key=len), "marker", w - 10, 40)
            for j, r in enumerate(rows):
                ink = word(r, f, s.c["ink"])
                stick(card, ink, 20 + (w - ink.shape[1]) / 2, 20 + h + foot / 2 - (len(rows) - 1) * 25 + j * 50 - ink.shape[0] / 2)
        cards.append(shadowed(card, 22, 16, 0.35))
    n = len(cards)
    low = s.band[0] - 40 if s.band and s.band[0] > 1100 else 1560
    cy = (s.top + low) / 2

    def draw(f_, m, t):
        out, p = ground.copy(), min(ease(t / 0.3), ease((s.d - t) / 0.25))
        for i in ([0, 2, 1] if n == 3 else range(n)):  # the middle card lies on top
            q = ease((t - 0.12 - i * 0.16) / 0.5)
            side = i - (n - 1) / 2
            lay(out, cards[i], W / 2 + side * 250 * q, cy + abs(side) * 70 * q + (1 - q) * 1300, 1.0 if side == 0 else 0.92, side * 11 * q)
        return mix(out, f_, p)
    s.zone = (0, H)
    return draw


def _portrait(pic, s, shape):
    """The part of a picture around the head, in this width-to-height shape."""
    h = int(min(H, max(s.face_h * 2.6, 760)))
    w = int(min(W, h * shape))
    h = int(w / shape)
    x = int(min(max(0, s.cx - w / 2), W - w))
    y = int(min(max(0, s.brow + s.face_h * 0.5 - h * 0.42), H - h))
    return pic[y:y + h, x:x + w]


def clonesplit(s):
    third, gap = W // 3, 6
    x = int(min(max(0, s.cx - third / 2), W - third))

    def draw(f_, m, t, sides=(None, None)):
        out, q = np.full_like(f_, 0), [ease((t - d) / 0.4) for d in (0.0, 0.12, 0.24)]
        away = ease((s.d - t) / 0.25)
        out[:] = s.c["ink"]
        for i, pic in enumerate((sides[0], f_, sides[1])):
            pic = f_ if pic is None else pic
            part = pic[:, x:x + third] if pic.shape[1] == W else pic
            dy = int((1 - q[i]) * H) * (1 if i % 2 else -1)
            y0, y1 = max(0, dy), min(H, H + dy)
            if y1 > y0:
                out[y0:y1, i * third:(i + 1) * third] = part[y0 - dy:y1 - dy]
        for i in (1, 2):
            out[:, i * third - gap // 2:i * third + gap // 2] = s.c["text"]
        return mix(out, f_, min(clamp(t / 0.08), away))
    draw.sides = x, third
    return draw


def slider(s):
    tag = lambda text, back_, ink: _pill(text, s.c[back_], s.c[ink])
    one, two = tag("BEFORE", "ink", "text"), tag("AFTER", "accent", "on_accent")
    knob = panel(92, 92, 46, s.c["text"])
    d = Image.fromarray(knob)
    p_ = ImageDraw.Draw(d)
    p_.polygon([(36, 28), (36, 64), (17, 46)], fill=(*s.c["ink"], 255))
    p_.polygon([(56, 28), (56, 64), (75, 46)], fill=(*s.c["ink"], 255))
    knob = shadowed(np.array(d), 10, 5, 0.5)
    y = s.top + 60
    low = min(1400, s.brow + s.face_h * 1.9)

    def draw(f_, m, t):
        flat = cv2.convertScaleAbs(grey(f_, 0.72), alpha=0.72, beta=34)  # as if nothing had been done to it
        go = t / s.d
        x = W * (1.0 - 0.5 * smooth(go / 0.28)) if go < 0.28 else W * (0.5 + 0.20 * math.sin((go - 0.28) / 0.44 * 2 * math.pi)) if go < 0.72 else W * 0.5 * (1 - smooth((go - 0.72) / 0.25))
        x = int(clamp(x / W) * W)
        # Left of the line is the picture before, right of it after. It starts dull and the line leaves it finished.
        q = clamp(t / 0.15)
        out = f_.copy()
        out[:, :x] = mix(flat[:, :x], f_[:, :x], q) if x > 0 else out[:, :x]
        if 4 < x < W - 4:
            out[:, max(0, x - 4):x + 4] = s.c["text"]
            lay(out, knob, x, low)
        lay(out, one, 80 + one.shape[1] / 2 - 40, y, 1, 0, clamp((x - 330) / 80) * q)
        lay(out, two, 920 - two.shape[1] / 2 + 40, y, 1, 0, clamp((W - 330 - x) / 80))
        return out
    s.zone = (y - 50, y + 50)
    return draw


def _pill(text, back_, ink):
    mark = word(text, font("bold", 40), ink)
    out = panel(mark.shape[1] + 60, 78, 39, back_)
    stick(out, mark, 30, (78 - mark.shape[0]) / 2)
    return shadowed(out, 8, 4, 0.4)


def alerts(s):
    lines, w, h = s.words.list(3), 850, 138
    x_, y0, k = s.place.put(w, (h + 18) * len(lines), "above")
    cards = []
    for x in lines:
        card = panel(w, h, 36, (246, 246, 248), 232)
        icon = panel(86, 86, 22, s.c["strong"])
        d = Image.fromarray(icon)
        p_ = ImageDraw.Draw(d)
        p_.pieslice((25, 18, 61, 62), 180, 360, fill=(255, 255, 255, 255))  # a bell
        p_.rectangle((25, 39, 61, 56), fill=(255, 255, 255, 255))
        p_.rounded_rectangle((19, 54, 67, 61), 3, fill=(255, 255, 255, 255))
        p_.ellipse((37, 60, 49, 71), fill=(255, 255, 255, 255))
        stick(card, np.array(d), 26, 26)
        f = fitted(x, "bold", w - 180, 50)
        ink = word(x, f, (25, 25, 28))
        stick(card, ink, 138, (h - ink.shape[0]) / 2)
        cards.append(shadowed(card, 16, 10, 0.35))
    gap = min(0.7, max(0.25, (s.d - 1.2) / max(1, len(cards))))

    def draw(f_, m, t):
        out, away = f_.copy(), clamp((s.d - t) / 0.2)
        for i, card in enumerate(cards):  # the newest lands on top and pushes the others down
            q = back((t - 0.08 - i * gap) / 0.38)
            if t < 0.08 + i * gap:
                continue
            under = sum(ease((t - 0.08 - j * gap) / 0.3) for j in range(i + 1, len(cards)))
            y = y0 + (h / 2 + under * (h + 18)) * k - (1 - q) * 150
            lay(out, card, W / 2, y, k * (0.94 + 0.06 * q), 0, away * clamp((t - 0.08 - i * gap) / 0.12))
        return out
    s.zone = (y0, y0 + (h + 18) * len(lines) * k)
    return draw


#: id -> (draw, needs the person cut out). Whether it needs words and how long it may stay are in director_visuals.REEL.
EFFECTS = {"neonsign": (neonsign, True), "wordbehind": (wordbehind, True), "orbit": (orbit, True), "framebreak": (framebreak, True), "papercutout": (papercutout, True),
           "doodleboil": (doodleboil, True), "stickerpop": (stickerpop, True), "vertigo": (vertigo, True), "spotlight": (spotlight, False), "colorpop": (colorpop, True),
           "phonemockup": (phonemockup, False), "polaroid": (polaroid, False), "highlighter": (highlighter, False), "glasstype": (glasstype, False), "glitchcut": (glitchcut, False),
           "vhsrewind": (vhsrewind, False), "storydeck": (storydeck, False), "clonesplit": (clonesplit, False), "slider": (slider, False), "alerts": (alerts, False)}
#: They are built around one face filling the frame, so a wide clip shown whole doesn't get them.
ONE_FACE = {k for k, v in EFFECTS.items() if v[1]} | {"spotlight", "clonesplit"}
SOFT_CUT = {"glasstype"}  # nicer with the person in front, fine without


# ---- The person ----
class Cutout:
    """The person in each picture, 0 to 1, from MediaPipe's small model, with the edge pulled onto the real one."""

    def __init__(self):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision as mpv
        model = os.path.join(os.path.dirname(HERE), "worker", "models", "selfie_segmenter.tflite")
        self.mp, self.t, self.last = mp, 0, None
        self.seg = mpv.ImageSegmenter.create_from_options(mpv.ImageSegmenterOptions(
            base_options=BaseOptions(model_asset_path=model), running_mode=mpv.RunningMode.VIDEO, output_confidence_masks=True))

    def __call__(self, frame):
        small = cv2.resize(frame, (W // 4, H // 4), interpolation=cv2.INTER_AREA)
        got = self.seg.segment_for_video(self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=small.copy()), self.t).confidence_masks[-1].numpy_view()
        self.t += 33
        half = (W // 2, H // 2)
        p = cv2.resize(np.squeeze(got).astype(np.float32), half, interpolation=cv2.INTER_LINEAR)
        guide = cv2.cvtColor(cv2.resize(frame, half, interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
        r, eps = (17, 17), 2e-4  # a guided filter: hair and shoulders follow the picture instead of the model's blocks
        a_, b_ = cv2.blur(guide, r), cv2.blur(p, r)
        slope = (cv2.blur(guide * p, r) - a_ * b_) / (cv2.blur(guide * guide, r) - a_ * a_ + eps)
        fine = cv2.blur(slope, r) * guide + cv2.blur(b_ - slope * a_, r)
        fine = np.clip((fine - 0.5) * 1.9 + 0.5, 0, 1)
        if self.last is not None:  # less flicker at the edge
            fine = 0.72 * fine + 0.28 * self.last
        self.last = fine
        return np.clip(cv2.resize(fine, (W, H), interpolation=cv2.INTER_LINEAR), 0, 1).astype(np.float32)

    def close(self):
        self.seg.close()


def cutter():
    return Cutout()


# ---- Reading and writing pictures ----
QUIET = ["ffmpeg", "-y", "-nostdin", "-v", "error"]
FEW = ["-threads", "2"]


def _look(vf, seek):
    """The video's own filters, with the clock they expect."""
    return ",".join([f"setpts=PTS+{seek:.3f}/TB", *vf])


class Reader:
    """Pictures of the finished framing between two times, one after another."""

    def __init__(self, source, vf, a, b, fps, crop=None, size=(W, H)):
        seek = max(0.0, a - 0.25)
        tail = [f"fps={fps:g}:start_time={a:.4f}", f"trim=start={a - 0.001:.4f}:end={b + 0.5:.4f}"] + ([crop] if crop else []) + [
            f"scale={size[0]}:{size[1]}:in_color_matrix=bt709:in_range=tv:out_range=pc:flags=bicubic+accurate_rnd+full_chroma_int", "format=rgb24"]
        self.size, self.last = size, None
        self.p = subprocess.Popen([*QUIET, "-filter_threads", "2", "-filter_complex_threads", "2", *FEW, "-ss", f"{seek:.3f}", "-t", f"{b - seek + 0.6:.3f}", "-i", source, "-an", "-vf", ",".join([_look(vf, seek), *tail]),
                                   "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)

    def next(self):
        w, h = self.size
        raw = self.p.stdout.read(w * h * 3)
        if len(raw) == w * h * 3:
            self.last = np.frombuffer(raw, np.uint8).reshape(h, w, 3)
        return self.last  # past the end the last picture stays

    def close(self):
        self.p.stdout.close()
        self.p.kill()
        self.p.wait()


def one(source, vf, at, size=(W, H)):
    r = Reader(source, vf, max(0.0, at), at + 0.2, 10, size=size)
    try:
        return r.next()
    finally:
        r.close()


def _rate(source, fallback=30.0):
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "csv=p=0", source], capture_output=True, text=True, check=True, timeout=30).stdout
        n, d = (out.strip().strip(",").split("/") + ["1"])[:2]
        rate = float(n) / float(d)
        return rate if 15 <= rate <= 31 else 30.0
    except (ValueError, ZeroDivisionError, subprocess.SubprocessError, OSError):
        return fallback


def _tags(source):
    """What the source says about its color, so the effect's clip says the same and FFmpeg converts nothing."""
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_range,color_space", "-of", "default=nw=1", source], capture_output=True, text=True, check=True, timeout=30).stdout
        got = dict(x.split("=", 1) for x in out.split() if "=" in x)
    except (subprocess.SubprocessError, OSError):
        got = {}
    known = lambda v: v if v and re.fullmatch(r"[a-z0-9-]+", v) and v not in ("unknown", "gbr") else "unknown"
    return f"setparams=range={known(got.get('color_range'))}:colorspace={known(got.get('color_space'))}"


def draw_clip(source, vf, row, path, *, colors, head, band, top, plan, duration, cut=None):
    """One effect's seconds as a clip of their own. Returns (clip start, clip end, zone) or raises."""
    name, a, b, words = row
    make, person = EFFECTS[name]
    fps = _rate(source)
    a = round(a * fps) / fps
    n = max(4, int(round((b - a) * fps)))
    b = a + n / fps
    s = Shot(n / fps, fps, words, colors, head, band, top)
    s.zone = (0, 0)
    live = sides = out = None
    try:
        live = Reader(source, vf, a, b, fps)
        s.first = live.next()
        if s.first is None:
            raise RuntimeError("no picture at that time")
        if person or name in SOFT_CUT:
            try:
                cut = cut or cutter()
                s.mask = cut(s.first)
                if not 0.04 < float(s.mask.mean()) < 0.92:
                    raise RuntimeError("nobody was found in the picture")
            except Exception:
                if person:
                    raise
                s.mask = None
        s.measure()
        if name == "storydeck":
            for t in (duration * 0.12, duration * 0.45, duration * 0.8):
                line = dv.said(plan, t - 0.6, t + 1.6)
                s.stills.append((one(source, vf, t), line[0].rstrip(".,;:") if line else ""))
            s.stills = [x for x in s.stills if x[0] is not None]
        if name == "vhsrewind" and a > 0.8:
            r = Reader(source, vf, max(0.0, a - min(a, 3.2 * s.d)), a, 10, size=(W // 2, H // 2))
            for _ in range(int(min(a, 3.2 * s.d) * 10)):
                s.behind_us.append(r.next())
            r.close()
            s.behind_us = [x for x in s.behind_us if x is not None]
        draw = make(s)
        if name == "clonesplit":
            x, w = draw.sides
            spots = [t for t in (duration * 0.15, duration * 0.35, duration * 0.6, duration * 0.8) if abs(t - a) > s.d and t + s.d < duration]
            spots = (spots[:1] + spots[-1:]) if len(spots) > 1 else [max(0.0, a - 1.2), min(max(0.0, duration - s.d), a + 1.2)]
            sides = [Reader(source, vf, t, t + s.d, fps, f"crop={w}:{H}:{x}:0", (w, H)) for t in spots]
        out = subprocess.Popen([*QUIET, "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", f"{fps:g}", "-i", "-", "-vf", "scale=in_range=pc:out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p",
                                "-c:v", "libx264", *FEW, "-preset", "veryfast", "-crf", "12", path], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        frame = s.first
        mask = s.mask
        for i in range(n):
            if i:
                frame = live.next()
                mask = cut(frame) if s.mask is not None else None
            t = i / fps
            pic = draw(frame, mask, t, [x.next() for x in sides]) if sides else draw(frame, mask, t)
            out.stdin.write(np.ascontiguousarray(pic).data)
        out.stdin.close()
        if out.wait(timeout=120):
            raise RuntimeError("the clip could not be written")
        return a, b, s.zone
    finally:
        for r in [live, *(sides or [])]:
            if r:
                r.close()
        if out and out.poll() is None:
            out.kill()
            out.wait()
        if cut and hasattr(cut, "close"):
            cut.close()


def overlay(path, a, b, index, tags):
    """The clip laid over its own seconds: one element of the video's filter chain."""
    return (f"null[rfa{index}];movie='{path}',setpts=PTS-STARTPTS+{a:.4f}/TB,{tags}[rfb{index}];"
            f"[rfa{index}][rfb{index}]overlay=0:0:eof_action=pass:enable='between(t,{a - 0.004:.4f},{b - 0.004:.4f})'")


def effects(rows, tempdir, vf, *, source, duration, plan, colors=None, head=None, top=dv.TOP, whole=False):
    """Draw every planned effect: rows of (name, start, end, words, caption band). `whole`: a wide clip is shown whole. Returns (filters, [(name, a, b, zone)]) for the ones that worked. Never raises."""
    filters, shown, used = [], [], 0.0
    if rows and cv2 is None:
        print("Reel effects unavailable: the worker has no picture tools. Rendering without them.")
        return filters, shown
    for i, row in enumerate(rows):
        name, a, b, words, band = row
        if whole and name in ONE_FACE:
            print(f"Reel effect skipped ({name} at {a:.1f}s): it needs one face filling the frame, and this clip is shown whole.")
            continue
        if used + (b - a) > MOST:
            print(f"Reel effect skipped ({name} at {a:.1f}s): this video already has {used:.0f} seconds of them.")
            continue
        try:
            path = os.path.join(tempdir, f"reelfx-{i}.mp4")
            a, b, zone = draw_clip(source, vf, (name, a, b, words), path, colors=director_brand.palette(colors), head=head, band=band, top=top, plan=plan, duration=duration)
            step = overlay(path, a, b, i, _tags(source))
            dv._works([step])
            filters.append(step)
            shown.append((name, round(a, 2), round(b, 2), zone))
            used += b - a
        except Exception as exc:
            print(f"Reel effect skipped ({name} at {a:.1f}s): {str(exc)[:200]}")
    if shown:
        print("Reel effects: " + ", ".join(f"{n} {a:.1f}-{b:.1f}s" for n, a, b, _ in shown) + ".")
    return filters, shown


def main():
    import argparse
    import tempfile
    ap = argparse.ArgumentParser(description="Put one reel effect on a video.")
    ap.add_argument("source")
    ap.add_argument("out")
    ap.add_argument("--effect", required=True, choices=sorted(EFFECTS))
    ap.add_argument("--at", type=float, required=True)
    ap.add_argument("--until", type=float, required=True)
    ap.add_argument("--text", default="")
    ap.add_argument("--item", action="append", default=[])
    o = ap.parse_args()
    if cv2 is None:
        sys.exit("Install the picture tools first: pip install opencv-python-headless mediapipe pillow, then sh worker/fetch_models.sh")
    seconds = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", o.source], capture_output=True, text=True, check=True).stdout)
    until = min(o.until, o.at + dv.REEL[o.effect][1], seconds)
    if until - o.at < 0.7:
        sys.exit("The effect needs at least 0.7 seconds inside the video.")
    words = dv.Words({"text": o.text, "items": o.item}, {}, o.at, until)
    if dv.REEL[o.effect][0] and not words.own:
        sys.exit("This effect needs words: add --text or --item with something said in the video.")
    analysis = None
    try:
        sys.path.insert(0, os.path.join(os.path.dirname(HERE), "worker"))
        from aob_worker import vision
        analysis = {"face": vision.face_track(o.source, 0.5)}
    except Exception as exc:
        print(f"No face search: {str(exc)[:120]}")
    vf = [f"scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos", f"crop={W}:{H}"]
    with tempfile.TemporaryDirectory() as td:
        got, shown = effects([(o.effect, o.at, until, words)], td, vf, source=o.source, duration=seconds, plan={}, head=dv.face_box(analysis, o.source))
        if not shown:
            sys.exit("The effect could not be made, so nothing was saved.")
        subprocess.run([*QUIET, "-i", o.source, "-vf", ",".join([*vf, *got, "setsar=1"]), "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "copy", o.out], check=True)
    print(f"Saved {o.out}")


if __name__ == "__main__":
    main()
