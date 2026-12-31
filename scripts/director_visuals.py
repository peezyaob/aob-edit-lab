"""The Director's graphics, drawn and animated (2026-12-24).

Every visual in app/src/lib/catalog.ts has its own graphic here. They are written to one ASS file (vector shapes and
text, burned by libass like the captions). chatframe, board and pullback also move the picture itself, with FFmpeg.

Rules: the words are the plan's own (moment text and items, else the captions said at that time, else the hook word).
Nothing is ever made up: with no words, a graphic that needs them is skipped. One graphic at a time, off the face, off
the captions and inside the part of the frame the app's buttons leave free. Colors come from director_brand.
"""
import functools
import glob
import math
import os
import random
import re
import struct
import subprocess

import director_brand

W, H = 1080, 1920
LEFT, RIGHT, TOP, BOTTOM = 60, 960, 220, 1570  # 220 px at the top, 350 at the bottom and 120 on the right belong to the app
DEJAVU = "/usr/share/fonts/truetype/dejavu"
NOTHING = {"filters": [], "windows": [], "first": None}


# ---- Fonts: Inter when the worker has it, else DejaVu. Sizes are measured from the font file, so words always fit. ----
FACES = {"bold": ("Inter-Bold", "DejaVuSans-Bold", "DejaVu Sans", 700), "heavy": ("Inter-Black", "DejaVuSans-Bold", "DejaVu Sans", 900),
         "plain": ("Inter-Medium", "DejaVuSans", "DejaVu Sans", 500), "serif": (None, "DejaVuSerif-Bold", "DejaVu Serif", 700),
         "mono": (None, "DejaVuSansMono-Bold", "DejaVu Sans Mono", 700), "slant": ("Inter-BlackItalic", "DejaVuSans-Bold", "DejaVu Sans", 900)}


class Face:
    def __init__(self, path, family, weight, slant=0):
        self.family, self.weight, self.slant = family, weight, slant
        data = open(path, "rb").read()
        tables = {data[12 + i * 16:16 + i * 16]: struct.unpack(">II", data[20 + i * 16:28 + i * 16]) for i in range(struct.unpack(">H", data[4:6])[0])}
        at = lambda tag: tables[tag][0]
        self.upem = struct.unpack(">H", data[at(b"head") + 18:at(b"head") + 20])[0]
        os2 = at(b"OS/2")
        self.asc, self.desc = struct.unpack(">HH", data[os2 + 74:os2 + 78])  # libass sizes a font by these two
        self.cap = struct.unpack(">h", data[os2 + 88:os2 + 90])[0] if struct.unpack(">H", data[os2:os2 + 2])[0] >= 2 else int(0.72 * self.upem)
        count, hmtx = struct.unpack(">H", data[at(b"hhea") + 34:at(b"hhea") + 36])[0], at(b"hmtx")
        self.widths = [struct.unpack(">H", data[hmtx + i * 4:hmtx + i * 4 + 2])[0] for i in range(count)]
        self.glyphs, cmap = {}, at(b"cmap")
        for i in range(struct.unpack(">H", data[cmap + 2:cmap + 4])[0]):
            sub = cmap + struct.unpack(">I", data[cmap + 8 + i * 8:cmap + 12 + i * 8])[0]
            if struct.unpack(">H", data[sub:sub + 2])[0] != 4:
                continue
            n = struct.unpack(">H", data[sub + 6:sub + 8])[0] // 2
            row = lambda k: struct.unpack(f">{n}H", data[sub + 14 + k * n * 2 + (2 if k else 0):sub + 14 + (k + 1) * n * 2 + (2 if k else 0)])
            ends, starts, deltas, offsets = row(0), row(1), row(2), row(3)
            for s, (end, start, delta, off) in enumerate(zip(ends, starts, deltas, offsets)):
                for c in range(start, min(end, 0x2fff) + 1):
                    g = c
                    if off:
                        p = sub + 16 + 6 * n + s * 2 + off + (c - start) * 2
                        g = struct.unpack(">H", data[p:p + 2])[0]
                        if not g:
                            continue
                    self.glyphs[c] = (g + delta) & 0xffff
            break

    def width(self, text, em):
        last = len(self.widths) - 1
        return sum(self.widths[min(self.glyphs[ord(c)], last)] if ord(c) in self.glyphs else self.upem for c in text) * em / self.upem


@functools.lru_cache(maxsize=None)
def face(name):
    inter, plain, family, weight = FACES[name]
    slant = int(name == "slant")  # without Inter the text engine leans the plain font
    found = glob.glob(f"/usr/share/fonts/*/inter/{inter}.[ot]tf") if inter and os.getenv("DIRECTOR_PLAIN_FONT") != "1" else []
    if found:
        try:
            return Face(found[0], "Inter", weight, slant)
        except Exception as exc:
            print(f"Graphics use the plain font: {str(exc)[:120]}")
    return Face(f"{DEJAVU}/{plain}.ttf", family, 700 if "Bold" in plain else 400, slant)


def wrap(text, name, em, width):
    lines, f = [], face(name)
    for word in text.split():
        if lines and f.width(f"{lines[-1]} {word}", em) <= width:
            lines[-1] += " " + word
        else:
            lines.append(word)
    return lines


def fit(text, name, em, width, rows=1, low=26):
    """(lines, size): the biggest size up to `em` at which the words fit `width` on at most `rows` lines."""
    while True:
        lines = wrap(text, name, em, width)
        if em <= low or (len(lines) <= rows and all(face(name).width(x, em) <= width for x in lines)):
            break
        em -= 2
    while len(lines) > rows or any(face(name).width(x, em) > width for x in lines):  # still too long at the smallest size
        em *= 0.95
        lines = wrap(text, name, em, width)
    return lines, em


# ---- Words ----
WEAK = {"a", "an", "the", "to", "of", "and", "or", "but", "in", "on", "at", "for", "with", "is", "are", "was", "your", "my", "that", "this", "if", "so", "because",
        "from", "as", "by", "not", "it's", "you", "i", "we", "they", "before", "after", "when", "than", "then", "don't", "never", "no", "can", "will", "just"}


def clean(value, limit):
    text = "".join(c for c in str(value or "") if (c.isprintable() or c.isspace()) and ord(c) < 0x2600)
    return short(re.sub(r"\s+", " ", text).strip(), limit)


def short(text, limit):
    """Shortened at a word, never ending on a word that leaves the thought hanging."""
    if len(text) <= limit:
        return text
    words = text[:limit + 1].rsplit(" ", 1)[0].split() if " " in text[:limit + 1] else [text[:limit]]
    while len(words) > 1 and words[-1].lower().strip(".,!?") in WEAK:
        words.pop()
    return " ".join(words).rstrip(" ,;:-")


def said(plan, a, b):
    """The caption phrases said mostly inside this time, in order."""
    out = []
    for c in plan.get("captionCues") or []:
        try:
            s, e = float(c["start"]), float(c["end"])
        except (KeyError, TypeError, ValueError):
            continue
        if e > s and min(e, b) - max(s, a) >= min(0.4, (e - s) * 0.5):
            out.append(clean(c.get("text"), 180))
    return [x for x in out if x]


class Words:
    """What one graphic may say. `own`: the Director sent it for this moment; otherwise it's from the captions."""

    def __init__(self, moment, plan, a, b):
        self.hook = clean(plan.get("hookWord"), 24)
        self.text = clean(moment.get("text"), 60)
        raw = moment.get("items")
        self.items = [x for x in (clean(i, 28) for i in (raw if isinstance(raw, list) else [])[:3]) if x]
        cues = said(plan, a, b)
        self.said = " ".join(cues)
        self.line = whole = cues[0] if cues else ""
        for before, cue in zip(cues, cues[1:]):  # whole caption lines while they fit and read as one, so no thought is cut or run together
            whole = f"{whole} {cue}"
            if len(whole) > 60 or (before[-1] not in ".,!?;:" and cue[:1].isupper() and not cue.startswith(("I ", "I'"))):
                break
            self.line = whole
        parts = [p.strip(" ,;:-") for c in cues for p in re.split(r"(?<=[a-z0-9])[.!?;:,]+(?:\s|$)", c, flags=re.I)]
        self.phrases = [short(p, 40) for p in parts if len(p) > 1]
        self.own = bool(self.text or self.items)

    @property
    def title(self):
        text = self.text or ("" if self.items else short(self.line, 60).rstrip(".,;:") or self.hook)
        return text[:1].upper() + text[1:]

    @property
    def any(self):
        return self.title or self.items[0]

    def list(self, n=3):
        found = self.items or ([] if self.text else self.phrases[:n])
        return [x[:1].upper() + x[1:] for x in (found or [self.title])[:n] if x]

    @property
    def keyword(self):
        """The word viewers are told to comment: the plan's, else the one after "comment", else the hook word."""
        if self.text and len(self.text) <= 28:
            return self.text
        if self.items:
            return self.items[0]
        m = re.search(r"\b(?:comment|type|dm me|send me)\s+(?:the\s+)?(?:word\s+)?[\"'“‘]?([\w$%&-]{2,24})", self.text or self.said, re.I)
        if m and m.group(1).lower() not in WEAK | {"below", "me", "down", "here", "word"}:
            return m.group(1).upper()
        return self.hook or short(self.title, 24)


# ---- When ----
def schedule(plan, duration, hook_end=3.2):
    """[(id, start, end, moment)] in time order, never two at once. A timed graphic keeps its time; an untimed one shows
    once for about 3.5 seconds, spread through the video and starting with a line."""
    ids = []
    for v in plan.get("visuals") or []:
        v = str(v).lower()
        if (v in SCENES or v in REEL) and v not in ids:
            ids.append(v)
    timed, end = [], duration - 0.05
    for m in plan.get("moments") or []:
        if not isinstance(m, dict):
            continue
        v = str(m.get("visual") or "").lower()
        try:
            a, b = float(m.get("at")), float(m.get("until"))
        except (TypeError, ValueError):
            continue
        if v in ids and 0 <= a < b and b - a <= 12:
            a, b = max(a, 1.2), min(b, end)
            if v in COVERS:
                b = min(b, a + 4)  # these hide the picture, so never for long
            elif v in REEL:
                b = min(b, a + REEL[v][1])
            timed.append([v, a, b, m])
    ids = [v for v in ids if not any(t[0] == v for t in timed)]
    out = []
    for row in sorted(timed, key=lambda t: t[1])[:12]:
        if out and row[1] < out[-1][2]:
            if row[1] - out[-1][1] >= 1.2:
                out[-1][2] = row[1]
            else:
                row[1] = out[-1][2]
        if row[2] - row[1] >= 0.7:
            out.append(row)
        else:
            print(f"Graphic skipped ({row[0]} at {row[1]:.1f}s): no room for it beside the one before.")
    first = hook_end + 0.1 if duration >= 8 else 1.5
    starts = []
    for c in plan.get("captionCues") or []:
        try:
            starts.append(float(c["start"]))
        except (KeyError, TypeError, ValueError):
            pass
    room = max(1.8, min(3.5, (end - first) / max(1, len(ids[:8])) - 0.3)) if not out else 3.5  # a short video shares its time evenly
    for i, v in enumerate(ids[:8]):
        gaps, t = [], first
        for _v, a, b, _m in out + [["", end, end, {}]]:
            if a - t >= 1.2:
                gaps.append((t, a))
            t = max(t, b + 0.3)
        want = first + (end - first) * (i + 0.5) / len(ids[:8]) - room / 2
        long = [g for g in gaps if g[1] - g[0] >= room - 0.1] or gaps
        if not long:
            print(f"Graphic skipped ({v}): no free time for it in this video.")
            continue
        a0, b0 = min(long, key=lambda g: max(g[0] - want, want + room - g[1], 0))
        size = min(room, b0 - a0, REEL[v][1] if v in REEL else room)
        a = min(max(want, a0), b0 - size)
        near = [s for s in starts if a0 <= s <= b0 - size and abs(s - a) <= 1.6]
        a = min(near, key=lambda s: abs(s - a)) if near else a
        out = sorted(out + [[v, a, a + size, {}]], key=lambda t: t[1])
    return [tuple(x) for x in out]


# ---- Where ----
def face_box(analysis, source=None, zoom=1.0, tracked=False):
    """(x0, y0, x1, y1) of the head in the finished frame. With no face found: where a person talking to camera usually is."""
    med = ((analysis or {}).get("face") or {}).get("median") or {}
    frame = (analysis or {}).get("frame")  # a clip shown whole (director_story.whole_box)
    if frame and frame["h"] <= 1000:  # it has free space above and below: words and graphics stay off all of it
        return (frame["x"], frame["y"], frame["x"] + frame["w"], frame["y"] + frame["h"])
    try:
        x, y, w, h = (float(med[k]) for k in ("x", "y", "w", "h"))
        cx, cy = x + w / 2, y + h / 2
        try:
            from director_join import display_size
            sw, sh = display_size(source)
        except Exception:
            sw, sh = W, H
        k = max(W * zoom / sw, H * zoom / sh)
        fw, fh = sw * k, sh * k
        left, top = (fw - W) / 2, (fh - H) / 2
        if frame:
            fw, fh, left, top, tracked = frame["w"], frame["h"], -frame["x"], -frame["y"], False
        if tracked:
            left, top = min(max(cx * fw - W / 2, 0), fw - W), min(max(cy * fh - H * 0.36, 0), fh - H)
        box = (x * fw - left, y * fh - top, (x + w) * fw - left, (y + h) * fh - top)
        bw, bh = box[2] - box[0], box[3] - box[1]
        if bw > 40 and bh > 40:
            return (max(0, box[0] - bw * 0.12), max(0, box[1] - bh * 0.30), min(W, box[2] + bw * 0.12), min(H, box[3] + bh * 0.08))
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        pass
    return (290, 430, 790, 960)


def caption_band(plan, rec, placement, a, b, idx=0):
    """(top, bottom) of the captions on screen between these times, or None. Follows director_recipe.caption_file and _caption_filter."""
    lines = said(plan, a, b)
    if not lines:
        return None
    if rec:
        from director_recipe import LETTERBOX, LOUD, SIZES
        style = rec["captions"]
        if style == "none":
            return None
        size = SIZES[style][rec["captionSize"]]
        if style == "lower-clean" and any(c.get("loud") and float(c["start"]) < b and float(c["end"]) > a for c in plan.get("captionCues") or [] if isinstance(c, dict)):
            size *= LOUD
        lift = (int(placement[1]) if placement[0] == 2 else 220) if placement else 200
        if style == "word-pop":
            return (H - lift - 260 - size * 1.3, H - lift - 260 + 10)
        if style == "lyric-line":
            lift += 60
        if style == "film-subtitle" and rec["frame"] == "letterbox":
            return None  # inside the black bar, below everything
        side, top = (2, 0) if style != "top-box" or rec.get("low") else (8, 330)
    else:
        words = str(plan.get("captionStyle") or "").lower()
        has = lambda *k: any(x in words for x in k)
        size = 58 if has("large", "bold", "impact", "kinetic") else 40 if has("small", "minimal", "subtle") else 54 if idx == 1 else 46
        side, lift, top = (8, 0, 180) if has("top", "upper third", "headline area") else (5, 0, 0) if has("center", "middle") else (2, 220, 0)
        if placement and side == 2 and "bottom" not in words:
            side, lift = placement
            top = lift
    wide = _dejavu("DejaVuSans" if rec and rec["captions"] in ("lower-clean", "film-subtitle") else "DejaVuSans-Bold")
    rows = max(math.ceil(wide.width(x, size * wide.upem / (wide.asc + wide.desc)) / 900) for x in lines)
    tall = rows * size + 24
    if side == 8:
        return (top - 20, top + tall + 10)
    if side == 5:
        return (H / 2 - tall / 2, H / 2 + tall / 2)
    return (H - lift - tall, H - lift + 10)


@functools.lru_cache(maxsize=None)
def _dejavu(name):
    return Face(f"{DEJAVU}/{name}.ttf", "", 700)


class Place:
    """The free parts of the frame while one graphic is up."""

    def __init__(self, head, band, top=TOP):
        self.head, self.band, self.top = head, band, top
        cuts = [(head[1] - 16, head[3] + 16)] + ([(band[0] - 22, band[1] + 22)] if band else [])
        self.zones, y = [], top
        for a, b in sorted(cuts):
            if a - y > 60:
                self.zones.append((y, a))
            y = max(y, b)
        if BOTTOM - y > 60:
            self.zones.append((y, BOTTOM))
        self.zones = self.zones or [(1000, 1360)]
        self.above = next((z for z in self.zones if z[1] <= head[1]), None)
        self.below = max((z for z in self.zones if z[0] >= head[3]), key=lambda z: z[1] - z[0], default=None)
        self.floor = band[0] - 30 if band and band[0] > 900 else BOTTOM - 60  # what a full-screen card may use

    def put(self, w, h, prefer=None, side="center"):
        """(x, y, scale) for a graphic of this size, in the free part where it can be biggest."""
        room = lambda z: min(1.0, (z[1] - z[0]) / h) if z else 0
        zone = max(self.zones, key=lambda z: (room(z), z[0]))
        favorite = {"above": self.above, "below": self.below}.get(prefer)
        if favorite and room(favorite) >= min(0.85, room(zone)):
            zone = favorite
        k = max(0.5, room(zone))
        # Under the face: close to the middle of the free part. Above it: at the top.
        y = zone[0] + (zone[1] - zone[0] - h * k) / 2 if zone is not self.above else zone[0] + min(20, zone[1] - zone[0] - h * k)
        x = {"left": LEFT + 20, "right": RIGHT - 10 - w * k}.get(side, W / 2 - w * k / 2)
        return x, y, k


# ---- Motion ----
clamp = lambda x: max(0.0, min(1.0, x))
ease = lambda x: 1 - (1 - clamp(x)) ** 3
back = lambda x: 1 + 2.6 * (clamp(x) - 1) ** 3 + 1.6 * (clamp(x) - 1) ** 2  # goes a little past and settles


def pop(at, d=0.34, low=0.55):
    return lambda t: {"k": low + (1 - low) * back((t - at) / d), "a": clamp((t - at) / 0.12)}


def rise(at, d=0.3, dy=36, dx=0):
    return lambda t: {"dy": dy * (1 - ease((t - at) / d)), "dx": dx * (1 - ease((t - at) / d)), "a": clamp((t - at) / 0.16)}


def fade(at, d=0.18, out=None):
    return lambda t: {"a": clamp((t - at) / d) * (1 if out is None else clamp((out - t) / 0.12))}


def grow(at, d=0.35):
    return lambda t: {"kx": max(0.001, ease((t - at) / d)), "a": 1 if t >= at else 0}


def trace(at, d=0.4):
    return lambda t: {"p": ease((t - at) / d), "a": 1 if t >= at else 0}


def typed(at, d):
    return lambda t: {"p": clamp((t - at) / d), "a": 1 if t >= at else 0}


def both(*anims):
    def run(t):
        out = {}
        for fn in anims:
            for key, v in fn(t).items():
                out[key] = out[key] * v if key in out and key in ("a", "k", "kx") else out.get(key, 0) + v if key in ("dx", "dy", "r") else v
        return out
    return run


def path_of(points):
    """Between the points in time: [(second, x, y)] -> position, eased."""
    def run(t):
        for (t0, x0, y0), (t1, x1, y1) in zip(points, points[1:]):
            if t < t1:
                p = clamp((t - t0) / (t1 - t0))
                p = p * p * (3 - 2 * p)
                return {"dx": x0 + (x1 - x0) * p, "dy": y0 + (y1 - y0) * p}
        return {"dx": points[-1][1], "dy": points[-1][2]}
    return run


# ---- Shapes: lists of commands in local pixels, always starting at 0,0 ----
def _n(v):
    return str(int(round(v * 8)))


def rounded(w, h, r, hole=None):
    r = min(r, w / 2, h / 2)
    c = r * 0.4477

    def ring(x, y, w, h, r, c, turn):
        p = [("m", x + r, y), ("l", x + w - r, y), ("b", x + w - c, y, x + w, y + c, x + w, y + r), ("l", x + w, y + h - r),
             ("b", x + w, y + h - c, x + w - c, y + h, x + w - r, y + h), ("l", x + r, y + h), ("b", x + c, y + h, x, y + h - c, x, y + h - r),
             ("l", x, y + r), ("b", x, y + c, x + c, y, x + r, y)]
        if not turn:
            return p
        # The same ring the other way round cuts a hole.
        return [("m", x + r, y), ("b", x + c, y, x, y + c, x, y + r), ("l", x, y + h - r), ("b", x, y + h - c, x + c, y + h, x + r, y + h),
                ("l", x + w - r, y + h), ("b", x + w - c, y + h, x + w, y + h - c, x + w, y + h - r), ("l", x + w, y + r),
                ("b", x + w, y + c, x + w - c, y, x + w - r, y), ("l", x + r, y)]
    out = ring(0, 0, w, h, r, c, False)
    for hx, hy, hw, hh, hr in ([hole] if isinstance(hole, tuple) else hole or []):
        out += ring(hx, hy, hw, hh, hr, hr * 0.4477, True)
    return out


def polygon(points):
    return [("m", *points[0])] + [("l", *p) for p in points[1:]]


def stroke(points, width, part=1.0, taper=0.0):
    """A line of this thickness through the points, drawn up to `part` of its length."""
    total = sum(math.dist(a, b) for a, b in zip(points, points[1:]))
    left, line = max(0.5, total * part), [points[0]]
    for a, b in zip(points, points[1:]):
        d = math.dist(a, b)
        if d >= left:
            line.append((a[0] + (b[0] - a[0]) * left / max(d, 0.01), a[1] + (b[1] - a[1]) * left / max(d, 0.01)))
            break
        line.append(b)
        left -= d
    # One four-sided piece per step and a round joint at every point, all wound the same way: pieces that cross never cancel out.
    ring, last, shape = lambda n: width / 2 * (1 - taper * abs(2 * n / max(1, len(line) - 1) - 1)), len(line) - 1, []
    for n, (x, y) in enumerate(line):
        q = ring(n)
        if q > 0.4:
            shape += [(c[0], *(v + (x if i % 2 == 0 else y) - q for i, v in enumerate(c[1:]))) for c in rounded(2 * q, 2 * q, q)]
        if n < last:
            (bx, by), w = line[n + 1], ring(n + 1)
            d = math.hypot(bx - x, by - y)
            if d > 0.01:
                nx, ny = -(by - y) / d, (bx - x) / d
                shape += polygon([(x + nx * q, y + ny * q), (x - nx * q, y - ny * q), (bx - nx * w, by - ny * w), (bx + nx * w, by + ny * w)])
    return shape


def curve(p0, p1, p2, p3, n=18):
    out = []
    for i in range(n + 1):
        t = i / n
        a, b, c, d = (1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3
        out.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return out


def loop_around(cx, cy, rx, ry, seed=1):
    """A hand-drawn circle: a little more than one turn, never quite closing."""
    rng, out = random.Random(seed), []
    for i in range(41):
        t = -2.4 + i / 40 * (2 * math.pi + 0.7)
        grow_ = 1 + 0.07 * i / 40 + rng.uniform(-0.008, 0.008)
        out.append((cx + math.cos(t) * rx * grow_, cy + math.sin(t) * ry * grow_ * 1.02))
    return out


def ass_color(hex6):
    return f"&H{hex6[4:6]}{hex6[2:4]}{hex6[0:2]}&"


def safe(text):
    """Words as subtitle text. A backslash or brace would otherwise start a command."""
    return text.replace("\\", "\\\u2060").replace("{", "\\{").replace("}", "\\}").replace("\n", " ")


# ---- One graphic: elements in its own pixels, placed, scaled and animated together ----
class Scene:
    def __init__(self, a, b, place, words, c, order=1):
        self.a, self.b, self.d = a, b, b - a
        self.place, self.words, self.c, self.order = place, words, c, order
        self.x = self.y = 0.0
        self.k, self.w, self.h = 1.0, W, H
        self.enter, self.items, self.clip, self.picture, self.behind = "pop", [], None, None, c["deep"]
        self.span = max(0.6, self.d - 0.75)  # time for things to happen in, leaving the end still

    def size(self, w, h, prefer=None, side="center"):
        self.w, self.h = w, h
        self.x, self.y, self.k = self.place.put(w, h, prefer, side)
        return self

    def beat(self, i, n, start=0.35, most=0.7):
        """When the i-th of n things happens."""
        return start + i * min(most, max(0.12, (self.span - start) / max(1, n)))

    def add(self, x, y, w, h, make, color, anim=None, a=1.0, blur=0, pivot=None, solo=False, lines=None, edge=None):
        self.items.append({"x": x, "y": y, "w": w, "h": h, "make": make, "color": color, "anim": anim, "a": a, "blur": blur, "pivot": pivot,
                           "solo": solo, "text": lines, "clip": self.clip, "edge": edge})

    def box(self, x, y, w, h, r, color, anim=None, a=1.0, hole=None, **more):
        self.add(x, y, w, h, lambda p: rounded(w * self.k, h * self.k, r * self.k, None if hole is None else [tuple(v * self.k for v in o) for o in hole]), color, anim, a, **more)

    def line(self, points, width, color, anim=None, a=1.0, taper=0.0, **more):
        x, y = min(p[0] for p in points) - width, min(p[1] for p in points) - width
        w, h = max(p[0] for p in points) + width - x, max(p[1] for p in points) + width - y
        pts = [((px - x) * self.k, (py - y) * self.k) for px, py in points]
        self.add(x, y, w, h, lambda p: stroke(pts, width * self.k, p, taper), color, anim, a, **more)

    def shape(self, points, color, anim=None, a=1.0, **more):
        x, y = min(p[0] for p in points), min(p[1] for p in points)
        self.add(x, y, max(p[0] for p in points) - x, max(p[1] for p in points) - y,
                 lambda p: polygon([((px - x) * self.k, (py - y) * self.k) for px, py in points]), color, anim, a, **more)

    def shadow(self, x, y, w, h, r, anim=None, a=0.42, drop=16, blur=18, **more):
        self.box(x, y + drop, w, h, r, "000000", anim, a, blur=blur, **more)

    def panel(self, w, h, r, color, x=0, y=0, anim=None):
        self.shadow(x, y, w, h, r, anim)
        self.box(x, y, w, h, r, color, anim)

    def write(self, text, x, y, em, color, name="bold", align="left", anim=None, a=1.0, blur=0, **more):
        """One line of text whose capitals are centered on `y`."""
        f = face(name)
        em = em * self.k
        w = f.width(text, em) / self.k
        left = x - {"left": 0, "center": w / 2, "right": w}[align]
        self.add(left, y - f.cap * em / f.upem / 2 / self.k, w, f.cap * em / f.upem / self.k, None, color, anim, a, blur, lines=(text, f, em), **more)
        return w

    def lines(self, rows, x, y, em, color, name="bold", align="left", anim=None, lead=1.16, **more):
        """Rows of text; `y` is the middle of the first one's capitals. Returns the y under the last."""
        for i, row in enumerate(rows):
            self.write(row, x, y + i * em * lead, em, color, name, align, anim, **more)
        return y + (len(rows) - 1) * em * lead + em * 0.4

    def tick(self, cx, cy, r, color, anim):
        self.line([(cx - r * 0.5, cy + r * 0.02), (cx - r * 0.12, cy + r * 0.4), (cx + r * 0.55, cy - r * 0.38)], r * 0.26, color, anim)

    def dot(self, cx, cy, r, color, anim=None, a=1.0, **more):
        self.box(cx - r, cy - r, 2 * r, 2 * r, r, color, anim, a, **more)

    def bar(self, x, y, w, h=14, color=None, a=0.16, anim=None):
        """A plain bar where a page has text we don't have. Better than made-up words."""
        self.box(x, y - h / 2, w, h, h / 2, color or self.c["ink"], anim, a)

    def person(self, cx, cy, r, back_, front, anim=None):
        self.dot(cx, cy, r, back_, anim)
        self.dot(cx, cy - r * 0.24, r * 0.3, front, anim)
        self.add(cx - r * 0.52, cy + r * 0.18, r * 1.04, r * 0.5, lambda p, q=r * self.k: [("m", 0, q * 0.5), ("b", 0, -q * 0.12, q * 1.04, -q * 0.12, q * 1.04, q * 0.5)], front, anim)

    def cursor(self, anim, color="FFFFFF"):
        pts = [(0, 0), (0, 58), (14, 46), (24, 68), (35, 63), (25, 42), (44, 42)]
        self.shape([(x + 3, y + 7) for x, y in pts], "000000", anim, 0.45, blur=6)
        self.line(pts + [pts[0], pts[1]], 8, self.c["ink"], anim)
        self.shape(pts, color, anim)

    def shapes(self, t):
        """How the whole graphic is moved at time t (seconds since it came in)."""
        go, out = t / 0.42, clamp((self.d - t) / 0.2)
        g = {"k": 1.0, "dx": 0.0, "dy": 0.0, "a": min(clamp(t / 0.12), out), "r": 0.0}
        if self.enter == "pop":
            g["k"] = (0.8 + 0.2 * back(go)) * (0.94 + 0.06 * out)
        elif self.enter in ("up", "down"):
            g["dy"] = (1 - back(go)) * (150 if self.enter == "up" else -170) + (1 - out) * (40 if self.enter == "up" else -60)
        elif self.enter in ("left", "right"):
            g["dx"] = (1 - back(go)) * (-260 if self.enter == "left" else 260)
        elif self.enter == "fade":
            g["a"] = min(clamp(t / 0.22), out)
        elif self.enter == "none":
            g["a"] = out
        return g

    def dialogue(self, layer):
        rows, steps = [], max(1, int(math.ceil(self.d * 30)))
        times = [round(self.a * 100 + i * 100 / 30) for i in range(steps)] + [round(self.b * 100)]
        cx, cy = self.x + self.w * self.k / 2, self.y + self.h * self.k / 2
        groups = [self.shapes(i / 30 + 0.02) for i in range(steps)]
        for n, el in enumerate(self.items):
            last, since = None, times[0]
            for i in range(steps):
                now = self._state(el, i / 30 + 0.02, groups[i] if not el["solo"] else {"k": 1, "dx": 0, "dy": 0, "r": 0, "a": groups[i]["a"]}, cx, cy)
                if now != last:
                    if last and times[i] > since:
                        rows.append(f"Dialogue: {layer + n},{_stamp(since)},{_stamp(times[i])},G,,0,0,0,,{last}")
                    last, since = now, times[i]
            if last and times[-1] > since:
                rows.append(f"Dialogue: {layer + n},{_stamp(since)},{_stamp(times[-1])},G,,0,0,0,,{last}")
        return rows

    def _state(self, el, t, g, cx, cy):
        o = {"k": 1.0, "kx": 1.0, "dx": 0.0, "dy": 0.0, "a": 1.0, "r": 0.0, "p": 1.0, **(el["anim"](t) if el["anim"] else {})}
        alpha = el["a"] * o["a"] * g["a"]
        if alpha < 0.02 or o["p"] <= 0:
            return None
        k, x, y = self.k, self.x + el["x"] * self.k, self.y + el["y"] * self.k
        w, h = el["w"] * k, el["h"] * k
        px, py = (self.x + el["pivot"][0] * k, self.y + el["pivot"][1] * k) if el["pivot"] else (x if o["kx"] != 1 else x + w / 2, y + h / 2)
        text = el["text"]
        ax, ay = (x, y + h + text[1].desc * text[2] / text[1].upem) if text else (x, y)

        def turn(x, y, cx, cy, kx, ky, r, dx, dy):
            x, y, s, c = (x - cx) * kx, (y - cy) * ky, math.sin(math.radians(r)), math.cos(math.radians(r))
            return cx + x * c + y * s + dx, cy - x * s + y * c + dy
        ax, ay = turn(ax, ay, px, py, o["k"] * o["kx"], o["k"], o["r"], o["dx"] * k, o["dy"] * k)
        ax, ay = turn(ax, ay, cx, cy, g["k"], g["k"], g["r"], g["dx"] * k, g["dy"] * k)
        sx, sy, r = o["k"] * o["kx"] * g["k"], o["k"] * g["k"], o["r"] + g["r"]
        tags = f"\\an{1 if text else 7}\\pos({ax:.1f},{ay:.1f})\\1c{ass_color(el['color'])}"
        if alpha < 0.995:
            tags += f"\\alpha&H{int(round(255 * (1 - alpha))):02X}&"
        if abs(sx - 1) > 0.002 or abs(sy - 1) > 0.002:
            tags += f"\\fscx{sx * 100:.1f}\\fscy{sy * 100:.1f}"
        if abs(r) > 0.05:
            tags += f"\\frz{r:.2f}"
        if el["edge"]:  # an outline around letters: (width, color, whether the letters are empty inside)
            tags += f"\\bord{el['edge'][0] * k:.1f}\\3c{ass_color(el['edge'][1])}" + ("\\1a&HFF&" if el["edge"][2] else "")
        if el["blur"]:
            tags += f"\\blur{el['blur'] * k:.1f}"
        if el["clip"]:
            rx, ry = (o["dx"], o["dy"]) if len(el["clip"]) > 4 else (0, 0)  # this edge moves with what it cuts
            x0, y0 = turn(self.x + (el["clip"][0] + rx) * k, self.y + (el["clip"][1] + ry) * k, cx, cy, g["k"], g["k"], 0, g["dx"] * k, g["dy"] * k)
            x1, y1 = turn(self.x + (el["clip"][2] + rx) * k, self.y + (el["clip"][3] + ry) * k, cx, cy, g["k"], g["k"], 0, g["dx"] * k, g["dy"] * k)
            tags += f"\\clip({x0:.0f},{y0:.0f},{x1:.0f},{y1:.0f})"
        if text:
            words, f, em = text
            words = words[:max(1, round(len(words) * o["p"]))]
            return f"{{{tags}\\fn{f.family}\\b{f.weight}\\i{f.slant}\\fs{em * (f.asc + f.desc) / f.upem:.1f}}}{safe(words)}"
        draw = " ".join(c[0] + " " + " ".join(_n(v) for v in c[1:]) for c in el["make"](o["p"]))
        return f"{{{tags}\\p4}}m 0 0 {draw}{{\\p0}}"


def _stamp(cs):
    cs = max(0, int(cs))
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


# ---- The graphics ----
def checklist(s):
    c, rows = s.c, s.words.list()
    title = s.words.title if s.words.items else ""
    head, em = fit(title, "bold", 54, 740, 2) if title else ([], 0)
    top = 54 + len(head) * em * 1.16 + (22 if head else 0)
    s.size(840, top + len(rows) * 80 + 14, "below")
    s.panel(840, s.h, 36, c["paper"])
    s.box(0, 40, 12, s.h - 80, 6, c["accent"])
    s.lines(head, 52, 66, em, c["strong"])
    for i, row in enumerate(rows):
        y, at = top + 32 + i * 80, s.beat(i, len(rows), 0.45, 0.8)
        if i:
            s.box(52, y - 41, 736, 2, 1, c["ink"], a=0.10)
        s.box(52, y - 28, 56, 56, 16, c["ink"], a=0.22, hole=[(5, 5, 46, 46, 12)])
        s.box(52, y - 28, 56, 56, 16, c["accent"], pop(at, 0.3))
        s.tick(80, y, 26, c["on_accent"], trace(at + 0.08, 0.22))
        words, size = fit(row, "bold", 50, 660, 1, 34) if face("bold").width(row, 34) <= 660 else fit(row, "bold", 34, 660, 2, 24)
        s.lines(words, 136, y - (len(words) - 1) * size * 0.58, size, c["ink"], anim=rise(0.12 + i * 0.07, dy=16))


def _numbered(text, order):
    """(step number, the rest). Only "Step 2 ...", "#2 ..." and list marks like "2. ..." are step numbers; 3.5%, 10,000 and 24/7 are words."""
    text = re.sub(r"^((?:step\s*#?|#)\s*\d{1,2})\s+(?:of|out of)\s+\d{1,2}(?![\d.,%/])", r"\1", text, flags=re.I)  # "Step 1 of 3" is step 1
    m = (re.match(r"(?:step\s*#?|#)\s*(\d{1,2})(?!\d|\s*[.,/:-]\d)(?:\s*[.:,)-]+\s*|\s+|$)(.*)", text, re.I)
         or re.match(r"(\d{1,2})(?:[.:)]\s+|\s+[-\u2013]\s+)(?!\d)(.+)", text))
    if not m:
        return order, text
    return int(m.group(1)), m.group(2)[:1].upper() + m.group(2)[1:]


def step(s):
    c, text = director_brand.on_deep(s.c, "ink"), s.words.title
    number, text = _numbered(text, s.order)
    rows, em = fit(text, "bold", 50, 640, 2, 38) if text else ([], 50)
    w = 132 + (max(face("bold").width(r, em) for r in rows) + 44 if rows else 0)
    h = 120 if len(rows) < 2 else 150
    s.size(w, h, "above")
    s.enter = "left"
    s.panel(w, h, h / 2 if len(rows) < 2 else 44, c["ink"])
    s.dot(h / 2, h / 2, 46, c["accent"], pop(0.12))
    s.write(str(number), h / 2, h / 2, 54, c["on_accent"], "heavy", "center", pop(0.18))
    s.lines(rows, h / 2 + 72, h / 2 - (len(rows) - 1) * em * 0.58, em, c["text"], anim=rise(0.2, dy=0, dx=-24))


def _note(s, x, y, w, h, text, tilt, at, color, ink, pin=True, em=46, rows=4):
    mid = (x + w / 2, y)  # it swings from the pin
    land = lambda t: {"k": 1.35 - 0.35 * back((t - at) / 0.3), "a": clamp((t - at) / 0.1), "r": tilt + 7 * math.exp(-5 * max(0, t - at)) * math.cos(13 * (t - at))}
    s.box(x + 6, y + 18, w - 6, h - 6, 4, "000000", land, 0.45, blur=14, pivot=mid)
    s.box(x, y, w, h, 4, color, land, pivot=mid)
    s.shape([(x + w - 44, y + h), (x + w, y + h - 44), (x + w - 40, y + h - 38)], "000000", land, 0.16, pivot=mid)  # the lifted corner
    lines, size = fit(text, "bold", em, w - 48, rows, 24)
    s.lines(lines, x + w / 2, y + h / 2 + 10 - (len(lines) - 1) * size * 0.6, size, ink, align="center", anim=land, lead=1.2, pivot=mid)
    if pin:
        s.dot(x + w / 2 + 3, y + 26, 15, "000000", land, 0.35, blur=5, pivot=mid)
        s.dot(x + w / 2, y + 18, 15, s.c["main"] if color != s.c["main"] else s.c["accent"], land, pivot=mid)
        s.dot(x + w / 2 - 4, y + 13, 5, "FFFFFF", land, 0.55, pivot=mid)
    else:
        s.box(x + w / 2 - 62, y - 20, 124, 40, 3, "FFFFFF", land, 0.55, pivot=mid)


def pinned(s):
    c, rows = s.c, s.words.list()
    s.size(860, 330)
    s.enter = "none"
    w = 272 if len(rows) == 3 else 330
    gap = (860 - w * len(rows)) / (len(rows) + 1)
    for i, row in enumerate(rows):
        color, ink = [(c["paper"], c["ink"]), (c["accent"], c["on_accent"]), (c["paper"], c["ink"])][i]
        _note(s, gap + i * (w + gap), [24, 44, 18][i], w, 262, row, [3.5, -2.5, 2.5][i], s.beat(i, len(rows), 0.02, 0.7), color, ink)


def sticky(s):
    c, text = s.c, s.words.title
    s.size(370, 370, "above", "right")
    s.enter = "none"
    _note(s, 10, 26, 340, 318, text, -4, 0.02, c["accent"], c["on_accent"], pin=False, em=48, rows=5)


def _chrome(s, w, h, bar=72, address=False):
    c = s.c
    s.panel(w, h, 30, c["paper"])
    s.box(0, 0, w, bar + 30, 30, c["ink"])
    s.box(0, bar, w, 34, 0, c["paper"])
    for i, tone in enumerate((c["accent"], c["text"], c["main"] if c["main"] != c["ink"] else c["accent"])):
        s.dot(40 + i * 32, bar / 2, 9, tone, a=1 if i != 1 else 0.6)
    if address:
        s.box(150, bar / 2 - 20, w - 210, 40, 20, c["text"], a=0.16)
        s.box(172, bar / 2 - 4, 18, 14, 3, c["text"], a=0.8)
        s.box(175, bar / 2 - 13, 12, 14, 6, c["text"], a=0.8, hole=[(3, 3, 6, 11, 3)])
        s.box(204, bar / 2 - 5, (w - 210) * 0.42, 10, 5, c["text"], a=0.4)


def window(s):
    c, rows, title = s.c, s.words.list(), s.words.title if s.words.items else ""
    head, em = fit(title, "bold", 52, 740, 2) if title else ([], 0)
    top = 72 + (34 + len(head) * em * 1.16 if head else 20)
    s.size(860, top + len(rows) * 80 + 18, "below")
    _chrome(s, 860, s.h)
    s.lines(head, 48, 72 + 34 + em * 0.42, em, c["strong"])
    at = [s.beat(i, len(rows), 0.5, 0.85) for i in range(len(rows))]

    def sweep(t):  # the highlight moves from row to row
        dy = 0
        for i in range(1, len(at)):
            dy += 80 * ease((t - at[i]) / 0.28)
        return {"dy": dy, "a": clamp((t - at[0]) / 0.15)}
    s.box(24, top + 4, 812, 72, 18, c["accent"], sweep, 0.34)
    s.box(24, top + 4, 10, 72, 5, c["accent"], sweep)
    for i, row in enumerate(rows):
        y = top + 40 + i * 80
        s.dot(72, y, 12, c["strong"], rise(0.1 + i * 0.06, dy=0))
        words, size = fit(row, "bold", 48, 700, 1, 30)
        s.lines(words, 108, y, size, c["ink"], anim=rise(0.1 + i * 0.06, dy=18))


def magazine(s):
    c, p = s.c, s.place
    name = (s.words.hook or max(re.findall(r"[\w'$%&-]+", s.words.any), key=len, default=s.words.any)).upper()
    s.enter = "fade"
    zone = p.above if p.above and p.above[1] - p.above[0] > 120 else (p.top, p.top + 170)
    em = min(330, 880 / max(0.1, face("serif").width(name, 1)), (zone[1] - zone[0]) / 0.80)
    y = zone[0] + 14 + em * 0.365
    s.write(name, W / 2, y + 6, em, "000000", "serif", "center", rise(0, 0.4, -60), 0.55, blur=16)
    s.write(name, W / 2, y, em, c["text"], "serif", "center", rise(0, 0.4, -60))
    rows = [r for r in s.words.list() if r.upper() != name]
    if not rows:
        return
    low = p.below or (p.floor - 330, p.floor)
    each = min(118, (low[1] - low[0]) / len(rows))
    top = max(low[0], low[1] - each * len(rows))
    for i, row in enumerate(rows):
        mid, anim = top + each * (i + 0.5), rise(s.beat(i, len(rows), 0.4, 0.55), dy=0, dx=-70)
        s.box(LEFT, mid - each * 0.36, 7, each * 0.72, 3, c["pop"], anim)
        words, size = fit(row, "bold", min(46, each * 0.40), 560, 2, 26)
        s.lines(words, LEFT + 30, mid + 4 - (len(words) - 1) * size * 0.58, size, "000000", anim=anim, a=0.7, blur=9)
        s.lines(words, LEFT + 30, mid - (len(words) - 1) * size * 0.58, size, c["text"], anim=anim)


def _bubble(s, x, y, w, rows, em, color, ink, anim):
    h = len(rows) * em * 1.2 + 40
    s.box(x, y, w, h, 30, color, anim)
    s.shape([(x + 34, y + h - 26), (x - 14, y + h), (x + 50, y + h)], color, anim)
    s.lines(rows, x + 30, y + 20 + em * 0.6, em, ink, anim=anim, lead=1.2)


def _typing(s, rows, x, y, em, color, at, d):
    """Rows typed letter by letter, one after the other."""
    total, done = max(1, sum(map(len, rows))), 0
    for i, row in enumerate(rows):
        s.write(row, x, y + i * em * 1.2, em, color, anim=typed(at + d * done / total, max(0.05, d * len(row) / total)))
        done += len(row)


def chat(s):
    c, w = s.c, s.words
    ask = w.title if (w.text or not w.items) else w.items[0]
    replies = w.items if w.text else w.items[1:] if w.items else [p for p in w.phrases[1:3]]
    if not w.own and w.phrases:
        ask = w.phrases[0][:1].upper() + w.phrases[0][1:]
    q, em = fit(ask, "bold", 44, 540, 2, 32)
    parts = [fit(r[:1].upper() + r[1:], "bold", 42, 600, 2, 30) for r in replies]
    high = lambda rows, size: len(rows) * size * 1.2 + 40
    s.size(840, 110 + high(q, em) + sum(high(*p) + 18 for p in parts) + 34, "below")
    s.panel(840, s.h, 38, c["paper"])
    s.box(0, 0, 840, 118, 38, c["deep"])
    s.box(0, 84, 840, 40, 0, c["paper"])
    s.dot(56, 43, 24, c["accent"])
    s.shape([(56, 28), (60, 39), (71, 43), (60, 47), (56, 58), (52, 47), (41, 43), (52, 39)], c["on_accent"])
    s.bar(94, 43, 190, 14, c["text"], 0.55)
    qw = max(face("bold").width(r, em) for r in q) + 60
    type_for = min(1.0, s.span * 0.35)
    s.box(806 - qw, 108, qw, high(q, em), 30, c["deep"], rise(0.05, dy=30))
    s.shape([(772, 108 + high(q, em) - 26), (818, 108 + high(q, em)), (756, 108 + high(q, em))], c["deep"], rise(0.05, dy=30))
    _typing(s, q, 806 - qw + 30, 128 + em * 0.6, em, c["text"], 0.15, type_for)
    y, start = 108 + high(q, em) + 18, 0.35 + type_for
    for i, (rows, size) in enumerate(parts):
        rw = max(face("bold").width(r, size) for r in rows) + 60
        _bubble(s, 34, y, rw, rows, size, c["accent"], c["on_accent"], pop(s.beat(i, len(parts), start, 0.7), 0.3, 0.7))
        y += high(rows, size) + 18


def _ring(s, cx, cy, at, color, big=62):
    s.add(cx - big, cy - big, big * 2, big * 2, lambda p, q=big * s.k: rounded(2 * q, 2 * q, q, (q * 0.14, q * 0.14, q * 1.72, q * 1.72, q * 0.86)), color,
          lambda t: {"k": 0.3 + 0.7 * ease((t - at) / 0.4), "a": clamp((t - at) / 0.04) * (1 - clamp((t - at - 0.1) / 0.35))})


def click(s):
    c, w = s.c, s.words
    head, em = fit(w.title or w.items[0], "bold", 54, 740, 2, 36)
    label = (w.items[0] if w.items and w.title else "")
    s.size(840, 72 + 46 + len(head) * em * 1.16 + 40 + 112 + 40, "below")
    _chrome(s, 840, s.h, address=True)
    load, press = min(0.45, s.span * 0.2), min(1.5, s.span * 0.62)
    s.box(0, 72, 840, 8, 0, c["accent"], both(grow(0.08, load), fade(0, 0.01, load + 0.35)))
    s.lines(head, 420, 72 + 46 + em * 0.42, em, c["ink"], align="center", anim=rise(load * 0.7, dy=26))
    y, down = 72 + 46 + len(head) * em * 1.16 + 40 + 56, lambda t: {"k": 1 - 0.07 * max(0, 1 - abs(t - press) / 0.11), "a": clamp((t - load) / 0.15)}
    words, size = fit(label, "bold", 46, 460, 1, 28) if label else ([], 46)
    bw = max(300, face("bold").width(words[0], size) + 110 if words else 0)
    s.shadow(420 - bw / 2, y - 54, bw, 108, 54, down, 0.3, 10, 12)
    s.box(420 - bw / 2, y - 54, bw, 108, 54, c["deep"], down)
    hide = lambda t: {**down(t), "a": clamp((t - load) / 0.15) * (1 - clamp((t - press - 0.12) / 0.1))}
    if words:
        s.write(words[0], 420, y, size, c["text"], "bold", "center", hide)
    else:
        s.line([(384, y), (454, y)], 11, c["text"], hide)
        s.line([(430, y - 24), (456, y), (430, y + 24)], 11, c["text"], hide)
    s.box(420 - bw / 2, y - 54, bw, 108, 54, c["accent"], pop(press + 0.14, 0.32, 0.85))
    s.tick(420, y, 38, c["on_accent"], trace(press + 0.24, 0.26))
    _ring(s, 420 + bw * 0.26, y + 10, press, c["accent"], 74)
    s.cursor(both(path_of([(load, 700, y + 70), (press - 0.1, 420 + bw * 0.26, y + 8), (press + 0.5, 420 + bw * 0.26, y + 8), (press + 1.0, 420 + bw / 2 + 24, y + 30)]), fade(load, 0.15)))


def walkthrough(s):
    c, w = s.c, s.words
    rows, title = w.list(), w.title or w.items[0]
    if len(rows) == 1 and rows[0] == title:
        rows = w.phrases[:3] or rows
    s.size(840, 410, "below")
    _chrome(s, 840, 410, address=True)
    head, em = fit(title, "bold", 52, 720, 2, 34)
    block, first = 176, 72 + 44 + len(head) * em * 1.16 + 30
    length = first + block * len(rows) + 24
    stops = [max(0, min(length - 410, first + block * i + block / 2 - 270)) for i in range(len(rows))]
    beats = [s.beat(i, len(rows), 0.7, 1.1) for i in range(len(rows))]

    def scroll(t):
        y = 0
        for i, stop in enumerate(stops):
            y += (stop - (stops[i - 1] if i else 0)) * (lambda p: p * p * (3 - 2 * p))(clamp((t - beats[i] + 0.35) / 0.4))
        return {"dy": -y}
    s.clip = (0, 74, 840, 402)
    s.lines(head, 48, 72 + 44 + em * 0.42, em, c["strong"], anim=scroll)
    last = len(rows) - 1
    for i, row in enumerate(rows):
        y = first + i * block
        s.box(40, y, 730, block - 24, 24, c["ink"], scroll, 0.07)
        s.box(40, y, 730, block - 24, 24, c["accent"], both(scroll, fade(beats[last] + 0.3, 0.12)), 0.5) if i == last else None
        s.box(60, y + 24, 104, 104, 20, c["accent"] if i % 2 else c["deep"], scroll)
        s.shape([(96, y + 50), (138, y + 76), (96, y + 102)], c["on_accent"] if i % 2 else c["text"], scroll)
        words, size = fit(row, "bold", 48, 560, 2, 34)
        s.lines(words, 190, y + (54 if len(words) == 1 else 40), size, c["ink"], anim=scroll)
        for j, wide in enumerate((470, 330) if len(words) == 1 else (400,)):
            s.bar(190, y + (96 if len(words) == 1 else 128) + j * 28, wide, 12, anim=scroll)
    s.box(794, 92, 10, 290, 5, c["ink"], a=0.10)
    s.box(794, 92, 10, 110, 5, c["ink"], lambda t: {"dy": -scroll(t)["dy"] / max(1, length - 410) * 180}, 0.4)
    s.clip = None
    spot = first + last * block + 100 - stops[last]
    s.cursor(both(path_of([(0.2, 700, 360), (beats[0], 660, 300), (beats[last] + 0.15, 690, spot)]), fade(0.2, 0.15)))
    _ring(s, 692, spot + 4, beats[last] + 0.25, c["main"] if c["main"] != c["ink"] else c["accent"], 70)


def commentbar(s):
    c, key = s.c, s.words.keyword
    s.size(860, 292, "below")
    s.enter = "up"
    word, em = fit(key, "bold", 52, 470, 1, 28)
    send = min(1.5, s.span * 0.55)
    s.panel(860, 126, 63, c["paper"], 0, 166)
    s.person(66, 229, 42, c["accent"], c["on_accent"])
    s.write(word[0], 136, 229, em, c["ink"], anim=lambda t: {"p": clamp((t - 0.35) / max(0.25, send - 0.65)), "a": (1 if t >= 0.35 else 0) * (1 - clamp((t - send) / 0.1))})
    s.box(134, 200, 5, 58, 2, c["strong"], lambda t: {"dx": round(len(word[0]) * clamp((t - 0.35) / max(0.25, send - 0.65))) / max(1, len(word[0])) * (face("bold").width(word[0], em) + 8),
                                                       "a": 1 if t < send and int(t * 3.2) % 2 == 0 else 0})
    s.dot(790, 229, 46, c["deep"], lambda t: {"k": 1 - 0.18 * max(0, 1 - abs(t - send) / 0.14)})
    s.line([(790, 252), (790, 208)], 9, c["text"])
    s.line([(770, 226), (790, 206), (810, 226)], 9, c["text"])
    ww = face("bold").width(word[0], em) + 190
    s.shadow(110, 8, ww, 116, 40, pop(send + 0.12), 0.4)
    s.box(110, 8, ww, 116, 40, c["accent"], pop(send + 0.12))
    s.person(170, 66, 36, c["on_accent"], c["accent"], pop(send + 0.12))
    s.write(word[0], 226, 66, em, c["on_accent"], anim=pop(send + 0.12))
    _heart(s, 110 + ww + 4, 20, 34, c["main"] if c["main"] != c["ink"] else c["accent"], pop(send + 0.5, 0.35, 0.1))


def _heart(s, cx, cy, r, color, anim):
    s.dot(cx, cy, r, s.c["paper"], anim)
    q = r * 0.62
    s.add(cx - q, cy - q * 0.8, 2 * q, 1.8 * q, lambda p, q=q * s.k: [("m", q, 1.8 * q), ("b", -q * 0.9, 0.7 * q, 0.1 * q, -0.5 * q, q, 0.45 * q), ("b", 1.9 * q, -0.5 * q, 2.9 * q, 0.7 * q, q, 1.8 * q)], color, anim)


def commentthread(s):
    c, w = s.c, s.words
    said_ = w.title or short(w.line, 60)
    key = w.items[0] if w.items else w.keyword
    reply = w.items[1] if len(w.items) > 1 else ""
    if not said_ or said_.lower() == key.lower():
        said_ = short(w.line, 60) or said_
    head, em = fit(said_, "bold", 50, 670, 2, 36) if said_ else ([], 44)
    y1 = 40 + max(88, len(head) * em * 1.2) + 26
    s.size(860, y1 + 100 + (112 if reply else 0) + 24, "below")
    s.panel(860, s.h, 38, c["paper"])
    s.person(76, 84, 42, c["deep"], c["text"])
    s.lines(head, 142, 84 - (len(head) - 1) * em * 0.6, em, c["ink"], anim=rise(0.1, dy=14), lead=1.2)
    s.box(74, 138, 4, y1 - 138 + 44, 2, c["ink"], fade(0.45), 0.18)
    at = min(0.7, s.span * 0.3)

    def row(y, x, text, back_, front, pill, ink, when):
        words, size = fit(text, "bold", 50, 520, 1, 30)
        ww = face("bold").width(words[0], size) + 60
        s.person(x, y + 44, 36, back_, front, pop(when))
        s.box(x + 54, y, ww, 88, 34, pill, pop(when + 0.06, low=0.8))
        s.write(words[0], x + 84, y + 44, size, ink, anim=pop(when + 0.06, low=0.8))
        return x + 54 + ww
    end = row(y1, 146, key, c["accent"], c["on_accent"], c["accent"], c["on_accent"], at)
    if reply:
        row(y1 + 110, 216, reply, c["deep"], c["text"], c["deep"], c["text"], at + min(0.9, s.span * 0.35))
    _heart(s, end + 8, y1 + 12, 28, c["strong"], pop(at + 0.5, 0.35, 0.1))


def keywordpill(s):
    c, key = s.c, s.words.keyword
    word, em = fit(key.upper() if len(key) <= 14 else key, "heavy", 118, 700, 1, 44)
    w = max(360, face("heavy").width(word[0], em) + 150)
    s.size(w + 60, 236, "below")
    for i in range(2):
        s.box(30, 18, w, 200, 100, c["accent"], lambda t, at=0.35 + i * 0.75: {"k": 1 + 0.10 * ease((t - at) / 0.6), "a": (1 if t >= at else 0) * (1 - clamp((t - at) / 0.6))}, 0.55)
    s.shadow(30, 18, w, 200, 100)
    s.box(30, 18, w, 200, 100, c["accent"])
    s.box(42, 30, w - 24, 176, 88, c["on_accent"], a=0.75, hole=[(4, 4, w - 32, 168, 84)])
    s.write(word[0], 30 + w / 2, 118, em, c["on_accent"], "heavy", "center", pop(0.14, 0.36, 0.7))


def _envelope(s, x, y, w, back_, line_, anim=None):
    h = w * 0.7
    s.box(x, y, w, h, w * 0.1, back_, anim)
    s.line([(x + w * 0.1, y + h * 0.18), (x + w / 2, y + h * 0.58), (x + w * 0.9, y + h * 0.18)], w * 0.075, line_, anim)


def _page(s, x, y, w, h, title, anim, main, ink, seed=0, whole=True, **more):
    s.shadow(x, y, w, h, 12, anim, 0.4, 10, 12, **more)
    s.box(x, y, w, h, 12, main, anim, **more)
    rows, em = fit(title, "bold", w * 0.165, w * (0.80 if whole else 0.64), 4, 15) if title else ([], 0)
    top = y + h * 0.13
    s.lines(rows, x + w * 0.09, top + em * 0.4, em, ink, anim=anim, **more)
    top += len(rows) * em * 1.16 + (h * 0.07 if rows else 0)
    i = 0
    while top < y + h * 0.88 and i < 7:
        s.box(x + w * 0.1, top, w * [0.8, 0.66, 0.74, 0.5][(i + seed) % 4], h * 0.028, h * 0.014, ink, anim, 0.28, **more)
        top += h * 0.085
        i += 1


def email(s):
    c, w = s.c, s.words
    title, under = w.title or w.items[0], w.items[0] if w.items and w.title else ""
    head, em = fit(title, "bold", 50, 440, 3, 32)
    s.size(860, 252, "above")
    s.enter = "down"
    s.panel(860, 252, 44, c["paper"])
    s.box(34, 58, 136, 136, 34, c["deep"], pop(0.15))
    _envelope(s, 62, 98, 80, c["text"], c["deep"], pop(0.22))
    s.dot(162, 66, 20, c["accent"], pop(0.5, 0.35, 0.1))
    tall = len(head) * em * 1.16 + (44 if len(head) < 3 else 0)
    y = 126 - tall / 2 + em * 0.5
    s.lines(head, 200, y, em, c["ink"], anim=rise(0.2, dy=12))
    if len(head) < 3:
        y += len(head) * em * 1.16 + 6
        sub = fit(under, "plain", 34, 440, 1, 24) if under else None
        s.write(sub[0][0], 200, y, sub[1], c["ink"], "plain", anim=rise(0.28, dy=12), a=0.8) if sub else s.bar(200, y, 300, anim=rise(0.28, dy=12))
    turn = lambda t: {**pop(0.35, 0.4, 0.4)(t), "r": -5}
    _page(s, 684, 28, 138, 194, title, turn, c["accent"], c["on_accent"], pivot=(753, 125))


def dm(s):
    c, w = s.c, s.words
    text, link = w.title or w.items[0], w.items[0] if w.items and w.title else ""
    rows, em = fit(text, "bold", 48, 600, 3, 34)
    h1 = len(rows) * em * 1.2 + 40
    s.size(800, h1 + 22 + 126, "below")
    s.enter = "none"
    s.person(44, h1 - 42, 42, c["accent"], c["on_accent"], pop(0.02))
    wait = min(0.95, s.span * 0.38)
    dots = fade(0.05, 0.1, wait)
    s.shadow(108, h1 - 96, 190, 96, 46, dots, 0.35)
    s.box(108, h1 - 96, 190, 96, 46, c["deep"], dots)
    for i in range(3):
        s.dot(158 + i * 45, h1 - 48, 13, c["text"], both(dots, lambda t, i=i: {"dy": -11 * max(0, math.sin((t * 1.9 - i * 0.17) * 2 * math.pi))}))
    ww = max(330, max(face("bold").width(r, em) for r in rows) + 60)
    s.shadow(108, 0, ww, h1, 34, pop(wait, 0.3, 0.8), 0.35)
    _bubble(s, 108, 0, ww, rows, em, c["deep"], c["text"], pop(wait, 0.3, 0.8))
    when, y = wait + min(0.6, s.span * 0.25), h1 + 22
    lw, size = fit(link, "bold", 40, 400, 1, 26) if link else ([], 40)
    cw = max(430, face("bold").width(lw[0], size) + 200 if lw else 0)
    anim = pop(when, 0.32, 0.8)
    s.shadow(108, y, cw, 120, 34, anim, 0.35)
    s.box(108, y, cw, 120, 34, c["paper"], anim)
    s.box(126, y + 18, 84, 84, 22, c["accent"], anim)
    for dx, dy in ((-13, 13), (13, -13)):  # two chain links
        s.box(168 + dx - 21, y + 60 + dy - 12, 42, 24, 12, c["on_accent"], both(anim, lambda t: {"r": 45}), hole=[(7, 7, 28, 10, 5)])
    if lw:
        s.write(lw[0], 236, y + 56, size, c["strong"], anim=anim)
        s.box(236, y + 86, face("bold").width(lw[0], size), 5, 2, c["strong"], both(anim, grow(when + 0.2, 0.3)))
    else:
        s.bar(236, y + 46, 230, 16, c["strong"], 0.75, anim)
        s.bar(236, y + 78, 150, 12, None, 0.2, anim)


def inbox(s):
    c, w = s.c, s.words
    title, rows = w.title or w.items[0], w.items or w.phrases[:3]
    s.size(840, 420, "below")
    s.enter = "none"
    at = min(0.75, s.span * 0.3)
    pages = 4
    for i in range(pages):
        spread = (i - 1.5) / 1.5

        def fan(t, spread=spread, i=i):
            p = back((t - at - i * 0.09) / 0.5)
            return {"dx": 288 * spread * p, "dy": 70 * (1 - p) + 26 * abs(spread) ** 2 * p, "r": -9 * spread * p, "k": 0.6 + 0.4 * p, "a": clamp((t - at - i * 0.09) / 0.12)}
        words = title if i == 0 else rows[i - 1] if i - 1 < len(rows) and rows[i - 1] != title else ""
        tone = [(c["accent"], c["on_accent"]), (c["paper"], c["ink"])][i > 0]
        _page(s, 296, 136, 248, 262, words, fan, *tone, seed=i, whole=i == pages - 1, pivot=(420, 267))
    s.shadow(60, 0, 720, 120, 40, rise(0.0, 0.4, -150), 0.45)
    s.box(60, 0, 720, 120, 40, c["deep"], rise(0.0, 0.4, -150))
    _envelope(s, 92, 28, 90, c["text"], c["deep"], rise(0.0, 0.4, -150))
    head, em = fit(title, "bold", 46, 550, 2, 30)
    s.lines(head, 206, 60 - (len(head) - 1) * em * 0.58, em, c["text"], anim=rise(0.0, 0.4, -150))


def _cover(s, color=None):
    """A full-screen card. Everything on it stays between the app's top bar and the captions."""
    c = s.c = director_brand.on_deep(s.c)
    s.enter = "none"
    s.box(0, 0, W, H, 0, color or c["deep"], lambda t: {"dy": H * (1 - ease(t / 0.32)), "a": 1}, solo=True)
    s.box(0, -14, W, 14, 0, c["accent"], lambda t: {"dy": H * (1 - ease(t / 0.32)), "a": 1}, solo=True)
    return s.place.top + 40, s.place.floor


def statement(s, text=None):
    text = text or s.words.any
    top, low = _cover(s)
    c = s.c
    em, tall = 176, low - top
    while em > 60:
        rows = wrap(text, "heavy", em, 860)
        if len(rows) * em * 1.14 <= min(tall, 900) and all(face("heavy").width(r, em) <= 860 for r in rows):
            break
        em -= 4
    rows, em = fit(text, "heavy", em, 860, 7, 48)
    key = next((i for i, r in enumerate(rows) if s.words.hook and s.words.hook.lower() in r.lower()), len(rows) - 1)
    y = top + (tall - len(rows) * em * 1.14) / 2 + em * 0.57
    for i, row in enumerate(rows):
        at, mid = 0.16 + i * 0.09, y + i * em * 1.14
        if i == key:  # the marker goes down behind the line, a little crooked
            wide = face("heavy").width(row, em)
            s.shape([(80 - 14, mid - em * 0.46), (80 + wide + 20, mid - em * 0.52), (80 + wide + 10, mid + em * 0.50), (80 - 20, mid + em * 0.54)], c["accent"], grow(0.45 + len(rows) * 0.07, 0.42))
        s.write(row, 80, mid, em, c["text"], "heavy", anim=both(rise(at, 0.34, 60), fade(0, 0.01, 0.62 + len(rows) * 0.07)) if i == key else rise(at, 0.34, 60))
        if i == key:
            s.write(row, 80, mid, em, c["on_accent"], "heavy", anim=fade(0.5 + len(rows) * 0.07, 0.12))


def _sum(w):
    """(A, B, C) when the plan sent three parts, or the words really say "A plus B equals C"."""
    if len(w.items) == 3:
        return w.items
    if len(w.items) == 2 and w.text:
        return w.items + [w.text]
    m = re.match(r"(.+?)\s*(?:\+|\bplus\b)\s*(.+?)\s*(?:=|\bequals?\b|\bmakes?\b|\bgives you\b)\s*(.+)", w.text or w.line, re.I)
    return [short(x.strip(" ,.;:"), 34) for x in m.groups()] if m else None


def equation(s):
    parts = _sum(s.words)
    if not parts:
        return statement(s)
    top, low = _cover(s)
    c = s.c
    gap = 84
    h = min(230, (low - top - 2 * gap) / 3)
    y = top + (low - top - 3 * h - 2 * gap) / 2
    for i, part in enumerate(parts):
        at, color, ink = s.beat(i, 3, 0.25, 0.65), [c["paper"], c["paper"], c["accent"]][i], [c["ink"], c["ink"], c["on_accent"]][i]
        yy = y + i * (h + gap)
        s.shadow(110, yy, 860, h, 36, pop(at), 0.4)
        s.box(110, yy, 860, h, 36, color, pop(at))
        rows, em = fit(part[:1].upper() + part[1:], "heavy", 92, 760, 2, 40)
        while len(rows) * em * 1.12 > h - 30:
            rows, em = fit(part[:1].upper() + part[1:], "heavy", em - 4, 760, 2, 30)
        s.lines(rows, 540, yy + h / 2 - (len(rows) - 1) * em * 0.56, em, ink, "heavy", "center", pop(at), lead=1.12)
        if i:
            my, on = yy - gap / 2, pop(at - 0.12, 0.3, 0.2)
            s.box(540 - 30, my - 7 - (14 if i == 2 else 0), 60, 14, 5, c["accent"] if c["accent"] != c["deep"] else c["text"], on)
            s.box(540 - 30, my + 7, 60, 14, 5, c["accent"], on) if i == 2 else s.box(540 - 7, my - 30, 14, 60, 5, c["accent"], on)


def _swap(w):
    """(old, new) when the plan sent both, or the words really say which one replaces the other.
    "Not X but Y" is no such sign: "I'm not a lawyer but I know this works" crosses nothing out."""
    if len(w.items) >= 2:
        return w.items[0], w.items[1]
    line = w.text or w.line
    for pattern, flip in ((r"(?<!not )(?<!n't )(?<!n’t )(?<!never )\bstop\s+(.+?)[,.;]\s*(?:and\s+)?start\s+(.+)", False), (r"(.+?)\s+instead of\s+(.+)", True)):
        m = re.search(pattern, line, re.I)
        if m:
            a, b = (short(re.split(r"[.!?]", x)[0].strip(" ,;:"), 40) for x in m.groups())
            return (b, a) if flip else (a, b)
    return None


def beforeafter(s):
    pair = _swap(s.words)
    if not pair:
        return statement(s)
    top, low = _cover(s)
    c = s.c
    h = min(330, (low - top - 90) / 2)
    y = top + (low - top - 2 * h - 90) / 2
    cross, new = min(0.75, s.span * 0.35), min(1.15, s.span * 0.55)
    for i, part in enumerate(pair):
        yy, at = y + i * (h + 90), [0.2, new][i]
        rows, em = fit(part[:1].upper() + part[1:], "heavy", 96, 640, 2, 44)
        while len(rows) * em * 1.14 > h - 40:
            rows, em = fit(part[:1].upper() + part[1:], "heavy", em - 4, 640, 2, 30)
        dim = (lambda t: {"a": 1 - 0.3 * clamp((t - cross) / 0.3)}) if not i else None
        s.shadow(110, yy, 860, h, 36, pop(at), 0.4)
        s.box(110, yy, 860, h, 36, [c["paper"], c["accent"]][i], both(pop(at), dim) if dim else pop(at))
        ink, mid = [c["ink"], c["on_accent"]][i], yy + h / 2 - (len(rows) - 1) * em * 0.57
        s.lines(rows, 600, mid, em, ink, "heavy", "center", both(pop(at), dim) if dim else pop(at), lead=1.14)
        if i:
            s.dot(186, yy + h / 2, 42, c["on_accent"], pop(at + 0.15))
            s.tick(186, yy + h / 2, 34, c["accent"], trace(at + 0.28, 0.25))
        else:
            for j in range(2):
                s.line([(162, yy + h / 2 + (24 if j else -24)), (210, yy + h / 2 + (-24 if j else 24))], 13, c["strong"], trace(cross + j * 0.08, 0.12))
            for j, row in enumerate(rows):
                wide, ry = face("heavy").width(row, em), mid + j * em * 1.14
                s.line([(600 - wide / 2 - 16, ry + 8), (600, ry - 4), (600 + wide / 2 + 16, ry - 10)], em * 0.13, c["strong"], trace(cross + 0.1 + j * 0.14, 0.24))
    s.line([(540, y + h + 20), (540, y + h + 66)], 12, c["accent"], trace(new - 0.15, 0.15))
    s.line([(516, y + h + 46), (540, y + h + 70), (564, y + h + 46)], 12, c["accent"], trace(new - 0.05, 0.15))


def board(s):
    """A color board with a step number, a title and a joined-up diagram. The person keeps talking in a window on it."""
    s.c = director_brand.on_deep(s.c)
    c, w, p = s.c, s.words, s.place
    s.enter = "fade"
    low = p.floor
    hole_h = min(480, (low - p.top) * 0.42)
    hole = (220, low - hole_h, 640, hole_h, 36)
    # The picture is made smaller and slid so the face sits in the window; the board covers the rest.
    k = min(0.80, max(0.42, hole_h * 0.86 / max(200, p.head[3] - p.head[1])))
    k = max(k, 640 / W)
    px = min(hole[0], max(hole[0] + 640 - W * k, 540 - (p.head[0] + p.head[2]) / 2 * k))
    py = min(hole[1], max(hole[1] + hole_h - H * k, hole[1] + hole_h / 2 - (p.head[1] + p.head[3]) / 2 * k))
    s.picture = (px, py, k)
    s.box(0, 0, W, H, 0, c["deep"], hole=[hole])
    s.box(hole[0] - 10, hole[1] - 10, 660, hole_h + 20, 46, c["accent"], hole=[(10, 10, 640, hole_h, 36)])
    for i in range(1, 8):  # faint ruling
        s.box(0, i * 240, W, 2, 0, c["text"], a=0.06) if not hole[1] - 20 < i * 240 < hole[1] + hole_h + 20 else None
    rows = [r for r in w.list() if r != w.title][:3]
    space = hole[1] - 40 - p.top
    head, em = fit(w.title or w.items[0], "heavy", 92, 860, 2, 46)
    s.box(80, p.top + 14, 104, 64, 32, c["accent"], pop(0.15))
    s.write(str(s.order), 132, p.top + 46, 42, c["on_accent"], "heavy", "center", pop(0.2))
    s.box(204, p.top + 43, 130, 6, 3, c["accent"], grow(0.25, 0.4))
    y = p.top + 104 + em * 0.42
    y = s.lines(head, 80, y, em, c["text"], "heavy", anim=rise(0.2, 0.35, 40), lead=1.1) + 34
    n = len(rows) or 3
    hh = min(230, max(90, space - (y - p.top)))
    ww, gap = (920 - (n - 1) * 56) / n, 56
    for i in range(n):
        x, at = 80 + i * (ww + gap), s.beat(i, n, 0.5, 0.6)
        if i:
            s.line([(x - gap + 6, y + hh / 2), (x - 10, y + hh / 2)], 9, c["accent"], trace(at - 0.12, 0.16))
            s.line([(x - 26, y + hh / 2 - 15), (x - 10, y + hh / 2), (x - 26, y + hh / 2 + 15)], 9, c["accent"], trace(at - 0.02, 0.1))
        s.box(x, y, ww, hh, 26, c["paper"] if i < n - 1 or n == 1 else c["accent"], pop(at))
        ink = c["ink"] if i < n - 1 or n == 1 else c["on_accent"]
        if rows:
            words, size = fit(rows[i], "bold", 50, ww - 36, 3, 24)
            while len(words) * size * 1.14 > hh - 20 and size > 18:
                words, size = fit(rows[i], "bold", size - 2, ww - 40, 3, 18)
            s.lines(words, x + ww / 2, y + hh / 2 - (len(words) - 1) * size * 0.57, size, ink, align="center", anim=pop(at), lead=1.14)
        else:
            s.write(str(i + 1), x + ww / 2, y + hh / 2, 64, ink, "heavy", "center", pop(at))


def _torn(points, seed, rough=11, step_=24):
    """The straight outline with a ripped edge along every side."""
    rng, out = random.Random(seed), []
    for (x0, y0), (x1, y1) in zip(points, points[1:] + points[:1]):
        n, d = max(1, int(math.dist((x0, y0), (x1, y1)) / step_)), math.dist((x0, y0), (x1, y1)) or 1
        for i in range(n):
            t, r = i / n, rng.uniform(-rough, rough)
            out.append((x0 + (x1 - x0) * t - (y1 - y0) / d * r, y0 + (y1 - y0) * t + (x1 - x0) / d * r))
    return out


def papercut(s):
    c = s.c
    s.enter = "none"
    main = c["main"] if c["main"] != c["ink"] else c["accent"]
    pieces = [  # outline, color, from which side
        ([(-40, 120), (62, 90), (44, 760), (66, 1350), (40, 1800), (-40, 1800)], c["paper"], (-160, 0)), ([(1018, 110), (1120, 100), (1120, 1820), (1034, 1800), (1012, 1200), (1036, 640)], c["paper"], (160, 0)),
        ([(-40, -40), (1120, -40), (1120, 58), (700, 40), (300, 66), (-40, 48)], c["paper"], (0, -140)), ([(-40, 1866), (420, 1880), (800, 1858), (1120, 1874), (1120, 1960), (-40, 1960)], c["paper"], (0, 140)),
        ([(-40, -40), (330, -40), (250, 90), (120, 150), (60, 270), (-40, 330)], main, (-260, -200)), ([(760, -40), (1120, -40), (1120, 300), (1010, 250), (960, 120), (840, 80)], c["accent"], (260, -200)),
        ([(-40, 1600), (70, 1640), (130, 1740), (300, 1800), (360, 1960), (-40, 1960)], c["accent"], (-260, 200)), ([(1120, 1570), (1120, 1960), (730, 1960), (800, 1830), (930, 1780), (1000, 1650)], main, (260, 200)),
    ]
    for i, (points, color, (dx, dy)) in enumerate(pieces):
        anim = lambda t, at=i * 0.055, dx=dx, dy=dy, tilt=(-4 if i % 2 else 4) * (i > 3): {"dx": dx * (1 - back((t - at) / 0.4)), "dy": dy * (1 - back((t - at) / 0.4)), "r": tilt * (1 - back((t - at) / 0.4)), "a": 1 if t >= at else 0}
        edge = _torn(points, i + 3)
        s.shape([(x + 4, y + 10) for x, y in edge], "000000", anim, 0.5, blur=12)
        if i > 3:  # colored paper shows its white core where it's ripped
            s.shape(_torn([(x + (9 if dx < 0 else -9), y + (9 if dy < 0 else -9)) for x, y in points], i + 20), c["paper"], anim)
        s.shape(edge, color, anim)


def phonefan(s):
    c, rows = s.c, s.words.list()
    n = 4 if len(rows) == 3 else 3
    s.size(860, 420, "below")
    s.enter = "none"
    w, h = (232, 356) if n == 4 else (250, 356)
    order = sorted(range(n), key=lambda i: -abs(i - (n - 1) / 2))  # the middle phones on top
    for i in order:
        spread = (i - (n - 1) / 2) / ((n - 1) / 2)

        def fan(t, spread=spread):
            p = back((t - 0.05) / 0.55)
            return {"dx": (306 if n == 4 else 268) * spread * p, "dy": 120 * (1 - p) + 24 * abs(spread) ** 2 * p, "r": -9 * spread * p, "k": 0.7 + 0.3 * p, "a": clamp((t - 0.02) / 0.12)}
        more = {"pivot": (430, 20 + h * 0.75)}
        x, y = 430 - w / 2, 20
        s.shadow(x, y, w, h, 36, fan, 0.5, 14, 16, **more)
        s.box(x, y, w, h, 36, c["ink"], fan, **more)
        s.box(x + 3, y + 3, w - 6, h - 6, 33, c["text"], fan, 0.35, hole=[(3, 3, w - 12, h - 12, 30)], **more)
        dark = i % 2 == (0 if n == 4 else 1)
        s.box(x + 11, y + 11, w - 22, h - 22, 27, c["deep"] if dark else c["paper"], fan, **more)
        s.box(x + w / 2 - 32, y + 20, 64, 14, 7, c["ink"], fan, **more)
        ink = c["text"] if dark else c["ink"]
        s.box(x + 26, y + 54, w - 52, 72, 16, c["accent"], fan, **more)
        s.dot(x + 62, y + 90, 18, c["on_accent"], fan, **more)
        for j, wide in enumerate((0.42, 0.28)):
            s.box(x + 92, y + 78 + j * 20, w * wide, 9, 4, c["on_accent"], fan, 0.55, **more)
        word = rows[i] if i < len(rows) else ""
        words, em = fit(word, "bold", 40, w - 62, 4, 22) if word else ([], 0)
        s.lines(words, x + 24, y + 166, em, ink, anim=fan, **more)
        top = y + 170 + len(words) * em * 1.16
        for j in range(5):
            if top + j * 28 < y + h - 36:
                s.box(x + 26, top + j * 28 - 6, (w - 52) * [1, 0.8, 0.9, 0.6, 0.75][j], 11, 5, ink, fan, 0.25, **more)


def scribble(s):
    c, text = s.c, s.words.any
    rows, em = fit(text, "heavy", 84, 740, 2, 44)
    lead, bare = 1.34, lambda w: w.lower().strip(".,!?:;\"'")
    every = [(i, w) for i, r in enumerate(rows) for w in r.split()]
    key, big = next((x for x in every if bare(x[1]) == bare(s.words.hook)), max(every, key=lambda x: len(x[1])))
    over = key == 0  # the arrow comes from above for the first line, from below for the second
    y0 = (112 if over else 20) + em * 0.62
    s.size(860, y0 + (len(rows) - 1) * em * lead + em * 0.62 + (54 if over else 104), "below")
    s.enter = "fade"
    for i, row in enumerate(rows):
        s.write(row, 430, y0 + i * em * lead + 5, em, "000000", "heavy", "center", rise(0.02, dy=20), 0.6, blur=10)
        s.write(row, 430, y0 + i * em * lead, em, c["text"], "heavy", "center", rise(0.02, dy=20))
    f, ky = face("heavy"), y0 + key * em * lead
    left = 430 - f.width(rows[key], em) / 2 + f.width(rows[key][:rows[key].index(big)], em)
    wide, draw = f.width(big, em), min(0.55, s.span * 0.25)
    cx = left + wide / 2
    marks = [(loop_around(cx, ky, wide / 2 + 20, em * 0.60, 4), 0.35, draw, 11)]
    low = 1 if key == 0 and len(rows) > 1 else 0
    if len(rows) > 1 or len(rows[0].split()) > 1:
        r, uy = f.width(rows[low], em) / 2, y0 + low * em * lead + em * (0.62 if low != key else 0.86)
        marks.append((curve((430 - r, uy + 6), (430 - r / 3, uy - 10), (430 + r / 3, uy + 10), (430 + r + 10, uy - 6)), 0.45 + draw, draw * 0.7, 12))
        if low != key and low:
            marks.append((curve((430 + r - 10, uy + 18), (430 + r / 3, uy + 10), (430, uy + 26), (430 - r * 0.5, uy + 20)), 0.45 + draw * 1.6, draw * 0.6, 9))
    way = 1 if cx < 430 else -1
    turn = -1 if over else 1
    tip = (cx + way * 30, ky + turn * (em * 0.62 + 16))
    marks.append((curve((tip[0] + way * 210, tip[1] + turn * 58), (tip[0] + way * 110, tip[1] + turn * 84), (tip[0] + way * 20, tip[1] + turn * 70), tip), 0.6 + draw * 2.1, draw * 0.7, 11))
    marks.append(([(tip[0] - 26, tip[1] + turn * 28), tip, (tip[0] + 30, tip[1] + turn * 24)], 0.62 + draw * 2.8, 0.18, 11))
    for points, at, d, width in marks:
        s.line([(x + 2, y + 6) for x, y in points], width, "000000", trace(at, d), 0.45, 0.35, blur=6)
        s.line(points, width, c["pop"], trace(at, d), taper=0.35 if len(points) > 3 else 0)


def chatframe(s):
    """The picture plays inside a message, with the chat drawn around it."""
    c = director_brand.on_deep(s.c)
    frame = director_brand.edge(c)
    s.enter = "none"
    top = max(330, s.place.top + 120)
    w, h, left = 860, 1510 - top, 110
    k = w / W
    y = max(top + h - H * k, min(top, top + h * 0.36 - (s.place.head[1] + s.place.head[3]) / 2 * k))
    s.picture, s.behind = (left, y, k), c["ink"]
    s.box(0, 0, W, H, 0, c["ink"], fade(0.22, 0.2), hole=[(left, top, w, h, 48)])
    s.box(left - 8, top - 8, w + 16, h + 16, 56, frame, fade(0.3, 0.2), hole=[(8, 8, w, h, 48)])
    s.box(0, 0, W, top - 24, 0, frame, rise(0.1, 0.35, -160))
    y = top - 74
    s.line([(96, y - 24), (70, y), (96, y + 24)], 10, c["text"], rise(0.1, 0.35, -160))
    s.person(172, y, 40, c["accent"], c["on_accent"], rise(0.14, 0.35, -160))
    s.bar(232, y - 12, 230, 18, c["text"], 0.85, rise(0.14, 0.35, -160))
    s.bar(232, y + 18, 140, 12, c["text"], 0.4, rise(0.14, 0.35, -160))
    y = 1510 + 72
    s.box(110, y - 40, 730, 80, 40, c["text"], rise(0.16, 0.35, 160), 0.16)
    s.bar(152, y, 250, 14, c["text"], 0.4, rise(0.16, 0.35, 160))
    s.dot(920, y, 42, c["accent"], rise(0.2, 0.35, 160))
    s.line([(920, y + 20), (920, y - 18)], 8, c["on_accent"], rise(0.2, 0.35, 160))
    s.line([(903, y - 3), (920, y - 20), (937, y - 3)], 8, c["on_accent"], rise(0.2, 0.35, 160))


TILE = (336, 597, 18)  # width, height and gap of the small screens


def pullback(s):
    tw, th, gap = TILE
    s.enter = "none"
    x, y = (W - tw) / 2, (H - th) / 2
    s.picture = (x, y, tw / W)
    s.box(x - 8, y - 8, tw + 16, th + 16, 18, director_brand.on_deep(s.c)["accent"], fade(0.45, 0.15), hole=[(8, 8, tw, th, 8)])


SCENES = {f.__name__: f for f in (checklist, step, pinned, sticky, window, magazine, chat, click, walkthrough, commentbar, commentthread, keywordpill,
                                  email, dm, inbox, statement, equation, beforeafter, board, papercut, phonefan, scribble, chatframe, pullback)}
#: The reel effects change the picture itself, so director_reelfx.py draws them: id -> (needs words, longest in seconds). They are planned here like any graphic.
REEL = {"neonsign": (True, 8), "wordbehind": (True, 8), "orbit": (True, 8), "framebreak": (False, 8), "papercutout": (False, 8), "doodleboil": (False, 8), "stickerpop": (False, 4),
        "vertigo": (False, 4), "spotlight": (False, 8), "colorpop": (False, 8), "phonemockup": (False, 8), "polaroid": (False, 4), "highlighter": (True, 8), "glasstype": (True, 8),
        "glitchcut": (False, 1), "vhsrewind": (False, 2), "storydeck": (False, 4), "clonesplit": (False, 8), "slider": (False, 4), "alerts": (True, 8)}
COVERS = {"statement", "equation", "beforeafter"}  # they fill the frame on purpose, for 4 seconds at most
NO_WORDS = {"papercut", "chatframe", "pullback"}


# ---- Hook openers ----
def _doodle(s):
    c, p = s.c, s.place
    s.enter = "none"
    rows, em = fit(s.words.hook, "bold", 84, 620, 2, 44)
    tall = len(rows) * em * 1.15 + 40
    over = not s.known or (p.above is not None and p.above[1] - p.above[0] >= tall)
    if not over and p.below is None:
        raise ValueError("no free place for the note")
    top = max(p.top + 30, (p.above or (260, 0))[0] + 20) if over else p.below[0] + 110  # no room over the head: write under it and point up
    for i, row in enumerate(rows):
        y, wide = top + em * 0.5 + i * em * 1.15, face("bold").width(row, em)
        tilt = (lambda at: lambda t: {"r": 4, "p": clamp((t - at) / 0.45), "a": 1 if t > at else 0})(0.05 + i * 0.25)
        s.write(row, 110, y + 6, em, "000000", anim=tilt, a=0.55, blur=10, pivot=(110, top))
        s.write(row, 110, y, em, c["text"], anim=tilt, pivot=(110, top))
    wide, low = max(face("bold").width(r, em) for r in rows), top + len(rows) * em * 1.15
    start = (110 + min(wide + 40, 640), top + em * 0.4 - 30)
    tip = (min(900, p.head[2] + 50), max(start[1] + 170, p.head[1] + (p.head[3] - p.head[1]) * 0.35))
    marks = [(curve((112, low - 4), (112 + wide / 3, low - 28), (112 + wide * 0.7, low - 26), (112 + wide, low - 48)), 0.6, 0.3),
             (curve(start, (960, start[1] - 40), (990, tip[1] - 90), tip), 0.85, 0.5), ([(tip[0] + 6, tip[1] - 46), tip, (tip[0] + 46, tip[1] + 6)], 1.3, 0.2)]
    if not over:
        tip = (min(880, max(p.head[2] - 10, start[0] + 60)), p.head[3] + 24)
        marks[1:] = [(curve(start, (start[0] + 90, start[1] - 10), (tip[0] + 70, tip[1] + 110), tip), 0.85, 0.5), ([(tip[0] - 12, tip[1] + 46), tip, (tip[0] + 48, tip[1] + 18)], 1.3, 0.2)]
    for points, at, d in marks:
        s.line([(x + 2, y + 6) for x, y in points], 12, "000000", trace(at, d), 0.45, 0.3, blur=6)
        s.line(points, 12, c["pop"], trace(at, d), taper=0.3)


def _zoom(s):
    c, word = s.c, s.words.hook.upper()
    s.enter = "none"
    rows, em = fit(word, "heavy", 190, 900, 2, 60)
    mid = (W / 2, (s.place.head[1] + s.place.head[3]) / 2)
    fly = min(0.95, s.d - 0.5)
    anim = lambda t: {"k": back(t / 0.3) if t < fly else 1 + 13 * clamp((t - fly) / 0.45) ** 2.6, "a": clamp(t / 0.1) * (1 - clamp((t - fly - 0.25) / 0.2))}
    s.box(0, 0, W, H, 0, c["ink"], lambda t: {"a": 1 - clamp((t - fly - 0.1) / 0.25)}, 0.6)
    s.lines(rows, W / 2, mid[1] - (len(rows) - 1) * em * 0.57, em, c["pop"], "heavy", "center", anim, lead=1.14, pivot=mid)


def _behind(s):
    """When the word can't go behind the real head: it stands huge and see-through at head height, with the title clear of the face."""
    c, word, (top, low) = s.c, s.words.hook.upper(), _room(s)
    s.enter = "none"
    rows, em = _biggest(word, "heavy", 1000, 620, 2, 460, 0.86)
    y = max(s.place.top + em * 0.45, s.place.head[1] + 40) - _mid(rows, em, 0.86)
    s.lines(rows, MID, max(s.place.top + em * 0.4, y), em, c["pop"], "heavy", "center", lambda t: {"k": 1.08 - 0.08 * ease(t / 0.5) + 0.012 * t, "a": clamp(t / 0.15)}, 0.86, a=0.30)
    rows, em = _biggest(s.words.hook, "heavy", WIDE, low - top - 70, 3, 150, 1.04)
    _loud(s, rows, MID, (top + low) / 2 - _mid(rows, em, 1.04), em, c["text"], anim=rise(0.25, 0.32, 60), lead=1.04)


# The other openings. Each is one designed move with the plan's own hook words, in the biggest free part of the frame.
MID, WIDE = 540, 840  # words stay between 120 and 960


def _room(s):
    """(top, bottom) of the biggest part of the frame off the face and the captions."""
    return max(s.place.zones, key=lambda z: z[1] - z[0])


def _biggest(text, name, width, tall, rows=3, most=300, lead=1.0):
    """(lines, size): the biggest size at which the words fit this space."""
    for em in range(int(most), 38, -4):
        got = wrap(text, name, em, width)
        if len(got) <= rows and (len(got) - 1) * em * lead + em * 0.8 <= tall and all(face(name).width(r, em) <= width for r in got):
            return got, em
    return fit(text, name, 40, width, rows, 24)


def _loud(s, rows, x, y, em, colors, name="heavy", align="center", anim=None, lead=1.0, back_=True):
    """Big words with a soft dark edge, so they read on any picture. `colors`: one, or one per row."""
    for i, row in enumerate(rows):
        yy, move = y + i * em * lead, anim[i] if isinstance(anim, list) else anim
        if back_:
            s.write(row, x, yy + 6, em, "000000", name, align, move, 0.75, 9, edge=(7, "000000", False))
        s.write(row, x, yy, em, colors if isinstance(colors, str) else colors[i % len(colors)], name, align, move)


def _mid(rows, em, lead=1.0):
    """How far above the middle the first row sits."""
    return (len(rows) - 1) * em * lead / 2


def _hit(at, until=None, big=1.9, d=0.15):
    """Slams down to size, shakes a little, and cuts out."""
    def run(t):
        after = max(0, t - at - d)
        return {"k": big - (big - 1) * clamp((t - at) / d) ** 2, "a": 0 if t < at or (until is not None and t >= until) else 1,
                "dx": 16 * math.exp(-16 * after) * math.sin(62 * after), "dy": 10 * math.exp(-16 * after) * math.cos(55 * after)}
    return run


def _between(at, until, move=None):
    """There from `at` until `until`, cut hard at both ends."""
    return lambda t: {**(move(t) if move else {}), "a": (move(t).get("a", 1) if move else 1) if at <= t < until else 0}


# The same video opened several times at once: each copy decodes on one thread and stops after its moment. With
# FFmpeg's defaults, eight copies of a 1080p video took 2.4 GB, and the 4 GB worker was killed (2026-12-24).
ONE_PICTURE = ("-threads", "1", "-thread_queue_size", "1")


def _clips(s, times, d, w, h, name, zooms=(1.0,)):
    """A short silent film of later moments of this same video, `d` seconds each, laid over the opening. The sound and the length stay as they are."""
    face_ = ((s.analysis or {}).get("face") or {}).get("median") or {}
    try:
        cx, cy = float(face_["x"]) + float(face_["w"]) / 2, float(face_["y"]) + float(face_["h"]) / 2
    except (KeyError, TypeError, ValueError):
        cx, cy = 0.5, 0.4
    cmd, graph = ["ffmpeg", "-y", "-nostdin", "-v", "error"], []
    look = "".join(f",{g}" for g in s.grade if not g.startswith(("noise", "unsharp")))
    for i, t in enumerate(times):
        z = zooms[i % len(zooms)]
        zw, zh = int(w * z / 2) * 2, int(h * z / 2) * 2
        cmd += [*ONE_PICTURE, "-ss", f"{t:.2f}", "-t", f"{d + 0.2:.2f}", "-i", s.source]
        graph.append(f"[{i}:v:0]fps=30,scale={zw}:{zh}:force_original_aspect_ratio=increase,crop={w}:{h}:"
                     f"'max(0,min(iw-ow,iw*{cx:.3f}-ow/2))':'max(0,min(ih-oh,ih*{cy:.3f}-oh*0.42))',setsar=1{look},trim=duration={d:.3f},setpts=PTS-STARTPTS[c{i}]")
    path = os.path.join(s.tempdir, name)
    subprocess.run([*cmd, "-filter_complex", ";".join(graph) + ";" + "".join(f"[c{i}]" for i in range(len(times))) + f"concat=n={len(times)}:v=1:a=0[v]",
                    "-map", "[v]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", path],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120)
    frames = subprocess.run(["ffprobe", "-v", "error", "-count_packets", "-select_streams", "v:0", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", path],
                            check=True, capture_output=True, text=True, timeout=30).stdout.strip().strip(",")
    if int(frames or 0) < len(times) * d * 30 - len(times) - 1:
        raise RuntimeError("the later moments could not be read")
    return path


def _film(path, x, y, until):
    return f"null[hka];movie='{path}'[hkb];[hka][hkb]overlay=x={x}:y={y}:eof_action=pass:enable='lt(t,{until:.3f})'"


def _later(s, shares):
    """Real later moments of the video at these shares of its length, or None when it is too short to have any."""
    if not s.source or not s.duration or s.duration < 8:
        return None
    return [min(max(s.duration * x, 3.4), s.duration - 1.8) for x in shares]


def _payoff(s):
    """When the video pays off: its last planned graphic in the second half, else about three quarters in, on the start of a line."""
    times, starts = _later(s, [0.74]), []
    if not times:
        return None
    planned = []
    for key, rows, into in (("at", s.plan.get("moments"), planned), ("start", s.plan.get("captionCues"), starts)):
        for row in rows if isinstance(rows, list) else []:
            try:
                into.append(float(row[key]))
            except (KeyError, TypeError, ValueError):
                pass
    late = [t for t in planned if s.duration * 0.5 <= t <= s.duration - 1.8]
    want = max(late) if late else times[0]
    near = [t for t in starts if abs(t - want) <= 1.5 and 3.4 <= t <= s.duration - 1.8]
    return min(near, key=lambda t: abs(t - want)) if near else want


def _slam(s):
    """One huge word at a time, then the whole hook."""
    c, words, (top, low) = s.c, s.words.hook.upper().split(), _room(s)
    s.enter, tall = "none", low - top - 60
    while len(words) > 5:  # small words ride with the next one, so each still has time to be read
        i = min(range(len(words) - 1), key=lambda n: len(words[n]) + len(words[n + 1]))
        words[i:i + 2] = [f"{words[i]} {words[i + 1]}"]
    whole = " ".join(words) if len(words) > 1 else ""
    shows = words if whole else words * 3
    step = min(0.52, (s.d - 0.8) / len(shows))
    y = (top + low) / 2
    s.box(0, 0, W, H, 0, c["ink"], lambda t: {"a": 1 - clamp((t - len(shows) * step) / 0.3)}, 0.30)
    for i, word in enumerate(shows):
        at, end = i * step, (i + 1) * step if whole or i < len(shows) - 1 else None
        rows, em = _biggest(word, "heavy", WIDE - 40, tall, 1, 420)
        wide, cap = max(face("heavy").width(r, em) for r in rows), em * 0.73
        look, drop = i % 3, max(1.12, min(1.9, 940 / wide))  # it falls from as big as the frame allows
        if look == 2:  # every third word lands on a block of color
            s.box(MID - wide / 2 - 34, y - cap / 2 - 34, wide + 68, cap + 68, 14, c["accent"], _hit(at, end, drop))
        else:
            for side in (-1, 1):
                yy = y + side * (cap / 2 + 34)
                s.box(MID - wide / 2, yy - 6, wide, 12, 6, c["accent"], (lambda a, b: lambda t: {"k": 1, "kx": max(0.001, ease((t - a - 0.12) / 0.18)), "a": 1 if a + 0.12 <= t and (b is None or t < b) else 0})(at, end),
                      pivot=(MID, yy))
        _loud(s, rows, MID, y, em, [c["text"], c["pop"], c["on_accent"]][look], anim=_hit(at, end, drop), back_=look != 2)
    if whole:
        rows, em = _biggest(whole, "heavy", WIDE, tall, 3, 190, 1.02)
        _loud(s, rows, MID, y - _mid(rows, em, 1.02), em, [c["text"], c["pop"]] if len(rows) > 1 else c["text"], anim=_hit(len(shows) * step, None, 1.25, 0.12), lead=1.02)


def _count(s):
    """A film-leader number beside the title: 3, 2, 1. A hook that starts with its own small number ("3 mistakes") counts up to it."""
    c, (top, low) = s.c, _room(s)
    s.enter = "none"
    m = re.match(r"([2-5])\s+[^\W\d]", s.words.hook)
    numbers = list(range(1, int(m.group(1)) + 1)) if m else [3, 2, 1]
    step = min(0.72, (s.d - 0.8) / len(numbers))
    done, y, r = step * len(numbers), (top + low) / 2, min(165, (low - top) / 2 - 24)
    x = 120 + r
    wide = 960 - (x + r + 44)
    gone = lambda t: {"k": 1 - 0.35 * ease((t - done) / 0.2), "a": 1 - clamp((t - done) / 0.16)}
    s.shadow(x - r, y - r, 2 * r, 2 * r, r, gone, 0.5)
    s.dot(x, y, r, c["ink"], gone)

    def sweep(size):  # the hand goes round once per number
        def make(p):
            q, n = size * s.k, max(2, int(60 * p))
            turn = [2 * math.pi * p * i / n - math.pi / 2 for i in range(n + 1)]
            return polygon([(q + q * math.cos(v), q + q * math.sin(v)) for v in turn] + [(q + q * 0.86 * math.cos(v), q + q * 0.86 * math.sin(v)) for v in reversed(turn)])
        return make
    s.dot(x, y, r * 0.93, c["text"], gone, 0.16)
    s.dot(x, y, r * 0.80, c["ink"], gone)
    for i, n in enumerate(numbers):
        at, end = i * step, (i + 1) * step if i < len(numbers) - 1 else done + 0.2
        s.add(x - r * 0.93, y - r * 0.93, r * 1.86, r * 1.86, sweep(r * 0.93), c["accent"],
              (lambda a, b, last: lambda t: {**(gone(t) if last else {}), "p": clamp((t - a) / (step * 0.95)), **({} if a <= t < b else {"a": 0})})(at, end, i == len(numbers) - 1))
        s.write(str(n), x, y, r * 1.5, c["text"], "heavy", "center",
                (lambda a, b, last: lambda t: {"k": (1.6 - 0.6 * ease((t - a) / 0.16)) * (gone(t)["k"] if last else 1), "a": (gone(t)["a"] if last else 1) if a <= t < b else 0})(at, end, i == len(numbers) - 1))
    side, em = _biggest(s.words.hook, "heavy", wide, low - top - 40, 4, 120, 1.04)
    _loud(s, side, x + r + 44, y - _mid(side, em, 1.04), em, c["text"], align="left", anim=both(rise(0.05, 0.3, 0, 60), _between(0, done)), lead=1.04)
    rows, em = _biggest(s.words.hook, "heavy", WIDE, low - top - 70, 3, 190, 1.04)
    wide = max(face("heavy").width(q, em) for q in rows)
    under = y + _mid(rows, em, 1.04) + em * 0.36 + 26
    s.line([(MID - wide / 2, under), (MID + wide / 2, under - 8)], 14, c["accent"], trace(done + 0.15, 0.3))
    _loud(s, rows, MID, y - _mid(rows, em, 1.04), em, c["text"], anim=_hit(done, None, 1.35, 0.14), lead=1.04)


def _pair(s):
    """The plan's own wrong way and right way: a before-and-after moment, the hook itself, or what is said as it opens."""
    for m in s.plan.get("moments") or []:
        if isinstance(m, dict) and str(m.get("visual") or "").lower() == "beforeafter":
            w = Words(m, {}, 0, 0)
            if len(w.items) >= 2:
                return w.items[0], w.items[1]
    return _swap(Words({"text": s.words.hook}, {}, 0, 0)) or _swap(s.words)


def _split(s):
    """The wrong way on the left and the right way on the right. With no such pair in the plan, the frame is cut in two and opens on the speaker."""
    c, pair, (top, low) = s.c, _pair(s), _room(s)
    s.enter = "none"
    if not pair:
        d = director_brand.on_deep(c)
        open_at, mid = min(0.85, s.d * 0.4), 860
        rows, em = _biggest(s.words.hook.upper(), "heavy", WIDE, 700, 4, 330)
        y = mid - _mid(rows, em)
        # The dark half is the lower one: the captions sit there, and gold words on gold can't be read.
        for half, color, ink in ((-1, d["accent"], d["on_accent"]), (1, d["deep"], d["text"])):
            move = (lambda h: lambda t: {"dy": h * (H * 0.62) * clamp((t - open_at) / 0.42) ** 2.2, "a": 1 if t < open_at + 0.42 else 0})(half)
            s.box(0, -40 if half < 0 else mid, W, mid + 40 if half < 0 else H - mid + 40, 0, color, move)
            s.clip = (0, -40, W, mid, True) if half < 0 else (0, mid, W, H + 40, True)
            for i, row in enumerate(rows):
                s.write(row, MID, y + i * em, em, ink, "heavy", "center", move)
            s.clip = None
        s.box(0, mid - 5, W, 10, 0, d["text"], lambda t: {"kx": max(0.001, ease((t - 0.15) / (open_at - 0.15))), "a": 1 if 0.15 <= t < open_at + 0.03 else 0}, pivot=(MID, mid))  # the cut
        y, at = (top + low) / 2, open_at + 0.4
        rows, em = _biggest(s.words.hook, "heavy", WIDE, low - top - 60, 3, 170, 1.04)
        half = max(1, len(rows) // 2)
        for i, row in enumerate(rows):  # the halves meet again as the title
            _loud(s, [row], MID, y - _mid(rows, em, 1.04) + i * em * 1.04, em, c["text"] if i < half and len(rows) > 1 else c["pop"], anim=rise(at, 0.32, 0, -220 if i % 2 == 0 else 220))
        return
    right = min(0.9, s.d * 0.35)
    s.box(0, 0, MID, H, 0, c["ink"], fade(0, 0.12), 0.50)
    s.box(MID, 0, W - MID, H, 0, c["accent"], fade(right, 0.2), 0.20)
    s.line([(MID, 0), (MID, H)], 10, c["accent"], trace(0.0, 0.45))
    titled = s.words.hook if " ".join(pair).lower().find(s.words.hook.lower()) < 0 else ""
    if titled:
        above = next((z for z in s.place.zones if z[1] <= top and z[1] - z[0] >= 150), None) if s.known else None  # over the head only when it was really found
        zone = above or (top, top + min(170, (low - top) * 0.4))
        rows, em = _biggest(titled, "heavy", WIDE, zone[1] - zone[0] - 40, 2, 110, 1.04)
        _loud(s, rows, MID, (zone[0] + zone[1]) / 2 - _mid(rows, em, 1.04), em, c["text"], anim=rise(0.05, 0.3, -40), lead=1.04)
        top = top if above else zone[1]
    h = min(400, low - top - 20)
    y = top + (low - top - h) / 2
    for i, part in enumerate(pair):
        x, at, color, ink = [100, 556][i], [0.18, right][i], [c["paper"], c["accent"]][i], [c["ink"], c["on_accent"]][i]
        w, badge = 424, min(46, h * 0.17)
        move = both(rise(at, 0.32, 0, -260 if i == 0 else 260))
        s.shadow(x, y, w, h, 30, move, 0.45)
        s.box(x, y, w, h, 30, color, move)
        by, room = y + badge + 24, h - 2 * badge - 60
        s.dot(x + w / 2, by, badge, c["strong"] if i == 0 else c["on_accent"], move)
        rows, em = _biggest(part[:1].upper() + part[1:], "heavy", w - 60, room, 3, 92, 1.08)
        mid = y + 2 * badge + 36 + room / 2 - _mid(rows, em, 1.08)
        s.lines(rows, x + w / 2, mid, em, ink, "heavy", "center", move, 1.08)
        if i:
            s.tick(x + w / 2, by, badge * 0.8, c["accent"], trace(at + 0.3, 0.22))
        else:
            q = badge * 0.36
            for j in (-1, 1):
                s.line([(x + w / 2 - q, by - q * j), (x + w / 2 + q, by + q * j)], badge * 0.24, c["paper"], trace(at + 0.26 + 0.06 * j, 0.12))
            for j, row in enumerate(rows):
                wide, ry = face("heavy").width(row, em), mid + j * em * 1.08
                s.line([(x + w / 2 - wide / 2 - 10, ry + 5), (x + w / 2 + wide / 2 + 10, ry - 5)], max(7, em * 0.1), c["strong"], trace(at + 0.5 + j * 0.1, 0.2))


def _typeswap(s):
    """The hook stays put while its lettering changes on every beat."""
    c, hook, (top, low) = s.c, s.words.hook, _room(s)
    s.enter, y, tall = "none", (top + low) / 2, low - top - 70
    looks = [("heavy", hook.upper(), "plain"), ("serif", hook, "pop"), ("heavy", hook.upper(), "hollow"), ("mono", hook, "paper"), ("slant", hook.upper(), "block"), ("heavy", hook.upper(), "last")]
    step = min(0.42, (s.d - 0.7) / (len(looks) - 1))
    for i, (name, text, look) in enumerate(looks):
        at, end, lead = i * step, (i + 1) * step if look != "last" else s.d + 1, 1.24 if look in ("paper", "block") else 1.04
        rows, em = _biggest(text, name, WIDE - (60 if lead > 1.1 else 0), tall - (40 if lead > 1.1 else 0), 3, 200, lead)
        y0, on = y - _mid(rows, em, lead), _between(at, end, (lambda a: lambda t: {"k": 1.10 - 0.10 * ease((t - a) / 0.12), "a": 1})(at))
        if look in ("paper", "block"):
            for j, row in enumerate(rows):
                wide = face(name).width(row, em)
                s.box(MID - wide / 2 - 28, y0 + j * em * lead - em * 0.58, wide + 56, em * 1.16, 4 if look == "paper" else 16, c["paper"] if look == "paper" else c["accent"], on)
            s.lines(rows, MID, y0, em, c["ink"] if look == "paper" else c["on_accent"], name, "center", on, lead)
        elif look == "hollow":
            for j, row in enumerate(rows):
                s.write(row, MID, y0 + j * em * lead, em, "000000", name, "center", on, 0.7, 10, edge=(10, "000000", False))
                s.write(row, MID, y0 + j * em * lead, em, c["text"], name, "center", on, edge=(5, c["text"], True))
        else:
            _loud(s, rows, MID, y0, em, {"plain": c["text"], "pop": c["pop"]}.get(look, [c["text"], c["pop"]] if len(rows) > 1 else c["pop"]), name, anim=on, lead=lead)


def _replay(s):
    """Opens on a real later moment of this video playing on a card, then cuts to the live start. Too short for that: the hook card."""
    at = _payoff(s)
    if at is None:
        return _card(s)
    c, (top, low) = director_brand.on_deep(s.c), _room(s)
    s.enter = "none"
    until = round(min(1.4, s.d * 0.5) * 30) / 30
    w, h, x, y = 720, 860, 180, 300
    s.busy = until
    s.film = [_film(_clips(s, [at], until + 0.1, w, h, "hook-later.mp4"), x, y, until)]
    on, wipe = _between(0, until), min(0.3, until * 0.25)
    s.box(0, 0, W, H, 0, c["deep"], on, hole=[(x, y, w, h, 34)])
    s.box(x - 12, y - 12, w + 24, h + 24, 44, c["accent"], on, hole=[(12, 12, w, h, 34)])
    s.box(x + 36, y + h - 48, w - 72, 12, 6, c["text"], on, 0.35)
    s.box(x + 36, y + h - 48, w - 72, 12, 6, c["accent"], lambda t: {"kx": max(0.001, clamp(t / until)), "a": 1 if t < until else 0})
    s.dot(x + 84, y + 84, 50, c["ink"], on, 0.8)
    for dx in (0, 27):  # the rewind mark
        s.shape([(x + 58 + dx, y + 84), (x + 84 + dx, y + 62), (x + 84 + dx, y + 106)], c["text"], _between(0, until, lambda t: {"a": 1 if int(t / 0.22) % 2 == 0 else 0.35}))
    rows, em = _biggest(s.words.hook, "heavy", WIDE, 190, 2, 130, 1.04)
    s.lines(rows, MID, (y + h + 12 + min(s.place.floor, 1450)) / 2 - _mid(rows, em, 1.04), em, c["text"], "heavy", "center", _between(0, until, lambda t: {"dy": 50 * (1 - ease(t / 0.25)), "a": 1}), 1.04)
    s.box(0, 0, W, H, 0, c["accent"], lambda t: {"dx": W * (-1 + 2 * clamp((t - until + wipe / 2) / wipe)), "a": 1 if abs(t - until) <= wipe / 2 + 0.02 else 0})
    c = s.c
    rows, em = _biggest(s.words.hook, "heavy", WIDE, low - top - 70, 3, 160, 1.04)
    mid = (top + low) / 2 - _mid(rows, em, 1.04)
    _loud(s, rows, MID, mid, em, [c["text"], c["pop"]] if len(rows) > 1 else c["text"], anim=rise(until + 0.12, 0.3, 70), lead=1.04)


def _bar(s):
    """A small slanted line, big capitals, and a bar of color that wipes in behind the key line."""
    c, words, (top, low) = s.c, s.words.hook.split(), _room(s)
    s.enter = "none"
    small = " ".join(words[:len(words) // 2]) if len(words) > 2 else ""
    big = " ".join(words[len(words) // 2:] if small else words).upper()
    tall = low - top - 90 - (90 if small else 0)
    rows, em = _biggest(big, "heavy", WIDE - 50, tall, 3, 210, 1.16)
    y = (top + low) / 2 - _mid(rows, em, 1.16) + (45 if small else 0)
    at = min(0.45, s.d * 0.3)
    if small:
        got, size = fit(small, "slant", 68, WIDE - 40, 1, 36)
        yy = y - em * 0.42 - 26 - size * 0.4
        s.box(120, yy - 4, 56, 8, 4, c["accent"], grow(0.02, 0.25))
        _loud(s, got, 200, yy, size, c["text"], "slant", "left", rise(0.05, 0.3, 0, -50))
    for i, row in enumerate(rows):
        yy, wide = y + i * em * 1.16, face("heavy").width(row, em)
        move = rise(i * 0.08, 0.28, 60)
        if i < len(rows) - 1:
            _loud(s, [row], 144, yy, em, c["text"], align="left", anim=move)
            continue
        _loud(s, [row], 144, yy, em, c["text"], align="left", anim=both(move, fade(0, 0.01, at + 0.28)))
        s.box(120, yy - em * 0.52, wide + 48, em * 1.04, 10, "000000", grow(at, 0.3), 0.4, blur=14)
        s.box(120, yy - em * 0.52, wide + 48, em * 1.04, 10, c["accent"], grow(at, 0.3))
        s.write(row, 144, yy, em, c["on_accent"], "heavy", "left", fade(at + 0.10, 0.08))
        s.box(120 + wide + 62, yy - em * 0.52, 14, em * 1.04, 4, c["pop"], both(fade(at + 0.26, 0.08), rise(at + 0.26, 0.2, 0, -50)))


def _burst(s):
    """Five quick cuts of real moments from this video, then the title lands on the speaker."""
    c, (top, low) = s.c, _room(s)
    s.enter = "none"
    cut = max(3, round(min(0.17, s.d * 0.09) * 30)) / 30
    land = cut * 5
    times = _later(s, (0.18, 0.78, 0.36, 0.9, 0.56))
    if times:
        s.film = [_film(_clips(s, times, cut, W, H, "hook-cuts.mp4", (1.0, 1.3, 1.12, 1.45, 1.2)), 0, 0, land)]
    for i in range(5):
        on = _between(i * cut, (i + 1) * cut)
        if not times:  # a very short video has no later moments: five blocks of color cut across instead
            s.box([0, 540, 0, 0, 270][i], [0, 0, 1280, 640, 0][i], [540, 540, W, W, 540][i], [H, H, 640, 640, H][i], 0, [c["accent"], c["main"], c["ink"]][i % 3], on)
        for j in range(5):  # the count of cuts runs along the top
            s.box(120 + j * 172, 236, 152, 12, 6, c["accent"] if j <= i else c["text"], on, 1 if j <= i else 0.45)
    s.box(0, 0, W, H, 0, c["accent"], lambda t: {"a": 1 - clamp((t - land) / 0.22) if t >= land else 0}, 0.55)
    rows, em = _biggest(s.words.hook.upper(), "heavy", WIDE, low - top - 90, 3, 210, 1.02)
    y = (top + low) / 2 - _mid(rows, em, 1.02) - 14
    wide = max(face("heavy").width(r, em) for r in rows)
    under = y + (len(rows) - 1) * em * 1.02 + em * 0.36 + 34
    s.line(curve((MID - wide / 2, under + 6), (MID - wide / 6, under - 14), (MID + wide / 6, under - 14), (MID + wide / 2, under)), 16, c["pop"], trace(land + 0.3, 0.3), taper=0.4)
    _loud(s, rows, MID, y, em, c["text"], anim=[_hit(land + i * 0.07, None, max(1.12, min(2.1, 1000 / wide)), 0.17) for i in range(len(rows))], lead=1.02)


def _card(s):
    """A paper card swings in by the face, ticks itself, and a marker goes over the key line."""
    c, hook, (top, low) = s.c, s.words.hook, _room(s)
    s.enter = "none"
    w, h = WIDE - 20, min(420, low - top - 50)
    rows, em = _biggest(hook, "heavy", w - 120, h - 186, 3, 150, 1.1)
    h = max(260, min(h, (len(rows) - 1) * em * 1.1 + em * 0.8 + 186))
    x, y = 130, (top + low) / 2 - h / 2
    pin = (MID, y + h / 2)
    land = lambda t: {"dx": 700 * (1 - back(t / 0.42)), "r": -2.2 - 10 * (1 - ease(t / 0.5)) + 2.5 * math.exp(-5 * t) * math.sin(11 * t), "a": clamp(t / 0.08)}
    more = {"pivot": pin}
    s.box(x + 26, y + 30, w, h, 30, "000000", land, 0.5, blur=24, **more)
    s.box(x + 12, y + 14, w, h, 30, c["main"] if c["main"] != c["paper"] else c["accent"], lambda t: {**land(t), "r": land(t)["r"] + 3.4 * ease((t - 0.25) / 0.3)}, **more)
    s.box(x, y, w, h, 30, c["paper"], land, **more)
    s.box(x, y + 30, 14, h - 60, 7, c["accent"], land, **more)
    seal = both(land, lambda t: {"k": 1.8 - 0.8 * back((t - 0.5) / 0.26), "a": clamp((t - 0.5) / 0.05)})
    s.dot(x + 84, y + 66, 36, c["accent"], both(land, fade(0.45, 0.08)), **more)
    s.line([(x + 66, y + 67), (x + 79, y + 80), (x + 103, y + 52)], 10, c["on_accent"], both(land, trace(0.62, 0.2)), **more)
    for i, wide in enumerate((230, 150)):  # plain lines where a document has its small print
        s.box(x + 144, y + 46 + i * 30, wide, 12, 6, c["ink"], land, 0.18, **more)
    y0, key = y + 128 + em * 0.40, len(rows) - 1
    wide = face("heavy").width(rows[key], em)
    ky = y0 + key * em * 1.1
    s.shape([(x + 50, ky - em * 0.10), (x + 70 + wide, ky - em * 0.16), (x + 64 + wide, ky + em * 0.44), (x + 44, ky + em * 0.48)], c["accent"], both(land, lambda t: {"kx": 1, "a": clamp((t - 0.8) / 0.18)}), 0.55 if director_brand._contrast(c["accent"], c["ink"]) >= 3 else 0.28, **more)
    s.lines(rows, x + 58, y0, em, c["ink"], "heavy", "left", land, 1.1, **more)


def _stamp_down(s):
    """A slip of paper slides in and a rubber stamp with the hook slams onto it."""
    c, hook, (top, low) = s.c, s.words.hook.upper(), _room(s)
    s.enter = "none"
    h = min(420, low - top - 50)
    rows, em = _biggest(hook, "heavy", 660, h - 130, 3, 190, 1.02)
    h = max(230, min(h, (len(rows) - 1) * em * 1.02 + em * 0.8 + 150))
    y, at, tilt = (top + low) / 2, min(0.32, s.d * 0.2), -5
    jolt = lambda t: {"dy": 22 * math.exp(-13 * (t - at - 0.13)) * math.cos(40 * (t - at - 0.13)) if t > at + 0.13 else 0}
    slip = both(lambda t: {"dx": -1000 * (1 - ease(t / 0.3)), "r": 1.5, "a": 1}, jolt)
    pin = {"pivot": (MID, y)}
    s.box(132, y - h / 2 - 4, 816, h + 36, 8, "000000", slip, 0.5, blur=22, **pin)
    s.box(126, y - h / 2 - 16, 828, h + 32, 8, c["paper"], slip, **pin)
    for i in range(int((h - 20) / 46)):  # ruled paper
        s.box(160, y - h / 2 + 24 + i * 46, 760, 3, 1, c["ink"], slip, 0.08, **pin)
    w = max(face("heavy").width(r, em) for r in rows) + 90
    ink = next((x for x in (c["main"], c["accent"]) if director_brand._contrast(x, c["paper"]) >= 3), c["strong"])  # letters this big read at 3 to 1
    fall = max(1.3, min(2.4, 1000 / w))
    down = both(lambda t: {"k": fall - (fall - 1) * clamp((t - at) / 0.13) ** 2, "r": tilt + 5 * (1 - clamp((t - at) / 0.13)), "a": clamp((t - at) / 0.05) * (0.55 if t < at + 0.13 else 1)}, jolt)
    bh = (len(rows) - 1) * em * 1.02 + em * 0.8 + 70
    for pad, thick in ((0, 13), (22, 5)):
        ww, hh = w - 2 * pad, bh - 2 * pad
        s.box(MID - ww / 2, y - hh / 2, ww, hh, 24 - pad * 0.6, ink, down, 0.94, hole=[(thick, thick, ww - 2 * thick, hh - 2 * thick, max(4, 24 - pad * 0.6 - thick))], **pin)
    s.lines(rows, MID, y - _mid(rows, em, 1.02), em, ink, "heavy", "center", down, 1.02, a=0.94, **pin)
    rng = random.Random(7)
    worn = both(lambda t: {"r": tilt, "a": 1 if t >= at + 0.13 else 0}, jolt)

    def specks(p):  # where the rubber missed the paper
        out = []
        for px, py, q in spots:
            out += [(o[0], *(v + (px if i % 2 == 0 else py) for i, v in enumerate(o[1:]))) for o in polygon([(0, q * 0.4), (q * 0.6, 0), (q * 1.5, q * 0.3), (q * 1.2, q), (q * 0.3, q * 1.1)])]
        return out
    spots = [(rng.uniform(0, w), rng.uniform(0, bh), rng.uniform(1.5, 6)) for _ in range(150)]
    s.add(MID - w / 2, y - bh / 2, w, bh, specks, c["paper"], worn, 0.9, **pin)
    for i in range(14):  # dust thrown out by the hit
        turn, far = rng.uniform(0, 2 * math.pi), rng.uniform(60, 190)
        px, py = MID + math.cos(turn) * w * 0.52, y + math.sin(turn) * bh * 0.55
        s.dot(px, py, rng.uniform(4, 10), ink, (lambda dx, dy: lambda t: {"dx": dx * ease((t - at - 0.13) / 0.45), "dy": dy * ease((t - at - 0.13) / 0.45),
              "a": 1 - clamp((t - at - 0.2) / 0.4) if t >= at + 0.13 else 0})(math.cos(turn) * far, math.sin(turn) * far))


HOOKS = {"doodle": (_doodle, 3.2), "zoom": (_zoom, 1.5), "behind": (_behind, 3.2), "slam": (_slam, 3.2), "count": (_count, 3.2), "split": (_split, 3.2), "typeswap": (_typeswap, 3.2),
         "replay": (_replay, 3.2), "bar": (_bar, 3.2), "burst": (_burst, 3.2), "card": (_card, 3.2), "stamp": (_stamp_down, 3.2)}  # none may outlast title_until (3.2 s) in render()


# ---- One file, one filter ----
def _ass_file(path, rows):
    with open(path, "w", encoding="utf-8") as f:
        f.write("[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\n"
                "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n"
                "Style: G,DejaVu Sans,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,1,0,0,7,0,0,0,1\n\n"
                "[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n" + "\n".join(rows) + "\n")
    return f"subtitles=filename='{path}':fontsdir='{DEJAVU}'"


def _wall(source, at, tempdir, index, color, grade):
    """The small screens: eight earlier moments of this same video as one picture, with the middle left for the live one."""
    tw, th, gap = TILE
    x0, y0 = (W - 3 * tw - 2 * gap) / 2, (H - 3 * th - 2 * gap) / 2
    times = [max(0.0, (at - 0.1) * (i + 0.5) / 8) for i in range(8)]
    spots = [(int(x0 + c * (tw + gap)), int(y0 + r * (th + gap))) for r in range(3) for c in range(3) if (r, c) != (1, 1)]
    cmd, graph, last = ["ffmpeg", "-y", "-nostdin", "-v", "error", "-f", "lavfi", "-i", f"color=c=0x{color}:s={W}x{H}:d=1:r=1"], [], "0:v"
    for i, t in enumerate(times):
        cmd += [*ONE_PICTURE, "-ss", f"{t:.2f}", "-t", "0.2", "-i", source]
        look = "".join(f",{g}" for g in grade)
        graph.append(f"[{i + 1}:v]scale={tw}:{th}:force_original_aspect_ratio=increase,crop={tw}:{th}{look},eq=brightness=-0.10:saturation=0.75,setpts=0[s{i}]")
    for i, (x, y) in enumerate(spots):
        graph.append(f"[{last}][s{i}]overlay={x}:{y}[o{i}]")
        last = f"o{i}"
    path = os.path.join(tempdir, f"wall-{index}.png")
    subprocess.run([*cmd, "-filter_complex", ";".join(graph), "-map", f"[{last}]", "-frames:v", "1", path], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120)
    return path


def _picture(moves, walls):
    """Shrink the picture to its place and back: a smaller copy laid over a plain or tiled background. One chain element, like director_recipe.punch_graph."""
    if not moves:
        return None
    on = lambda rows: "+".join(f"between(t,{a:.2f},{b:.2f})" for a, b, *_ in rows)

    def mix(value, whole):
        out = "0"
        for a, b, place, _behind in moves:
            p = f"min(1-pow(1-clip((t-{a:.2f})/0.45,0,1),3),1-pow(1-clip(({b:.2f}-t)/0.34,0,1),3))"
            out += f"+between(t,{a:.2f},{b:.2f})*({whole:.1f}+({value(place):.2f}-{whole:.1f})*{p})"
        return out
    # Outside its times the copy is tiny and unseen, so it costs next to nothing.
    size = f"max(32,trunc(({mix(lambda m: W * m[2], W)})/2)*2)"
    tall = f"max(56,trunc(({mix(lambda m: H * m[2], H)})/2)*2)"
    parts = [f"split[gva][gvb];[gvb]scale=w='{size}':h='{tall}':eval=frame:flags=bilinear[gvs];[gva]"
             + ",".join(f"drawbox=x=0:y=0:w=iw:h=ih:color=0x{color}:t=fill:enable='between(t,{a:.2f},{b:.2f})'" for a, b, _place, color in moves) + "[gv0]"]
    for i, (a, b, path) in enumerate(walls):
        parts.append(f"movie='{path}',format=yuv420p[gw{i}];[gv{i}][gw{i}]overlay=0:0:enable='between(t,{a:.2f},{b:.2f})'[gv{i + 1}]")
    parts.append(f"[gv{len(walls)}][gvs]overlay=x='{mix(lambda m: m[0], 0)}':y='{mix(lambda m: m[1], 0)}':enable='{on(moves)}'")
    return ";".join(parts)


def _works(filters):
    """Try the filters on a blank second first. If FFmpeg refuses them, the video renders without graphics instead of failing."""
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", f"color=c=gray:s={W}x{H}:r=10:d=0.2", "-vf", ",".join(filters), "-f", "null", "-"],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=60)


def graphics(plan, tempdir, *, duration, colors=None, source=None, analysis=None, placement=None, rec=None, idx=0, zoom=1.0, tracked=False, grade=(), hook_end=3.2):
    """{"filters": what to add to the picture, "windows": [(id, start, end)], "first": when the first comes in, "reel": the effects director_reelfx.py still has to draw}. Never raises."""
    try:
        return _graphics(plan, tempdir, duration, colors, source, analysis, placement, rec, idx, zoom, tracked, grade, hook_end)
    except Exception as exc:
        why = getattr(exc, "stderr", None) or exc
        print(f"Graphics unavailable; rendering without them: {(why.decode('utf-8', 'replace') if isinstance(why, bytes) else str(why)).strip()[:300]}")
        return dict(NOTHING)


def _graphics(plan, tempdir, duration, colors, source, analysis, placement, rec, idx, zoom, tracked, grade, hook_end):
    rows, moves, walls, windows, steps, reel = [], [], [], [], {}, []
    c, head = director_brand.palette(colors), face_box(analysis, source, zoom, tracked)
    top = _top(rec)
    for name, a, b, moment in schedule(plan, duration, hook_end):
        words = Words(moment, plan, a, b)
        if (REEL[name][0] if name in REEL else name not in NO_WORDS) and not words.title and not words.items:
            print(f"Graphic skipped ({name} at {a:.1f}s): there are no words for it.")
            continue
        if name in REEL:
            reel.append((name, a, b, words, caption_band(plan, rec, placement, a, b, idx)))
            continue
        steps[name] = steps.get(name, 0) + 1
        try:
            s = Scene(a, b, Place(head, caption_band(plan, rec, placement, a, b, idx), top), words, c, steps[name])
            SCENES[name](s)
            if name == "pullback":
                walls.append((a, b, _wall(source, a, tempdir, len(walls), c["deep"], [g for g in grade if not g.startswith(("noise", "unsharp"))])))
            lines = s.dialogue(1)
        except Exception as exc:  # one bad graphic doesn't take the others with it
            print(f"Graphic skipped ({name} at {a:.1f}s): {str(exc)[:200]}")
            continue
        rows += lines
        if s.picture:
            moves.append((a, b, s.picture, s.behind))
        spot = (0, H) if name in COVERS or s.picture else (s.y, s.y + s.h * s.k)
        windows.append((name, round(a, 2), round(b, 2), spot))
    if not windows:
        return {**NOTHING, "reel": reel, "head": head}
    moving = _picture(moves, walls)
    filters = ([moving] if moving else []) + [_ass_file(os.path.join(tempdir, "graphics.ass"), rows)]
    _works(filters)
    print("Graphics: " + ", ".join(f"{n} {a:.1f}-{b:.1f}s" for n, a, b, _ in windows) + ".")
    return {"filters": filters, "windows": windows, "first": windows[0][1], "head": head, "reel": reel}


def _top(rec):
    """Where words may start: under the story timeline, inside the letterbox, or under the app's own buttons."""
    return (rec or {}).get("top") or (270 if rec and rec["frame"] == "letterbox" else TOP)


def _title_band(plan, rec, placement, end, idx):
    """Where the captions are while the title is up. Captions that live at the top start at the bottom then (title_until in render)."""
    band = caption_band(plan, rec, placement, 0, end, idx)
    if band and band[0] < 700 and band[1] < 900:
        low = H - (int(placement[1]) if placement and placement[0] == 2 else 220 if placement else 200) if rec else 1700
        band = (low - (band[1] - band[0]), low)
    return band


class Opener(list):
    """The opening's filters. `area` is the (top, bottom) its words use, `windows` when each area is taken, and `head` the face, for clear_pops."""
    area, head, windows = (0, H), (290, 430, 790, 960), ()


def hook_opener(effect, plan, tempdir, colors=None, *, analysis=None, source=None, zoom=1.0, tracked=False, until=None, duration=None, grade=(), rec=None, placement=None, idx=0):
    """The drawn opening for this hook, or None to use the plain title."""
    if effect not in HOOKS or not clean(plan.get("hookWord"), 24):
        return None
    try:
        draw, end = HOOKS[effect]
        end = min(end, until) if until else end
        top = _top(rec)
        s = Scene(0, end, Place(face_box(analysis, source, zoom, tracked), _title_band(plan, rec, placement, end, idx), top), Words({}, plan, 0, end), director_brand.palette(colors))
        s.plan, s.tempdir, s.source, s.duration, s.analysis, s.grade, s.film = plan, tempdir, source, duration, analysis, grade, []
        s.known = bool(((analysis or {}).get("face") or {}).get("median"))
        draw(s)
        out = Opener([*s.film, _ass_file(os.path.join(tempdir, "hook.ass"), s.dialogue(1))])
        out.head = s.place.head
        if effect == "doodle":
            out.area = (s.place.top, max(s.place.head[3], s.place.below[1] if s.place.below else 0))
        elif effect not in ("zoom", "split") and not (effect == "replay" and s.film):
            out.area = _room(s)
        busy = getattr(s, "busy", 0)  # a replay fills the frame only until its card leaves
        out.windows = [("hook", 0, busy, (0, H)), ("hook", busy, end, _room(s))] if busy else [("hook", 0, end, out.area)]
        _works(out)
        return out
    except Exception as exc:
        why = getattr(exc, "stderr", None) or exc
        print(f"Drawn hook unavailable; using the plain one: {(why.decode('utf-8', 'replace') if isinstance(why, bytes) else str(why)).strip()[:200]}")
        return None


def clear_pops(ass_path, shown):
    """Move big popped words (the captions file's "Pop" lines) out from under a graphic that is up at the same time.
    With no free place, as on a full-screen card, the word is left out: the card already has the line."""
    if not shown.get("windows") or not os.path.exists(ass_path):
        return
    seconds = lambda x: sum(float(v) * k for v, k in zip(x.split(":"), (3600, 60, 1)))
    out, head, home = [], shown["head"], shown.get("home") or 960
    for line in open(ass_path, encoding="utf-8").read().split("\n"):
        part = line.split(",", 9)
        if line.startswith("Dialogue:") and len(part) == 10 and part[3] == "Pop":
            a, b = seconds(part[1]), seconds(part[2])
            hit = next((w for w in shown["windows"] if a < w[2] and b > w[1]), None)
            if hit:
                free = [y for y in (home, head[1] - 90, 1180, 330) if y >= max(290, shown.get("top") or 0) and (y + 85 < hit[3][0] or y - 85 > hit[3][1]) and (y + 75 < head[1] or y - 75 > head[3] or y == home)]
                if not free:
                    print(f"Popped word left out at {a:.1f}s: a graphic fills the frame then.")
                    continue
                part[9] = re.sub(r"^\{\\an5\\pos\([^)]*\)\}", "", part[9])
                part[9] = f"{{\\an5\\pos(540,{free[0]:.0f})}}" + part[9]
                line = ",".join(part)
        out.append(line)
    open(ass_path, "w", encoding="utf-8").write("\n".join(out))
