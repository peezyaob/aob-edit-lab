"""Exact per-version recipes (owner, 2026-12-22: "each of the 3 versions very unique and different").

The AI Director gives each version a role (clean, hype, cinematic) and a recipe of exact values
(supabase/functions/aob-ai-director/recipe.ts). This module turns those values into FFmpeg filters
and an ASS caption file. Plans without a recipe never reach here and render exactly as before.

Times in a plan are seconds of the source the renderer reads (after pause cuts are remapped), and
every filter here runs before the speed change, so they line up with the words.
"""
import os

ROLES = ("clean", "hype", "cinematic")
DEFAULTS = {
    "clean": {"look": "natural", "frame": "border", "captions": "lower-clean", "captionSize": "small",
              "captionColor": "cream", "pace": "steady", "camera": "drift", "transition": "cut"},
    "hype": {"look": "punchy", "frame": "full", "captions": "word-pop", "captionSize": "large",
             "captionColor": "gold", "pace": "fast", "camera": "punch", "transition": "flash"},
    "cinematic": {"look": "film", "frame": "letterbox", "captions": "film-subtitle", "captionSize": "medium",
                  "captionColor": "cream", "pace": "calm", "camera": "handheld", "transition": "black"},
}
CHOICES = {
    "look": ("natural", "warm", "punchy", "cool", "film", "mono", "golden", "night"),
    "frame": ("full", "border", "letterbox", "signature", "impact", "explainer", "raw"),
    "captions": ("lower-clean", "word-pop", "top-box", "film-subtitle", "none"),
    "captionSize": ("small", "medium", "large"),
    "captionColor": ("white", "cream", "gold"),
    "pace": ("calm", "steady", "fast"),
    "camera": ("steady", "drift", "punch", "handheld"),
    "transition": ("cut", "fade", "flash", "whip", "black"),
}
LOUD = 1.6  # how much bigger a punchline's words are
LETTERBOX = 250  # px of black at the top and the bottom of the 1080x1920 frame


def recipe_of(plan, idx):
    """(role, recipe) when the plan carries a recipe, else (None, None) for the old renderer."""
    raw = plan.get("recipe")
    if not isinstance(raw, dict):
        return None, None
    role = str(plan.get("archetype") or "")
    if role not in ROLES:
        role = ROLES[max(0, min(2, int(idx)))]
    out = dict(DEFAULTS[role])
    for key, allowed in CHOICES.items():
        if str(raw.get(key)) in allowed:
            out[key] = str(raw.get(key))
    return role, out


def _spans(items, types, *, max_len=8.0):
    out = []
    for item in items or []:
        if not isinstance(item, dict) or str(item.get("type")) not in types:
            continue
        try:
            a, b = float(item.get("at")), float(item.get("until"))
        except (TypeError, ValueError):
            continue
        if 0 <= a < b and b - a <= max_len:
            out.append((round(a, 2), round(b, 2), str(item.get("type")), str(item.get("text") or "")))
    return sorted(out)


def _enable(spans):
    return "+".join(f"between(t,{a:.2f},{b:.2f})" for a, b, *_ in spans) or "0"


# ---- Look ----
def look_filters(look, graded=False):
    """Grade per look. A source already match-graded (music videos) gets the colour looks at half strength."""
    k = 0.5 if graded else 1.0
    if look == "warm":
        return [f"colorbalance=rs={0.06*k:.3f}:gs={0.01*k:.3f}:bs={-0.06*k:.3f}:rm={0.03*k:.3f}:bm={-0.03*k:.3f}",
                f"eq=contrast={1+0.05*k:.3f}:saturation={1+0.10*k:.3f}"]
    if look == "punchy":
        return [f"eq=contrast={1+0.18*k:.3f}:saturation={1+0.35*k:.3f}:brightness=0.01", "unsharp=5:5:0.35:5:5:0"]
    if look == "cool":
        return [f"colorbalance=rs={-0.05*k:.3f}:bs={0.07*k:.3f}:rh={-0.02*k:.3f}:bh={0.05*k:.3f}",
                f"eq=contrast={1+0.12*k:.3f}:saturation={1-0.05*k:.3f}"]
    if look == "film":
        # Teal shadows, warm highlights, softer colour, vignette and grain.
        return ["colorbalance=rs=-0.06:bs=0.07:rh=0.08:gh=0.02:bh=-0.06",
                "eq=contrast=1.10:saturation=0.78:gamma=0.97", "vignette=angle=PI/5", "noise=alls=5:allf=t+u"]
    if look == "golden":
        # The new Lab's daytime look: late sun, warm gold, rich skin (2026-12-30).
        return ["colorbalance=rs=0.03:bs=-0.03:rm=0.06:bm=-0.05:rh=0.07:gh=0.01:bh=-0.06",
                "eq=contrast=1.07:saturation=1.08:gamma=1.01", "noise=alls=4:allf=t+u"]
    if look == "night":
        # Its night look: near black, amber light, cold shadows, rich skin.
        return ["colorbalance=rs=-0.04:bs=0.06:rm=0.03:bm=-0.02:rh=0.07:gh=0.01:bh=-0.07",
                "eq=contrast=1.20:brightness=-0.03:saturation=1.04:gamma=0.95", "vignette=angle=PI/5", "noise=alls=6:allf=t+u"]
    if look == "mono":
        return ["hue=s=0", "eq=contrast=1.24:brightness=-0.01", "vignette=angle=PI/4.5", "noise=alls=6:allf=t+u"]
    return [] if graded else ["eq=contrast=1.03:saturation=1.03"]  # natural


#: The Director's mix: the lines and bands each of its styles lays over the whole video. room-cut picks one as the frame.
MIXES = {
    "signature": ["x=56:y=155:w=968:h=5:color=0xB89A55@0.92", "x=56:y=ih-190:w=968:h=2:color=0xF3EBDD@0.55"],
    "impact": ["x=0:y=ih-390:w=iw:h=390:color=0x6B2438@0.74", "x=0:y=ih-398:w=iw:h=8:color=0xB89A55@0.95"],
    "explainer": ["x=0:y=0:w=iw:h=230:color=0x191919@0.76", "x=0:y=225:w=iw:h=5:color=0xB89A55@0.95"],
    "raw": ["x=70:y=70:w=940:h=3:color=0xF3EBDD@0.72"],
}


def frame_filters(frame, bars=LETTERBOX):
    if frame == "letterbox":
        return [f"drawbox=x=0:y=0:w=iw:h={bars}:color=black:t=fill",
                f"drawbox=x=0:y=ih-{bars}:w=iw:h={bars}:color=black:t=fill"]
    if frame == "border":
        return ["drawbox=x=34:y=34:w=iw-68:h=ih-68:color=0xF3EBDD@0.92:t=5",
                "drawbox=x=34:y=34:w=150:h=5:color=0xB89A55@0.98:t=fill"]
    if frame in MIXES:
        return [f"drawbox={box}:t=fill" for box in MIXES[frame]]
    return []


# ---- Camera ----
ZOOM = {"steady": 1.03, "drift": 1.06, "punch": 1.07, "handheld": 1.07}


def camera_offsets(camera, shakes):
    """Extra x and y for the crop: slow drift, a handheld sway, and short shakes on hits."""
    if camera == "drift":
        x, y = "sin(t*0.42)*30", "cos(t*0.31)*18"
    elif camera == "handheld":
        x, y = "(sin(t*1.7)*9+sin(t*3.3)*5)", "(cos(t*1.3)*7+sin(t*2.9)*4)"
    else:
        x, y = "0", "0"
    if shakes:
        en = _enable(shakes).replace(",", "\\,")  # unquoted crop option: commas must be escaped
        x += f"+({en})*sin(t*71)*22"
        y += f"+({en})*cos(t*67)*16"
    return x, y


def auto_punches(role, recipe, plan, analysis, music):
    """Zoom punch-ins the role always has, even when the Director gave few timings.

    hype: every other caption line is punched in (the jump-cut look); for a music video, every other
    shot (the shots are cut on the song's bars). clean: gentle punch-ins on the strongest hits.
    """
    out = []
    if recipe["camera"] == "punch":
        if music:
            shots = sorted(float(s) for s in ((analysis or {}).get("shots") or []) if float(s) > 0)
            edges = list(zip(shots, shots[1:]))
            out += [(a, b, 1.14) for i, (a, b) in enumerate(edges) if i % 2 == 0 and b - a >= 0.5][:80]
        cues = [c for c in plan.get("captionCues") or [] if isinstance(c, dict)]
        if not out and cues:
            for i, c in enumerate(cues[:300]):
                try:
                    a, b = float(c["start"]), float(c["end"])
                except (KeyError, TypeError, ValueError):
                    continue
                if i % 2 == 1 and b - a >= 0.4 and a >= 1:
                    out.append((a, b, 1.14))
        if not out:
            hits = ((analysis or {}).get("hints") or {}).get("zoomAt") or []
            out += [(float(h), float(h) + 1.4, 1.14) for h in hits[:40] if float(h) >= 1]
    elif role == "clean":
        hits = ((analysis or {}).get("hints") or {}).get("zoomAt") or []
        out += [(float(h), float(h) + 2.2, 1.08) for h in hits[:4] if float(h) >= 2]
    return out


def punch_graph(spans, center=(0.5, 0.4)):
    """Zoom punch-ins: the picture itself is enlarged while a zoom lasts, then cut back to the frame.

    Returns one filter-chain element or None. It used to enlarge a second copy of every frame for each
    zoom size, for the whole video, and show it only during the zooms; the frames are the same (2026-12-26).
    """
    if not spans:
        return None
    cx, cy = (min(0.9, max(0.1, float(v))) for v in center)
    levels = {}
    taken = []
    for a, b, zoom in sorted(spans):
        if any(a < pb and b > pa for pa, pb in taken):
            continue  # one zoom at a time
        taken.append((a, b))
        levels.setdefault(round(zoom, 2), []).append((a, b))

    def when(plain, value):
        out = str(plain)
        for zoom, wins in sorted(levels.items()):
            out = f"if({_enable(wins)},{value(int(1080 * zoom) // 2 * 2, int(1920 * zoom) // 2 * 2)},{out})"
        return out
    return (f"scale=w='{when(1080, lambda w, h: w)}':h='{when(1920, lambda w, h: h)}':eval=frame:flags=lanczos,"
            f"crop=1080:1920:'{when(0, lambda w, h: f'{w - 1080}*{cx:.3f}')}':'{when(0, lambda w, h: f'{h - 1920}*{cy:.3f}')}'")


def timed_filters(plan, recipe, music, analysis, parts=None):
    """Mono moments, flashes and gold sweeps from the plan, plus the role's automatic flashes."""
    out = []
    mono = _spans(plan.get("edits"), {"mono"})
    if mono and recipe["look"] != "mono":
        out.append(f"hue=s=0:enable='{_enable(mono)}'")
    flashes = [(a, max(b, a + 0.08)) for a, b, *_ in _spans(plan.get("animations"), {"flash"}, max_len=3)]
    if parts is not None:  # the song's own new parts; a flash on every cut was a strobe
        flashes += parts
    elif music and recipe["transition"] == "flash":
        shots = sorted(float(s) for s in ((analysis or {}).get("shots") or []) if float(s) > 0.5)
        flashes += [(s, s + 0.08) for s in shots[:60]]
    if flashes:
        en = "+".join(f"between(t,{a:.2f},{a + 0.09:.2f})" for a, _ in sorted(flashes))
        out.append(f"drawbox=x=0:y=0:w=iw:h=ih:color=white@0.75:t=fill:enable='{en}'")
    for i, (a, b, *_rest) in enumerate(_spans(plan.get("animations"), {"gold-sweep"}, max_len=3)):
        d = max(0.3, b - a)
        # A gold strip laid over the picture: drawbox cannot move (its `t` is the box's thickness, not time),
        # so the sweep never showed, and FFmpeg 7.1.6 stops the whole render on it (2026-12-23).
        out.append(f"split[gs{i}a][gs{i}b];[gs{i}b]crop=iw:8:0:0,drawbox=x=0:y=0:w=iw:h=ih:color=0xB89A55@0.95:t=fill[gs{i}s];"
                   f"[gs{i}a][gs{i}s]overlay=x='-W+(t-{a:.2f})/{d:.2f}*W*2':y=H*0.70:enable='between(t,{a:.2f},{b:.2f})'")
    return out


def edit_punches(plan):
    out = []
    for a, b, kind, _ in _spans(plan.get("edits"), {"punch-in", "hard-punch"}):
        out.append((a, b, 1.25 if kind == "hard-punch" else 1.12))
    return out


def shakes(plan):
    return [(a, b) for a, b, *_ in _spans(plan.get("animations"), {"shake"}, max_len=1.2)]


# ---- Captions ----
COLORS = {"white": "&H00FFFFFF", "cream": "&H00DDEBF3", "gold": "&H00559AB8"}
SIZES = {
    "lower-clean": {"small": 42, "medium": 50, "large": 60},
    "lyric-line": {"small": 56, "medium": 64, "large": 74, "huge": 104},
    "word-pop": {"small": 70, "medium": 84, "large": 104},
    "top-box": {"small": 40, "medium": 48, "large": 58},
    "film-subtitle": {"small": 40, "medium": 46, "large": 54},
}


def _stamp(value):
    value = max(0.0, value)
    cs = int(round((value % 1) * 100)) % 100
    total = int(value)
    return f"{total // 3600}:{(total % 3600) // 60:02d}:{total % 60:02d}.{cs:02d}"


def _safe(text):
    return str(text).replace("\\", r"\\").replace("{", r"\{").replace("}", r"\}").replace("\n", " ")


def _words(start, end, text):
    """Split one caption line into words, timed by length (Whisper gives lines; this is close enough to read)."""
    words = [w for w in str(text).split() if w]
    if not words:
        return []
    weights = [len(w) + 2 for w in words]
    total, t, out = sum(weights), start, []
    for w, wt in zip(words, weights):
        d = (end - start) * wt / total
        out.append((t, t + d, w))
        t += d
    return out


def caption_file(plan, recipe, tempdir, placement=None, colors=None, title_until=0):
    """An ASS file with the role's caption style and any word-pop animations, or None.

    `colors` (director_brand) are a client's: they replace AOB's burgundy box and gold popped word.
    `recipe["low"]` keeps a top box at the bottom, off a whole clip and the timeline.
    `title_until`: the opening title holds the top of the frame until then, so captions at the top start at the bottom."""
    box, on_box, popped = "&H0038246B", "&H00FFFFFF", "&H00559AB8"
    if colors:
        from director_brand import ass
        box, on_box, popped = ass(colors["main"]), ass(colors["on_main"]), ass(colors["pop"])
    style = recipe["captions"]
    cues = []
    for c in (plan.get("captionCues") or [])[:500]:
        if not isinstance(c, dict):
            continue
        try:
            a, b = float(c.get("start")), float(c.get("end"))
        except (TypeError, ValueError):
            continue
        text = str(c.get("text") or "").strip()
        if text and 0 <= a < b:
            cues.append((a, b, text[:180], bool(c.get("loud"))))
    pops = _spans(plan.get("animations"), {"word-pop"}, max_len=3)
    if (style == "none" or not cues) and not pops:
        return None
    color = COLORS.get(recipe["captionColor"], COLORS["white"])
    if colors:
        color = {"gold": popped, "cream": ass(colors["text"])}.get(recipe["captionColor"], color)
    size = SIZES.get(style, SIZES["lower-clean"]).get(recipe["captionSize"], 48)
    lift = 200
    if placement:
        lift = int(placement[1]) if placement[0] == 2 else 220
    events = []
    if style == "lower-clean":
        line = f"Style: Cap,DejaVu Sans,{size},{color},&H000000FF,&H00191919,&H64000000,{-1 if recipe.get("strong") else 0},0,1,{3 if recipe.get("strong") else 2},1,2,90,90,{lift},1"
        big = "{\\b1\\bord3\\fs%d\\c%s&\\fscx118\\fscy118\\t(0,110,\\fscx100\\fscy100)}" % (round(size * LOUD), popped)  # a punchline (yaps only)
        events = [(a, b, "Cap", big + _safe(t.upper()) if loud else "{\\fad(140,100)}" + _safe(t)) for a, b, t, loud in cues]
    elif style == "lyric-line":
        line = f"Style: Cap,DejaVu Sans,{size},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,1,5,2,2,80,80,{lift + 60},1"
        events = [(a, b, "Cap", _safe(t.upper())) for a, b, t, _ in cues]
    elif style == "word-pop":
        line = f"Style: Cap,DejaVu Sans,{size},{color},&H000000FF,&H00000000,&H80000000,-1,0,1,6,2,2,60,60,{lift + 260},1"
        for a, b, t, _ in cues:
            for wa, wb, w in _words(a, b, t):
                events.append((wa, wb, "Cap", "{\\fscx140\\fscy140\\t(0,90,\\fscx100\\fscy100)}" + _safe(w.upper())))
    elif style == "top-box":
        line = f"Style: Cap,DejaVu Sans,{size},{on_box},&H000000FF,{box},{box},-1,0,3,14,0,8,90,90,330,1"
        low = f"{{\\an2\\pos(540,{1920 - lift})}}"
        events = [(a, b, "Cap", (low if recipe.get("low") or a < title_until else "") + "{\\fad(120,80)}" + _safe(t)) for a, b, t, _ in cues]
    elif style == "film-subtitle":
        # In the lower letterbox bar, serif italic, like a film's subtitles.
        bar = (recipe["bars"] - size - 40 if recipe.get("bars") else LETTERBOX // 2 - size // 2) if recipe["frame"] == "letterbox" and not recipe.get("safe") else lift
        line = f"Style: Cap,DejaVu Serif,{size},{color},&H000000FF,&H00000000,&H00000000,0,-1,1,1,0,2,90,90,{bar},1"
        events = [(a, b, "Cap", "{\\fad(250,200)}" + _safe(t)) for a, b, t, _ in cues]
    else:
        line = "Style: Cap,DejaVu Sans,48,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,1,2,0,2,90,90,200,1"
    pop = f"Style: Pop,DejaVu Sans,128,{popped},&H000000FF,&H00000000,&H80000000,-1,0,1,7,3,5,60,60,0,1"
    home = f"{{\\an5\\pos(540,{recipe['popAt']:.0f})}}" if recipe.get("popAt") else ""  # beside a whole clip, never on it
    for a, b, _kind, text in pops:
        if text:
            events.append((a, b, "Pop", home + "{\\fad(60,120)\\fscx160\\fscy160\\t(0,120,\\fscx100\\fscy100)}" + _safe(text.upper())))
    path = os.path.join(tempdir, "captions.ass")
    with open(path, "w", encoding="utf-8") as f:
        f.write("[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: 0\n\n")
        f.write("[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,"
                "Bold,Italic,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n")
        f.write(line + "\n" + pop + "\n\n")
        f.write("[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n")
        for a, b, name, text in events:
            layer = 1 if name == "Pop" else 0
            f.write(f"Dialogue: {layer},{_stamp(a)},{_stamp(b)},{name},,0,0,0,,{text}\n")
    return f"subtitles=filename='{path}':fontsdir='/usr/share/fonts/truetype/dejavu'"


# ---- Pace and transitions ----
def speed_of(recipe, music, duration):
    if music:
        return 1.0
    speed = 1.07 if recipe["pace"] == "fast" else 1.0
    return 1.0 if duration / speed < 1 else speed


def transition_words(recipe):
    """What director_scenes.transition_name understands for this recipe's transition."""
    return {"cut": "hard cut", "fade": "soft fade", "flash": "flash", "whip": "slide", "black": "fade through black"}[recipe["transition"]]


def keeps_pauses(plan):
    _role, recipe = recipe_of(plan, 0)
    return bool(recipe) and recipe["pace"] == "calm"
