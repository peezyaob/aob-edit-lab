#!/usr/bin/env python3
"""A client's own colors in a finished video.

The renderer's fixed gold, burgundy and cream are AOB's. When a render is claimed for a client's commercial,
the server adds `source.palette` {accent, main, text} to the job. No palette means AOB's own video, and then
nothing here changes a single filter.
"""
import re

GOLD, BURGUNDY, CREAM, INK = "0xB89A55", "0x6B2438", "0xF3EBDD", "0x191919"
# The Studio's plain colors for a brand that has none yet (app/src/lib/brands.ts PLAIN).
PLAIN = {"accent": "D9D9D9", "main": "444444", "text": "FFFFFF"}
# Graphics that write AOB's name or its call to action. None do since 2026-12-24: each writes only the video's own words.
SAYS_AOB = set()


def _light(hex6):
    def lin(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (lin(int(hex6[i:i + 2], 16)) for i in (0, 2, 4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _contrast(a, b):
    x, y = sorted((_light(a), _light(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def _ink_on(hex6):
    """Near-black or white, whichever is easier to read on this color."""
    return "191919" if _contrast("191919", hex6) >= _contrast("FFFFFF", hex6) else "FFFFFF"


def colors_of(job):
    """{accent, main, text, on_accent, on_main, pop} as RRGGBB for a client's video, or None for AOB's own."""
    raw = (job.get("source") or {}).get("palette")
    if raw is None:
        return None
    raw = raw if isinstance(raw, dict) else {}
    c = {}
    for key, plain in PLAIN.items():
        m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(raw.get(key) or "").strip())
        c[key] = m.group(1).upper() if m else plain
    # Words sit on dark panels or on the picture with a dark edge, so a dark brand color can't be used for them.
    if _contrast(c["text"], "191919") < 4.5:
        c["text"] = "FFFFFF"
    c["pop"] = c["accent"] if _contrast(c["accent"], "191919") >= 4.5 else "FFFFFF"
    c["on_accent"], c["on_main"] = _ink_on(c["accent"]), _ink_on(c["main"])
    return c


def paint(filters, c):
    """The same filters in the client's colors. One pass, so a client color that equals one of AOB's isn't changed twice."""
    if not c:
        return filters
    to = {
        f"fontcolor={GOLD}": f"fontcolor=0x{c['pop']}", f"fontcolor={INK}": f"fontcolor=0x{c['on_accent']}",
        GOLD: f"0x{c['accent']}", BURGUNDY: f"0x{c['main']}", CREAM: f"0x{c['text']}",
    }
    find = re.compile("|".join(re.escape(k) for k in to))
    return [find.sub(lambda m: to[m.group(0)], f) for f in filters]


def palette(c):
    """The colors the graphics are drawn in (RRGGBB), AOB's or a client's. `deep` is the dark a full card is filled with
    and `strong` a color that reads on paper; both fall back to near-black when the brand's own color can't do it."""
    if c:
        p = {"accent": c["accent"], "main": c["main"], "text": c["text"], "ink": "191919", "on_accent": c["on_accent"], "pop": c["pop"], "paper": c["text"]}
        if _contrast(p["paper"], "191919") < 11:
            p["paper"] = "FFFFFF"
    else:
        p = {"accent": GOLD[2:], "main": BURGUNDY[2:], "text": CREAM[2:], "ink": INK[2:], "on_accent": INK[2:], "pop": GOLD[2:], "paper": CREAM[2:]}
    p["deep"] = p["main"] if _contrast(p["main"], p["text"]) >= 4.5 and _contrast(p["main"], "FFFFFF") >= 4.5 else "191919"
    p["strong"] = p["main"] if _contrast(p["main"], p["paper"]) >= 4.5 else "191919"
    return p


def _tint(hex6, share):
    """This color mixed with white."""
    return "".join(f"{round(int(hex6[i:i + 2], 16) * (1 - share) + 255 * share):02X}" for i in (0, 2, 4))


def on_deep(p, ground="deep"):
    """The palette for things drawn on `deep` (or `ink`). When the accent can't be told from it, a lighter shade of the accent takes its place."""
    if _contrast(p["accent"], p[ground]) >= 2:
        return p
    accent = next((x for x in (_tint(p["accent"], 0.6), p["text"]) if _contrast(x, p[ground]) >= 3), "FFFFFF")
    return {**p, "accent": accent, "on_accent": _ink_on(accent)}


def edge(p):
    """`deep` as a frame on `ink`, a lighter grey when a near-black brand would make the frame disappear."""
    return p["deep"] if _contrast(p["deep"], p["ink"]) >= 1.2 else _tint(p["ink"], 0.18)


def without_aob(plan, c):
    """A client's plan without any graphic that writes AOB's own words."""
    if not c:
        return plan
    def ours(x):
        return str(x or "").lower() in SAYS_AOB
    return {**plan, "visuals": [v for v in (plan.get("visuals") or []) if not ours(v)],
            "moments": [m for m in (plan.get("moments") or []) if not (isinstance(m, dict) and ours(m.get("visual")))]}


def ass(hex6):
    """RRGGBB as a subtitle color (&H00BBGGRR)."""
    return f"&H00{hex6[4:6]}{hex6[2:4]}{hex6[0:2]}"
