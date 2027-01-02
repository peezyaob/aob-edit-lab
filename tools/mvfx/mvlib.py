#!/usr/bin/env python3
"""Music video effects library: rebuilds the effects seen in the 5 music videos Peezy sent (Dec 18 2026).

  python3 mvlib.py VIDEO PLAN.json OUT.mp4 --data FOLDER_FROM_MATTE [--start S --end S] [--crf 16]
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
clip01 = lambda x: float(min(max(x, 0.0), 1.0))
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
def hblur(img, n):
    n = max(1, int(n*.6)); return img if n < 2 else cv2.blur(cv2.blur(img, (n, 1)), (n, 1))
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
def dust(c, img, n=14, scratches=2, m=None):
    """Film specks and scratches. They stay off him."""
    r = np.random.default_rng(c.n//2*7+5); H, W = img.shape[:2]; lay = np.zeros((H, W), np.uint8)
    for _ in range(r.integers(n//2, n)):
        x, y = r.integers(0, W), r.integers(0, H)
        if r.random() < .22: cv2.ellipse(lay, (int(x), int(y)), (int(r.integers(6, 20)), int(r.integers(4, 13))), int(r.integers(0, 180)), 0, int(r.integers(60, 200)), 150, 1, cv2.LINE_AA)
        else: cv2.circle(lay, (int(x), int(y)), int(r.integers(1, 3)), 180, -1, cv2.LINE_AA)
    for _ in range(scratches): x = int(r.integers(0, W)); cv2.line(lay, (x, 0), (x+int(r.integers(-4, 4)), H), int(r.integers(18, 42)), 1, cv2.LINE_AA)
    lay = cv2.GaussianBlur(lay, (0, 0), .8); m = c.mask() if m is None else m; return cv2.add(img, cv2.merge([cv2.multiply(lay, cv2.subtract(255, cv2.multiply(m, .92)), scale=1/255)]*3))
def filmbase(c):
    if "fb" not in _tex:
        r = np.random.default_rng(8); w = c.W//2
        t = 150 + 22*cv2.GaussianBlur(r.normal(0, 1, (c.H, w)).astype(np.float32), (0, 0), 1.2)*2 + 16*cv2.resize(r.normal(0, 1, (1, w//6)).astype(np.float32), (w, c.H)) + 30*cv2.resize(r.normal(0, 1, (6, 5)).astype(np.float32), (w, c.H), interpolation=cv2.INTER_CUBIC)
        for _ in range(260): cv2.circle(t, (int(r.integers(0, w)), int(r.integers(0, c.H))), int(r.integers(1, 4)), float(r.choice([70, 245])), -1)
        _tex["fb"] = cv2.merge([np.clip(t*k, 0, 255).astype(np.uint8) for k in (.95, .98, 1.0)])
    return _tex["fb"]
def move(c, img, f, u, sh=.5):
    """Move the camera. f(u) gives scale, dx, dy, twist. Fast moves get real motion blur, his cutout moves with the picture, and it turns around his face."""
    ax, ay = c.anchor; P = lambda q: np.array(f(max(0, q)), np.float64); a, b = P(u-sh/2/c.fps), P(u+sh/2/c.fps); go = abs(b[0]-a[0])*c.W/2+abs(b[1]-a[1])+abs(b[2]-a[2])+abs(b[3]-a[3])*c.W/115; n = int(np.clip(go/5, 1, 15)); mid = P(u)
    def W(i, p): s, dx, dy, r = p; return aff(i, s, dx, dy, r, ax, ay)
    if c._m is not None: c._m = W(c._m, mid)
    if n < 2: return W(img, mid)
    acc = np.zeros(img.shape, np.float32)
    for k in np.linspace(-sh/2, sh/2, n): cv2.accumulate(W(img, P(u+k/c.fps)), acc)
    return cv2.convertScaleAbs(acc, alpha=1/n)
def smoothstep(x): x = np.clip(x, 0, 1); return x*x*(3-2*x)
def io(u, d, i=.2, o=.14):
    """Fade in and out so nothing pops on or off."""
    return float(smoothstep(min(u/i, (d-u)/o)))
def over(c, room, me):
    """Put him back on top of any background with his clean edge."""
    return maskmix(room, me, c.mask())
def top(c, img, new): 
    """new goes behind him, img is the picture he is in."""
    return maskmix(new, img, c.mask())
def him(img):
    """Contrast for him without touching the balance of his skin."""
    return cv2.LUT(img, curve([(0, 0), (24, 0), (232, 250), (255, 255)]))
def dark(img, bg=.42): return cv2.multiply(cv2.LUT(sat(img, .46), curve([(0, 0), (90, 90*bg*.42), (200, 200*bg*.86), (255, 255*min(1, bg*1.4))])), (1.13, .985, .93, 0))
def twolights(c, left, right, k=.62, room=.30, u=0):
    g = lambda i: cv2.LUT(i, curve([(0, 0), (28, 6), (110, 120), (200, 218), (255, 252)])); x0, x1 = c.body[:2]; w = max(.16, (x1-x0)*.5)*c.W
    return vignette(c, over(c, sidelight(c, dark(g(neutral(c.B)), room*1.5), .9, left, right, c.W*.5, c.W*.5), sidelight(c, g(him(c.F)), k, left, right, c.anchor[0], w)), .5)
def place(c, e, mk, cap=.62, track=None):
    """Find the biggest empty spot beside him for this title, for as long as it is up, and size the title to it. Returns picture, center, and whether it has to go behind him."""
    st = c.state(e)
    if "pl" not in st:
        t = mk(c.W*.5); ex = .42 if e.get("top") else 0; r = c.space(e, t.shape[1]/(t.shape[0]*(1+ex)), cap)
        if r is not None: m = mk(c.W*r[2]); r = (r[0], r[1]+m.shape[0]*ex/2/c.H, m)
        st["pl"] = (mk(c.W*.72), .5, .46, True) if r is None else (r[2], r[0], r[1], False)
    return st["pl"]
def subtop(c, e, m, n_font, bgr, i, x, y, s, a, h=.05):
    """Small line centered over a title."""
    n = c.state(e).setdefault("n", fit(e["top"], n_font, m.shape[1]*.8, c.H*h, 8)); Y = y-(m.shape[0]*s/2+n.shape[0]*.5+c.H*.022)/c.H; return paste(shadow(i, n, x, Y, 1, .5*a), solid(n, bgr), n, x, Y, 1, a)
def block(c, e, text, fnt, aspectmax=.5, key=None, cols=((221, 235, 243), (85, 154, 184)), size=.1):
    """Break a line into stacked rows that fit the empty space beside him. Returns an RGBA picture and where it goes."""
    W = text.split(); best = None
    def cut(n):
        rows, L = [], len(" ".join(W))/n
        for w in W:
            if rows and (len(rows) >= n or len(" ".join(rows[-1]+[w])) <= L+2): rows[-1].append(w)
            else: rows.append([w])
        return rows
    f0 = font(fnt, 100)
    for n in range(1, min(5, len(W))+1):
        R = cut(n); w = max(f0.getlength(" ".join(r)) for r in R); h = 118*len(R); r = c.space(e, w/h, .6)
        if r is not None: px = min(r[2]*c.W/w*100, c.H*size); best = (px, R, r) if best is None or px > best[0]*1.04 else best
    if best is None: best = (c.H*.07, [W], (.5, .88, .8))
    px, R, (x, y, *_) = best; f = font(fnt, px); w = int(max(f.getlength(" ".join(r)) for r in R))+8; lh = px*1.18; im = Image.new("RGBA", (w, int(lh*len(R)+px*.3)), (0, 0, 0, 0)); d = ImageDraw.Draw(im); right = x > c.anchor[0]/c.W
    for j, r in enumerate(R):
        X = 4 if right else w-4-f.getlength(" ".join(r))
        for q in r: col = cols[1] if q.strip(",.!?") == key else cols[0]; d.text((X, j*lh), q, font=f, fill=(col[2], col[1], col[0], 255)); X += f.getlength(q+" ")
    return np.array(im), x, y
# ---------- looks (whole-frame color) ----------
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
    g = lambda i: cv2.LUT(i, curve([(0, 0), (24, 6), (60, 56), (120, 124), (200, 218), (255, 252)]))
    return vignette(c, over(c, dark(g(neutral(c.B)), e.get("bg", .42)), g(him(c.F))))
@fx("bwstreet", "look", "Hold You Down")
def bwstreet(c, img, u, e):
    """High-contrast black and white."""
    f = lambda i: cv2.cvtColor(him(i), cv2.COLOR_BGR2GRAY); me = cv2.LUT(f(c.F), curve([(0, 0), (30, 8), (95, 112), (165, 212), (255, 255)])); bg = cv2.LUT(f(c.B), curve([(0, 0), (90, 14), (200, 74), (255, 118)]))
    return add_grain(c, vignette(c, cv2.merge([maskmix(bg, me, c.mask())]*3)), 4)
@fx("colorpop", "look", "Everybody Shooters Too")
def colorpop(c, img, u, e):
    """He stays in full, rich color and everything else goes cold gray. hue = keep one color of the room too (OpenCV 0-180 wheel)."""
    g = lambda i: cv2.LUT(i, curve([(0, 0), (30, 6), (120, 116), (200, 214), (255, 251)])); room = g(neutral(c.B)); cool = cv2.LUT(sat(room, .10), curve([(0, 0), (90, 26), (200, 104), (255, 150)])); b, gg, r = cv2.split(cool); cool = cv2.merge([cv2.add(b, 7), cv2.add(gg, 2), cv2.subtract(r, 3)])
    if "hue" in e: h = cv2.cvtColor(room, cv2.COLOR_BGR2HSV); d = np.abs(((h[..., 0].astype(np.int16)-e["hue"]+90) % 180)-90); k = (np.clip((e.get("width", 12)-d)/5, 0, 1)*np.clip((h[..., 1].astype(np.float32)-45)/40, 0, 1)*255).astype(np.uint8); cool = maskmix(cool, mul(sat(room, 1.9), .62), cv2.GaussianBlur(k, (0, 0), 5))
    return vignette(c, over(c, cool, sat(g(him(c.F)), 1.1)))
def sidelight(c, img, k, left, right, mid, wide):
    """A colored light on each side of x = mid. The middle keeps its own color, so his face stays natural."""
    x = (np.arange(c.W, dtype=np.float32)[None]-mid)/wide; l = cv2.LUT(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), curve([(0, 0), (60, 78), (140, 205), (255, 255)])); out = img
    for s, col in ((-1, left), (1, right)): w = np.repeat(smoothstep(s*x+.02)*k, c.H, 0).astype(np.float32); out = cv2.blendLinear(out, cv2.merge([cv2.multiply(l, q/255) for q in col]), 1-w, w)
    return out
@fx("splitlight", "look", "3 AM In Oakland")
def splitlight(c, img, u, e):
    """Split light: magenta on one side of him, teal on the other, natural skin in the middle, room near black."""
    return twolights(c, (200, 50, 235), (215, 190, 40), e.get("k", .62))
@fx("coldflash", "look", "3 AM In Oakland")
def coldflash(c, img, u, e):
    """Cold flash: harsh icy light on him, deep blacks, almost no color, room falls off like a real flash."""
    def g(i, k): i = sat(cv2.LUT(neutral(i), curve(k)), .42); b, gg, r = cv2.split(i); return cv2.merge([cv2.LUT(b, curve([(0, 8), (128, 138), (255, 252)])), cv2.LUT(gg, curve([(0, 4), (128, 133), (255, 254)])), cv2.LUT(r, curve([(0, 0), (128, 116), (255, 244)]))])
    return add_grain(c, vignette(c, over(c, g(c.B, [(0, 0), (90, 34), (190, 128), (255, 176)]), g(c.F, [(0, 0), (34, 6), (95, 128), (165, 232), (255, 255)])), .7), 3)
@fx("colorroom", "look", "Need Love")
def colorroom(c, img, u, e):
    """Color room: the whole room turns one loud color, he stays natural. colors = list of [b, g, r], one per beat group; they roll into each other."""
    C = np.float32(e.get("colors", [[22, 62, 236], [48, 206, 96]])); n = len(C); p = np.clip(u/max(e["dur"], 1e-3), 0, .9999)*n; i = int(p); d = e["dur"]/n; q = smoothstep((p-i)*d/.12); col = C[i]*q+C[max(0, i-1)]*(1-q)
    l = cv2.cvtColor(c.B, cv2.COLOR_BGR2GRAY); s = cv2.resize(cv2.GaussianBlur(cv2.resize(l, None, fx=.125, fy=.125, interpolation=cv2.INTER_AREA), (0, 0), 6), (c.W, c.H)); l = cv2.LUT(cv2.addWeighted(s, .6, l, .4, 0), curve([(0, 14), (110, 110), (215, 222), (255, 245)])); hi = cv2.subtract(l, 205)
    bg = cv2.merge([cv2.add(cv2.multiply(l, float(v)/255), cv2.multiply(hi, .7)) for v in col]); me = cv2.LUT(him(c.F), curve([(0, 0), (24, 8), (90, 104), (170, 200), (255, 252)]))
    rim = cv2.resize(cv2.GaussianBlur(cv2.resize(cv2.bitwise_not(c.mask()), None, fx=.125, fy=.125), (0, 0), 3), (c.W, c.H)); me = cv2.add(me, cv2.merge([cv2.multiply(rim, float(v)/255*.16) for v in col])); return vignette(c, over(c, bg, me), .4)
@fx("redthreat", "look", "Need Love")
def redthreat(c, img, u, e):
    """Red threat: everything drops to dark red and black. Use it for a beat or two."""
    l = cv2.cvtColor(neutral(c.F), cv2.COLOR_BGR2GRAY); b = cv2.cvtColor(c.B, cv2.COLOR_BGR2GRAY); room = cv2.merge([cv2.multiply(b, .05), cv2.multiply(b, .012), cv2.LUT(b, curve([(0, 40), (200, 140), (255, 160)]))]); me = cv2.merge([cv2.LUT(l, curve([(0, 2), (150, 8), (255, 70)])), cv2.LUT(l, curve([(0, 0), (150, 10), (255, 80)])), cv2.LUT(l, curve([(0, 8), (60, 40), (130, 170), (200, 250), (255, 255)]))]); return vignette(c, over(c, room, me), .6)
@fx("nighttape", "look", "3 AM In Oakland")
def nighttape(c, img, u, e):
    """Night tape: split light with a softer picture, 16mm grain and light scratches."""
    return dust(c, add_grain(c, cv2.GaussianBlur(twolights(c, (200, 50, 235), (215, 190, 40), e.get("k", .5), .34), (0, 0), .9), 5), 7, 1)
@fx("washed", "look", "Hold You Down")
def washed(c, img, u, e):
    """Washed film: blacks lifted to soft gray, gentle S-curve, light grain."""
    g = lambda i, k: sat(cv2.LUT(i, curve(k)), .9); return add_grain(c, over(c, g(neutral(c.B), [(0, 34), (100, 66), (200, 148), (255, 190)]), g(him(c.F), [(0, 30), (50, 58), (115, 132), (200, 212), (255, 242)])), 3)
# ---------- time ----------
@fx("shot", "time", "base of every video")
def shot(c, t, u, e):
    """Cutaway shot: shows the source from second b for a moment, then comes back in sync."""
    return round((e["b"]+u)*c.fps)/c.fps
@fx("ramp", "time", "Zilla Huntin, Triple Threat, Hold You Down, 3 AM In Oakland")
def ramp(c, t, u, e):
    """Speed ramp: glides down to 40 percent, then rushes back and lands on the song. The speed curve is smooth, no steps."""
    d = e["dur"]; p = clip01(u/d); return t-e.get("k", 1)*.19*d*(.5-.5*np.cos(2*np.pi*p**1.6))
@fx("stutter", "time", "Everybody Shooters Too")
def stutter(c, t, u, e):
    """Stutter ramp: jumps back, races at 300 percent for 5 frames, lands at 110 percent scale and settles."""
    n = 5/c.fps; c.post.append(lambda i, q=u: move(c, i, lambda v: (1+.10*smoothstep((v-n+.07)/.07)*np.exp(-max(0, v-n)*9), 0, 0, 0), q))
    return round((t-2*n+2*u)*c.fps)/c.fps if u < n else t
@fx("slowinsert", "time", "3 AM In Oakland")
def slowinsert(c, t, u, e):
    """Slow-mo detail: cuts to a tight shot at 40 percent speed with a slow push. It frames his whole face and chain by itself; x, y, z pick another crop."""
    q = (e["b"]+.4*e["dur"]/2)*c.fps; fx_, fy_, fw, fh = c.tr("face", q); z = e.get("z", float(np.clip(1/(5.2*fh), 1.25, 2.4))); x, y = (e["x"], e["y"]) if "x" in e else (fx_, fy_+fh*.85); x, y = x*c.W, y*c.H
    s = z*(1+.05*u); w, h = c.W/s, c.H/s; x0, y0 = np.clip(x-w/2, 0, c.W-w), np.clip(y-h/2, 0, c.H-h); c.pre.append(np.float32([[s, 0, -s*x0], [0, s, -s*y0]])); return e["b"]+.4*u
@fx("boomerang", "time", "10 Best Music Video Effects (link 3)")
def boomerang(c, t, u, e):
    """Back and forth: the move plays forward, glides backward, then forward again and lands back on the song. He never jumps."""
    from scipy.interpolate import PchipInterpolator as P
    return e["at"]+e["dur"]*float(P([0, .38, .64, 1], [0, .62, .30, 1])(clip01(u/e["dur"])))
# ---------- moves ----------
@fx("bounce", "move", "10 Best Music Video Effects (link 3)")
def bounce(c, img, u, e):
    """Camera bounce: in to 128 percent on his face and back out, with motion blur."""
    return move(c, img, lambda v: (1+.28*e.get("k", 1)*np.sin(np.pi*clip01(v/e["dur"])**.75)**2, 0, 0, 0), u)
@fx("camflash", "move", "10 Best Music Video Effects (link 3)", ask=True)
def camflash(c, img, u, e):
    """Camera flash: a big frozen picture of him flashes on the wall behind him and fades. His real face stays clear."""
    st = c.state(e)
    if "s" not in st: ax, ay = c.anchor; side = c.side(e); sh = side-ax; M = np.float32([[1.45, 0, ax-1.45*ax+sh], [0, 1.45, ay-1.45*ay+c.H*.12]]); st["s"] = cv2.warpAffine(cv2.bitwise_and(img, cv2.merge([c.mask()]*3)), M, (c.W, c.H))
    return top(c, img, screen(img, mul(st["s"], .95*float(smoothstep(1-u/e["dur"])))))
@fx("flicker", "move", "10 Best Music Video Effects (link 3)", ask=True)
def flicker(c, img, u, e):
    """Flicker: every other frame swaps. mode = black, mirror (flipped copy, lined up on his face) or zoom (bigger copy)."""
    if int(u*c.fps+.5) % 2 == 0: return img
    ax, ay = c.anchor; return {"black": lambda: mul(img, .06), "mirror": lambda: cv2.warpAffine(img, np.float32([[-1, 0, 2*ax], [0, 1, 0]]), (c.W, c.H), borderMode=cv2.BORDER_REFLECT), "zoom": lambda: aff(img, 1.3, cx=ax, cy=ay)}[e.get("mode", "black")]()
@fx("punch", "move", "all five")
def punch(c, img, u, e):
    """Punch-in: pushes to 115 percent on his face on the hit (130 on the hardest) and eases back."""
    d = e["dur"]; return move(c, img, lambda v: (1+.15*e.get("k", 1)*smoothstep((v+.02)/.07)*(1-smoothstep((v-.07)/max(.1, d-.07))), 0, 0, 0), u)
@fx("shake", "move", "Zilla Huntin, Triple Threat, Everybody Shooters Too")
def shake(c, img, u, e):
    """Bass shake: one hard 18 px kick that rings out smoothly in a third of a second. Never shows the edge of the picture."""
    k, d = e.get("k", 1), e["dur"]
    def f(v): a = k*np.exp(-v*9)*(1-smoothstep((v-d*.7)/(d*.3)))*smoothstep((v+.03)/.05); w = 2*np.pi*7.5*v; return 1+.085*a, 15*a*np.sin(w+.6), 18*a*np.cos(w), .7*a*np.sin(w*.8)
    return move(c, img, f, u)
@fx("expo", "move", "Zilla Huntin")
def expo(c, img, u, e):
    """Hot pop: the light blows out warm on the hit and falls back in a third of a second. His face keeps its detail."""
    a = .9*e.get("k", 1)*(1-float(smoothstep(u/e["dur"]))); hot = cv2.multiply(cv2.LUT(img, curve([(0, 0), (40, 34), (110, 190), (170, 248), (255, 255)])), (.74, .93, 1.05, 0)); return cv2.addWeighted(img, 1-a, hot, a, 0)
# ---------- transitions (come from source second b, land on the song at the end) ----------
@fx("flash", "transition", "all five", ask=True)
def flash(c, img, u, e):
    """Flash frame: one white frame, one at 55 percent, one at 20."""
    a = [.95, .55, .2, 0][min(3, int(round(u*c.fps)))]; return cv2.addWeighted(img, 1-a, np.full_like(img, 255), a, 0)
@fx("zoomcut", "transition", "Triple Threat, Hold You Down, Everybody Shooters Too, Zilla Huntin")
def zoomcut(c, img, u, e):
    """Zoom-blur: the old shot rushes forward, the new one settles out of the blur. Both turn on his face, so the eye never has to hunt."""
    p = clip01(u/e["dur"])
    if p < .5: o = c.look(c.other(e, u)); q = 2*p; x, y = c.oanchor; return zoomblur(aff(o, 1+.9*q**3, cx=x, cy=y), .42*q**2, 13, x, y)
    q = 1-float(ease((p-.5)*2)); x, y = c.anchor; return zoomblur(aff(img, 1+.30*q, cx=x, cy=y), .40*q, 13, x, y)
@fx("whip", "transition", "Hold You Down")
def whip(c, img, u, e):
    """Whip pan: both shots slide through on one smear."""
    p = clip01((u+.5/c.fps)/e["dur"]); q = float(smoothstep(p)); o = c.look(c.other(e, u)); x = int(q*c.W); return hblur(np.hstack([o, img])[:, x:x+c.W], 260*np.sin(np.pi*p)**1.5)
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
    """Ghost dissolve: the old shot melts away behind him while the new one comes up. Two faces are never mixed."""
    p = clip01(u/e["dur"]); o = c.look(c.other(e, u)); om = c._om; room = float(smoothstep(p*1.15)); me = float(smoothstep((p-.35)/.55)); out_ = 1-float(smoothstep(p/.5)); x, y = c.oanchor
    b = cv2.addWeighted(o, 1-room, img, room, 0) if me <= 0 else None; base = c.look(c.raw, c._m, hide=True); obase = c.look(c._oraw, om, hide=True); r = cv2.addWeighted(obase, 1-room, base, room, 0); s = 1+.10*p
    r = maskmix(r, aff(o, s, cx=x, cy=y), cv2.multiply(cv2.GaussianBlur(aff(om, s, cx=x, cy=y), (0, 0), 1+9*p), out_)); return maskmix(r, img, cv2.multiply(c.mask(), me))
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
    """Slit reveal: black, with only a thin strip across his eyes, then it opens on the beat. open = second it opens."""
    st = c.state(e); cy = c.anchor[1]; st["y"] = cy = st.get("y", cy)*.8+cy*.2; o = e.get("open", e["dur"]*.5); q = float(smoothstep((u-o)/.24)); h = c.H*.085; a, b = (cy-h)*(1-q), (cy+h)*(1-q)+c.H*q; out = np.zeros_like(img); out[int(a):int(np.ceil(b))] = img[int(a):int(np.ceil(b))]; return out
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
    """Film run-out: the frame burns white with the film's sprocket hole showing on the empty side, red at the bottom."""
    a = e.get("k", 1)*clip01(1-u/e["dur"])**1.3; i = cv2.addWeighted(cv2.LUT(img, curve([(0, 70), (70, 195), (140, 250), (255, 255)])), a, img, 1-a, 0); y = np.linspace(0, 1, c.H, dtype=np.float32)[:, None, None]
    i = np.clip(i+a*(95*(1-y)*np.float32([1, 1, 1])+np.clip(y-.55, 0, 1)*np.float32([-210, -210, 60])), 0, 255).astype(np.uint8); o = i.copy(); s = c.side(e) < c.W/2; x0, x1 = (int(c.W*.035), int(c.W*.105)) if s else (int(c.W*.895), int(c.W*.965)); y0, y1 = int(c.H*.36), int(c.H*.64); r = 30
    for a1, b1 in (((x0+r, y0), (x1-r, y1)), ((x0, y0+r), (x1, y1-r))): cv2.rectangle(o, a1, b1, (16, 14, 18), -1)
    for q in ((x0+r, y0+r), (x1-r, y0+r), (x0+r, y1-r), (x1-r, y1-r)): cv2.circle(o, q, r, (16, 14, 18), -1, cv2.LINE_AA)
    return top(c, i, cv2.addWeighted(o, min(1, a*1.6), i, 1-min(1, a*1.6), 0))
@fx("xray", "transition", "INSANE Music Video Effects with AI (link 1)")
def xray(c, img, u, e):
    """X-ray cut: the old shot turns to X-ray, flips to negative on the cut, and the new shot comes out of X-ray."""
    f = int(u*c.fps+.5); n = max(1, int(round(e["dur"]*c.fps/4))); i = c.look(c.other(e, u)) if f < 2*n else img; g = cv2.GaussianBlur(cv2.cvtColor(c.raw if f >= 2*n else c.other(e, u), cv2.COLOR_BGR2GRAY), (0, 0), 1.2)
    d = cv2.subtract(255, cv2.createCLAHE(3, (6, 6)).apply(g)).astype(np.float32); s = cv2.GaussianBlur(g, (0, 0), 7).astype(np.float32); edge = np.abs(g-s)*3.4; x = np.clip((d*.62+edge-34)*1.25, 0, 255); x = cv2.add(x.astype(np.uint8), cv2.GaussianBlur(np.clip(edge, 0, 255).astype(np.uint8), (0, 0), 6))
    x = cv2.LUT(x, curve([(0, 0), (70, 16), (170, 150), (255, 255)])); film = cv2.merge([cv2.LUT(x, curve([(0, 24), (255, 255)])), cv2.LUT(x, curve([(0, 10), (150, 150), (255, 250)])), cv2.LUT(x, curve([(0, 2), (150, 112), (255, 238)]))])
    return [film, cv2.subtract(255, film), film, cv2.addWeighted(film, .45, img, .55, 0)][min(3, f//n)]
@fx("flip", "move", "found while matching")
def flip(c, img, u, e):
    """Camera flip: the picture rolls upside down on the hit, holds, and rolls back, with motion blur. Never shows the edge of the picture."""
    d = e["dur"]; q = min(.3, d*.3); P = lambda v: float(smoothstep(v/q)*(1-smoothstep((v-d+q)/q))); ax, ay = c.anchor; cx, cy = c.W/2, c.H/2; c.anchor = (cx, cy)
    def f(v): p = P(v); return 1+.85*np.sin(np.pi*p), 0, 0, 180*p
    i = move(c, img, f, u, .8); c.anchor = (ax, ay); return i
# ---------- frame styles ----------
@fx("widescreen", "frame", "3 AM In Oakland, Need Love")
def widescreen(c, img, u, e):
    """Widescreen bars: 2.39 movie bars slide in and stay. The picture slides under them so his hat and face stay in."""
    q = float(smoothstep(u/.35)); h = int((c.H-c.W/2.39)/2*q); f = c.tr("face", c.x); hat = (f[1]-f[3]*1.25)*c.H; st = c.state(e); w = np.clip(h+c.H*.02-hat, 0, h*.95)*q; st["w"] = w = st.get("w", w)*.9+w*.1; img = aff(img, 1, 0, w) if w > .5 else img; c._m = aff(c.mask(), 1, 0, w) if w > .5 else c._m; o = img.copy(); o[:h] = 0; o[c.H-h:] = 0; return o
@fx("oldtv", "frame", "Hold You Down")
def oldtv(c, img, u, e):
    """Square frame: a clean 4:3 picture with black sides that stays centered on him."""
    w = int(c.H*4/3); x = np.clip(c.tr("cx", c.x)*c.W-w/2, 0, c.W-w); a = (c.W-w)/2; M = np.float32([[1, 0, a-x], [0, 1, 0]]); o = cv2.warpAffine(img, M, (c.W, c.H)); c._m = cv2.warpAffine(c.mask(), M, (c.W, c.H)); a = int(a); o[:, :a] = 0; o[:, a+w:] = 0; return o
@fx("double", "frame", "Hold You Down, Zilla Huntin")
def double(c, img, u, e):
    """Double exposure: a second, bigger shot of him floats in the empty side of the room, behind him. b = the second it comes from."""
    d = e["dur"]; k = .78*io(u, d, .35, .25); o = c.look(c.other(e, u)); m = c._om; x, y = c.oanchor; s = 1.15+.06*u/d; M = np.float32([[s, 0, c.side(e)-s*x], [0, s, c.H*.40-s*y]]); g = cv2.warpAffine(cv2.bitwise_and(o, cv2.merge([m]*3)), M, (c.W, c.H)); g = cv2.LUT(sat(g, .7), curve([(0, 0), (30, 10), (150, 175), (255, 255)])); return top(c, img, screen(mul(img, 1-.25*k), mul(g, k)))
@fx("rush", "frame", "Hold You Down")
def rush(c, img, u, e):
    """Rush: the room streaks past him while he stays sharp."""
    a = e.get("k", 1)*float(smoothstep((u+.04)/.1)*(1-smoothstep((u-.1)/max(.1, e["dur"]-.1))*.9)); base = c.look(c.raw, c._m, hide=True); return top(c, img, zoomblur(aff(base, 1+.10*a, cx=c.anchor[0], cy=c.anchor[1]), .6*a, 20, *c.anchor))
@fx("filmedge", "frame", "Everybody Shooters Too")
def filmedge(c, img, u, e):
    """Raw film edge: a torn strip of film slides in on the empty side with pink light bleeding off it. Always behind him."""
    k = io(u, e["dur"], .22, .18); left = c.side(e) < c.W/2; f = c.n//4; H, W = c.H, c.W; r = np.random.default_rng(f); w = W*(.19*k-.03*(1-k)+.004*r.normal()); E = (w+26*noise1d(H, f % 5*3+1))[:, None]; X = np.arange(W)[None]; fb = filmbase(c); tx = np.take(fb, (np.arange(W)+int(r.integers(0, 300))) % fb.shape[1], axis=1); s = img if left else img[:, ::-1]
    bl = (np.clip(1-(X-E)/(W*.15), 0, 1)**2*(X >= E)).astype(np.float32)*k; i = screen(s, np.dstack([bl*92, bl*52, bl*175]).astype(np.uint8)); i = np.where((X < E)[..., None], cv2.multiply(tx, (.86, .78, .95, 0)), i).astype(np.uint8)
    ed = np.where(np.abs(X-E) < (4+11*np.abs(noise1d(H, f % 5*3+2)))[:, None], 235, 0).astype(np.uint8); i = cv2.add(i, cv2.merge([cv2.GaussianBlur(ed, (0, 0), 1.2)]*3)); i = i if left else i[:, ::-1].copy(); return dust(c, top(c, img, i), 10, 2)
@fx("colorshift", "frame", "10 Best Music Video Effects (link 3)")
def colorshift(c, img, u, e):
    """Color shift: the two side lights roll smoothly through the color wheel while his face keeps its own color."""
    h = lambda a: tuple(float(v) for v in cv2.cvtColor(np.uint8([[[int(a) % 180, 205, 240]]]), cv2.COLOR_HSV2BGR)[0, 0]); a = 150+180*e.get("turns", 1)*u/e["dur"]; return twolights(c, h(a), h(a+85), .6)
@fx("lightning", "frame", "Everybody Shooters Too", ask=True)
def lightning(c, img, u, e):
    """Lightning: the room behind him pops cold white twice, fast, then falls back to dark. He catches half of it."""
    f = int(u*c.fps+.5); a = {0: .85, 1: .35, 2: .1, 3: .9, 4: .65, 5: .46, 6: .32, 7: .2, 8: .1}.get(f, 0); hot = cv2.multiply(cv2.LUT(c.B, curve([(0, 10), (80, 120), (160, 220), (255, 250)])), (1.0, .93, .84, 0)); lit = cv2.multiply(cv2.LUT(img, curve([(0, 4), (80, 120), (160, 220), (255, 255)])), (1.03, .97, .9, 0)); return maskmix(cv2.addWeighted(img, 1-a, hot, a, 0), cv2.addWeighted(img, 1-a*.55, lit, a*.55, 0), c.mask())
@fx("filmgate", "frame", "Everybody Shooters Too, 3 AM In Oakland")
def filmgate(c, img, u, e):
    """Film gate: rounded 4:3 film window on black, centered on him, with a light weave and edge light."""
    W, H = c.W, c.H; h = int(H*.97); w = int(h*4/3); s = h/H; x = np.clip(c.tr("cx", c.x)*W-w/s/2, 0, W-w/s); M = np.float32([[s, 0, -x*s], [0, s, 0]]); j = cv2.warpAffine(img, M, (w, h), flags=cv2.INTER_AREA); j = dust(c, j, 10, 2, cv2.warpAffine(c.mask(), M, (w, h)))
    lk = np.zeros((1, 40, 3), np.float32); lk[0, :9] = np.linspace(1, 0, 9)[:, None]*np.float32([40, 26, 70]); j = cv2.add(j, cv2.resize(lk, (w, h)).astype(np.uint8))
    if "fg" not in _tex:
        m = np.zeros((h*2, w*2), np.uint8); q = 84; cv2.rectangle(m, (q, 0), (w*2-q, h*2), 255, -1); cv2.rectangle(m, (0, q), (w*2, h*2-q), 255, -1)
        for a in ((q, q), (w*2-q, q), (q, h*2-q), (w*2-q, h*2-q)): cv2.circle(m, a, q, 255, -1)
        _tex["fg"] = cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA)
    out = np.zeros_like(img); x0 = (W-w)//2; y0 = (H-h)//2; out[y0:y0+h, x0:x0+w] = maskmix(np.zeros_like(j), j, _tex["fg"]); T = c.n/c.fps; return cv2.warpAffine(out, np.float32([[1, 0, 1.6*np.sin(T*17)], [0, 1, 2.6*np.sin(T*23+1)]]), (W, H))
@fx("projector", "frame", "saved film recipe")
def projector(c, img, u, e):
    """Projector strip: the picture runs past like film with sprocket holes, slows down and locks, centered on him."""
    d = e["dur"]; W, H = c.W, c.H; h = int(H*.84); w = int(h*4/3); s = h/H; x = np.clip(c.tr("cx", c.x)*W-w/s/2, 0, W-w/s); j = cv2.warpAffine(img, np.float32([[s, 0, -x*s], [0, s, 0]]), (w, h), flags=cv2.INTER_AREA); gap = int(H*.05); cell = h+gap
    R = lambda v: 3*max(0, 1-v/(d*.55))**3; run = R(u); sp = abs(R(u)-R(u+1/c.fps))*cell; off = (run % 1)*cell+1.2*np.sin(c.n*.9); m = int(W*.055); S = np.full((H+2*cell, w+2*m, 3), 14, np.uint8)
    for k in range(-1, 3):
        y = int((H-h)/2+cell+k*cell)
        if y+h <= S.shape[0] and y >= 0: S[y:y+h, m:m+w] = j
    for k in range(0, S.shape[0], cell//5):
        for x in (m//2-16, m+w+m//2-16): cv2.rectangle(S, (x, k+14), (x+34, k+14+46), (190, 198, 202), -1, cv2.LINE_AA)
    v = cv2.warpAffine(S, np.float32([[1, 0, 0], [0, 1, -float(np.clip(cell-off, 0, S.shape[0]-H))]]), (S.shape[1], H)); v = cv2.blur(v, (1, int(min(160, sp*.6)))) if sp > 4 else v; out = np.zeros_like(img); x = (W-v.shape[1])//2; out[:, x:x+v.shape[1]] = v; return out
@fx("mirror", "frame", "Triple Threat")
def mirror(c, img, u, e):
    """Mirror: the frame splits down the middle and reflects. He sits whole in his half, never cut by the seam."""
    w = c.W//2; s = 1+.03*u/e["dur"]; x = np.clip(c.tr("cx", c.x)*c.W*s-w/2, 0, c.W*s-w); M = np.float32([[s, 0, -x], [0, s, -(s-1)*c.H*.3]]); l = cv2.warpAffine(img, M, (w, c.H), borderMode=cv2.BORDER_REFLECT); return np.hstack([l, l[:, ::-1]])
@fx("film16", "frame", "3 AM In Oakland, Everybody Shooters Too")
def film16(c, img, u, e):
    """16mm film: fine grain, a few specks and a slow, slight weave."""
    T = c.n/c.fps; return dust(c, add_grain(c, aff(img, 1.01, 1.5*np.sin(T*13), 2.2*np.sin(T*19+1)), 5), 14, 2)
@fx("streak", "frame", "Triple Threat")
def streak(c, img, u, e):
    """Light streak: a cool horizontal flare off his chain. It never crosses his face."""
    fx_, fy_, fw, fh = c.tr("face", c.x); s = cv2.resize(img, None, fx=.25, fy=.25, interpolation=cv2.INTER_AREA); h, w = s.shape[:2]; v = s.max(2).astype(np.float32); sa = (s.max(2)-s.min(2)).astype(np.float32); y0, y1, x0, x1 = int((fy_+fh*.75)*h), int((fy_+fh*3.0)*h), int((fx_-fw*.8)*w), int((fx_+fw*.8)*w); box = np.zeros((h, w), np.float32); box[max(0, y0):max(0, y1), max(0, x0):max(0, x1)] = 1
    v = v*box*(sa < 70); on = v[box > 0]; lim = max(e.get("min", 120), np.percentile(on, 98.5)) if on.size else 255; hi = np.clip((v-lim)/25, 0, 1); st = c.state(e); hi = st["h"] = hi if "h" not in st else st["h"]*.55+hi*.45
    a = cv2.blur(hi, (241, 1))*9+cv2.blur(hi, (81, 1))*5+cv2.GaussianBlur(hi, (0, 0), 3)*.5; a = cv2.GaussianBlur(a, (0, 0), .9); a = np.clip(a*150*e.get("k", 1)*io(u, e["dur"], .3, .2), 0, 210); return screen(img, cv2.resize(np.dstack([a, a*.72, a*.5]).astype(np.uint8), (c.W, c.H), interpolation=cv2.INTER_CUBIC))
@fx("outline", "frame", "Zilla Huntin", ask=True)
def outline(c, img, u, e):
    """Outline glow: a clean glowing line that hugs him, drawn behind him so it never covers him. color = [b, g, r]."""
    K = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)); m = cv2.morphologyEx((cv2.resize(c.mask(), None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA) > 110).astype(np.uint8)*255, cv2.MORPH_CLOSE, K(25)); cs = [q for q in cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0] if cv2.contourArea(q) > 9000]; m = cv2.drawContours(np.zeros_like(m), cs, -1, 255, -1); f = cv2.GaussianBlur(m, (0, 0), 7).astype(np.float32); st = c.state(e); f = st["f"] = f if "f" not in st else st["f"]*.12+f*.88
    ring = np.clip(1-np.abs(f-62)/34, 0, 1)*255*io(u, e["dur"]); ring = cv2.GaussianBlur(ring, (0, 0), 1); col = np.float32(e.get("color", [20, 120, 255])); g = cv2.GaussianBlur(ring, (0, 0), 12)*1.1; L = lambda a: cv2.resize(np.clip(a[..., None]/255*col, 0, 255).astype(np.uint8), (c.W, c.H)); i = maskmix(screen(img, L(g)), np.broadcast_to(np.uint8(col*.6+100), img.shape).copy(), cv2.resize(np.uint8(ring), (c.W, c.H))); return top(c, img, i)
@fx("rain", "frame", "Everybody Shooters Too", ask=True)
def rain(c, img, u, e):
    """Rain: thin streaks at two depths, all behind him. Keep it to one bar."""
    lay = []
    for d, (n, L, sp, v) in enumerate(((420, 70, 2300, 105), (90, 170, 3600, 80))):
        if ("rn", d) not in _tex:
            r = np.random.default_rng(d); t = np.zeros((c.H*2, c.W), np.uint8)
            for _ in range(n): x, y = int(r.integers(0, c.W)), int(r.integers(0, c.H*2)); q = int(L*r.uniform(.6, 1.3)); cv2.line(t, (x, y), (x-int(q*.10), y+q), int(v*r.uniform(.5, 1)), 1+d, cv2.LINE_AA)
            _tex["rn", d] = t
        t = _tex["rn", d]; s = int(c.H*2-(u*sp) % (c.H*2)); lay.append(np.roll(t, -s, 0)[:c.H])
    a = cv2.multiply(cv2.add(lay[0], cv2.multiply(lay[1], .6)), io(u, e["dur"])); return top(c, img, screen(img, cv2.merge([a, a, cv2.multiply(a, .92)])))
# ---------- things behind him ----------
@fx("clones", "behind", "found while matching")
def clones(c, img, u, e):
    """Three of you: two copies step out to the sides, a little smaller and darker, spaced so nobody overlaps, and step back in."""
    d = e["dur"]; st = c.state(e)
    if "w" not in st: q = [c.tr("body", c.tmap(e["at"]+d*v)*c.fps) for v in np.linspace(0, 1, 12)]; st["w"] = np.mean([b[1]-b[0] for b in q])
    k = .86; x = c.W*np.clip(st["w"]*.98, .2, .34)*float(smoothstep(u/.32)*(1-smoothstep((u-d+.26)/.26))); cx = c.tr("cx", c.x)*c.W; m = c.mask(); out = img; g = cv2.multiply(cv2.LUT(img, curve([(0, 0), (255, 200)])), (1.02, .97, .94, 0))
    for s in (-1, 1): M = np.float32([[k, 0, cx*(1-k)+s*x], [0, k, c.H*(1-k)]]); out = maskmix(out, cv2.warpAffine(g, M, (c.W, c.H), flags=cv2.INTER_AREA), cv2.warpAffine(m, M, (c.W, c.H)))
    return top(c, img, out)
@fx("echo", "behind", "10 Best Music Video Effects (link 3)")
def echo(c, img, u, e):
    """Echo trails: soft ghosts of his last moves hang behind him and fade like smoke."""
    out = img; N = 6; rate = io(u, e["dur"], .3, .2)
    for k in range(N, 0, -1):
        j = c.n-k*3
        if j < 0 or u*c.fps < k*3: continue
        g = c.look(*c.grab("e", c.tmap(j/c.fps)*c.fps)); m = cv2.GaussianBlur(c._lm, (0, 0), .8+k*.9); out = maskmix(out, g, cv2.multiply(m, rate*(.62-.085*k)))
    return top(c, img, out)
@fx("freezeecho", "behind", "10 Best Music Video Effects (link 3)")
def freezeecho(c, img, u, e):
    """Freeze echo: he freezes on the hit, see-through copies glide out into the empty side and back into him."""
    st = c.state(e)
    if "i" not in st: st["i"] = img.copy(); st["m"] = c.mask().copy(); st["s"] = np.sign(c.side(e)-c.anchor[0]) or 1
    d = e["dur"]; out = st["i"].copy(); w = c.W*.15
    for k, a in ((2, .34), (1, .6)): x = st["s"]*w*k*np.sin(np.pi*clip01(u/d))**.7; M = np.float32([[1, 0, x], [0, 1, 0]]); out = maskmix(out, cv2.warpAffine(st["i"], M, (c.W, c.H), borderMode=cv2.BORDER_REFLECT), cv2.multiply(cv2.warpAffine(st["m"], M, (c.W, c.H)), a))
    c._m = st["m"]; return maskmix(out, st["i"], st["m"])
@fx("scribble", "behind", "10 Best Music Video Effects, INSANE Effects (links 1 and 3)")
def scribble(c, img, u, e):
    """Scribbles: a hand-drawn crown that sits on his hat and lines around his head, redrawn 8 times a second, always behind him. No glow. color = [b, g, r]."""
    x, y, fw, fh = c.tr("face", c.x); cx, fy, w = x*c.W, y*c.H, fw*c.W*1.5; r = np.random.default_rng(int(u*8)+3); lay = np.zeros((c.H, c.W), np.uint8); hat = fy-fh*c.H*1.02; H = min(w*.62, max(20, hat-c.H*.035)/1.25); W = w*.56; crown = np.float32([[-W, 0], [-W*1.1, -H], [-W*.5, -H*.42], [0, -H*1.25], [W*.5, -H*.42], [W*1.1, -H], [W, 0], [-W, 0]])+[cx, hat]
    def line(P, t, j=1):
        P = np.float32(P); n = 14; pts = np.concatenate([np.linspace(P[i], P[i+1], n) for i in range(len(P)-1)]); pts += cv2.GaussianBlur(r.normal(0, 7*j, pts.shape).astype(np.float32), (1, 9), 2); cv2.polylines(lay, [np.int32(pts*8)], False, 255, t, cv2.LINE_AA, 3)
    grow = max(2, int(len(crown)*min(1, u/.25))); line(crown[:grow], 6); line(crown[:grow]+r.normal(0, 3, 2), 3)
    if u > .2:
        for s in (-1, 1):
            for k in range(3): a = np.radians(-34+34*k); x0, y0 = cx+s*w*1.15, fy+w*(-.25+.42*k); L = w*(.36+.1*r.random()); line([[x0, y0], [x0+s*L*np.cos(a), y0+L*np.sin(a)]], 5, .6)
    return top(c, img, maskmix(img, solid(lay, e.get("color", (235, 245, 248))), cv2.multiply(lay, io(u, e["dur"], .05, .12))))
@fx("mixedmedia", "behind", "INSANE Music Video Effects with AI (link 1)")
def mixedmedia(c, img, u, e):
    """Mixed media: a painted, scanned-paper world around him. Red paint and white pen follow his shape, brushed paper edges, new marks 10 times a second. He stays clean, sharp and on top."""
    st = c.state(e); k = int(u*10); H, W = c.H, c.W
    if st.get("k") != k:
        r = np.random.default_rng(k+40); st["k"] = k; st["n"] = [cv2.resize(r.normal(0, 1, s).astype(np.float32), (W//2, H//2), interpolation=q) for s, q in (((16, 28), 2), ((H//2, 40), 1))]; st["h"] = cv2.resize(r.normal(0, 1, (H//3, W//3)).astype(np.float32), (W, H))
        y, x = np.mgrid[0:H//2, 0:W//2].astype(np.float32); N = lambda a, b: cv2.resize(r.normal(0, 1, (a, b)).astype(np.float32), (W//2, H//2)); sx = np.minimum(x, W/2-x)+N(H//7, 4)*6+N(H//26, 3)*8+N(5, 3)*9; sy = np.minimum(y, H/2-y)+N(4, W//9)*4+N(3, W//34)*5+N(3, 7)*7; st["e"] = cv2.resize((np.clip((28-np.minimum(sx, sy*1.25))/3, 0, 1)*255).astype(np.uint8), (W, H)); st["p"] = [(int(r.integers(170, 255)), int(r.integers(2, 4)), r.uniform(0, 1), r.uniform(.5, .85)) for _ in range(3)]; st["w"] = [cv2.GaussianBlur(r.normal(0, 30, (2400, 2)).astype(np.float32), (1, 61), 14)*1.1 for _ in range(3)]
    i = cv2.LUT(sat(img, .72), curve([(0, 10), (40, 24), (128, 130), (210, 222), (255, 245)])); i = np.clip(i+st["h"][..., None]*6, 0, 255).astype(np.uint8); m = c.mask(); K = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)); half = cv2.morphologyEx((cv2.resize(m, (W//2, H//2), interpolation=cv2.INTER_AREA) > 110).astype(np.uint8)*255, cv2.MORPH_CLOSE, K(31)); n1, n2 = st["n"]
    f = cv2.GaussianBlur(cv2.dilate(half, K(61)), (0, 0), 12).astype(np.float32)/255+n1*.13+n2*.07; paint = cv2.resize((np.clip((f-.52)*9, 0, 1)*255).astype(np.uint8), (W, H)); red = np.clip(np.float32([38, 32, 196])*(.9+.16*cv2.resize(n2, (W, H))[..., None]), 0, 255).astype(np.uint8); i = maskmix(i, red, paint); pen = np.zeros((H, W), np.uint8)
    for off, (v, t, a, L), wob in zip((14, 30, 48), st["p"], st["w"]):
        for q in cv2.findContours((cv2.GaussianBlur(cv2.dilate(half, K(off)), (0, 0), 5) > 128).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]:
            if len(q) < 300: continue
            p = q[:, 0].astype(np.float32)*2; p = np.roll(p, int(a*len(p)), 0)[:int(L*len(p))]; p += np.resize(wob, p.shape); cv2.polylines(pen, [np.int32(p[::4]*8)], False, v, t, cv2.LINE_AA, 3)
    i = maskmix(i, np.full_like(i, 244), pen); paper = np.clip(np.float32([212, 226, 230])+st["h"][..., None]*4, 0, 255).astype(np.uint8); return top(c, cv2.LUT(img, curve([(0, 4), (128, 134), (255, 253)])), maskmix(i, paper, st["e"]))
@fx("title_behind", "behind", "Need Love")
def title_behind(c, img, u, e):
    """Big neon green title on the wall behind him. The word splits around where he stands, so every letter reads. color = [b, g, r]."""
    st = c.state(e)
    if "L" not in st:
        y = e.get("y", .46); U = c.union(e, .7); hh = U.shape[0]; row = U[int((y-.16)*hh):int((y+.16)*hh)].max(0); on = np.flatnonzero(row); xa, xb = (on[0]/len(row), (on[-1]+1)/len(row)) if len(on) else (.5, .5); pad, tuck = .03, .004; f = font("bungee", 400); T = e["text"]; best = None
        for k in range(0, len(T)+1):
            a, b = [textmask(t, f, 14) if t.strip() else None for t in (T[:k], T[k:])]; s = min([1.0*c.H*.34/320]+[q*c.W/m.shape[1] for q, m in ((xa-pad+tuck, a), (1-pad-xb+tuck, b)) if m is not None]); best = (s, a, b) if best is None or s > best[0] else best
        s, a, b = best; st["L"] = (s, a, b, xa+tuck, xb-tuck, y)
    s, a, b, xa, xb, y = st["L"]; q = io(u, e["dur"]); i = img; sl = (1-float(ease(u/.35)))*.03
    for m, edge, sg in ((a, xa, -1), (b, xb, 1)):
        if m is None: continue
        cx = edge+sg*(m.shape[1]*s/c.W/2+sl); i = paste(shadow(i, m, cx, y, s, .5*q), solid(m, e.get("color", (66, 244, 62))), m, cx, y, s, q)
    if e.get("top"): m = a if a is not None else b; n = st.setdefault("n", fit(e["top"], "bungee", c.W*.5, c.H*.05, 8)); X = (xa-m.shape[1]*s/c.W if m is a else xb)+n.shape[1]/c.W/2; Y = y-m.shape[0]*s/c.H/2-.045; i = paste(shadow(i, n, X, Y, 1, .5*q), solid(n, (245, 250, 250)), n, X, Y, 1, q)
    return top(c, img, i)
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
    """Clean condensed white caps in the empty space beside him. text can be a list: one card after another."""
    T = e["text"] if isinstance(e["text"], list) else [e["text"]]; st = c.state(e); d = e["dur"]/len(T); i = min(len(T)-1, int(u/d)); q = u-i*d
    if "c" not in st: big = max(T, key=lambda t: textmask(t, font("bebas", 100), 6).shape[1]); mk = lambda w: fit(big, "bebas", w, c.H*.34, 6); m, x, y, bh = place(c, e, mk); sz = m.shape[0]; st["c"] = [cv2.resize(textmask(t, font("bebas", 300), 14), None, fx=(k := sz/textmask(t, font("bebas", 300), 14).shape[0]), fy=k, interpolation=cv2.INTER_AREA) for t in T], x, y, bh
    M, x, y, bh = st["c"]; m = M[i]; a = io(q, d, .1, .08); s = 1+.03*q/d; o = paste(shadow(img, m, x, y, s, .45*a), solid(m, (246, 250, 250)), m, x, y, s, a); return top(c, img, o) if bh else o
@fx("title_bars", "title", "Zilla Huntin")
def title_bars(c, img, u, e):
    """Heavy italic orange name that wipes on behind sliding bars and wipes off the same way, beside him."""
    def mk(W): m = fit(e["text"], "russo", W*.95, c.H*.26, 6); h, w = m.shape; sh = int(h*.22); return cv2.warpAffine(m, np.float32([[1, -.22, sh], [0, 1, 0]]), (w+sh, h))
    m, X, Y, bh = place(c, e, mk); h, w = m.shape; d = e["dur"]; on, off = float(smoothstep(u/.34)), float(smoothstep((u-(d-.3))/.3)); x = np.arange(w, dtype=np.float32)[None]; f = np.clip((w*on*1.02-x)/10, 0, 1)*np.clip((x-w*off*1.02)/10+(off <= 0), 0, 1); k = (m*f).astype(np.uint8)
    i = paste(shadow(img, k, X, Y), grad(m, [(40, 220, 255), (0, 150, 255), (20, 60, 235)]), k, X, Y)
    for p in (on, off):
        if 0 < p < 1:
            b = np.zeros_like(m); q = int(w*p)
            for y0, y1, x0, x1 in ((.12, .34, -.20, 0), (.62, .84, -.10, .06)): P = np.float32([[x0*w+q+.12*h, y0*h], [x1*w+q+.12*h, y0*h], [x1*w+q, y1*h], [x0*w+q, y1*h]]); cv2.fillPoly(b, [np.int32(P*8)], 255, cv2.LINE_AA, 3)
            i = paste(i, grad(m, [(60, 225, 255), (10, 90, 250)]), b, X, Y)
    return top(c, img, i) if bh else i
@fx("title_red", "title", "Everybody Shooters Too")
def title_red(c, img, u, e):
    """Blood-red stencil title beside him, small name on top, slow scale up."""
    m, x, y, bh = place(c, e, lambda w: fit(e["text"], "stencil", w*.96, c.H*.36, 8)); a = io(u, e["dur"]); s = .97+.05*u/e["dur"]; i = paste(shadow(img, m, x, y, s, .5*a), grad(m, [(52, 42, 236), (34, 26, 196)]), m, x, y, s, a)
    i = subtop(c, e, m, "stencil", (52, 42, 236), i, x, y, s, a, .055) if e.get("top") else i; return top(c, img, i) if bh else i
@fx("title_gold", "title", "3 AM In Oakland")
def title_gold(c, img, u, e):
    """Gold 3D blackletter beside him with one slow light sweep."""
    def mk(W): return cv2.copyMakeBorder(fit(e["text"], "pirata", W*.9, c.H*.34, 6), 24, 30, 24, 30, cv2.BORDER_CONSTANT)
    m, X, Y, bh = place(c, e, mk); st = c.state(e)
    if "g" not in st:
        ex = np.zeros_like(m); n = max(6, int(m.shape[0]*.045))
        for i in range(1, n): ex = cv2.max(ex, cv2.warpAffine(m, np.float32([[1, 0, i*.8], [0, 1, i]]), m.shape[::-1]))
        f = cv2.GaussianBlur(m, (0, 0), 3.5).astype(np.float32); bev = cv2.Sobel(f, cv2.CV_32F, 0, 1, ksize=3)*.5+cv2.Sobel(f, cv2.CV_32F, 1, 0, ksize=3)*.35; g = grad(m, [(140, 215, 250), (75, 172, 226), (30, 108, 168), (84, 182, 234), (130, 212, 248)]).astype(np.float32)+bev[..., None]*.7; M = m[..., None]/255.; st["g"] = np.clip(g*M+grad(m, [(18, 62, 104), (6, 24, 44)])*(1-M), 0, 255).astype(np.uint8), cv2.max(ex, m)
    rgb, ex = st["g"]; h, w = m.shape; d = e["dur"]; p = -w*.3+u/d*w*1.7; q = np.arange(w)[None]-np.arange(h)[:, None]*.4; sw = np.exp(-((q-p)/(w*.07))**2)*(m/255.); r = np.clip(rgb+sw[..., None]*110, 0, 255).astype(np.uint8); s = .98+.03*u/d; a = io(u, d); i = paste(shadow(img, ex, X, Y, s, .6*a, 12), r, ex, X, Y, s, a)
    i = subtop(c, e, m, "dm", (130, 212, 248), i, X, Y, s, a, .03) if e.get("top") else i; return top(c, img, i) if bh else i
@fx("title_fire", "title", "Triple Threat")
def title_fire(c, img, u, e):
    """Cracked letters lit by fire from inside, beside him, slow push."""
    m, X, Y, bh = place(c, e, lambda W: cv2.copyMakeBorder(fit(e["text"], "russo", W*.93, c.H*.4, 4), 16, 20, 16, 20, cv2.BORDER_CONSTANT)); st = c.state(e)
    if "g" not in st:
        h, w = m.shape; r = np.random.default_rng(2); pts = np.float32([(r.uniform(0, w-1), r.uniform(0, h-1)) for _ in range(int(w*h/5200))]); d = np.full((h, w), 1e9, np.float32); d2 = d.copy(); yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); wob = 7*cv2.resize(r.normal(0, 1, (12, 40)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
        for px, py in pts: q = np.hypot(xx+wob-px, yy+wob-py); d2 = np.minimum(np.maximum(d, q), d2); d = np.minimum(d, q)
        cr = np.clip(1-(d2-d)/max(3.5, h*.022), 0, 1); stone = 104+18*cv2.GaussianBlur(r.normal(0, 1, (h, w)).astype(np.float32), (0, 0), 2)*2; f = cv2.GaussianBlur(m, (0, 0), 2.5).astype(np.float32); stone = stone+(cv2.Sobel(f, cv2.CV_32F, 0, 1, ksize=3)+cv2.Sobel(f, cv2.CV_32F, 1, 0, ksize=3))*.25; st["g"] = stone, cr, cv2.GaussianBlur(cv2.resize(r.uniform(.35, 1, (10, 50)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC), (0, 0), 6)
    stn, cr, fl = st["g"]; h, w = m.shape; f = cv2.warpAffine(fl, np.float32([[1, 0, 0], [0, 1, -(u*110) % h]]), (w, h), borderMode=cv2.BORDER_WRAP)*np.linspace(.6, 1.2, h)[:, None]; hot = np.clip(cr*f*2.4+np.clip(f-.5, 0, 1)*.9, 0, 1); a = io(u, e["dur"]); rgb = np.dstack([stn*.34+hot*50, stn*.62+hot*170, stn*1.25+hot*255]).clip(0, 255).astype(np.uint8); s = .96+.06*u/e["dur"]
    g = cv2.resize(cv2.GaussianBlur(cv2.warpAffine((hot*m).astype(np.uint8), np.float32([[s/4, 0, c.W*X/4-s*w/8], [0, s/4, c.H*Y/4-s*h/8]]), (c.W//4, c.H//4)), (0, 0), 6), (c.W, c.H)); i = top(c, img, screen(shadow(img, m, X, Y, s, .6*a, 14), cv2.merge([mul(g, .07*a), mul(g, .32*a), mul(g, .7*a)]))); i = paste(i, rgb, m, X, Y, s, a); return top(c, img, i) if bh else i
@fx("lyric", "title", "Triple Threat")
def lyric(c, img, u, e):
    """Lyric line: serif caps stacked in the empty space beside him, never over him. key = a word to turn gold."""
    a, x, y = cached(c, e, lambda: block(c, e, e["text"], "playfair", key=e.get("key"))); m = a[..., 3]; k = io(u, e["dur"], .12, .1); return paste(shadow(img, m, x, y, 1, .7*k, 7), a[..., 2::-1].copy(), m, x, y, 1, k)
@fx("outro", "title", "Triple Threat")
def outro(c, img, u, e):
    """Ending: best lines in gold beside him over black and white, then the title in red on black, then the handles."""
    L = e["lines"]; d = e["dur"]; n = len(L); tl = d*.62/n; st = c.state(e); q = u-tl*n
    if u < tl*n:
        i = int(u/tl); q = u-i*tl; a = io(q, tl, .25, .2)
        if i not in st: w = dict(e, at=e["at"]+i*tl, dur=tl); st[i] = block(c, w, L[i], "playfairi", cols=((120, 190, 220),)*2)
        p, x, y = st[i]; m = p[..., 3]; b = mul(bwstreet(c, c.raw, u, e), .85); b = mul(b, 1-.0*a) if i else mul(b, io(u, 99, .25)); b = mul(b, 1-float(smoothstep((u-(tl*n-.3))/.3))); return paste(shadow(b, m, x, y, 1, .7*a, 8), p[..., 2::-1].copy(), m, x, y, 1, a)
    b = np.zeros_like(img); r = d-tl*n; C = st.setdefault("t", (fit(e["text"], "playfair", c.W*.62, c.H*.2, 6), fit(e["handle"], "playfair", c.W*.42, c.H*.05, 3))); m, col, v, dd = (C[0], (56, 36, 150), q, r*.58) if q < r*.58 else (C[1], (221, 235, 243), q-r*.58, r*.42); return paste(b, solid(m, col), m, .5, .5, 1+.03*q/r, io(v, dd, .22, .18))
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
    def __init__(c, path, data):
        c.path, c.data, c.main = path, data, Reader(path); c.W, c.H, c.fps = c.main.W, c.main.H, c.main.fps; c.S, c.rd, c.plan, c.rife = {}, {}, [], None; z = np.load(os.path.join(data, "track.npz")); c.tk = {k: z[k] for k in z.files}
        f = os.path.join(data, "fix.json"); c.curtain = json.load(open(f))["behind_hip"] if os.path.exists(f) else []     # frame ranges where wall or curtain shows beside his hip and no legs are in frame
        if not os.path.exists(os.path.join(data, "alpha.mkv")): sys.exit("Run matte.py first: it cuts him out of the clip.")
    def state(c, e): return c.S.setdefault(id(e), {})
    def tr(c, k, x):
        """Tracked value (face, body, cx, fx, fy, lum) at source frame x."""
        v = c.tk[k]; x = float(np.clip(x, 0, len(v)-1)); i = int(x); j = min(i+1, len(v)-1); return v[i]*(1-x+i)+v[j]*(x-i)
    def at(c, k, x):
        """Picture and cutout at source frame x. In-between frames come from RIFE (rife-ncnn-vulkan, v4.6), which follows hands without bending them."""
        V = c.rd.setdefault(k, Reader(c.path)); A = c.rd.setdefault(k+"a", Reader(os.path.join(c.data, "alpha.mkv"))); n = int(np.floor(x+.04)); a = x-n; up = lambda m: cv2.resize(m[..., 0], (c.W, c.H), interpolation=cv2.INTER_CUBIC)
        if a < .05: return V.get(n).copy(), up(A.get(n))
        if c.rife is None:
            try:
                from rife_ncnn_vulkan_python import Rife; c.rife = Rife(-1, os.environ.get("RIFE_MODEL", os.path.join(HERE, "models", "rife-v4.6")), num_threads=2)
            except Exception as er: print("No RIFE, slow motion will step:", er, file=sys.stderr); c.rife = False
        if not c.rife: n = round(x); return V.get(n).copy(), up(A.get(n))
        P = [V.get(n).copy(), V.get(n+1).copy()]; M = [A.get(n).copy(), A.get(n+1).copy()]; return c.rife.process_cv2(P[0], P[1], float(a)).copy(), up(c.rife.process_cv2(M[0].copy(), M[1].copy(), float(a)))
    def steady(c, img, m, x):
        """His room lights keep changing color. Bring his skin back to its own tone wherever a light tinted it, keep the black shirt black, and hold his face at one brightness."""
        S = cv2.resize(img, None, fx=.125, fy=.125, interpolation=cv2.INTER_AREA).astype(np.float32); h, w = S.shape[:2]; a = cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA); l = S.mean(2); f = c.tr("face", x); y = np.arange(h, dtype=np.float32)[:, None]/h; skin = np.maximum(1-smoothstep((y-f[1]-3.3*f[3])/(.6*f[3])), smoothstep((np.abs(np.arange(w, dtype=np.float32)[None]/w-f[0])/f[2]-1.35)/.35))
        k = ((a > 215) & (l > 68) & (l < 195)).astype(np.float32); n = cv2.GaussianBlur(k, (0, 0), 4); u = cv2.GaussianBlur(S*k[..., None], (0, 0), 4)/(n[..., None]+1e-3); um = u@np.float32([.114, .587, .299]); T = np.float32([.62, .765, 1]); T = T/(T@np.float32([.114, .587, .299])); G = np.float32([.97, .99, 1.02]); T = T*skin[..., None]+G*(1-skin[..., None])
        g = np.clip(um[..., None]*T/np.maximum(u, 1), .68, 1.45); conf = np.clip(n*6, 0, 1)*(.55+.4*skin); g = 1+(g-1)*conf[..., None]; g = cv2.resize(cv2.GaussianBlur(g, (0, 0), 1.5), (c.W, c.H)); L = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY); M = m.astype(np.float32)/255; I = img.astype(np.float32); hi = I.max(2); sa = (hi-I.min(2))/(hi+1)
        lit = cv2.LUT(L, np.interp(np.arange(256), [74, 104, 185, 225], [0, 1, 1, .1]).astype(np.float32))*np.clip((sa-.05)/.12, .15, 1)*M; I *= 1+(g-1)*lit[..., None]; shirt = cv2.LUT(L, np.interp(np.arange(256), [80, 106], [.9, 0]).astype(np.float32))*M; gray = cv2.cvtColor(I, cv2.COLOR_BGR2GRAY)[..., None]
        k = (a < 20) & (l > 140) & (l < 232); I = I+(gray-I)*shirt[..., None]
        if k.sum() > 300: u = np.median(S[k], 0); T = np.float32([150, 180, 204]); q = T/u*(u.mean()/T.mean()); I *= 1+(np.clip(q, .8, 1.25)-1)*(1-M[..., None])
        return cv2.convertScaleAbs(np.maximum(I, 0), alpha=float(np.clip(114/c.tr("lum", x), .85, 1.45)))
    def grab(c, k, x):
        i, m = c.at(k, x); m = c.gaps(i, cv2.LUT(m, curve([(0, 0), (14, 0), (238, 255), (255, 255)])), x); return c.steady(i, m, x), m
    def gaps(c, img, m, x):
        """Take out what the cutout model sometimes grabs by mistake: wall between his locs, curtain behind his hip, his reflection in the mirror. Never touches his face."""
        low = any(p <= x <= q for p, q in c.curtain); fx_, fy_, fw, fh = c.tr("face", x); h, w = c.H//2, c.W//2; p = cv2.GaussianBlur(cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA), (0, 0), 1).astype(np.float32); a = cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA); b, g, r = cv2.split(p); l = .114*b+.587*g+.299*r; X = np.abs(np.arange(w, dtype=np.float32)[None]/w-fx_)/fw; Y = (np.arange(h, dtype=np.float32)[:, None]/h-fy_)/fh; face = ((X/.62)**2+(Y/.72)**2 < 1) | ((X < .8) & (Y > .55)); K = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)); O = lambda q, n: cv2.morphologyEx((q & (a > 8)).astype(np.uint8)*255, cv2.MORPH_OPEN, K(n)); wall = (g > .83*r) & (b > .66*r)
        bad = O(wall & (l > 158) & (X < 1.3) & (Y > -.25) & (Y < 1.3) & ~face, 5); n, lab, st, _ = cv2.connectedComponentsWithStats(bad); cap = .22*fw*w*fh*h
        for t in range(1, n):
            if st[t, 4] > cap: bad[lab == t] = 0     # a gap between locs is small; anything bigger is a hand near the lens
        if low: bad = bad | O(wall & (l > 138) & (((X > 1) & (Y > 1.2)) | ((X > .25) & (Y > 3.1))), 11) | O((b > 1.05*r) & (g > .98*r) & (l > 132) & (X > 1.2), 11)
        bad = bad; bad = cv2.dilate(bad, K(5)); q = cv2.resize(((a > 40) & (bad < 128)).astype(np.uint8), (w//4, h//4), interpolation=cv2.INTER_AREA); n, lab, st, _ = cv2.connectedComponentsWithStats(cv2.dilate(q, K(3)))
        if n > 2:
            big = 1+int(np.argmax(st[1:, 4])); near = cv2.dilate((lab == big).astype(np.uint8), K(9)); drop = np.zeros_like(q)
            for t in range(1, n):
                if t != big and not near[lab == t].any(): drop[lab == t] = 255
            bad = cv2.max(bad, cv2.resize(cv2.dilate(drop, K(5)), (w, h)))
        hip = (X < 1.7) & (Y > 2.1)     # the white trim on his shirt is him
        hat = (X < .95) & (Y < -.4) & (Y > -1.7); m = cv2.max(m, cv2.resize(np.where(hat, cv2.morphologyEx(a, cv2.MORPH_CLOSE, K(25)), 0).astype(np.uint8), (c.W, c.H)))
        if hip.any(): z = cv2.morphologyEx(a, cv2.MORPH_CLOSE, K(13)); z = cv2.resize(np.where(hip, z, 0).astype(np.uint8), (c.W, c.H)); m = cv2.max(m, z)
        if not bad.any(): return m
        return cv2.multiply(m, cv2.subtract(255, cv2.resize(cv2.GaussianBlur(bad, (0, 0), 1), (c.W, c.H))), scale=1/255)
    def other(c, e, u):
        x = (e["b"]+u)*c.fps; i, c._om = c.grab("o", round(x)); c._oraw = i; c.oanchor = (float(c.tr("fx", x)*c.W), float(c.tr("fy", x)*c.H)); c._ox = x; return i
    def mask(c): return c._m
    def prep(c, img, m):
        """F = him with the wall's color cleaned out of his edges. B = the room with him taken out, so blurs and color never leave a halo."""
        h, w = c.H//2, c.W//2; s = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32); a = cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA); k = (a > 246).astype(np.float32); n = cv2.GaussianBlur(k, (0, 0), 5); q = cv2.GaussianBlur(s*k[..., None], (0, 0), 5)/(n[..., None]+1e-3); ok = np.clip(n*12, 0, 1)
        inn = cv2.resize(np.clip(q*ok[..., None]+s*(1-ok[..., None]), 0, 255).astype(np.uint8), (c.W, c.H)); F = maskmix(inn, img, cv2.LUT(m, curve([(0, 0), (150, 60), (245, 255), (255, 255)])))
        z = cv2.resize(img, (c.W//8, c.H//8), interpolation=cv2.INTER_AREA).astype(np.float32); hole = cv2.dilate(cv2.resize(m, (c.W//8, c.H//8), interpolation=cv2.INTER_AREA), np.ones((5, 5))) > 12; k = (~hole).astype(np.float32); acc = z*k[..., None]; W = k.copy()
        for sg in (2, 5, 12, 30, 70): n = cv2.GaussianBlur(k, (0, 0), sg); v = cv2.GaussianBlur(z*k[..., None], (0, 0), sg); need = (1-np.clip(W, 0, 1)); g = np.clip(n*4, 0, 1)*need; acc += v/(n[..., None]+1e-4)*g[..., None]; W += g
        fill = cv2.resize(np.clip(acc/np.maximum(W, 1e-3)[..., None], 0, 255).astype(np.uint8), (c.W, c.H), interpolation=cv2.INTER_CUBIC); hm = cv2.GaussianBlur(cv2.resize(hole.astype(np.uint8)*255, (c.W, c.H)), (0, 0), 5); return F, maskmix(img, fill, hm)
    def look(c, img, m=None, hide=False):
        """Grade another shot the same way as this one. hide = just the room, without him."""
        keep = c.raw, c._m, c.F, c.B, c.anchor, c.body; m = c._om if m is None else m; c.raw = img; c.F, c.B = c.prep(img, m); c._m = m*0 if hide else m; c._lm = m
        if m is c._om and hasattr(c, "_ox"): c.anchor = c.oanchor; c.body = c.tr("body", c._ox)
        for e in c.looks: img = FX[e["fx"]]["f"](c, img, 0, e)
        if not c.looks: img = c.B if hide else img
        c.raw, c._m, c.F, c.B, c.anchor, c.body = keep; return img
    def tmap(c, t):
        """Which second of the source shows at second t."""
        keep = getattr(c, "pre", []), getattr(c, "post", []); c.pre, c.post = [], []; tt = t
        for e in c.plan:
            if FX[e["fx"]]["kind"] == "time" and e["at"]-1e-3 <= t < e["at"]+e["dur"]-1e-3: tt = FX[e["fx"]]["f"](c, t, t-e["at"], e)
        c.pre, c.post = keep; return tt
    def union(c, e, share=0.0):
        """Everywhere he goes while this effect is up (96x54 grid). share = only where he is for that much of the time."""
        R = c.rd.setdefault("u", Reader(os.path.join(c.data, "alpha.mkv"))); T = np.arange(e["at"], e["at"]+e["dur"]-.01, 2/c.fps); q = sum((cv2.resize(R.get(round(c.tmap(t)*c.fps))[..., 0], (96, 54), interpolation=cv2.INTER_AREA) > 50).astype(np.float32) for t in T)/len(T); return (q > share).astype(np.uint8)
    def space(c, e, aspect, cap):
        """Best empty box of this shape for the whole time the effect is up: clear of him, the screen edges and the name tag, on the plainest piece of wall. Gives center x, center y, width and how busy the wall is there, 0 to 1."""
        U = cv2.dilate(c.union(e), np.ones((3, 3))); U[:3] = U[-4:] = 1; U[:, :4] = U[:, -4:] = 1; on = lambda f: any(q["fx"] == f and q["at"] < e["at"]+e["dur"] and q["at"]+q["dur"] > e["at"] for q in c.plan)
        if on("widescreen"): U[:9] = U[-9:] = 1
        if on("label"): U[:9, :27] = 1
        V = c.rd.setdefault("v", Reader(c.path)); B = 0
        for t in np.linspace(e["at"], e["at"]+e["dur"]-.05, 6): g = cv2.cvtColor(cv2.resize(V.get(round(c.tmap(t)*c.fps)), (384, 216), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY).astype(np.float32); B = B+cv2.resize(np.abs(g-cv2.GaussianBlur(g, (0, 0), 3)), (96, 54), interpolation=cv2.INTER_AREA)/6
        I, J = cv2.integral(U), cv2.integral(np.clip(B/12, 0, 1)); best = None; W0 = None
        for w in range(int(96*cap), 17, -1):
            h = int(np.ceil(w/aspect))
            if h > 46 or (W0 and w < W0*.72): continue
            Z = I[h:, w:]-I[:-h, w:]-I[h:, :-w]+I[:-h, :-w]; Q = (J[h:, w:]-J[:-h, w:]-J[h:, :-w]+J[:-h, :-w])/(w*h); ys, xs = np.where(Z == 0)
            if not len(ys): continue
            W0 = W0 or w; C = -1.3*w/W0+1.6*Q[ys, xs]+.012*np.abs(ys+h/2-25)
            for i in np.argsort(C)[:3]:
                y, x = ys[i], xs[i]; band = np.flatnonzero(U[y:y+h].max(0)); l = band[band < x]; r = band[band >= x+w]; gap = abs((x-(l[-1]+1 if len(l) else 0))-((r[0] if len(r) else 96)-x-w)); q = C[i]+.006*gap
                if best is None or q < best[0]: best = (q, x, y, w, h, Q[y, x])
        return None if best is None else ((best[1]+best[3]/2)/96, (best[2]+best[4]/2)/54, best[3]/96*.95, float(best[5]))
    def side(c, e):
        """Middle of the emptier side of the room, in pixels."""
        st = c.state(e)
        if "sd" not in st: U = np.flatnonzero(c.union(e, .3).max(0)); l, r = (U[0]/96, 1-(U[-1]+1)/96) if len(U) else (.5, .5); st["sd"] = c.W*(l/2 if l > r else 1-r/2)
        return st["sd"]
    def render(c, n, plan):
        t = n/c.fps; c.n = n; c.plan = plan; c.pre, c.post = [], []; E = [e for e in plan if e["at"]-1e-3 <= t < e["at"]+e["dur"]-1e-3]; x = n; k = "m"
        for e in E:
            if FX[e["fx"]]["kind"] == "time": x = FX[e["fx"]]["f"](c, t, t-e["at"], e)*c.fps; x = round(x) if abs(x-round(x)) < .06 else x; k = "t"
        img, m = c.grab(k, x); c.x = x; c.anchor = (float(c.tr("fx", x)*c.W), float(c.tr("fy", x)*c.H)); c.body = c.tr("body", x)
        for M in c.pre:
            img = cv2.warpAffine(img, M, (c.W, c.H), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT); img = cv2.addWeighted(img, 1.4, cv2.GaussianBlur(img, (0, 0), 2.5), -.4, 0); m = cv2.warpAffine(m, M, (c.W, c.H), flags=cv2.INTER_CUBIC); c.anchor = tuple(float(v) for v in M@np.float32([*c.anchor, 1]))
        c.raw, c._m, c._om = img, m, None; c.F, c.B = c.prep(img, m); c.looks = [e for e in E if FX[e["fx"]]["kind"] == "look"]
        for e in c.looks: img = FX[e["fx"]]["f"](c, img, t-e["at"], e)
        for f in c.post: img = f(img)
        for e in E:
            if FX[e["fx"]]["kind"] not in ("time", "look"): img = FX[e["fx"]]["f"](c, img, max(0, t-e["at"]), e)
        return img
def main():
    a = argparse.ArgumentParser(); a.add_argument("src", nargs="?"); a.add_argument("plan", nargs="?"); a.add_argument("out", nargs="?"); a.add_argument("--data", help="folder matte.py wrote"); a.add_argument("--start", type=float, default=0); a.add_argument("--end", type=float); a.add_argument("--crf", default="16"); a.add_argument("--list", action="store_true"); a.add_argument("--noaudio", action="store_true"); a = a.parse_args()
    if a.list:
        for k, v in FX.items(): print(f"{k:12} {v['kind']:10} {'ASK FIRST ' if v['ask'] else ''}{v['doc']}  [{v['src']}]")
        return
    plan = json.load(open(a.plan)); bad = [e["fx"] for e in plan if e["fx"] not in FX]
    if bad: sys.exit(f"Unknown effects: {bad}")
    c = Ctx(a.src, a.data); n0 = round(a.start*c.fps); n1 = min(c.main.N, round(a.end*c.fps)) if a.end else c.main.N
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{c.W}x{c.H}", "-r", str(c.fps), "-i", "-"] + ([] if a.noaudio else ["-ss", str(n0/c.fps), "-t", str((n1-n0)/c.fps), "-i", a.src, "-map", "0:v", "-map", "1:a?"] + (["-c:a", "copy"] if n0 == 0 else ["-c:a", "aac", "-b:a", "256k"]))
    p = subprocess.Popen(cmd+["-c:v", "libx264", "-preset", "medium", "-crf", a.crf, "-pix_fmt", "yuv420p", "-movflags", "+faststart", a.out], stdin=subprocess.PIPE)
    for n in range(n0, n1): p.stdin.write(cv2.cvtColor(c.render(n, plan), cv2.COLOR_BGR2RGB).tobytes())
    p.stdin.close(); sys.exit(p.wait())
if __name__ == "__main__": main()