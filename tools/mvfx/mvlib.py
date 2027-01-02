#!/usr/bin/env python3
"""Music video effects library: rebuilds the effects seen in the 5 music videos Peezy sent (Dec 18 2026).

  python3 mvlib.py VIDEO PLAN.json OUT.mp4 --seg selfie_multiclass_256x256.tflite [--start S --end S] [--crf 16]
  python3 mvlib.py --list

PLAN is a list of events, applied in order on each frame:
  [{"fx":"street","at":0,"dur":999}, {"fx":"filmtear","at":12.45,"dur":0.35,"b":60.0}, {"fx":"title_red","at":15,"dur":2.6,"text":"SCAMMER"}]
at = second it starts, dur = how long, k = strength (1 is normal).
b = for transitions, the second of the source to come FROM. The picture always lands back on the song, so lips stay in sync.
Audio is copied untouched.
"""
import argparse, json, os, subprocess, sys
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
FX = {}
def fx(name, kind, src, ask=False, aliases=()):
    def d(f):
        FX[name] = dict(f=f, kind=kind, src=src, ask=ask, doc=(f.__doc__ or "").strip()); return f
    return d

# ---------- helpers ----------
ease = lambda x: 1 - (1 - min(max(x, 0), 1)) ** 3
clip01 = lambda x: min(max(x, 0.0), 1.0)
def aff(img, s=1.0, dx=0, dy=0, rot=0, cx=None, cy=None):
    h, w = img.shape[:2]
    M = cv2.getRotationMatrix2D((w/2 if cx is None else cx, h/2 if cy is None else cy), rot, s); M[0, 2] += dx; M[1, 2] += dy
    return cv2.warpAffine(img, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
def mul(img, k): return cv2.multiply(img, (k,)*4 if np.isscalar(k) else k)
def maskmix(a, b, m):
    """b where m (uint8 HxW) is white, a elsewhere."""
    return cv2.blendLinear(b, a, m.astype(np.float32)/255, 1 - m.astype(np.float32)/255)
def screen(a, b): return cv2.bitwise_not(cv2.multiply(cv2.bitwise_not(a), cv2.bitwise_not(b), scale=1/255))
def zoomblur(img, amt, n=9, cx=None, cy=None):
    acc = np.zeros(img.shape, np.float32)
    for i in range(n): cv2.accumulate(aff(img, 1 + amt*i/(n-1), cx=cx, cy=cy), acc)
    return cv2.convertScaleAbs(acc, alpha=1/n)
def hblur(img, n): return cv2.blur(img, (max(1, int(n)), 1))
def noise1d(n, seed, octs=((9, 1.0), (31, .5), (101, .25), (397, .12))):
    r = np.random.default_rng(seed); x = np.linspace(0, 1, n); y = np.zeros(n)
    for c, a in octs: y += a*np.interp(x, np.linspace(0, 1, c), r.uniform(-1, 1, c))
    return y
def curve(pts): 
    x, y = zip(*pts); return np.clip(np.interp(np.arange(256), x, y), 0, 255).astype(np.uint8)
def sat(img, k):
    g = cv2.cvtColor(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR); return cv2.addWeighted(img, k, g, 1-k, 0)

_tex = {}
def grain(c, amt):
    k = ("g", c.H, c.W)
    if k not in _tex:
        r = np.random.default_rng(3); n = cv2.GaussianBlur(r.normal(0, 1, (c.H+256, c.W+256)).astype(np.float32), (0, 0), .9); _tex[k] = n/n.std()
    r = np.random.default_rng(c.n+11); y, x = r.integers(0, 255, 2); n = _tex[k][y:y+c.H, x:x+c.W]
    return cv2.merge([cv2.convertScaleAbs(n, alpha=amt, beta=0)]*3), n
def add_grain(c, img, amt):
    n = grain(c, amt)[1]; p = cv2.convertScaleAbs(np.maximum(n, 0), alpha=amt); q = cv2.convertScaleAbs(np.maximum(-n, 0), alpha=amt)
    return cv2.subtract(cv2.add(img, cv2.merge([p]*3)), cv2.merge([q]*3))
def dust(c, img, n=14, scratches=2):
    r = np.random.default_rng(c.n//2*7+5); lay = np.zeros((c.H, c.W), np.uint8)
    for _ in range(r.integers(n//2, n)):
        x, y = r.integers(0, c.W), r.integers(0, c.H)
        if r.random() < .3: cv2.ellipse(lay, (int(x), int(y)), (int(r.integers(8, 34)), int(r.integers(6, 22))), int(r.integers(0, 180)), 0, int(r.integers(60, 200)), 200, 1, cv2.LINE_AA)
        else: cv2.circle(lay, (int(x), int(y)), int(r.integers(1, 4)), 220, -1, cv2.LINE_AA)
    for _ in range(scratches):
        x = int(r.integers(0, c.W)); cv2.line(lay, (x, 0), (x+int(r.integers(-6, 6)), c.H), int(r.integers(50, 120)), 1, cv2.LINE_AA)
    return cv2.add(img, cv2.merge([cv2.GaussianBlur(lay, (0, 0), .8)]*3))
def filmbase(c):
    if "fb" not in _tex:
        r = np.random.default_rng(8); w = c.W//2
        t = 150 + 22*cv2.GaussianBlur(r.normal(0, 1, (c.H, w)).astype(np.float32), (0, 0), 1.2)*2 + 16*cv2.resize(r.normal(0, 1, (1, w//6)).astype(np.float32), (w, c.H)) + 30*cv2.resize(r.normal(0, 1, (6, 5)).astype(np.float32), (w, c.H), interpolation=cv2.INTER_CUBIC)
        for _ in range(260): cv2.circle(t, (int(r.integers(0, w)), int(r.integers(0, c.H))), int(r.integers(1, 4)), float(r.choice([70, 245])), -1)
        _tex["fb"] = cv2.merge([np.clip(t*k, 0, 255).astype(np.uint8) for k in (.95, .98, 1.0)])
    return _tex["fb"]

# ---------- looks (whole-frame color) ----------
def night(c, img, bg=.42):
    """Drop the room behind him so he pops like one light on camera."""
    m = cv2.GaussianBlur(cv2.erode(c.mask(), np.ones((3, 3))), (0, 0), 2.6)   # tight edge: a soft one leaves a halo
    b = cv2.LUT(sat(img, .62), curve([(0, 0), (90, 90*bg*.42), (200, 200*bg*.86), (255, 255*min(1, bg*1.4))])); return maskmix(cv2.multiply(b, (1.06, .97, .97, 0)), img, m)
def vignette(c, img, k=.5):
    key = ("v", k)
    if key not in _tex:
        y, x = np.mgrid[-1:1:c.H*1j, -1:1:c.W*1j]; v = np.clip(1 - k*(x*x*.6 + y*y*.6)**1.1, 0, 1); _tex[key] = cv2.merge([(v*255).astype(np.uint8)]*3)
    return cv2.multiply(img, _tex[key], scale=1/255)
def neutral(img):
    """Pull the cream and lavender wash out of a bright room."""
    return cv2.merge([cv2.LUT(ch, curve([(0, 0), (lo, 0), (hi, 250), (255, 255)])) for ch, lo, hi in zip(cv2.split(img), (26, 22, 24), (214, 228, 244))])
@fx("street", "look", "Triple Threat, Hold You Down")
def street(c, img, u, e):
    """Crushed street: blacks crushed, warm light, cool shadows, room dropped dark, natural skin."""
    img = sat(cv2.LUT(neutral(img), curve([(0, 0), (24, 6), (60, 56), (120, 118), (200, 212), (255, 251)])), 1.12)
    img = night(c, img, e.get("bg", .42)); b, g, r = cv2.split(img)
    return vignette(c, cv2.merge([cv2.LUT(b, curve([(0, 7), (80, 76), (255, 222)])), g, cv2.LUT(r, curve([(0, 0), (80, 78), (200, 208), (255, 255)]))]))
@fx("bwstreet", "look", "Hold You Down")
def bwstreet(c, img, u, e):
    """High-contrast black and white."""
    g = cv2.cvtColor(night(c, neutral(img), .5), cv2.COLOR_BGR2GRAY); g = cv2.createCLAHE(1.6, (8, 8)).apply(g)
    return add_grain(c, vignette(c, cv2.merge([cv2.LUT(g, curve([(0, 0), (40, 6), (128, 128), (205, 240), (255, 255)]))]*3)), 4)
@fx("colorpop", "look", "Everybody Shooters Too")
def colorpop(c, img, u, e):
    """Everything goes cold gray except one color, which goes rich. hue: center on OpenCV's 0-180 wheel (default red)."""
    img = cv2.LUT(neutral(img), curve([(0, 0), (30, 4), (120, 104), (200, 205), (255, 250)])); h = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    d = np.abs(((h[..., 0].astype(np.int16) - e.get("hue", 176) + 90) % 180) - 90)
    keep = (np.clip((e.get("width", 12)-d)/5, 0, 1)*np.clip((h[..., 1].astype(np.float32)-70)/50, 0, 1)*255).astype(np.uint8)
    keep = cv2.bitwise_and(cv2.GaussianBlur(cv2.morphologyEx(keep, cv2.MORPH_OPEN, np.ones((3, 3))), (0, 0), 3), c.mask())
    cool = sat(img, .28); b, g, r = cv2.split(cool); cool = cv2.merge([cv2.add(b, 5), g, cv2.subtract(r, 3)])
    hot = sat(img, 2.0); return vignette(c, night(c, maskmix(cool, hot, keep), .36))
def sidelight(c, img, k=1.0, left=(215, 40, 235), right=(205, 185, 30)):
    """Two small colored lights, one on each side, falling off toward the middle."""
    if "sl" not in _tex: x = np.linspace(0, 1, c.W, dtype=np.float32)[None]; _tex["sl"] = [np.repeat(q, c.H, 0) for q in (np.clip(1-x/.62, 0, 1)**.8, np.clip((x-.38)/.62, 0, 1)**.8)]
    l = cv2.LUT(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), curve([(0, 0), (60, 70), (140, 190), (255, 255)])); out = img
    for w, col in zip(_tex["sl"], (left, right)): tint = cv2.merge([cv2.multiply(l, q/255) for q in col]); out = cv2.blendLinear(out, tint, 1-w*k*.82, w*k*.82)
    return out
@fx("splitlight", "look", "3 AM In Oakland")
def splitlight(c, img, u, e):
    """Split light: magenta on one side of him, teal on the other, room near black."""
    return vignette(c, sidelight(c, night(c, cv2.LUT(neutral(img), curve([(0, 0), (30, 6), (120, 112), (255, 250)])), .30)), .55)
@fx("coldflash", "look", "3 AM In Oakland")
def coldflash(c, img, u, e):
    """Cold flash: harsh icy light, blown highlights, deep blacks, almost no color."""
    i = sat(cv2.LUT(neutral(img), curve([(0, 0), (38, 4), (100, 128), (165, 238), (255, 255)])), .34); b, g, r = cv2.split(i); i = cv2.merge([cv2.LUT(b, curve([(0, 8), (128, 138), (255, 250)])), cv2.LUT(g, curve([(0, 5), (128, 136), (255, 255)])), cv2.LUT(r, curve([(0, 0), (128, 112), (255, 242)]))]); return add_grain(c, vignette(c, i, .6), 3)
@fx("colorroom", "look", "Need Love")
def colorroom(c, img, u, e):
    """Color room: the whole room turns one loud color, he stays natural. colors = list of [b, g, r], one per beat group."""
    C = e.get("colors", [[22, 62, 236], [48, 226, 112]]); col = C[min(len(C)-1, int(u/max(e["dur"], 1e-3)*len(C)))]; me = street(c, img, u, dict(bg=1)); l = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY); s = cv2.resize(cv2.GaussianBlur(cv2.resize(l, None, fx=.125, fy=.125), (0, 0), 7), (c.W, c.H))
    l = cv2.LUT(cv2.addWeighted(s, .62, l, .38, 0), curve([(0, 20), (110, 130), (215, 235), (255, 255)])); hi = cv2.subtract(l, 205)
    bg = cv2.merge([cv2.add(cv2.multiply(l, q/255), cv2.multiply(hi, .8)) for q in col]); m = cv2.GaussianBlur(cv2.erode(c.mask(), np.ones((3, 3))), (0, 0), 2.2)
    sp = cv2.resize(cv2.GaussianBlur(cv2.resize(cv2.bitwise_not(c.mask()), None, fx=.125, fy=.125), (0, 0), 5), (c.W, c.H)); hsv = me.max(2)[c.mask() > 200]; me = cv2.convertScaleAbs(me, alpha=float(np.clip(92/max(1, hsv.mean()), 1, 2.1)) if hsv.size else 1); me = cv2.add(me, cv2.merge([cv2.multiply(sp, q/255*.10) for q in col])); return vignette(c, maskmix(bg, me, m), .45)
@fx("redthreat", "look", "Need Love")
def redthreat(c, img, u, e):
    """Red threat: everything drops to dark red and black. Use it for a beat or two."""
    l = cv2.cvtColor(neutral(img), cv2.COLOR_BGR2GRAY); m = cv2.GaussianBlur(c.mask(), (0, 0), 2); wall = np.full_like(img, (14, 2, 128)); me = cv2.merge([cv2.multiply(l, .05), cv2.multiply(l, .03), cv2.LUT(l, curve([(0, 10), (90, 36), (180, 130), (255, 230)]))]); return vignette(c, maskmix(wall, me, m), .7)
@fx("nighttape", "look", "3 AM In Oakland")
def nighttape(c, img, u, e):
    """Night tape: magenta light from one side, teal from the other, black room, soft picture, 16mm grain and scratches."""
    img = sidelight(c, night(c, sat(neutral(img), .95), .30), e.get("k", .8))
    return dust(c, add_grain(c, cv2.GaussianBlur(img, (0, 0), 1.2), 6), 8, 1)
@fx("washed", "look", "Hold You Down")
def washed(c, img, u, e):
    """Washed film: blacks lifted to soft gray, gentle S-curve, light grain."""
    img = sat(cv2.LUT(neutral(img), curve([(0, 34), (60, 62), (128, 130), (200, 206), (255, 238)])), .86)
    return add_grain(c, cv2.GaussianBlur(img, (0, 0), .8), 4)

# ---------- time ----------
@fx("shot", "time", "base of every video")
def shot(c, t, u, e):
    """Cutaway shot: shows the source from second b for a moment, then comes back in sync."""
    return e["b"] + u
@fx("ramp", "time", "Zilla Huntin, Triple Threat, Hold You Down, 3 AM In Oakland")
def ramp(c, t, u, e):
    """Speed ramp: drops to 45 percent, then snaps fast and lands back on the song."""
    d = e["dur"]; a = d*.72; s = .45; r = (d - s*a)/(d - a)
    return e["at"] + (s*u if u < a else s*a + r*(u-a))
@fx("stutter", "time", "Everybody Shooters Too")
def stutter(c, t, u, e):
    """Stutter ramp: jumps back, races at 300 percent for 5 frames, lands at 110 percent scale with a small shake."""
    n = 5/c.fps; c.post.append(lambda i, q=u: i if q < n or q > n+.3 else aff(i, 1+.10*(1-(q-n)/.3), *(6*(1-(q-n)/.3)*np.array([np.sin(q*90), np.cos(q*71)]))))
    return t - 2*n + 2*u if u < n else t
@fx("slowinsert", "time", "3 AM In Oakland")
def slowinsert(c, t, u, e):
    """Slow-mo detail: cuts to a tight shot of what the line names at 40 percent speed. x, y, z pick the crop."""
    z = e.get("z", 2.6); x, y = e.get("x", .5)*c.W, e.get("y", .5)*c.H
    def f(i, q=u):
        s = z*(1+.04*q); w, h = c.W/s, c.H/s; M = np.float32([[s, 0, -s*(x-w/2)], [0, s, -s*(y-h/2)]])
        i = cv2.warpAffine(i, M, (c.W, c.H), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT); return cv2.addWeighted(i, 1.5, cv2.GaussianBlur(i, (0, 0), 3), -.5, 0)
    c.pre.append(f); return e["b"] + .4*u

@fx("boomerang", "time", "10 Best Music Video Effects (link 3)")
def boomerang(c, t, u, e):
    """Back and forth: the move plays forward, backward and forward again, then lands back on the song."""
    d = e["dur"]/3; i = int(u/d); q = u-i*d; return e["at"]+2*d+(q if i != 1 else d-q)

# ---------- moves ----------
@fx("bounce", "move", "10 Best Music Video Effects (link 3)")
def bounce(c, img, u, e):
    """Camera bounce: slams in to 150 percent and back out in 5 frames, with motion blur."""
    p = clip01(u/e["dur"]); z = lambda q: 1+.5*e.get("k", 1)*np.sin(np.pi*clip01(q)); a, b = z(p-.12), z(p+.12); acc = np.zeros(img.shape, np.float32)
    for k in np.linspace(a, b, 7): cv2.accumulate(aff(img, k, cy=c.H*.42), acc)
    return cv2.convertScaleAbs(acc, alpha=1/7)
@fx("camflash", "move", "10 Best Music Video Effects (link 3)", ask=True)
def camflash(c, img, u, e):
    """Camera flash: a frozen copy of the frame, blown up to 150 percent, flashes over him and fades in 5 frames."""
    st = c.state(e); st.setdefault("s", aff(img, 1.5, cy=c.H*.42)); return screen(img, cv2.multiply(st["s"], .9*clip01(1-u/e["dur"])))
@fx("flicker", "move", "10 Best Music Video Effects (link 3)", ask=True)
def flicker(c, img, u, e):
    """Flicker: every other frame swaps. mode = black, mirror (flipped copy) or zoom (bigger copy)."""
    if int(u*c.fps+.5) % 2 == 0: return img
    return {"black": lambda: np.zeros_like(img), "mirror": lambda: img[:, ::-1].copy(), "zoom": lambda: aff(img, 1.35, c.W*.06, cy=c.H*.4)}[e.get("mode", "black")]()
@fx("punch", "move", "all five")
def punch(c, img, u, e):
    """Punch-in: jumps to 115 percent on the hit (130 on the hardest) and eases back."""
    return aff(img, 1+.15*e.get("k", 1)*(1-ease(u/e["dur"])), cy=c.H*.4)
@fx("shake", "move", "Zilla Huntin, Triple Threat, Everybody Shooters Too")
def shake(c, img, u, e):
    """Bass shake: 20 px kick with a little twist, gone in a quarter second."""
    a = e.get("k", 1)*(1-clip01(u/e["dur"]))**2; q = e["at"]*7+u*c.fps
    return aff(img, 1+.045*a, 20*a*np.sin(q*2.3), 22*a*np.cos(q*2.9), .9*a*np.sin(q*1.7))
@fx("expo", "move", "Zilla Huntin")
def expo(c, img, u, e):
    """Hot pop: the light blows out warm on the hit and falls back in a third of a second."""
    a = e.get("k", 1)*(1-ease(u/e["dur"])); hot = cv2.LUT(img, curve([(0, 0), (40, 30), (110, 210), (160, 255), (255, 255)])); hot = cv2.multiply(hot, (.72, .93, 1.06, 0))
    return cv2.addWeighted(img, 1-a, hot, a, 0)

# ---------- transitions (come from source second b, land on the song at the end) ----------
@fx("flash", "transition", "all five", ask=True)
def flash(c, img, u, e):
    """Flash frame: one white frame, one at 55 percent, one at 20."""
    a = [.95, .55, .2, 0][min(3, int(round(u*c.fps)))]; return cv2.addWeighted(img, 1-a, np.full_like(img, 255), a, 0)
@fx("zoomcut", "transition", "Triple Threat, Hold You Down, Everybody Shooters Too, Zilla Huntin")
def zoomcut(c, img, u, e):
    """Zoom-blur: the old shot rushes forward, the new one settles out of the blur."""
    p = u/e["dur"]
    return zoomblur(aff(c.look(c.other(e, u)), 1+1.1*p*p), .55*p) if p < .45 else zoomblur(aff(img, 1+.35*(1-ease((p-.45)/.55))), .5*(1-ease((p-.45)/.55)))
@fx("whip", "transition", "Hold You Down")
def whip(c, img, u, e):
    """Whip pan: both shots slide through on one smear."""
    p = clip01(u/e["dur"]); q = p*p*(3-2*p); o = c.look(c.other(e, u)); x = int(q*c.W)
    wide = np.hstack([o, img])[:, x:x+c.W]; return hblur(wide, 1+300*np.sin(np.pi*p))
@fx("glitch", "transition", "3 AM In Oakland, Hold You Down", ask=True)
def glitch(c, img, u, e):
    """Glitch: red and cyan pull apart, slices jump sideways, old and new shot flicker."""
    f = int(round(u*c.fps)); N = max(1, int(e["dur"]*c.fps)); r = np.random.default_rng(f+int(e["at"]*100)); a = 1-f/N
    i = (c.look(c.other(e, u)) if f < N*.6 and f % 3 != 1 else img).copy(); s = int(26*a+3)
    b, g, rr = cv2.split(i); i = cv2.merge([np.roll(b, -s, 1), np.roll(g, -s//3, 1), np.roll(rr, s, 1)])
    for _ in range(int(7*a)+1):
        y = int(r.integers(0, c.H-80)); h = int(r.integers(8, 90)); i[y:y+h] = np.roll(i[y:y+h], int(r.integers(-170, 170)*a), 1)
    return i
@fx("ghost", "transition", "3 AM In Oakland, Hold You Down")
def ghost(c, img, u, e):
    """Ghost dissolve: both shots smear and melt through each other."""
    p = clip01(u/e["dur"]); o = c.look(c.other(e, u)); m = cv2.addWeighted(o, 1-p, img, p, 0); st = c.state(e)
    st["a"] = m.astype(np.float32) if "a" not in st else cv2.addWeighted(st["a"], .84, m.astype(np.float32), .16, 0)
    k = np.sin(np.pi*min(1, p*1.02))**.6; return cv2.addWeighted(m, 1-.85*k, aff(cv2.convertScaleAbs(st["a"]), 1+.05*k), .85*k, 0)
@fx("filmtear", "transition", "Everybody Shooters Too")
def filmtear(c, img, u, e):
    """Film tear: a strip of raw film with torn white edges rips across and leaves the new shot behind it."""
    p = clip01(u/e["dur"]); q = p*p*(3-2*p); f = int(u*c.fps)//2; W, H = c.W, c.H; o = hblur(c.look(c.other(e, u)), 1+90*q)
    x1 = W*1.02 - q*W*1.42; w = W*.34; yy = np.arange(H)
    L = (x1 + 46*noise1d(H, f*3+1))[:, None]; R = (x1 + w + 60*noise1d(H, f*3+2))[:, None]; X = np.arange(W)[None]
    i = np.where((X > R)[..., None], hblur(img, 1+110*(1-p)), o); fb = filmbase(c); s = int((c.n*137) % (fb.shape[1]-int(w)-140)) if fb.shape[1] > w+150 else 0
    strip = (X >= L) & (X <= R); tx = np.take(fb, (X[0]-int(x1)+s) % fb.shape[1], axis=1)
    i = np.where(strip[..., None], cv2.addWeighted(tx, .86, i.astype(np.uint8), .14, 0), i).astype(np.uint8)
    ed = np.zeros((H, W), np.uint8)
    for E, sd, d in ((L, 5, 1), (R, 9, -1)):
        t = (16 + 34*np.abs(noise1d(H, f*3+sd)))[:, None]; ed[(X > E-t*(d < 0)-3) & (X < E+t*(d > 0)+3)] = 245
    i = cv2.add(i, cv2.merge([cv2.GaussianBlur(ed, (0, 0), 1.1)]*3)); g = cv2.GaussianBlur(cv2.resize(ed, None, fx=.125, fy=.125), (0, 0), 9)
    return dust(c, cv2.add(i, cv2.merge([cv2.resize(g, (W, H))]*3)), 18, 2)
@fx("slit", "transition", "3 AM In Oakland")
def slit(c, img, u, e):
    """Slit reveal: only a thin strip of picture on black, then it snaps open on the beat. open = second it opens."""
    o = e.get("open", e["dur"]*.5); h = .13/2 if u < o else .065+.435*ease((u-o)/.2); out = np.zeros_like(img); a, b = int(c.H*(.5-h)), int(c.H*(.5+h)); out[a:b] = img[a:b]; return out
@fx("burn", "transition", "Everybody Shooters Too", ask=True)
def burn(c, img, u, e):
    """Light burn: film light leaks in white, gold and red from the top and eats the cut."""
    p = clip01(u/e["dur"]); a = np.sin(np.pi*p)**.7; i = c.look(c.other(e, u)) if p < .5 and "b" in e else img
    y, x = np.mgrid[0:1:68j, 0:1:120j]; d = y*1.15 + .18*np.sin(x*5+c.n*.5) - 1.25*a + .1
    g = np.clip(1-d, 0, 1)**2.2; lk = np.dstack([g*np.clip(.9-1.3*y+.35*x, 0, 1), g*np.clip(1.1-.9*y-.55*x*y*2, 0, 1), np.clip(g*1.5, 0, 1)])
    return screen(i, cv2.resize((np.clip(lk*a*1.25, 0, 1)*255).astype(np.uint8), (c.W, c.H), interpolation=cv2.INTER_CUBIC))

def defoc(img, r):
    """Lens blur: real out-of-focus discs, not a smear."""
    if r < 1: return img
    s = cv2.resize(img, None, fx=.25, fy=.25, interpolation=cv2.INTER_AREA).astype(np.float32); s = (s/255)**2.6; k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(r/4)*2+1,)*2).astype(np.float32); s = cv2.filter2D(s, -1, k/k.sum(), borderType=cv2.BORDER_REFLECT)
    return cv2.resize((np.clip(s, 0, 1)**(1/2.6)*255).astype(np.uint8), (img.shape[1], img.shape[0]), interpolation=cv2.INTER_CUBIC)
@fx("defocus", "transition", "3 AM In Oakland")
def defocus(c, img, u, e):
    """Out of focus cut: the lens racks all the way out, the shot changes while it's soft, then it pulls back in."""
    p = clip01(u/e["dur"]); return defoc(c.look(c.other(e, u)) if p < .5 else img, 78*np.sin(np.pi*p)**1.3)
@fx("sprocket", "transition", "found while matching", ask=True)
def sprocket(c, img, u, e):
    """Film run-out: the frame burns white with the film's sprocket hole showing, red at the bottom."""
    a = e.get("k", 1)*clip01(1-u/e["dur"])**1.3; i = cv2.addWeighted(cv2.LUT(img, curve([(0, 90), (70, 215), (140, 255), (255, 255)])), a, img, 1-a, 0); y = np.linspace(0, 1, c.H, dtype=np.float32)[:, None, None]
    i = np.clip(i+a*(120*(1-y)*np.float32([1, 1, 1])+np.clip(y-.55, 0, 1)*np.float32([-210, -210, 60])), 0, 255).astype(np.uint8); o = i.copy(); x0, y0, x1, y1 = int(c.W*.045), int(c.H*.36), int(c.W*.115), int(c.H*.64); r = 30
    for a1, b1 in (((x0+r, y0), (x1-r, y1)), ((x0, y0+r), (x1, y1-r))): cv2.rectangle(o, a1, b1, (16, 14, 18), -1)
    for q in ((x0+r, y0+r), (x1-r, y0+r), (x0+r, y1-r), (x1-r, y1-r)): cv2.circle(o, q, r, (16, 14, 18), -1, cv2.LINE_AA)
    return cv2.addWeighted(o, min(1, a*1.6), i, 1-min(1, a*1.6), 0)
@fx("xray", "transition", "INSANE Music Video Effects with AI (link 1)")
def xray(c, img, u, e):
    """X-ray cut: the old shot turns to X-ray, flips to negative on the cut, and the new shot comes out of X-ray."""
    f = int(u*c.fps+.5); n = max(1, int(round(e["dur"]*c.fps/4))); i = c.look(c.other(e, u)) if f < 2*n else img; g = cv2.GaussianBlur(cv2.cvtColor(c.raw if f >= 2*n else c.other(e, u), cv2.COLOR_BGR2GRAY), (0, 0), 1.2)
    d = cv2.subtract(255, cv2.createCLAHE(3, (6, 6)).apply(g)).astype(np.float32); s = cv2.GaussianBlur(g, (0, 0), 7).astype(np.float32); edge = np.abs(g-s)*3.4; x = np.clip((d*.62+edge-34)*1.25, 0, 255); x = cv2.add(x.astype(np.uint8), cv2.GaussianBlur(np.clip(edge, 0, 255).astype(np.uint8), (0, 0), 6))
    x = cv2.LUT(x, curve([(0, 0), (70, 16), (170, 150), (255, 255)])); film = cv2.merge([cv2.LUT(x, curve([(0, 24), (255, 255)])), cv2.LUT(x, curve([(0, 10), (150, 150), (255, 250)])), cv2.LUT(x, curve([(0, 2), (150, 112), (255, 238)]))])
    return [film, cv2.subtract(255, film), film, cv2.addWeighted(film, .45, img, .55, 0)][min(3, f//n)]
@fx("flip", "move", "found while matching")
def flip(c, img, u, e):
    """Camera flip: the picture spins upside down on the hit, holds, and spins back."""
    d = e["dur"]; q = .2; p = ease(u/q) if u < d-q else 1-ease((u-d+q)/q); mv = min(u, d-u) < q; i = aff(img, 1+.55*np.sin(np.pi*p), rot=180*p)
    if mv:
        acc = np.zeros(img.shape, np.float32)
        for k in range(7): cv2.accumulate(aff(img, 1+.55*np.sin(np.pi*p), rot=180*p+(k-3)*5*np.sin(np.pi*p)), acc)
        i = cv2.convertScaleAbs(acc, alpha=1/7)
    return i

# ---------- frame styles ----------
@fx("widescreen", "frame", "3 AM In Oakland, Need Love")
def widescreen(c, img, u, e):
    """Widescreen bars: 2.39 movie bars slide in and stay."""
    h = int((c.H-c.W/2.39)/2*ease(u/.25)); o = img.copy(); o[:h] = 0; o[c.H-h:] = 0; return o
@fx("oldtv", "frame", "Hold You Down")
def oldtv(c, img, u, e):
    """Square frame: a clean 4:3 picture with black sides. x = where he stands, 0 to 1."""
    w = int(c.H*4/3); x = int(np.clip(e.get("x", .5)*c.W-w/2, 0, c.W-w)); o = np.zeros_like(img); a = (c.W-w)//2; o[:, a:a+w] = img[:, x:x+w]; return o
@fx("double", "frame", "Hold You Down, Zilla Huntin")
def double(c, img, u, e):
    """Double exposure: a second shot floats over this one. b = the second it comes from."""
    d = e["dur"]; k = .62*min(1, u/.25, (d-u)/.25); o = cv2.LUT(aff(c.look(c.other(e, u)), 1.25+.08*u/d), curve([(0, 0), (40, 6), (160, 170), (255, 255)])); return screen(cv2.multiply(img, 1-.22*k), cv2.multiply(o, k))
@fx("rush", "frame", "Hold You Down")
def rush(c, img, u, e):
    """Rush: the room streaks past him while he stays sharp."""
    a = e.get("k", 1)*(1-ease(u/e["dur"])*.85); m = cv2.GaussianBlur(c.mask(), (0, 0), 3); ys, xs = np.where(cv2.resize(m, None, fx=.05, fy=.05) > 128); cx, cy = (xs.mean()*20, ys.mean()*20) if len(xs) else (c.W/2, c.H/2); return maskmix(zoomblur(img, .55*a, 12, cx, cy), img, m)
@fx("filmedge", "frame", "Everybody Shooters Too")
def filmedge(c, img, u, e):
    """Raw film edge: a torn strip of film rides the side of the frame with pink light bleeding off it."""
    f = c.n//3; H, W = c.H, c.W; r = np.random.default_rng(f); w = W*(.20+.015*r.normal()); E = (w+34*noise1d(H, f%7*3+1))[:, None]; X = np.arange(W)[None]; fb = filmbase(c); tx = np.take(fb, (np.arange(W)+int(r.integers(0, 300))) % fb.shape[1], axis=1)
    bl = (np.clip(1-(X-E)/(W*.16), 0, 1)**2*(X >= E)).astype(np.float32); i = screen(img, np.dstack([bl*92, bl*52, bl*175]).astype(np.uint8)); mix = cv2.addWeighted(cv2.multiply(tx, (.94, .86, 1.04, 0)), .78, img, .30, 0); i = np.where((X < E)[..., None], mix, i).astype(np.uint8)
    ed = np.where(np.abs(X-E) < (5+14*np.abs(noise1d(H, f%7*3+2)))[:, None], 235, 0).astype(np.uint8); return dust(c, cv2.add(i, cv2.merge([cv2.GaussianBlur(ed, (0, 0), 1.2)]*3)), 14, 3)
@fx("colorshift", "frame", "10 Best Music Video Effects (link 3)")
def colorshift(c, img, u, e):
    """Color shift: the lights roll through the color wheel in time with the song while his skin stays close to natural."""
    h = cv2.cvtColor(img, cv2.COLOR_BGR2HSV); H, S, V = cv2.split(h); s = int(180*e.get("turns", 1)*u/e["dur"]) % 180; H = ((H.astype(np.int16)+s) % 180).astype(np.uint8); o = cv2.cvtColor(cv2.merge([H, cv2.LUT(S, curve([(0, 0), (60, 110), (255, 255)])), V]), cv2.COLOR_HSV2BGR); m = cv2.multiply(cv2.GaussianBlur(c.mask(), (0, 0), 2), e.get("skin", .62)); return maskmix(o, img, m)
@fx("lightning", "frame", "Everybody Shooters Too", ask=True)
def lightning(c, img, u, e):
    """Lightning: the room pops cold white twice, fast, then falls back to dark."""
    f = int(u*c.fps+.5); a = {0: .9, 1: .35, 2: 0, 3: 1, 4: .7, 5: .5, 6: .32, 7: .2, 8: .1}.get(f, 0); hot = cv2.multiply(cv2.LUT(c.raw, curve([(0, 10), (80, 150), (160, 245), (255, 255)])), (1.0, .93, .84, 0)); return cv2.addWeighted(img, 1-a, hot, a, 0)
@fx("filmgate", "frame", "Everybody Shooters Too, 3 AM In Oakland")
def filmgate(c, img, u, e):
    """Film gate: rounded 4:3 film window on black with jitter, scratches and a bit of edge light."""
    r = np.random.default_rng(c.n//2); W, H = c.W, c.H; h = int(H*.97); w = int(h*4/3); k = 1.0
    j = img[:, (W-w)//2:(W-w)//2+w]; j = cv2.resize(j, (w, h)); j = dust(type("C", (), dict(H=h, W=w, n=c.n)), cv2.GaussianBlur(j, (0, 0), 1), 16, 3)
    lk = np.zeros((1, 40, 3), np.float32); lk[0, :12] = np.linspace(1, 0, 12)[:, None]*np.float32([40, 26, 70]); j = cv2.add(j, cv2.resize(lk, (w, h)).astype(np.uint8))
    m = np.zeros((h*2, w*2), np.uint8); q = 84; cv2.rectangle(m, (q, 0), (w*2-q, h*2), 255, -1); cv2.rectangle(m, (0, q), (w*2, h*2-q), 255, -1)
    for a in ((q, q), (w*2-q, q), (q, h*2-q), (w*2-q, h*2-q)): cv2.circle(m, a, q, 255, -1)
    m = cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA); out = np.zeros_like(img); x0 = (W-w)//2; y0 = (H-h)//2; out[y0:y0+h, x0:x0+w] = maskmix(np.zeros_like(j), j, m)
    M = np.float32([[1, 0, r.normal(0, 2.2)], [0, 1, r.normal(0, 4.5)]]); return cv2.warpAffine(out, M, (W, H))
@fx("projector", "frame", "saved film recipe")
def projector(c, img, u, e):
    """Projector strip: the picture runs past like film with sprocket holes, then locks."""
    d = e["dur"]; W, H = c.W, c.H; h = int(H*.80); w = int(h*4/3); gap = int(H*.05); j = cv2.resize(img[:, (W-int(H*4/3))//2:(W+int(H*4/3))//2], (w, h)); cell = h+gap
    run = 3.2*max(0, 1-u/(d*.55))**2; off = (run % 1)*cell + np.random.default_rng(c.n).normal(0, 2)
    m = int(W*.055); S = np.full((H+2*cell, w+2*m, 3), 14, np.uint8)
    for k in range(-1, 3):
        y = int((H-h)/2 + cell + k*cell)
        if y+h <= S.shape[0] and y >= 0: S[y:y+h, m:m+w] = j
    for k in range(0, S.shape[0], cell//5):
        for x in (m//2-16, m+w+m//2-16): cv2.rectangle(S, (x, k+14), (x+34, k+14+46), (205, 212, 216), -1, cv2.LINE_AA)
    y = int(np.clip(cell-off, 0, S.shape[0]-H)); v = S[y:y+H]
    if run > .02: v = cv2.blur(v, (1, max(1, int(140*min(1, run)))))
    out = np.zeros_like(img); x = (W-v.shape[1])//2; out[:, x:x+v.shape[1]] = v; return dust(c, out, 10, 2)
@fx("mirror", "frame", "Triple Threat")
def mirror(c, img, u, e):
    """Mirror: the frame splits down the middle and reflects. x = where he stands, 0 to 1."""
    w = c.W//2; x = int(np.clip(e.get("x", .5)*c.W-w*.55, 0, c.W-w)); l = aff(img, 1+.05*u)[:, x:x+w]; return np.hstack([l, l[:, ::-1]])
@fx("film16", "frame", "3 AM In Oakland, Everybody Shooters Too")
def film16(c, img, u, e):
    """16mm film: grain, dust, hairs, scratches and a slight weave."""
    r = np.random.default_rng(c.n//2); return dust(c, add_grain(c, aff(img, 1.012, r.normal(0, 1.3), r.normal(0, 2.2)), 7), 22, 3)
@fx("streak", "frame", "Triple Threat")
def streak(c, img, u, e):
    """Light streak: a cool horizontal flare off the chain and other bright metal on him."""
    s = cv2.resize(img, None, fx=.25, fy=.25, interpolation=cv2.INTER_AREA); hsv = cv2.cvtColor(s, cv2.COLOR_BGR2HSV); m = cv2.resize(cv2.erode(c.mask(), np.ones((15, 15))), (s.shape[1], s.shape[0]))
    on = m > 200; ys = np.flatnonzero(on.any(1)); on[:(int(ys[0]+.27*(ys[-1]-ys[0])) if len(ys) else 0)] = False; v = np.where(hsv[..., 1] < 100, hsv[..., 2], 0); hi = ((v > max(e.get("min", 140), np.percentile(v[on], 99.3) if on.any() else 255)) & on).astype(np.uint8)*255
    f = hi.astype(np.float32); a = cv2.blur(f, (201, 1))*9 + cv2.blur(f, (61, 1))*5; a = cv2.GaussianBlur(a, (0, 0), 1.1); k = e.get("k", 1)*(.75+.25*np.sin(c.n*.9))
    a = np.clip(a*k, 0, 255); return screen(img, cv2.resize(np.dstack([a, a*.72, a*.5]).astype(np.uint8), (c.W, c.H)))
@fx("outline", "frame", "Zilla Huntin", ask=True)
def outline(c, img, u, e):
    """Outline glow: a hand-drawn glowing line traced around him or a prop. color = [b, g, r]."""
    m = (cv2.resize(c.mask(), None, fx=.5, fy=.5) > 128).astype(np.uint8)*255; m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((21, 21))); K = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)); m = (cv2.GaussianBlur(m, (0, 0), 5) > 128).astype(np.uint8)*255
    cs = [q for q in cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0] if cv2.contourArea(q) > 9000]; m = cv2.drawContours(np.zeros_like(m), cs, -1, 255, -1)
    ring = cv2.subtract(cv2.dilate(m, K(19+c.n//3 % 3*2)), cv2.dilate(m, K(9))); col = np.array(e.get("color", [20, 120, 255]), np.float32)
    g = cv2.GaussianBlur(ring, (0, 0), 11).astype(np.float32)*1.1; lay = lambda a: cv2.resize(np.clip(a[..., None]/255*col, 0, 255).astype(np.uint8), (c.W, c.H))
    return maskmix(screen(img, lay(g)), np.broadcast_to(col.astype(np.uint8), img.shape).copy(), cv2.resize(cv2.GaussianBlur(ring, (0, 0), .8), (c.W, c.H)))
@fx("rain", "frame", "Everybody Shooters Too", ask=True)
def rain(c, img, u, e):
    """Rain: thin streaks at two depths, mostly behind him. Keep it to one bar."""
    lay = []
    for d, (n, L, sp, v) in enumerate(((420, 70, 2300, 120), (90, 170, 3600, 105))):
        if ("rn", d) not in _tex:
            r = np.random.default_rng(d); t = np.zeros((c.H*2, c.W), np.uint8)
            for _ in range(n):
                x, y = int(r.integers(0, c.W)), int(r.integers(0, c.H*2)); q = int(L*r.uniform(.6, 1.3)); cv2.line(t, (x, y), (x-int(q*.10), y+q), int(v*r.uniform(.5, 1)), 1+d, cv2.LINE_AA)
            _tex["rn", d] = t
        t = _tex["rn", d]; s = int(c.H*2-(u*sp) % (c.H*2)); lay.append(np.roll(t, -s, 0)[:c.H])
    a = cv2.subtract(lay[0], cv2.multiply(c.mask(), .85)); k = min(1, u/.15, (e["dur"]-u)/.15); a = cv2.multiply(cv2.add(a, cv2.multiply(lay[1], .55)), k); return screen(img, cv2.merge([a, a, cv2.multiply(a, .92)]))

# ---------- things behind him ----------
@fx("clones", "behind", "found while matching")
def clones(c, img, u, e):
    """Three of you: two copies of him step out to the sides, moving in time with him."""
    d = e["dur"]; x = c.W*.29*ease(u/.18)*(1-ease((u-d+.15)/.15)); m = cv2.GaussianBlur(cv2.erode(c.mask(), np.ones((3, 3))), (0, 0), 1.6); out = img
    for s in (-1, 1): M = np.float32([[1, 0, s*x], [0, 1, 0]]); out = maskmix(out, cv2.multiply(cv2.warpAffine(img, M, (c.W, c.H)), .86), cv2.warpAffine(m, M, (c.W, c.H)))
    return maskmix(out, img, m)
@fx("echo", "behind", "10 Best Music Video Effects (link 3)")
def echo(c, img, u, e):
    """Echo trails: ghosts of his last moves hang behind him and fade."""
    out = img; rd = c.aux.setdefault("e", Reader(c.path)); keep = c.raw, c._m
    for k in (4, 3, 2, 1):
        if u*c.fps < k*4: continue
        r = rd.get(c.n-k*4).copy(); m = cv2.GaussianBlur(c.segment(r), (0, 0), 2); c.raw, c._m = r, m; g = r
        for q in c.looks: g = FX[q["fx"]]["f"](c, g, 0, q)
        out = maskmix(out, g, cv2.multiply(m, .74-.14*k))
    c.raw, c._m = keep; return maskmix(out, img, c.mask())
@fx("freezeecho", "behind", "10 Best Music Video Effects (link 3)")
def freezeecho(c, img, u, e):
    """Freeze echo: he freezes on the hit, see-through copies slide out from the side and snap back into him."""
    st = c.state(e)
    if "i" not in st: st["i"] = img.copy(); st["m"] = cv2.GaussianBlur(c.mask(), (0, 0), 1.6)
    d = e["dur"]; p = u/d; out = st["i"].copy(); cut = cv2.bitwise_and(out, cv2.merge([st["m"]]*3))
    for k, start in ((2, .12), (1, .06)):
        if p > start: x = c.W*.17*k*(1-clip01((p-start)/(1-start))**2); M = np.float32([[1, 0, x], [0, 1, 0]]); out = screen(out, cv2.multiply(cv2.warpAffine(cut, M, (c.W, c.H)), .55))
    return maskmix(out, st["i"], st["m"])
@fx("scribble", "behind", "10 Best Music Video Effects, INSANE Effects (links 1 and 3)")
def scribble(c, img, u, e):
    """Scribbles: a hand-drawn crown over his head and lines that jump around him, redrawn 8 times a second. No glow. color = [b, g, r]."""
    st = c.state(e); m = c.mask(); ys = np.where((m > 128).sum(1) > c.W*.03)[0]
    if not len(ys): return img
    top = int(ys[0]); row = np.where(m[min(c.H-1, top+int(c.H*.05))] > 128)[0]; cx = float(row.mean()) if len(row) else c.W/2; w = float(np.clip(np.ptp(np.where(m[min(c.H-1, top+int(c.H*.09))] > 128)[0]) if (m[min(c.H-1, top+int(c.H*.09))] > 128).any() else 200, 110, 420)); P = np.float32([cx, top, w]); st["p"] = P if "p" not in st else st["p"]*.72+P*.28; cx, top, w = st["p"]
    r = np.random.default_rng(int(u*8)+3); lay = np.zeros((c.H, c.W), np.uint8); W = w*.62; B = top-w*.05; H = w*.62; crown = np.float32([[-W, 0], [-W*1.08, -H], [-W*.5, -H*.42], [0, -H*1.25], [W*.5, -H*.42], [W*1.08, -H], [W, 0], [-W, 0]])+[cx, B]
    def line(P, t):
        P = np.float32(P); n = 14; pts = np.concatenate([np.linspace(P[i], P[i+1], n) for i in range(len(P)-1)]); pts += cv2.GaussianBlur(r.normal(0, 9, pts.shape).astype(np.float32), (1, 9), 2); cv2.polylines(lay, [np.int32(pts*8)], False, 255, t, cv2.LINE_AA, 3)
    grow = max(2, int(len(crown)*min(1, u/.25))); line(crown[:grow], 7); line(crown[:grow]+r.normal(0, 4, 2), 3)
    if u > .2:
        for s in (-1, 1):
            for k in range(3): a = np.radians(-38+30*k); x0, y0 = cx+s*w*1.05, top+w*(.1+.42*k); L = w*(.38+.1*r.random()); line([[x0, y0], [x0+s*L*np.cos(a), y0+L*np.sin(a)]], 6)
    return maskmix(img, solid(lay, e.get("color", (235, 245, 248))), lay)
@fx("mixedmedia", "behind", "INSANE Music Video Effects with AI (link 1)")
def mixedmedia(c, img, u, e):
    """Mixed media: printed, painted on and scanned back in. 12 pictures a second, brushed paper edges, red paint and white pen around him, new marks on every picture."""
    st = c.state(e); k = int(u*12)
    if st.get("k") == k: return st["o"]
    r = np.random.default_rng(k+40); H, W = c.H, c.W; i = aff(img, 1.02, r.normal(0, 3), r.normal(0, 3), r.normal(0, .25)); m = aff(c.mask(), 1.02)
    i = cv2.LUT(sat(i, .72), curve([(0, 10), (40, 26), (128, 142), (210, 232), (255, 250)])); i = cv2.multiply(i, (.86, .98, 1.02, 0)); h = cv2.resize(r.normal(0, 1, (H//3, W//3)).astype(np.float32), (W, H)); i = np.clip(i+h[..., None]*7, 0, 255).astype(np.uint8)
    half = cv2.resize(m, (W//2, H//2)); half = cv2.morphologyEx((half > 128).astype(np.uint8)*255, cv2.MORPH_CLOSE, np.ones((15, 15))); K = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)); big = cv2.dilate(half, K(75)); n1 = cv2.resize(r.normal(0, 1, (30, 54)).astype(np.float32), (W//2, H//2), interpolation=cv2.INTER_CUBIC); n2 = cv2.resize(r.normal(0, 1, (H//2, 40)).astype(np.float32), (W//2, H//2))
    f = cv2.GaussianBlur(big, (0, 0), 13).astype(np.float32)/255+n1*.20+n2*.10; paint = cv2.resize((np.clip((f-.52)*9, 0, 1)*255).astype(np.uint8), (W, H)); red = np.clip(np.float32([38, 32, 196])*(.72+.28*cv2.resize(n2, (W, H))[..., None]*.6+.2), 0, 255).astype(np.uint8); i = maskmix(maskmix(i, cv2.addWeighted(red, .82, i, .18, 0), paint), i, cv2.GaussianBlur(m, (0, 0), 1.5))
    pen = np.zeros((H, W), np.uint8)
    for off in (12, 26, 44):
        for q in cv2.findContours(cv2.GaussianBlur(cv2.dilate(half, K(off)), (0, 0), 4).__gt__(128).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]:
            if len(q) < 200: continue
            p = q[:, 0].astype(np.float32)*2; p += cv2.GaussianBlur(r.normal(0, 30, p.shape).astype(np.float32), (1, 41), 9)*1.3; a = int(r.integers(0, len(p))); p = np.roll(p, a, 0)
            for b0 in range(0, len(p)-60, max(80, len(p)//5)): L = int(r.integers(50, max(60, len(p)//5))); cv2.polylines(pen, [np.int32(p[b0:b0+L:3]*8)], False, int(r.integers(170, 255)), int(r.integers(2, 5)), cv2.LINE_AA, 3)
    i = maskmix(i, np.full_like(i, 244), pen); y, x = np.mgrid[0:H//2, 0:W//2].astype(np.float32); N = lambda a, b: cv2.resize(r.normal(0, 1, (a, b)).astype(np.float32), (W//2, H//2), interpolation=cv2.INTER_LINEAR)
    sx = np.minimum(x, W/2-x)+N(H//7, 4)*9+N(H//26, 3)*11+N(5, 3)*12; sy = np.minimum(y, H/2-y)+N(4, W//9)*5+N(3, W//34)*7+N(3, 7)*9; edge = cv2.resize((np.clip((30-np.minimum(sx, sy*1.25))/3, 0, 1)*255).astype(np.uint8), (W, H))   # dry brush: streaks run into the picture
    paper = np.clip(np.float32([212, 226, 230])+h[..., None]*4, 0, 255).astype(np.uint8); i = maskmix(i, paper, edge); ink = np.zeros((H, W), np.uint8)
    for _ in range(5):
        s = r.choice([0, 1]); x0 = r.uniform(0, .12)*W if s else r.uniform(.88, 1)*W; y0 = r.choice([r.uniform(0, .22), r.uniform(.75, 1)])*H; a = r.uniform(.5, 1.1); L = r.uniform(90, 260)
        for b in range(16): o = r.normal(0, 13); cv2.line(ink, (int(x0+o), int(y0+o*.4)), (int(x0+o+L*np.cos(a)*r.uniform(.6, 1)), int(y0+o*.4-L*np.sin(a)*r.uniform(.6, 1))), int(r.integers(120, 255)), int(r.integers(1, 5)), cv2.LINE_AA)
    st["k"] = k; st["o"] = maskmix(i, np.full_like(i, 18), ink); return st["o"]
@fx("title_behind", "behind", "Need Love")
def title_behind(c, img, u, e):
    """Neon green slab title that sits behind him, name on top. color = [b, g, r]."""
    m = cached(c, e, lambda: fit(e["text"], "bungee", c.W*.94, c.H*e.get("size", .36), 4)); s = 1+.05*u/e["dur"]; y = e.get("y", .46); i = paste(shadow(img, m, .5, y, s, .6), solid(m, e.get("color", (66, 244, 62))), m, .5, y, s)
    if e.get("top"): n = c.state(e).setdefault("n", fit(e["top"], "bungee", c.W*.5, c.H*.055, 8)); X, Y = e.get("top_x", .2), y-.5*m.shape[0]/c.H*s-.05; i = paste(shadow(i, n, X, Y), solid(n, (245, 250, 250)), n, X, Y)
    return maskmix(i, img, cv2.GaussianBlur(cv2.erode(c.mask(), np.ones((3, 3))), (0, 0), 1.6))
@fx("flakes", "behind", "Need Love", ask=True)
def flakes(c, img, u, e):
    """Gold flakes: small shards drift through the room behind him, some out of focus."""
    r = np.random.default_rng(6); lay = np.zeros_like(img)
    for _ in range(70):
        x, y, z, ph, w = r.uniform(0, 1)*c.W, r.uniform(-.2, 1)*c.H, r.uniform(.3, 1), r.uniform(0, 6.3), r.uniform(3, 7); x = (x+60*np.sin(u*1.3+ph)+40*u) % c.W; y += 130*z*u; t = abs(np.cos(w*u+ph)); a = ph+u*2; q = 5+10*z; P = np.int32([[x+q*np.cos(a), y+q*np.sin(a)], [x-q*t*np.sin(a), y+q*t*np.cos(a)], [x-q*np.cos(a), y-q*np.sin(a)]]); cv2.fillConvexPoly(lay, P, tuple(float(v*(.35+.65*t)) for v in (70, 190, 245)), cv2.LINE_AA)
    return maskmix(screen(img, cv2.GaussianBlur(lay, (0, 0), 1.3)), img, c.mask())
def bill():
    if "bill" not in _tex:
        b = np.full((170, 400, 3), (150, 176, 160), np.uint8); d = (58, 84, 62)
        cv2.rectangle(b, (10, 10), (389, 159), d, 3); cv2.rectangle(b, (20, 20), (379, 149), d, 1); cv2.ellipse(b, (200, 85), (58, 62), 0, 0, 360, d, 3); cv2.ellipse(b, (200, 85), (48, 52), 0, 0, 360, (120, 150, 128), -1)
        for x, y, s in ((178, 108, 2.1), (34, 58, 1.1), (340, 58, 1.1), (34, 140, 1.1), (340, 140, 1.1)): cv2.putText(b, "$", (x, y), cv2.FONT_HERSHEY_TRIPLEX, s, d, 2, cv2.LINE_AA)
        for y in range(34, 140, 7): cv2.line(b, (74, y), (128, y), (124, 152, 134), 1); cv2.line(b, (272, y), (326, y), (124, 152, 134), 1)
        _tex["bill"] = b
    return _tex["bill"]
@fx("cutaway", "behind", "Triple Threat", ask=True)
def cutaway(c, img, u, e):
    """Overlay cutaway: an object tied to the line falls in behind him. Default is play money; png = your own picture."""
    spr = cv2.imread(e["png"], cv2.IMREAD_UNCHANGED) if "png" in e else None; b = bill() if spr is None else spr[..., :3]; r = np.random.default_rng(4); out = img.copy(); H, W = b.shape[:2]
    for i in range(e.get("n", 34)):
        z = r.uniform(.35, 1.15); x0, y0, v, sp, ph, sw = r.uniform(-.05, 1.05)*c.W, r.uniform(-1.3, .55)*c.H, r.uniform(620, 980)*z, r.uniform(2, 5)*r.choice([-1, 1]), r.uniform(0, 6.3), r.uniform(20, 70)
        q = u+.0; x, y = x0+sw*np.sin(q*3+ph), y0+v*q; a, tilt = ph+sp*.35*q, np.cos(ph+sp*q)
        if y < -200 or y > c.H+200: continue
        ca, sa = np.cos(a), np.sin(a); w2, h2 = W*z*.42, H*z*.42*(.18+.82*abs(tilt)); P = np.float32([[-w2, -h2], [w2, -h2*.9], [w2*.94, h2], [-w2*.96, h2*.95]])@np.float32([[ca, sa], [-sa, ca]])+np.float32([x, y])
        x1, y1 = np.floor(P.min(0)-12).astype(int); x2, y2 = np.ceil(P.max(0)+12).astype(int); X1, Y1, X2, Y2 = max(x1, 0), max(y1, 0), min(x2, c.W), min(y2, c.H)
        if X2 <= X1 or Y2 <= Y1: continue
        M = cv2.getPerspectiveTransform(np.float32([[0, 0], [W, 0], [W, H], [0, H]]), P-np.float32([X1, Y1])); sz = (X2-X1, Y2-Y1)
        s = cv2.warpPerspective(b, M, sz, flags=cv2.INTER_AREA); m = cv2.warpPerspective(np.full((H, W), 255, np.uint8) if spr is None else spr[..., 3], M, sz)
        by = max(1, int(v/c.fps*.55)); s, m = cv2.blur(s, (1, by)), cv2.blur(m, (1, by)); s = mul(s, .34+.42*z*abs(tilt)); mm = m.astype(np.float32)[..., None]/255
        out[Y1:Y2, X1:X2] = np.clip(out[Y1:Y2, X1:X2]*(1-mm)+s, 0, 255).astype(np.uint8)
    return maskmix(out, img, c.mask())

# ---------- titles ----------
def font(n, s): return ImageFont.truetype(os.path.join(HERE, "fonts", n+".ttf"), int(s))
def textmask(txt, f, track=0):
    ws = [f.getlength(ch)+track for ch in txt]; w = int(sum(ws))+40; a, d = f.getmetrics(); im = Image.new("L", (w, a+d+20), 0); dr = ImageDraw.Draw(im); x = 20
    for ch, k in zip(txt, ws): dr.text((x, 10), ch, 255, font=f); x += k
    bb = im.getbbox() or (0, 0, w, 10); return np.array(im.crop((max(0, bb[0]-4), max(0, bb[1]-4), bb[2]+4, bb[3]+4)))
def fit(txt, n, width, size, track=0):
    while size > 20 and textmask(txt, font(n, size), track).shape[1] > width: size *= .95
    return textmask(txt, font(n, size), track)
def paste(img, rgb, m, cx, cy, s=1.0, a=1.0):
    """Lay a colored text picture centered at cx, cy (fractions)."""
    H, W = img.shape[:2]; h, w = m.shape; M = np.float32([[s, 0, cx*W-s*w/2], [0, s, cy*H-s*h/2]])
    R = cv2.warpAffine(rgb, M, (W, H), flags=cv2.INTER_LINEAR); K = cv2.warpAffine(m, M, (W, H), flags=cv2.INTER_LINEAR); return maskmix(img, R, cv2.multiply(K, a) if a < 1 else K)
def solid(m, bgr): return np.broadcast_to(np.uint8(bgr), m.shape+(3,)).copy()
def grad(m, cols):
    h, w = m.shape; return cv2.resize(np.float32(cols).reshape(-1, 1, 3), (w, h), interpolation=cv2.INTER_LINEAR).clip(0, 255).astype(np.uint8)
def shadow(img, m, cx, cy, s=1, a=.55, b=9): return paste(img, solid(m, (0, 0, 0)), cv2.GaussianBlur(cv2.copyMakeBorder(m, 40, 40, 40, 40, cv2.BORDER_CONSTANT), (0, 0), b), cx, cy, s, a) if False else maskmix(img, np.zeros_like(img), cv2.multiply(cv2.GaussianBlur(cv2.warpAffine(m, np.float32([[s, 0, cx*img.shape[1]-s*m.shape[1]/2+3], [0, s, cy*img.shape[0]-s*m.shape[0]/2+6]]), (img.shape[1], img.shape[0])), (0, 0), b), a))
def cached(c, e, f):
    st = c.state(e)
    if "t" not in st: st["t"] = f()
    return st["t"]
@fx("title_caps", "title", "Hold You Down")
def title_caps(c, img, u, e):
    """Small condensed white caps that cut on and cut off, no fade. text can be a list: one card after another. size = height, 0 to 1."""
    T = e["text"] if isinstance(e["text"], list) else [e["text"]]; i = min(len(T)-1, int(u/e["dur"]*len(T))); m = cached(c, e, lambda: [fit(t, "bebas", c.W*.8, c.H*e.get("size", .17), 6) for t in T])[i]
    return paste(shadow(img, m, .5, .52), solid(m, (246, 250, 250)), m, .5, .52)
@fx("title_bars", "title", "Zilla Huntin")
def title_bars(c, img, u, e):
    """Heavy italic orange name that wipes on behind sliding bars and wipes off the same way."""
    def mk():
        m = fit(e["text"], "russo", c.W*.66, c.H*.17, 6); h, w = m.shape; sh = int(h*.22); return cv2.warpAffine(m, np.float32([[1, -.22, sh], [0, 1, 0]]), (w+sh, h))
    m = cached(c, e, mk); h, w = m.shape; d = e["dur"]; on, off = ease(u/.28), ease((u-(d-.28))/.28); x = np.arange(w)[None]; k = m.copy(); k[:, int(w*on):] = 0; k[:, :int(w*off)] = 0
    s = 1+.05*u/d; i = paste(shadow(img, k, .5, .52, s), grad(m, [(40, 220, 255), (0, 150, 255), (20, 60, 235)]), k, .5, .52, s)
    for p, lead in ((on, 1), (off, 1)):
        if 0 < p < 1:
            b = np.zeros_like(m); q = int(w*p); cv2.rectangle(b, (q-int(w*.20), int(h*.12)), (q, int(h*.34)), 255, -1); cv2.rectangle(b, (q-int(w*.10), int(h*.62)), (q+int(w*.06), int(h*.84)), 255, -1); i = paste(i, grad(m, [(60, 225, 255), (10, 90, 250)]), b, .5, .52, s)
    return i
@fx("title_red", "title", "Everybody Shooters Too")
def title_red(c, img, u, e):
    """Blood-red stencil title, small names on top, slow scale up."""
    m = cached(c, e, lambda: fit(e["text"], "stencil", c.W*.84, c.H*.25, 8)); s = 1+.07*u/e["dur"]; i = paste(shadow(img, m, .5, .55, s, .6), grad(m, [(38, 30, 190), (24, 18, 140)]), m, .5, .55, s)
    if e.get("top"): n = c.state(e).setdefault("n", fit(e["top"], "stencil", c.W*.5, c.H*.07, 8)); i = paste(shadow(i, n, .5, .37, s), solid(n, (38, 30, 190)), n, .5, .37, s)
    return i
@fx("title_gold", "title", "3 AM In Oakland")
def title_gold(c, img, u, e):
    """Gold 3D blackletter with a light sweep."""
    def mk():
        m = cv2.copyMakeBorder(fit(e["text"], "pirata", c.W*.66, c.H*.25, 6), 30, 44, 30, 44, cv2.BORDER_CONSTANT); ex = np.zeros_like(m)
        for i in range(1, 15): ex = cv2.max(ex, cv2.warpAffine(m, np.float32([[1, 0, i*.8], [0, 1, i]]), m.shape[::-1]))
        f = cv2.GaussianBlur(m, (0, 0), 5).astype(np.float32); bev = cv2.Sobel(f, cv2.CV_32F, 0, 1, ksize=3)*.5+cv2.Sobel(f, cv2.CV_32F, 1, 0, ksize=3)*.35
        g = grad(m, [(120, 205, 245), (60, 160, 215), (20, 92, 150), (70, 170, 225), (110, 200, 240)]).astype(np.float32)+bev[..., None]*.9; side = grad(m, [(18, 62, 104), (6, 24, 44)]); M = m[..., None]/255.
        return np.clip(g*M+side*(1-M), 0, 255).astype(np.uint8), ex, m
    rgb, ex, m = cached(c, e, mk); h, w = m.shape; x = np.arange(w)[None]-np.arange(h)[:, None]*.4; p = -w*.3+u/e["dur"]*w*1.7; sw = np.exp(-((x-p)/70)**2)*(m/255.); r = np.clip(rgb+sw[..., None]*130, 0, 255).astype(np.uint8); s = 1+.04*u/e["dur"]
    i = paste(shadow(img, ex, .5, .5, s, .7, 14), r, cv2.max(ex, m), .5, .5, s)
    if e.get("top"): n = c.state(e).setdefault("n", fit(e["top"], "dm", c.W*.4, c.H*.03, 8)); i = paste(shadow(i, n, .5, .355), solid(n, (110, 200, 240)), n, .5, .355)
    return i
@fx("title_fire", "title", "Triple Threat")
def title_fire(c, img, u, e):
    """Cracked letters lit by fire from inside, slow push."""
    def mk():
        m = cv2.copyMakeBorder(fit(e["text"], "metal", c.W*.78, c.H*.34, 8), 24, 30, 24, 30, cv2.BORDER_CONSTANT); h, w = m.shape; r = np.random.default_rng(2); pts = np.float32([(r.uniform(0, w-1), r.uniform(0, h-1)) for _ in range(int(w*h/2600))])
        lab = np.zeros((h, w), np.int32); d = np.full((h, w), 1e9, np.float32); d2 = d.copy(); yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); wob = 9*cv2.resize(r.normal(0, 1, (12, 40)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
        for px, py in pts: q = np.hypot(xx+wob-px, yy+wob-py); d2 = np.minimum(np.maximum(d, q), d2); d = np.minimum(d, q)
        crack = np.clip(1-(d2-d)/5.5, 0, 1); stone = 46+26*cv2.GaussianBlur(r.normal(0, 1, (h, w)).astype(np.float32), (0, 0), 2)*2; f = cv2.GaussianBlur(m, (0, 0), 3).astype(np.float32); stone = stone+(cv2.Sobel(f, cv2.CV_32F, 0, 1, ksize=3)+cv2.Sobel(f, cv2.CV_32F, 1, 0, ksize=3))*.28
        fl = cv2.resize(r.uniform(.35, 1, (10, 70)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC); return m, stone, crack, fl
    m, st, cr, fl = cached(c, e, mk); h, w = m.shape; f = np.roll(fl, -int(u*130), 0)*np.linspace(.55, 1.25, h)[:, None]; hot = np.clip(cr*f*2+np.clip(f-.6, 0, 1)*.7, 0, 1)
    rgb = np.dstack([st*.8+hot*40, st*.9+hot*150, st+hot*255]).clip(0, 255).astype(np.uint8); s = 1+.12*u/e["dur"]; glow = cv2.GaussianBlur(cv2.warpAffine((hot*m).astype(np.uint8), np.float32([[s/4, 0, c.W/8-s*w/8], [0, s/4, c.H/8-s*h/8]]), (c.W//4, c.H//4)), (0, 0), 7)
    g = cv2.resize(glow, (c.W, c.H)); i = screen(shadow(img, m, .5, .5, s, .75, 16), cv2.merge([mul(g, .1), mul(g, .45), g])); return paste(i, rgb, m, .5, .5, s)
@fx("lyric", "title", "Triple Threat")
def lyric(c, img, u, e):
    """Lower-third serif caps that snap on with each line. key = a word to turn gold."""
    W = e["text"].split(); sz = c.H*.072
    def mk():
        f = font("playfair", sz); im = Image.new("RGBA", (c.W, int(sz*2)), (0, 0, 0, 0)); d = ImageDraw.Draw(im); tot = f.getlength(" ".join(W)); x = (c.W-tot)/2
        for w in W: d.text((x, sz*.2), w, font=f, fill=(184, 154, 85, 255) if w.strip(",.!?") == e.get("key") else (243, 235, 221, 255)); x += f.getlength(w+" ")
        return np.array(im)
    a = cached(c, e, mk); m = a[..., 3]; return paste(shadow(img, m, .5, .86, 1, .8, 7), a[..., 2::-1].copy(), m, .5, .86)
@fx("outro", "title", "Triple Threat")
def outro(c, img, u, e):
    """Ending: best lines in gold over black and white, then the title in red on black, then the handles."""
    L = e["lines"]; d = e["dur"]; n = len(L); tl = d*.62/n; C = cached(c, e, lambda: ([fit(t, "playfairi", c.W*.8, c.H*.085) for t in L], fit(e["text"], "playfair", c.W*.7, c.H*.2, 6), fit(e["handle"], "playfair", c.W*.5, c.H*.05, 3)))
    if u < tl*n:
        i = int(u/tl); q = u-i*tl; a = clip01(min(q/.22, (tl-q)/.18)); m = C[0][i]; b = mul(bwstreet(c, c.raw, u, e), .62); g = cv2.GaussianBlur(cv2.copyMakeBorder(m, 50, 50, 50, 50, cv2.BORDER_CONSTANT), (0, 0), 14)
        return paste(paste(b, solid(g, (70, 130, 170)), g, .5, .5, 1, .38*a), grad(m, [(140, 200, 228), (85, 154, 184)]), m, .5, .5, 1+.03*q/tl, a)
    b = np.zeros_like(img); q = u-tl*n; r = d-tl*n; m, col = (C[1], (56, 36, 150)) if q < r*.58 else (C[2], (221, 235, 243)); return paste(b, solid(m, col), m, .5, .5, 1+.03*q/r, clip01((q if q < r*.58 else q-r*.58)/.12))
@fx("label", "title", "demo only")
def label(c, img, u, e):
    """Small name tag, only for the demo reel."""
    def mk():
        f1, f2 = font("bebas", c.H*.042), font("dm", c.H*.021); w = int(max(f1.getlength(e["text"]), f2.getlength(e.get("sub", ""))))+48; h = int(c.H*.092); im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rounded_rectangle((0, 0, w-1, h-1), 10, fill=(12, 12, 12, 205)); d.text((24, h*.10), e["text"], font=f1, fill=(243, 235, 221)); d.text((24, h*.60), e.get("sub", ""), font=f2, fill=(184, 154, 85)); return np.array(im)
    a = cached(c, e, mk); h, w = a.shape[:2]; o = img.copy(); y, x = int(c.H*.045), int(c.W*.028); k = a[..., 3:]/255.; o[y:y+h, x:x+w] = o[y:y+h, x:x+w]*(1-k)+a[..., 2::-1]*k; return o

# ---------- engine ----------
class Reader:
    def __init__(s, p): s.c = cv2.VideoCapture(p); s.fps = s.c.get(5); s.N = int(s.c.get(7)); s.W, s.H = int(s.c.get(3)), int(s.c.get(4)); s.pos = 0; s.last = None
    def get(s, n):
        n = int(min(max(n, 0), s.N-1))
        if s.last is not None and s.last[0] == n: return s.last[1]
        if n < s.pos or n > s.pos+60: s.c.set(cv2.CAP_PROP_POS_FRAMES, n); s.pos = n
        while s.pos < n: s.c.grab(); s.pos += 1
        ok, f = s.c.read(); s.pos += 1
        if not ok: return s.last[1]
        s.last = (n, f); return f
class Ctx:
    def __init__(c, path, seg):
        c.path, c.main, c.aux = path, Reader(path), {}; c.W, c.H, c.fps = c.main.W, c.main.H, c.main.fps; c.S = {}; c.seg = seg; c._it = None; c.dis = None
    def state(c, e): return c.S.setdefault(id(e), {})
    def at(c, rd, t):
        """Frame at time t; in between frames are built by following the motion, not by blending."""
        x = t*c.fps; n = int(np.floor(x+1e-4)); a = x-n
        if a < .04: return rd.get(n)
        A, B = rd.get(n).copy(), rd.get(n+1).copy()
        c.dis = c.dis or cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM); s = .5; g = [cv2.cvtColor(cv2.resize(q, None, fx=s, fy=s), cv2.COLOR_BGR2GRAY) for q in (A, B)]
        f = cv2.resize(c.dis.calc(g[0], g[1], None), (c.W, c.H))/s; y, x = np.mgrid[0:c.H, 0:c.W].astype(np.float32)
        return cv2.addWeighted(cv2.remap(A, x-f[..., 0]*a, y-f[..., 1]*a, 1, borderMode=cv2.BORDER_REPLICATE), 1-a, cv2.remap(B, x+f[..., 0]*(1-a), y+f[..., 1]*(1-a), 1, borderMode=cv2.BORDER_REPLICATE), a, 0)
    def other(c, e, u): return c.aux.setdefault("o", Reader(c.path)).get(round((e["b"]+u)*c.fps))
    def segment(c, img):
        import mediapipe as mp
        from mediapipe.tasks.python import vision, BaseOptions
        if c._it is None:   # two models together: one is better on hair, the other on dark clothes
            c._it = [vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=p), output_confidence_masks=True)) for p in (c.seg, os.path.join(os.path.dirname(c.seg), "selfie_segmenter.tflite")) if os.path.exists(p)]
        sm = cv2.cvtColor(cv2.resize(img, (768, 432), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB); m = 0
        for pic in (sm, cv2.LUT(sm, curve([(0, 0), (30, 90), (90, 175), (255, 255)]))):   # second look is brightened, so he isn't lost when the light on him drops
            q = mp.Image(image_format=mp.ImageFormat.SRGB, data=pic)
            for it in c._it:
                r = it.segment(q).confidence_masks; v = np.squeeze(r[0].numpy_view()); m = np.maximum(m, 1-v if len(r) > 1 else v)
        m = cv2.resize(m.astype(np.float32), (c.W//2, c.H//2)); g = cv2.cvtColor(cv2.resize(img, (c.W//2, c.H//2)), cv2.COLOR_BGR2GRAY).astype(np.float32)/255
        m = cv2.ximgproc.guidedFilter(g, m, 9, 1e-3) if hasattr(cv2, "ximgproc") else m; return cv2.resize((np.clip((m-.35)/.4, 0, 1)*255).astype(np.uint8), (c.W, c.H))
    def mask(c):
        if c._m is None: c._m = c.segment(c.raw)
        return c._m
    def look(c, img):
        """Grade another shot the same way as the current one (used by transitions)."""
        keep = c.raw, c._m; c.raw, c._m = img, None
        for e in c.looks: img = FX[e["fx"]]["f"](c, img, 0, e)
        c.raw, c._m = keep; return img
    def render(c, n, plan):
        t = n/c.fps; c.n = n; c.pre, c.post = [], []; c._m = None; E = [e for e in plan if e["at"]-1e-3 <= t < e["at"]+e["dur"]-1e-3]; rd, tt = c.main, t
        for e in E:
            if FX[e["fx"]]["kind"] == "time": tt = FX[e["fx"]]["f"](c, t, t-e["at"], e); rd = c.aux.setdefault("t", Reader(c.path))
        img = c.at(rd, tt) if rd is not c.main else rd.get(n)
        for f in c.pre: img = f(img)
        c.raw = img; c.looks = [e for e in E if FX[e["fx"]]["kind"] == "look"]
        for e in c.looks: img = FX[e["fx"]]["f"](c, img, t-e["at"], e)
        for f in c.post: img = f(img)
        for e in E:
            if FX[e["fx"]]["kind"] not in ("time", "look"): img = FX[e["fx"]]["f"](c, img, max(0, t-e["at"]), e)
        return img
def main():
    a = argparse.ArgumentParser(); a.add_argument("src", nargs="?"); a.add_argument("plan", nargs="?"); a.add_argument("out", nargs="?"); a.add_argument("--seg", default=os.path.join(HERE, "selfie_multiclass_256x256.tflite")); a.add_argument("--start", type=float, default=0); a.add_argument("--end", type=float); a.add_argument("--crf", default="16"); a.add_argument("--list", action="store_true"); a.add_argument("--noaudio", action="store_true"); a = a.parse_args()
    if a.list:
        for k, v in FX.items(): print(f"{k:12} {v['kind']:10} {'ASK FIRST ' if v['ask'] else ''}{v['doc']}  [{v['src']}]")
        return
    plan = json.load(open(a.plan)); bad = [e["fx"] for e in plan if e["fx"] not in FX]
    if bad: sys.exit(f"Unknown effects: {bad}")
    c = Ctx(a.src, a.seg); n0 = round(a.start*c.fps); n1 = min(c.main.N, round(a.end*c.fps)) if a.end else c.main.N
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{c.W}x{c.H}", "-r", str(c.fps), "-i", "-"] + ([] if a.noaudio else ["-ss", str(n0/c.fps), "-t", str((n1-n0)/c.fps), "-i", a.src, "-map", "0:v", "-map", "1:a?"] + (["-c:a", "copy"] if n0 == 0 else ["-c:a", "aac", "-b:a", "256k"]))
    p = subprocess.Popen(cmd+["-c:v", "libx264", "-preset", "medium", "-crf", a.crf, "-pix_fmt", "yuv420p", "-movflags", "+faststart", a.out], stdin=subprocess.PIPE)
    for n in range(n0, n1): p.stdin.write(cv2.cvtColor(c.render(n, plan), cv2.COLOR_BGR2RGB).tobytes())
    p.stdin.close(); sys.exit(p.wait())
if __name__ == "__main__": main()
