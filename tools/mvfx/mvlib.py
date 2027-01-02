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
    """Put him back on top of a changed background with his own edge color, so no wall shows around him."""
    return maskmix(room, c.clean(me), c.mask())
def top(c, img, new):
    """new goes behind him, img is the picture he is in. Only the spots that changed need his cutout; everywhere else stays the real picture."""
    d = cv2.cvtColor(cv2.absdiff(img, new), cv2.COLOR_BGR2GRAY); ch = cv2.LUT(cv2.GaussianBlur(cv2.dilate(d, np.ones((5, 5))), (0, 0), 3), curve([(0, 0), (4, 0), (22, 255), (255, 255)])); return maskmix(img, maskmix(new, c.clean(img), c.mask()), ch)
def light(c, lo=.58, hi=1.0, wide=.26):
    """A soft light on him that falls off into the room, like a real lamp. It is so wide that it has no edge. Gives a 0 to 1 map."""
    k = 24; w, h = c.W//k, c.H//k; m = cv2.resize(c.mask(), (w, h), interpolation=cv2.INTER_AREA).astype(np.float32)/255; m = cv2.copyMakeBorder(m, h, h, w, w, cv2.BORDER_REPLICATE); s = wide*c.W/k; b = cv2.GaussianBlur(m, (0, 0), s)*.5+cv2.GaussianBlur(m, (0, 0), s*2)*1.0; b = b[h:2*h, w:2*w]; b = np.clip(b/max(.2, float(np.percentile(b, 97))), 0, 1)
    return cv2.resize(lo+(hi-lo)*smoothstep(b), (c.W, c.H), interpolation=cv2.INTER_CUBIC).astype(np.float32)
def lit(img, L, tint=(1, 1, 1)):
    """Multiply a picture by a light map."""
    return cv2.convertScaleAbs(cv2.multiply(img.astype(np.float32), cv2.merge([L*t for t in tint])))
CLEAN = [(0, 0), (36, 4), (62, 26), (92, 84), (115, 122), (150, 164), (185, 196), (220, 224), (255, 245)]
STREET = [(0, 0), (36, 3), (62, 22), (92, 78), (115, 118), (150, 140), (185, 146), (220, 172), (255, 232)]
def tone(img, pts, detail=1.1, skin=1.2, other=.58):
    """Grade by brightness only, so skin never shifts color. Big areas (walls) follow the curve, fine detail keeps its contrast, and there are no halos. Colored room lights are calmed by their color, not by a cutout."""
    l = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY); s = cv2.resize(l, None, fx=.25, fy=.25, interpolation=cv2.INTER_AREA).astype(np.float32)/255; g = cv2.boxFilter; r = (25, 25); ms = g(s, -1, r); v = g(s*s, -1, r)-ms*ms; A = v/(v+.0035); B = ms*(1-A); up = lambda q: cv2.resize(q, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_LINEAR); L = l.astype(np.float32); base = np.clip(up(g(A, -1, r))*L+up(g(B, -1, r))*255, 0, 255)
    T = np.interp(np.arange(256), *zip(*pts)).astype(np.float32); T = cv2.GaussianBlur(np.pad(T, 12, mode="edge")[None], (17, 1), 4)[0, 12:-12].copy(); T[0] = pts[0][1]; out = cv2.LUT(base.astype(np.uint8), T)+(L-base)*detail; k = np.clip(out, 0, 255)/np.maximum(L, 3); i = np.clip(img.astype(np.float32)*np.minimum(k, 4)[..., None], 0, 255).astype(np.uint8)
    h = cv2.cvtColor(img, cv2.COLOR_BGR2HSV); H = np.arange(256); w = np.interp(H, [0, 3, 7, 21, 27, 150, 168, 180, 255], [.75, .95, 1, 1, .2, 0, .25, .75, .75]).astype(np.float32); w = cv2.GaussianBlur(cv2.LUT(h[..., 0], w), (0, 0), 2); gr = cv2.cvtColor(i, cv2.COLOR_BGR2GRAY).astype(np.float32); q = (other+(skin-other)*w)[..., None]; return np.clip(gr[..., None]+(i-gr[..., None])*q, 0, 255).astype(np.uint8)
def grade(img, pts): return cv2.LUT(img, curve(pts))
def twolights(c, left, right, k=.9, room=.58, u=0):
    i = tone(c.raw, STREET); return vignette(c, lit(sidelight(c, i, k, left, right, c.anchor[0], c.W*.16), light(c, room)), .6)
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
def fbm(w, h, seed, x=0.0, y=0.0, base=4, octs=4):
    """Soft cloudy noise, 0 to 1, that can scroll (x, y in picture widths)."""
    k = ("fbm", seed, base, octs)
    if k not in _tex: _tex[k] = [np.random.default_rng(seed+i).random((base*2**i, base*2**i)).astype(np.float32) for i in range(octs)]
    out = np.zeros((h, w), np.float32); X = np.linspace(0, 1, w, dtype=np.float32)[None]; Y = np.linspace(0, h/w, h, dtype=np.float32)[:, None]
    for i, g in enumerate(_tex[k]): n = g.shape[0]; out += cv2.remap(np.pad(g, 2, mode="wrap"), np.repeat((X+x*(1+.3*i)) % 1*n+1.5, h, 0), np.repeat((Y+y*(1+.3*i)) % 1*n+1.5, w, 1), cv2.INTER_CUBIC)*.5**i
    return np.clip((out-.45)/1.0, 0, 1)
def grid(c, k=4):
    """Pixel coordinates at 1/k size, for warps."""
    t = ("grid", k)
    if t not in _tex: y, x = np.mgrid[0:c.H:k, 0:c.W:k].astype(np.float32); _tex[t] = x+(k-1)/2, y+(k-1)/2
    return _tex[t]
def warp(c, img, x, y, border=cv2.BORDER_REFLECT):
    up = lambda q: cv2.resize(q.astype(np.float32), (c.W, c.H), interpolation=cv2.INTER_LINEAR); return cv2.remap(img, up(x), up(y), cv2.INTER_LINEAR, borderMode=border)
def env(u, d, i=.2, o=.2): return float(smoothstep(u/i)*smoothstep((d-u)/o))
def past(c, j):
    """An earlier moment of this same shot, graded the same way."""
    H = c.S.setdefault("past", {}); j = int(np.clip(round(j), 0, c.main.N-1 if getattr(c.main, "N", 0) else 10**9))
    if j not in H:
        H[j] = c.look(*c.grab("h", j))
        while len(H) > 46: H.pop(next(iter(H)))
    return H[j]
def sound(c, t):
    """Loudness of 32 bands and of the bass at second t, 0 to 1."""
    if "snd" not in _tex:
        import subprocess as sp
        a = np.frombuffer(sp.run(["ffmpeg", "-v", "error", "-i", c.path, "-ac", "1", "-ar", "22050", "-f", "f32le", "-"], capture_output=True).stdout, np.float32); n = int(len(a)/22050*c.fps); w = np.hanning(2048); f = np.fft.rfftfreq(2048, 1/22050); ed = np.geomspace(40, 9000, 33); S = np.zeros((n, 33), np.float32)
        for i in range(n):
            p = int(i*22050/c.fps); s = a[max(0, p-1024):p+1024]
            if len(s) < 2048: continue
            m = np.abs(np.fft.rfft(s*w)); S[i, :32] = [m[(f >= q) & (f < r)].mean() if ((f >= q) & (f < r)).any() else m[np.argmin(abs(f-q))] for q, r in zip(ed[:-1], ed[1:])]; S[i, 32] = m[(f > 35) & (f < 130)].mean()
        from scipy.ndimage import percentile_filter as pf; S = np.log1p(S); w = int(3*c.fps); lo, hi = pf(S, 20, (w, 1)), pf(S, 97, (w, 1)); _tex["snd"] = np.clip((S-lo)/np.maximum(hi-lo, .25*np.median(hi-lo)), 0, 1)     # measured against the 3 seconds around it, so quiet parts move too
    return _tex["snd"][int(np.clip(round(t*c.fps), 0, len(_tex["snd"])-1))]
def gray(i): return cv2.cvtColor(i, cv2.COLOR_BGR2GRAY)
def ramp_color(g, stops):
    """Paint a gray picture with a color scale. stops = [(level, (b, g, r)), ...]"""
    x = [s[0] for s in stops]; return cv2.LUT(cv2.merge([g]*3), np.dstack([np.interp(np.arange(256), x, [s[1][k] for s in stops]) for k in range(3)]).astype(np.uint8))
def inkline(g, s=1.6, k=14):
    """Clean drawn lines from a picture, 0 to 255."""
    g = cv2.bilateralFilter(g, 7, 40, 5).astype(np.float32); d = cv2.GaussianBlur(g, (0, 0), s*1.8)-cv2.GaussianBlur(g, (0, 0), s); return np.clip((d-1.2)*k, 0, 255).astype(np.uint8)
def rise(c, img, new, u, e):
    """Change him from the feet up, and back at the end. Only he changes."""
    q = env(u, e["dur"], .45, .3); y = np.arange(c.H, dtype=np.float32)[:, None]/c.H; n = np.interp(np.arange(c.W), np.linspace(0, c.W, 9), np.sin(np.arange(9)*2.1+u*3))[None]*.03; k = np.clip((y-(1.12-1.3*q)+n)/.07, 0, 1).astype(np.float32); m = c.mask().copy(); n_, lab, st, _ = cv2.connectedComponentsWithStats((m < 128).astype(np.uint8)); [m.__setitem__(lab == t, 255) for t in range(1, n_) if st[t, 4] < 5000]; return maskmix(img, new, cv2.convertScaleAbs(m.astype(np.float32)*k))
def castshadow(c, img, dx, dy, s, blur, k):
    """His shadow on the wall behind him."""
    b = c.body; cx = c.tr("cx", c.x)*c.W; w, h = c.W//4, c.H//4; M = np.float32([[s, 0, (cx-s*cx+dx)], [0, s, (c.H-s*c.H+dy)]]); m = cv2.resize(c.mask(), (w, h), interpolation=cv2.INTER_AREA); M4 = M.copy(); M4[:, 2] /= 4; q = cv2.warpAffine(m, M4, (w, h)); q = cv2.resize(cv2.GaussianBlur(q, (0, 0), blur/4), (c.W, c.H), interpolation=cv2.INTER_CUBIC); return top(c, img, lit(img, 1-q.astype(np.float32)/255*k, (1, 1, 1)))
def quadwarp(img, dst, W, H, shade=1.0):
    """Put a picture on four corner points. Returns the picture and where it covers."""
    h, w = img.shape[:2]; M = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(dst)); return cv2.warpPerspective(mul(img, shade) if shade < .999 else img, M, (W, H), flags=cv2.INTER_LINEAR), cv2.warpPerspective(np.full((h, w), 255, np.uint8), M, (W, H))
def roomtrack(c, e):
    """How the room has moved since the effect started, followed from the walls only. Gives a 2x3 move in picture pixels."""
    st = c.state(e); w, h = c.W//2, c.H//2; n = c.n
    if "M" not in st: st["M"] = np.eye(3); st["n"] = n; st["g"] = cv2.resize(gray(c.at("m", n)[0]), (w, h)); st["k"] = cv2.resize(c._m, (w, h)); return st["M"][:2]
    if n == st["n"]: return st["M"][:2]
    R = c.rd.setdefault("rt", Reader(c.path)); A = c.rd.setdefault("rta", Reader(os.path.join(c.data, "alpha.mkv")))
    for j in range(st["n"]+1, n+1):
        g = cv2.resize(gray(R.get(j)), (w, h)); k = cv2.dilate(st["k"], np.ones((15, 15))); q = cv2.goodFeaturesToTrack(st["g"], 260, .004, 12, mask=cv2.subtract(255, k))
        if q is not None and len(q) > 12:
            v, ok, _ = cv2.calcOpticalFlowPyrLK(st["g"], g, q, None, winSize=(31, 31), maxLevel=4); ok = ok[:, 0] > 0; H, _ = cv2.estimateAffinePartial2D(q[ok], v[ok], ransacReprojThreshold=2) if ok.sum() > 10 else (None, 0)
            if H is not None: H = np.vstack([H, [0, 0, 1]]); H[:2, 2] *= 2; st["M"] = H@st["M"]
        st["g"] = g; st["k"] = cv2.resize(A.get(j)[..., 0], (w, h))
    st["n"] = n; return st["M"][:2]
def top_mask(c, lay, x, y, fh): return lay
def local(c, g, k=1.0, s=.5):
    """Lift his face out of flat light: each part of him gets its own contrast, so small faces still read. g = gray picture."""
    f = g.astype(np.float32); b = cv2.resize(cv2.GaussianBlur(cv2.resize(f, (c.W//4, c.H//4), interpolation=cv2.INTER_AREA), (0, 0), max(4, c.tr("face", c.x)[3]*c.H*s/4)), (c.W, c.H)); m = cv2.GaussianBlur(c.mask(), (0, 0), 3).astype(np.float32)/255; return np.clip(f+(f-b)*k*m, 0, 255)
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
    """Crushed street: one grade for the whole picture. Deep blacks, natural skin, calm walls, and a soft light on him that falls off into a dark room."""
    i = tone(c.raw, STREET); return vignette(c, lit(i, light(c, e.get("bg", .58), 1.02, .26), (1.03, 1, .98)), .6)
@fx("bwstreet", "look", "Hold You Down")
def bwstreet(c, img, u, e):
    """High-contrast black and white with a soft light on him."""
    g = cv2.cvtColor(tone(c.raw, [(0, 0), (38, 2), (62, 20), (92, 98), (115, 152), (150, 166), (185, 164), (220, 190), (255, 245)], 1.45), cv2.COLOR_BGR2GRAY); return add_grain(c, vignette(c, lit(cv2.merge([g]*3), light(c, .42, 1.08)), .7), 4)
@fx("colorpop", "look", "Everybody Shooters Too")
def colorpop(c, img, u, e):
    """He stays in full color and everything else goes cold gray. hue = keep one color of the room too (OpenCV 0-180 wheel)."""
    i = tone(c.raw, STREET); L = light(c, .52); g = cv2.cvtColor(i, cv2.COLOR_BGR2GRAY); cool = cv2.merge([cv2.add(g, 8), cv2.add(g, 1), cv2.subtract(g, 5)])
    if "hue" in e: h = cv2.cvtColor(c.raw, cv2.COLOR_BGR2HSV); d = np.abs(((h[..., 0].astype(np.int16)-e["hue"]+90) % 180)-90); k = (np.clip((e.get("width", 12)-d)/5, 0, 1)*np.clip((h[..., 1].astype(np.float32)-45)/40, 0, 1)*255).astype(np.uint8); cool = maskmix(cool, sat(i, 1.9), cv2.GaussianBlur(k, (0, 0), 5))
    return vignette(c, lit(maskmix(cool, sat(i, 1.12), cv2.GaussianBlur(c.mask(), (0, 0), 3)), L), .5)
def sidelight(c, img, k, left, right, mid, wide, face=.72):
    """Two colored lights hit the whole scene, him and the walls the same way. They cross softly at x = mid, and his face gets less of them so it stays natural."""
    x = (np.arange(c.W, dtype=np.float32)[None]-mid)/wide; g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY); l = grade(g, [(0, 0), (40, 34), (110, 140), (160, 156), (210, 168), (255, 240)]); ax, ay = c.anchor; fw = (c.tr("face", c.x)[2])*c.W; yy, xx = np.mgrid[0:c.H:16, 0:c.W:16].astype(np.float32); prot = 1-face*np.exp(-(((xx-ax)/(fw*1.0))**2+((yy-ay)/(fw*1.25))**2)); prot = cv2.resize(prot, (c.W, c.H), interpolation=cv2.INTER_CUBIC).astype(np.float32); out = img
    for s, col in ((-1, left), (1, right)): w = np.repeat(smoothstep(.5+.5*s*x)**1.3*k, c.H, 0).astype(np.float32)*prot; out = cv2.blendLinear(out, cv2.merge([cv2.multiply(l, q/255) for q in col]), 1-w, w)
    return out
@fx("splitlight", "look", "3 AM In Oakland")
def splitlight(c, img, u, e):
    """Split light: a magenta light from one side and a teal light from the other, on him and the walls alike, natural face in the middle."""
    return twolights(c, (200, 50, 235), (215, 190, 40), e.get("k", .88))
@fx("coldflash", "look", "3 AM In Oakland")
def coldflash(c, img, u, e):
    """Cold flash: harsh icy light, deep blacks, almost no color, and the room falls off fast like a real flash."""
    i = sat(tone(c.raw, [(0, 0), (38, 2), (62, 20), (92, 98), (115, 148), (150, 166), (185, 160), (220, 186), (255, 244)], 1.25), .45); return add_grain(c, vignette(c, lit(i, light(c, .44, 1.04, .24), (1.07, 1.01, .93)), .8), 3)
@fx("colorroom", "look", "Need Love")
def colorroom(c, img, u, e):
    """Color room: colored light fills the whole room and wraps around his edges, he stays natural. colors = list of [b, g, r]; they roll into each other."""
    C = np.float32(e.get("colors", [[22, 40, 232], [40, 190, 84]])); n = len(C); p = np.clip(u/max(e["dur"], 1e-3), 0, .9999)*n; i = int(p); d = e["dur"]/n; q = float(smoothstep((p-i)*d/.16)); col = C[i]*q+C[max(0, i-1)]*(1-q)
    l = grade(cv2.cvtColor(c.raw, cv2.COLOR_BGR2GRAY), [(0, 0), (40, 16), (110, 110), (180, 205), (255, 255)]); hi = cv2.subtract(l, 215); bg = cv2.merge([cv2.add(cv2.multiply(l, float(v)/255), cv2.multiply(hi, .5)) for v in col]); me = tone(c.raw, CLEAN); me = cv2.addWeighted(me, .86, cv2.merge([cv2.multiply(cv2.cvtColor(me, cv2.COLOR_BGR2GRAY), float(v)/200) for v in col]), .14, 0)
    k = 8; m = cv2.resize(c.mask(), (c.W//k, c.H//k), interpolation=cv2.INTER_AREA).astype(np.float32)/255; wrap = np.clip(1-cv2.GaussianBlur(m, (0, 0), 3.2), 0, 1)*m; wrap = cv2.resize(wrap, (c.W, c.H), interpolation=cv2.INTER_CUBIC).astype(np.float32).clip(0, 1)*.75; me = cv2.blendLinear(me, cv2.merge([cv2.add(cv2.multiply(cv2.cvtColor(me, cv2.COLOR_BGR2GRAY), float(v)/190), float(v)*.10) for v in col]), 1-wrap, wrap); return vignette(c, lit(over(c, bg, me), light(c, .62)), .5)
@fx("redthreat", "look", "Need Love")
def redthreat(c, img, u, e):
    """Red threat: everything, him included, drops under one dark red light. Use it for a beat or two."""
    l = cv2.cvtColor(c.raw, cv2.COLOR_BGR2GRAY); return vignette(c, lit(cv2.merge([grade(l, [(0, 0), (150, 4), (255, 60)]), grade(l, [(0, 0), (150, 4), (255, 70)]), grade(l, [(0, 0), (36, 8), (70, 60), (112, 150), (160, 150), (210, 160), (255, 235)])]), light(c, .46)), .7)
@fx("nighttape", "look", "3 AM In Oakland")
def nighttape(c, img, u, e):
    """Night tape: split light with a softer picture, 16mm grain and light scratches."""
    return dust(c, add_grain(c, cv2.GaussianBlur(twolights(c, (200, 50, 235), (215, 190, 40), e.get("k", .74), .46), (0, 0), .9), 5), 7, 1)
@fx("washed", "look", "Hold You Down")
def washed(c, img, u, e):
    """Washed film: blacks lifted to soft gray, gentle S-curve, light grain."""
    return add_grain(c, lit(sat(tone(c.raw, [(0, 24), (50, 42), (92, 96), (115, 130), (150, 166), (185, 190), (220, 208), (255, 225)], 1.05, 1.1, .7), .9), light(c, .62)), 3)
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
    """Ghost dissolve: the old shot drifts forward and melts while the new one comes up through it, like film."""
    p = clip01(u/e["dur"]); o = c.look(c.other(e, u)); x, y = c.oanchor; a = float(smoothstep(p)); return cv2.addWeighted(aff(o, 1+.10*p, cx=x, cy=y), 1-a, aff(img, 1.06-.06*a, cx=c.anchor[0], cy=c.anchor[1]), a, 0)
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
    """Rush: the room streaks past him while he stays sharp. He is left out of the smear, so he has no ghost edge."""
    a = e.get("k", 1)*float(smoothstep((u+.04)/.1)*(1-smoothstep((u-.1)/max(.1, e["dur"]-.1))*.9)); x, y = c.anchor; inv = cv2.GaussianBlur(cv2.subtract(255, cv2.dilate(c.mask(), np.ones((31, 31)))), (0, 0), 7); F = lambda i: sum(aff(aff(i.astype(np.float32), 1+.10*a, cx=x, cy=y), 1+.6*a*j/19, cx=x, cy=y) for j in range(20))/20; w = F(inv)/255; r = F(maskmix(np.zeros_like(img), img, inv)); S = lambda q: cv2.resize(cv2.GaussianBlur(cv2.resize(q, (c.W//8, c.H//8), interpolation=cv2.INTER_AREA), (0, 0), 16), (c.W, c.H)); W = S(w); far = S(r)/np.maximum(W, .01)[..., None]; r = np.clip((r+.06*far)/(w+.06)[..., None], 0, 255).astype(np.uint8); return over(c, r, img)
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
    """Lightning: the whole room pops cold white twice, fast, then falls back to dark."""
    f = int(u*c.fps+.5); a = {0: .8, 1: .35, 2: .1, 3: .85, 4: .6, 5: .42, 6: .3, 7: .2, 8: .1}.get(f, 0); return cv2.addWeighted(img, 1-a, cv2.convertScaleAbs(cv2.multiply(grade(c.raw, [(0, 0), (40, 20), (80, 92), (112, 160), (200, 226), (255, 250)]).astype(np.float32), (1.04, .96, .86, 0))), a, 0)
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
@fx("thermal", "look", "New: looks")
def thermal(c, img, u, e):
    """Heat camera: he burns white, yellow and red while the room sits cold blue and purple."""
    g = gray(tone(c.raw, CLEAN)).astype(np.float32); m = cv2.GaussianBlur(c.mask(), (0, 0), 5).astype(np.float32)/255; h = cv2.GaussianBlur(g, (0, 0), 2.5); v = m*(112+h*.62)+(1-m)*(18+h*.22); return ramp_color(np.clip(v, 0, 255).astype(np.uint8), [(0, (24, 4, 8)), (40, (96, 22, 20)), (80, (150, 20, 96)), (125, (60, 20, 200)), (165, (20, 92, 245)), (205, (40, 196, 255)), (240, (190, 245, 255)), (255, (255, 255, 255))])
@fx("infrared", "look", "New: looks")
def infrared(c, img, u, e):
    """Infrared film: shadows go deep teal, walls turn soft pink, and his skin goes pale and cool, like a roll of old infrared film."""
    i = tone(c.raw, CLEAN, 1.15, 1, .5); g = gray(i); r = ramp_color(g, [(0, (26, 14, 6)), (60, (74, 40, 26)), (120, (150, 92, 178)), (190, (196, 140, 236)), (255, (240, 226, 255))]); s = ramp_color(g, [(0, (26, 14, 6)), (60, (70, 50, 44)), (125, (176, 172, 196)), (190, (226, 226, 240)), (255, (255, 255, 255))]); return add_grain(c, vignette(c, maskmix(r, s, cv2.GaussianBlur(c.mask(), (0, 0), 3)), .7), 3)
@fx("nightvision", "look", "New: looks")
def nightvision(c, img, u, e):
    """Night vision: green tube view with a round dark edge, soft noise and bright eyes of light."""
    g = gray(tone(c.raw, CLEAN, 1.3)); r = np.random.default_rng(c.n); n = cv2.resize(r.normal(0, 15, (c.H//3, c.W//3)).astype(np.float32), (c.W, c.H)); x, y = grid(c, 8); q = np.hypot(x-c.W/2, (y-c.H/2)*1.0)/(c.H*.62); v = cv2.resize(np.clip((1.06-q)/.16, 0, 1)*(1-.25*np.clip(q, 0, 1)**2), (c.W, c.H)); return ramp_color(np.clip((lit(cv2.merge([g]*3), light(c, .5))[..., 0]*1.12+n)*v, 0, 255).astype(np.uint8), [(0, (4, 8, 0)), (90, (36, 110, 14)), (180, (92, 222, 80)), (255, (214, 255, 214))])
@fx("xerox", "look", "New: looks")
def xerox(c, img, u, e):
    """Photocopy: rough black toner on white paper, re-copied 10 times a second like a street flyer."""
    r = np.random.default_rng(int(c.n/3)); g = local(c, gray(tone(c.raw, CLEAN, 1.5)), 1.5); g = aff(g, 1.012, *r.uniform(-5, 5, 2), rot=r.uniform(-.25, .25)); m = aff(c.mask(), 1.012).astype(np.float32)/255; n = cv2.resize(r.normal(0, 1, (c.H//2, c.W//2)).astype(np.float32), (c.W, c.H)); g = g+(1-cv2.GaussianBlur(m, (0, 0), 6))*52+n*13; t = 1/(1+np.exp(-(g-88)/11)); streak = np.repeat(cv2.GaussianBlur(r.normal(0, 1, (1, c.W)).astype(np.float32), (0, 0), 1.2), c.H, 0); p = 238+n*3-np.clip(streak-.55, 0, 1)*70; return cv2.merge([np.clip(t*p*k+22*(1-t), 0, 255).astype(np.uint8) for k in (.95, .985, 1)])
@fx("comicink", "look", "New: looks")
def comicink(c, img, u, e):
    """Comic ink: flat colors and bold black ink lines, like a hand-inked panel. No dots."""
    i = tone(c.raw, CLEAN, 1.1, 1.5, .8); s = cv2.resize(maskmix(cv2.medianBlur(i, 15), i, c.mask()), (c.W//2, c.H//2), interpolation=cv2.INTER_AREA)
    for _ in range(3): s = cv2.bilateralFilter(s, 9, 38, 9)
    h = cv2.cvtColor(s, cv2.COLOR_BGR2HSV); v = h[..., 2].astype(np.float32); st = 52.0; q = v/st; b = np.floor(q); h[..., 2] = np.clip((b+smoothstep((q-b-.42)/.16)+.35)*st*.92, 0, 255); h[..., 1] = np.clip(h[..., 1]*1.35, 0, 255); s = cv2.resize(cv2.cvtColor(h, cv2.COLOR_HSV2BGR), (c.W, c.H), interpolation=cv2.INTER_CUBIC); q = cv2.GaussianBlur(c.mask(), (0, 0), 4).astype(np.float32)/255; k = np.maximum(inkline(gray(i), 2.2, 22)*q, inkline(cv2.medianBlur(gray(i), 11), 2.6, 12)*(1-q)*.75).astype(np.uint8); k = cv2.max(k, cv2.LUT(gray(i), curve([(0, 255), (34, 235), (52, 0), (255, 0)]))); return maskmix(s, np.full_like(s, 14), k)
@fx("pencil", "look", "New: looks")
def pencil(c, img, u, e):
    """Pencil rotoscope: every frame redrawn in pencil on paper, 10 drawings a second."""
    st = c.state(e); k = int(c.n/3)
    if st.get("k") != k: st["k"] = k; st["r"] = c.raw.copy(); st["m"] = c.mask().copy()
    r = np.random.default_rng(k+9); g = gray(tone(st["r"], CLEAN, 1.35)); m = cv2.GaussianBlur(st["m"], (0, 0), 14).astype(np.float32)/255; L = inkline(g, 1.8, 20).astype(np.float32)/255; n = cv2.resize(r.normal(0, 1, (c.H//2, c.W//2)).astype(np.float32), (c.W, c.H)); M = cv2.getRotationMatrix2D((c.W/2, c.H/2), 42, 1.3); hat = cv2.warpAffine(cv2.GaussianBlur(np.random.default_rng(3).normal(0, 1, (c.H, c.W)).astype(np.float32), (41, 1), 11)*3.2, M, (c.W, c.H), borderMode=cv2.BORDER_REFLECT); d = np.clip((120-g.astype(np.float32))/120, 0, 1)*(.35+.65*m); ink = np.clip(L*(.35+.65*m)*(.8+.25*n)+np.clip(d*1.15+hat*.20*(d > .05), 0, .88), 0, 1); return np.clip(np.float32([214, 228, 234])+n[..., None]*3-ink[..., None]*np.float32([176, 188, 192]), 0, 255).astype(np.uint8)
@fx("oilpaint", "look", "New: looks")
def oilpaint(c, img, u, e):
    """Oil painting: thick brush strokes that follow the shapes, on canvas."""
    i = tone(c.raw, CLEAN, 1.3, 1.5, .9); s = cv2.resize(lit(i, light(c, .6)), (c.W//2, c.H//2), interpolation=cv2.INTER_AREA); fine = cv2.xphoto.oilPainting(s, 2, 1); x, y = c.anchor; f = c.tr('face', c.x); s = cv2.xphoto.oilPainting(s, 4, 1); X, Y = grid(c, 2); q = np.clip(1.5-np.hypot((X-x)/(f[2]*c.W), (Y-y)/(f[3]*c.H)), 0, 1); s = maskmix(s, fine, (q*255).astype(np.uint8)); g = gray(s).astype(np.float32); rel = (cv2.Sobel(cv2.GaussianBlur(g, (0, 0), .8), cv2.CV_32F, 1, 0)+cv2.Sobel(cv2.GaussianBlur(g, (0, 0), .8), cv2.CV_32F, 0, 1))*.16; s = np.clip(s.astype(np.float32)+np.clip(rel, -26, 26)[..., None], 0, 255).astype(np.uint8); o = cv2.resize(s, (c.W, c.H), interpolation=cv2.INTER_CUBIC)
    if "canvas" not in _tex: y, x = np.mgrid[0:c.H, 0:c.W].astype(np.float32); _tex["canvas"] = 1+.045*np.sin(x*1.35)*np.sin(y*1.35)
    return lit(o, _tex["canvas"])
@fx("bitmap", "look", "New: looks")
def bitmap(c, img, u, e):
    """One-bit: only two colors and tiny square pixels, like an old computer screen. ink and paper = [b, g, r]."""
    k = 3; g = cv2.resize(local(c, gray(lit(tone(c.raw, CLEAN, 1.5), light(c, .55))), 1.2), (c.W//k, c.H//k), interpolation=cv2.INTER_AREA).astype(np.float32); B = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], np.float32); t = np.tile(B, (c.H//k//4+1, c.W//k//4+1))[:c.H//k, :c.W//k]*15+12; o = (g > t)[..., None]; o = np.where(o, np.uint8(e.get("paper", (198, 224, 232))), np.uint8(e.get("ink", (40, 22, 26)))).astype(np.uint8); return cv2.resize(o, (c.W, c.H), interpolation=cv2.INTER_NEAREST)
@fx("silhouette", "look", "New: looks")
def silhouette(c, img, u, e):
    """Silhouette: he turns into a clean black shape against a wall lit in one color. color = [b, g, r]."""
    col = np.float32(e.get("color", (40, 108, 244))); x, y = grid(c, 8); ax, ay = c.anchor; q = np.exp(-(((x-ax)/(c.W*.42))**2+((y-ay-c.H*.05)/(c.H*.62))**2)); q = cv2.resize(.16+.94*q, (c.W, c.H), interpolation=cv2.INTER_CUBIC); g = cv2.GaussianBlur(gray(tone(c.raw, CLEAN)), (0, 0), 1).astype(np.float32)/255; w = np.clip((.55+.5*g)*q, 0, 1.15); bg = np.clip(w[..., None]*col+np.clip(w-.95, 0, 1)[..., None]*120, 0, 255).astype(np.uint8); me = mul(tone(c.raw, STREET), .07); c2 = maskmix(bg, me, c.mask()); return add_grain(c, c2, 3)
@fx("engrave", "look", "New: looks")
def engrave(c, img, u, e):
    """Banknote: he is drawn in fine engraved lines, green-black ink on paper, like the face on a bill."""
    g = gray(tone(c.raw, [(0, 8), (36, 22), (62, 48), (92, 110), (115, 150), (150, 190), (200, 214), (255, 250)], 1.5)); g = local(c, g, .9); m = cv2.GaussianBlur(c.mask(), (0, 0), 8).astype(np.float32)/255; g = g+(1-m)*(40+(235-g)*.45); b = cv2.GaussianBlur(g, (0, 0), 7); y, x = np.mgrid[0:c.H, 0:c.W].astype(np.float32); d = 1-np.clip(g/255, 0, 1); ph = (y+(b-128)*.16)*(2*np.pi/5.5); w1 = np.clip((d*1.45-(.5+.5*np.cos(ph)))*3.2+.5, 0, 1); p2 = ((x+y)*.7071+(b-128)*.12)*(2*np.pi/5.5); w2 = np.clip(((d-.45)*1.9-(.5+.5*np.cos(p2)))*3.2+.5, 0, 1); ink = np.maximum(w1, w2)[..., None]; pap = np.float32([206, 226, 222])+(fbm(c.W, c.H, 5, base=8)[..., None]-.5)*14; return np.clip(pap*(1-ink)+np.float32([38, 54, 30])*ink, 0, 255).astype(np.uint8)
@fx("ledwall", "look", "New: looks")
def ledwall(c, img, u, e):
    """LED wall: the picture plays on a giant stage screen made of round lights."""
    k = 8; w, h = c.W//k, c.H//k; i = lit(tone(c.raw, CLEAN, 1.5, 1.5, 1), light(c, .5)); s = cv2.resize(i, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32)*1.5; roll = 1+.05*np.sin(np.arange(h)/h*6.28*2-c.n*.35)[:, None, None]; o = cv2.resize(np.clip(s*roll, 0, 255).astype(np.uint8), (w*k, h*k), interpolation=cv2.INTER_NEAREST)
    if "led" not in _tex: y, x = np.mgrid[0:k, 0:k]-(k-1)/2; _tex["led"] = np.tile(np.clip((3.7-np.hypot(x, y))/1.1, .05, 1), (h, w)).astype(np.float32)
    return lit(o, _tex["led"])
@fx("chrome", "behind", "New: looks")
def chrome(c, img, u, e):
    """Liquid chrome: he turns to moving metal from the feet up and back. The room stays real."""
    g = cv2.resize(local(c, gray(c.clean(tone(c.raw, CLEAN, 1.2))), .5).astype(np.uint8), (c.W//2, c.H//2), interpolation=cv2.INTER_AREA)
    for _ in range(2): g = cv2.bilateralFilter(g, 7, 26, 5)
    f = cv2.GaussianBlur(g, (0, 0), 1.1).astype(np.float32); gx, gy = cv2.Sobel(f, cv2.CV_32F, 1, 0, ksize=5)/90, cv2.Sobel(f, cv2.CV_32F, 0, 1, ksize=5)/90; v = f+np.clip(gy, -40, 40)*1.1+np.clip(gx, -40, 40)*.6; T = np.interp(np.arange(256), [0, 20, 40, 56, 84, 112, 136, 160, 190, 255], [6, 26, 120, 40, 104, 190, 130, 214, 246, 255]).astype(np.float32); T = cv2.GaussianBlur(T[None], (9, 1), 2)[0]; m = cv2.resize(cv2.LUT(np.clip(v, 0, 255).astype(np.uint8), T).astype(np.uint8), (c.W, c.H), interpolation=cv2.INTER_CUBIC); met = ramp_color(m, [(0, (22, 14, 10)), (90, (104, 84, 76)), (190, (214, 200, 192)), (255, (255, 255, 255))]); met = lit(cv2.LUT(met, curve([(0, 0), (110, 92), (190, 142), (255, 226)])), light(c, .6)); return rise(c, img, met, u, e)
@fx("goldman", "behind", "New: looks")
def goldman(c, img, u, e):
    """Solid gold: he turns into a gold statue that still moves, from the feet up and back."""
    g = gray(c.clean(tone(c.raw, [(0, 10), (36, 30), (62, 62), (92, 118), (115, 156), (150, 196), (200, 226), (255, 255)], 1.7))); b = cv2.GaussianBlur(g, (0, 0), 1.2); hi = cv2.LUT(b, curve([(0, 0), (150, 0), (196, 80), (255, 190)])); m = cv2.add(ramp_color(b, [(0, (4, 12, 26)), (55, (10, 46, 92)), (115, (24, 116, 190)), (175, (70, 186, 240)), (225, (160, 234, 255)), (255, (230, 255, 255))]), cv2.merge([hi, hi, hi])); m = lit(cv2.LUT(m, curve([(0, 0), (120, 118), (190, 168), (255, 214)])), light(c, .62)); return rise(c, img, m, u, e)
@fx("blueprint", "look", "New: looks")
def blueprint(c, img, u, e):
    """Blueprint: he and the room become white drafting lines on blue paper, with a grid and a measuring line that follows his height."""
    g = gray(tone(c.raw, CLEAN, 1.3)); m = cv2.GaussianBlur(c.mask(), (0, 0), 5).astype(np.float32)/255; L = inkline(g, 1.7, 20).astype(np.float32)/255*(.42+.58*m); f = cv2.Canny(c.mask(), 60, 160); L = np.maximum(L, cv2.GaussianBlur(cv2.dilate(f, np.ones((3, 3))), (0, 0), .7).astype(np.float32)/255*.95)
    if "bpg" not in _tex:
        q = np.zeros((c.H, c.W), np.float32)
        for s, v in ((40, .10), (200, .2)): q[::s] = np.maximum(q[::s], v); q[:, ::s] = np.maximum(q[:, ::s], v)
        _tex["bpg"] = q
    a = np.maximum(L, _tex["bpg"]); pap = np.float32([128, 66, 20])*(1+.14*(g[..., None].astype(np.float32)/255-.5)); o = np.clip(pap+a[..., None]*(np.float32([255, 246, 236])-pap), 0, 255).astype(np.uint8); fc = c.tr("face", c.x); y0 = int((fc[1]-fc[3]*1.15)*c.H); x = int(np.clip(c.side(e), 120, c.W-120)); y1 = c.H-60
    for p, q in (((x, y0), (x, y1)), ((x-26, y0), (x+26, y0)), ((x-26, y1), (x+26, y1))): cv2.line(o, p, q, (240, 236, 228), 2, cv2.LINE_AA)
    t = cached(c, e, lambda: fit(e.get("text", "PEEZY"), "dm", c.W*.1, 40, 6)); return paste(o, solid(t, (255, 246, 236)), t, (x+30+t.shape[1]/2)/c.W if x < c.W*.8 else (x-30-t.shape[1]/2)/c.W, (y0+y1)/2/c.H, 1, 1)
@fx("fisheye", "move", "New: lens")
def fisheye(c, img, u, e):
    """Fisheye: a 90s super-wide lens that pulls him toward you. It bulges in and relaxes on the beat."""
    k = .62*env(u, e["dur"], .22, .25)*(1+.16*np.exp(-(u % e.get("beat", .65))*6)); x, y = grid(c, 4); ax, ay = c.anchor; cx, cy = .5*c.W/2+.5*ax, .5*c.H/2+.5*ay; R = c.W*.56; dx, dy = (x-cx)/R, (y-cy)/R; r = np.sqrt(dx*dx+dy*dy); s = (1-k)+k*np.clip(r, 0, 1.3)**1.25; c._m = warp(c, c.mask(), cx+dx*s*R, cy+dy*s*R); return warp(c, img, cx+dx*s*R, cy+dy*s*R)
@fx("prism", "frame", "New: lens")
def prism(c, img, u, e):
    """Prism: a cut glass in front of the lens. Soft second and third copies of the shot lean in from the outside and turn slowly. The middle, with his face, stays clear."""
    k = env(u, e["dur"], .3, .3); x, y = grid(c, 8); ax, ay = c.anchor; o = img.astype(np.float32); cy = ay+c.H*.18
    for j in range(2):
        a = -.16+u*.10+j*np.pi; d = ((x-ax)*np.cos(a)*.8+(y-cy)*np.sin(a))/c.H; w = smoothstep((d-.24)/.24)*.72*k; w = cv2.resize(w.astype(np.float32), (c.W, c.H), interpolation=cv2.INTER_CUBIC)[..., None]; q = aff(img, 1.04, np.cos(a)*c.W*.27, np.sin(a)*c.H*.10, rot=(5, -5)[j], cx=ax, cy=cy); o = o*(1-w)+q.astype(np.float32)*w
    return np.clip(o, 0, 255).astype(np.uint8)
@fx("ribglass", "frame", "New: lens")
def ribglass(c, img, u, e):
    """Ribbed glass: he is behind a pane of fluted glass, then the pane slides away and he is clear."""
    d = e["dur"]; w = c.W/26; q = float(smoothstep((u-d*.38)/(d*.34))); x = np.arange(c.W, dtype=np.float32)[None]; ph = (x % w)/w; off = (ph-.5)*w*-2.5; X = np.repeat(x+off, c.H, 0); Y = np.repeat(np.arange(c.H, dtype=np.float32)[:, None], c.W, 1); g = cv2.remap(cv2.GaussianBlur(img, (0, 0), 1.5), X, Y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT); sh = (.80+.36*np.sin(np.pi*ph)**.8+.14*np.exp(-((ph-.16)/.05)**2)); g = lit(g, np.repeat(sh, c.H, 0).astype(np.float32)); edge = int(c.W*q*1.03); o = img.copy(); o[:, edge:] = g[:, edge:]
    if 2 < edge < c.W-4: o[:, edge:edge+4] = 235
    return o
@fx("ripple", "move", "New: lens")
def ripple(c, img, u, e):
    """Water drop: a ring rolls out from his chest through the room, like a drop hitting water. He stays still and sharp."""
    x, y = grid(c, 4); ax, ay = c.anchor; cy = ay+c.tr("face", c.x)[3]*c.H*1.6; dx, dy = x-ax, y-cy; r = np.sqrt(dx*dx+dy*dy)+1e-3; R = u*c.W*.95; w = c.W*.075; q = np.exp(-((r-R)/w)**2)*np.sin((r-R)/w*3.1)*c.W*.034*e.get("k", 1)*float(1-smoothstep(u/e["dur"]))**.7; q = q*(1-.92*np.clip(cv2.GaussianBlur(cv2.resize(cv2.dilate(c.mask(), np.ones((31, 31))), (c.W//4, c.H//4), interpolation=cv2.INTER_AREA), (0, 0), 9).astype(np.float32)/255, 0, 1)); X, Y = x+dx/r*q, y+dy/r*q; i = warp(c, img, X, Y); c._m = warp(c, c.mask(), X, Y); s = cv2.resize((q/(c.W*.034)).astype(np.float32), (c.W, c.H)); return cv2.convertScaleAbs(i.astype(np.float32)*(1+.28*s[..., None]))
@fx("facelock", "move", "New: lens")
def facelock(c, img, u, e):
    """Face lock: the camera is glued to his face. He stays dead center while the whole room moves around him."""
    st = c.state(e); f = c.tr("face", c.x); 
    if "h" not in st: q = [c.tr("face", j) for j in range(int(e["at"]*c.fps), int((e["at"]+e["dur"])*c.fps))]; st["h"] = max(.20, max(v[3] for v in q)*1.02)
    k = env(u, e["dur"], .18, .18); s = 1+(max(1.3, st["h"]/f[3])-1)*k; x, y = f[0]*c.W, f[1]*c.H; tx, ty = x+(c.W*.5-x)*k, y+(c.H*.42-y)*k; M = np.float32([[s, 0, tx-s*x], [0, s, ty-s*y]]); M[0, 2] = np.clip(M[0, 2], c.W-s*c.W, 0); M[1, 2] = np.clip(M[1, 2], c.H-s*c.H, 0); c._m = cv2.warpAffine(c.mask(), M, (c.W, c.H)); i = cv2.warpAffine(img, M, (c.W, c.H), flags=cv2.INTER_CUBIC); c.anchor = (s*x+M[0, 2], s*y+M[1, 2]); return i
@fx("heathaze", "frame", "New: lens")
def heathaze(c, img, u, e):
    """Heat haze: the air shimmers like hot asphalt, strongest low in the room and light on his face."""
    w, h = c.W//4, c.H//4; x, y = grid(c, 4); k = env(u, e["dur"], .3, .3); n1 = fbm(w, h, 21, 0, u*.55, 10, 3)-.5; n2 = fbm(w, h, 22, .3, u*.62, 10, 3)-.5; f = np.clip(.35+.9*y/c.H, 0, 1.2); ax, ay = c.anchor; fw = c.tr("face", c.x)[2]*c.W; f = f*(1-.85*np.exp(-(((x-ax)/(fw*1.1))**2+((y-ay)/(fw*1.6))**2))); a = c.W*.0115*k; i = warp(c, img, x+n1*a*f, y+n2*a*1.5*f); return lit(i, cv2.resize((1+n1*.10*f*k).astype(np.float32), (c.W, c.H)), (.96, 1, 1.05))
@fx("blindlight", "frame", "New: light")
def blindlight(c, img, u, e):
    """Window blinds: slats of warm light fall across him and the wall, film noir style, and drift slowly."""
    y, x = np.mgrid[0:c.H, 0:c.W].astype(np.float32); m = cv2.resize(cv2.GaussianBlur(cv2.resize(c.mask(), (c.W//8, c.H//8), interpolation=cv2.INTER_AREA), (0, 0), 3), (c.W, c.H)).astype(np.float32)/255; g = cv2.GaussianBlur(gray(c.raw), (0, 0), 12).astype(np.float32); ax, ay = c.anchor; per = max(c.H/8.5, c.tr('face', c.x)[3]*c.H*.62); p = (y-ay+(x-ax)*.20+(m-1)*26+(g-110)*.06*m+per*.38-u*9)/per; s = .5+.5*np.sin(p*2*np.pi); L = smoothstep((s-.34)/.22); L = cv2.GaussianBlur(L.astype(np.float32), (0, 0), 2.2); X, Y = grid(c, 8); win = cv2.resize(np.clip(1.15-np.hypot((X-c.anchor[0])/(c.W*.52), (Y-c.H*.5)/(c.H*.95))**2, 0, 1).astype(np.float32), (c.W, c.H)); k = io(u, e["dur"], .25, .25); M = .30+1.02*L*win; return lit(img, (1-k)+k*M, (.80, .96, 1.10))
@fx("headlights", "frame", "New: light")
def headlights(c, img, u, e):
    """Headlights: a car's beams sweep across the dark room and his shadow slides along the wall the other way."""
    d = e["dur"]; p = u/d; L = c.W*(-.35+1.7*p); X, Y = grid(c, 8); q = sum(np.exp(-(((X-L-o)/(c.W*.17))**2+((Y-c.H*.48)/(c.H*.55))**2)) for o in (-c.W*.10, c.W*.10)); q = cv2.resize(np.clip(q, 0, 1.25).astype(np.float32), (c.W, c.H), interpolation=cv2.INTER_CUBIC); cx = c.tr("cx", c.x)*c.W; near = float(np.exp(-((L-cx)/(c.W*.5))**2)); i = castshadow(c, img, np.clip((cx-L)*.55, -c.W*.4, c.W*.4), -c.H*.02, 1.16, 16, .72*near); return lit(i, .24+1.25*q, (.90, 1, 1.06))
@fx("giantshadow", "frame", "New: light")
def giantshadow(c, img, u, e):
    """Giant shadow: a low light throws his shadow on the wall, twice his size, moving with him."""
    k = env(u, e["dur"], .35, .25); s = np.sign(c.side(e)-c.anchor[0]) or 1; i = castshadow(c, img, s*c.W*.17, 0, 1+.62*k, 13, .80*k); X, Y = grid(c, 8); q = cv2.resize(np.exp(-(((X-c.anchor[0]-s*c.W*.10)/(c.W*.40))**2+((Y-c.H*.55)/(c.H*.75))**2)).astype(np.float32), (c.W, c.H), interpolation=cv2.INTER_CUBIC); return lit(i, (1-k)+k*(.34+.86*q), (.84, .97, 1.08))
@fx("fog", "frame", "New: light")
def fog(c, img, u, e):
    """Street fog: low fog rolls through the room behind him, with a little in front of his legs."""
    k = io(u, e["dur"], .35, .3); w, h = c.W//4, c.H//4; y = np.linspace(0, 1, h, dtype=np.float32)[:, None]; T = c.n/c.fps; up = lambda q: cv2.convertScaleAbs(cv2.resize(np.clip(cv2.GaussianBlur(q.astype(np.float32), (0, 0), 3), 0, 1)*255, (c.W, c.H), interpolation=cv2.INTER_CUBIC)); n = .45+.55*smoothstep((fbm(w, h, 31, T*.045, -T*.012, 3, 5)-.05)/.8); n2 = .25+.75*smoothstep((fbm(w, h, 37, -T*.07, 0, 3, 5)-.05)/.8)
    a = n*(.30+.62*smoothstep((y-.15)/.75))*k; b = n2*smoothstep((y-.62)/.42)*.66*k; L = cv2.resize(cv2.GaussianBlur(cv2.resize(gray(img), (w, h), interpolation=cv2.INTER_AREA), (0, 0), 26), (c.W, c.H)).astype(np.float32); col = np.clip((60+L*.95)[..., None]*np.float32([1.07, 1.0, .95]), 0, 255).astype(np.uint8); return maskmix(top(c, img, maskmix(img, col, up(a))), col, up(b))
@fx("leafshade", "frame", "New: light")
def leafshade(c, img, u, e):
    """Palm shade: warm sun with palm leaf shadows swaying over him and the wall."""
    W, H = c.W//2, c.H//2; lay = np.zeros((H, W), np.uint8); T = c.n/c.fps; k = io(u, e["dur"], .3, .3)
    for j, (x, y, a, s) in enumerate(((-.04, .10, .30, .78), (-.02, .78, -.42, .62), (1.03, .02, 2.55, .80), (1.02, .70, 3.45, .66), (.40, -.10, 1.15, .50))):
        a = a+.05*np.sin(T*1.5+j*1.9)+.025*np.sin(T*2.7+j); L = s*H*1.25; t = np.linspace(0, 1, 26); bend = .55*(1 if np.cos(a) > 0 else -1); th = a+bend*t; px = x*W+np.cumsum(np.cos(th))*L/26; py = y*H+np.cumsum(np.sin(th))*L/26; cv2.polylines(lay, [np.int32(np.stack([px, py], 1)*8)], False, 255, 5, cv2.LINE_AA, 3)
        for i in range(2, 26):
            l = L*.42*np.sin(np.pi*(.12+.84*t[i]))**.8
            for sg in (-1, 1): b = th[i]+sg*(.95-.45*t[i])+.05*np.sin(T*3.1+i+j); d = np.float32([np.cos(b), np.sin(b)]); n = np.float32([-d[1], d[0]])*L*.014; p = np.float32([px[i], py[i]]); cv2.fillConvexPoly(lay, np.int32(np.stack([p-n*.4, p+d*l*.45-n, p+d*l, p+d*l*.45+n, p+n*.4])*8), 255, cv2.LINE_AA, 3)
    f = c.tr("face", c.x); X, Y = grid(c, 16); face = np.clip(1.5-np.hypot((X-c.anchor[0])/(f[2]*c.W*.9), (Y-c.anchor[1])/(f[3]*c.H*.9)), 0, 1); q = cv2.resize(cv2.GaussianBlur(lay, (0, 0), 3.2), (c.W, c.H), interpolation=cv2.INTER_CUBIC).astype(np.float32)/255*(1-.7*cv2.resize(face.astype(np.float32), (c.W, c.H))); return lit(img, (1-k)+k*(1.14-.66*q), (.84, .98, 1.10))
@fx("slitscan", "frame", "New: time")
def slitscan(c, img, u, e):
    """Time melt: his feet are in the past and his head is now, so every move bends and melts like liquid."""
    K = 16*env(u, e["dur"], .5, .4); d = (np.arange(c.H, dtype=np.float32)/c.H)*K; lo = np.floor(d).astype(int); f = (d-lo)[:, None, None]; o = np.zeros(img.shape, np.float32)
    P = {j: (img if j == 0 else past(c, c.n-j)) for j in range(0, int(lo.max())+2)}
    for j in np.unique(lo): r = lo == j; o[r] = P[j][r]*(1-f[r])+P[j+1][r]*f[r]
    return o.astype(np.uint8)
@fx("timeripple", "frame", "New: time")
def timeripple(c, img, u, e):
    """Time ripple: rings of a few moments ago spread out from his face, so his body waves through time."""
    K = 5*env(u, e["dur"], .4, .35); x, y = grid(c, 4); r = np.hypot(x-c.anchor[0], y-c.anchor[1])/c.H; d = K*(.5-.5*np.cos(np.clip(r-.13, 0, 9)*11-u*7))*smoothstep((r-.13)/.14); d = cv2.resize(d.astype(np.float32), (c.W, c.H)); lo = np.floor(d); f = d-lo; o = np.zeros(img.shape, np.float32); P = lambda j: img if j == 0 else past(c, c.n-j)
    for j in range(int(lo.max())+2): w = np.where(lo == j, 1-f, 0)+np.where(lo == j-1, f, 0); o += P(j)*w[..., None].astype(np.float32)
    return o.astype(np.uint8)
@fx("scanfreeze", "frame", "New: time")
def scanfreeze(c, img, u, e):
    """Scan line: a line crosses the screen and freezes everything it passes, so he stretches into shapes as he moves."""
    st = c.state(e); d = e["dur"]; x = int(c.W*clip01(u/(d*.86))); st.setdefault("i", img.copy()); a = st.get("x", 0); st["i"][:, a:x] = img[:, a:x]; st["x"] = x; o = img.copy(); o[:, :x] = st["i"][:, :x]
    if x < c.W-3: o[:, max(0, x-2):x+3] = (244, 250, 250)
    return o
@fx("timeslats", "frame", "New: time")
def timeslats(c, img, u, e):
    """Time slats: the shot splits into upright panels, each a little further behind, so a move travels through them like a wave."""
    n = 9; k = env(u, e["dur"], .3, .3); w = c.W/n; cx = c.anchor[0]/w; o = img.copy()
    for i in range(n): a, b = int(i*w), int((i+1)*w); j = int(round(abs(i+.5-cx)*3.2*k)); s = img if j == 0 else past(c, c.n-j); o[:, a:b] = s[:, a:b]; o[:, max(0, a-1):a+1] = (o[:, max(0, a-1):a+1]*(1-.55*k)).astype(np.uint8)
    return o
@fx("timechecks", "frame", "New: time")
def timechecks(c, img, u, e):
    """Time checkers: a checkerboard of now in color and a moment ago in black and white. It flips on every beat."""
    b = int(u/max(.1, e.get("beat", e["dur"]/4))); p = past(c, c.n-11); g = cv2.merge([cv2.LUT(gray(p), curve([(0, 0), (60, 42), (128, 140), (255, 250)]))]*3); nx, ny = 8, 5; yy, xx = np.mgrid[0:ny, 0:nx]; m = (((xx+yy+b) % 2)*255).astype(np.uint8); f = c.tr('face', c.x); X, Y = (xx+.5)/nx, (yy+.5)/ny; m[(np.abs(X-f[0]) < f[2]*.6+.5/nx) & (np.abs(Y-f[1]) < f[3]*.7+.5/ny)] = 0; m = cv2.resize(m, (c.W, c.H), interpolation=cv2.INTER_NEAREST); m = cv2.multiply(m, io(u, e["dur"], .08, .08)); return maskmix(img, g, m)
@fx("shatter", "transition", "New: cuts")
def shatter(c, img, u, e):
    """Glass shatter: the old shot cracks from the middle and the pieces fly at you, with the next shot behind."""
    p = clip01(u/e["dur"]); o = c.look(c.other(e, u)); st = c.state(e); W, H = c.W, c.H
    if "t" not in st:
        r = np.random.default_rng(4); cx, cy = c.oanchor; P = [(cx, cy)]+[(cx+np.cos(a)*q, cy+np.sin(a)*q) for q in (90, 220, 430, 760, 1200) for a in np.linspace(0, 2*np.pi, 11, endpoint=False)+r.uniform(0, .6)]; P = np.float32([(np.clip(x+r.uniform(-30, 30), 0, W-1), np.clip(y+r.uniform(-30, 30), 0, H-1)) for x, y in P]+[(0, 0), (W-1, 0), (0, H-1), (W-1, H-1), (W/2, 0), (W/2, H-1)]); s = cv2.Subdiv2D((-10, -10, W+20, H+20)); [s.insert((float(x), float(y))) for x, y in P]; T = [t.reshape(3, 2) for t in s.getTriangleList() if (t > -5).all() and (t[::2] < W+5).all() and (t[1::2] < H+5).all()]; st["t"] = [(t, r.uniform(-1, 1), r.uniform(.7, 1.4)) for t in T]; st["c"] = (cx, cy)
    cx, cy = st["c"]; out = aff(img, 1.08-.08*p, cx=c.anchor[0], cy=c.anchor[1]); q = max(0, (p-.16)/.84)
    for t, rt, sp in sorted(st["t"], key=lambda v: v[2]):
        g = t.mean(0); v = (g-[cx, cy]); n = np.hypot(*v)+60; s = 1+q*q*1.5*sp; a = rt*q*1.5; R = np.float32([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])*s; z = (t-g)@R.T+g+v/n*q*(300+500*q)*sp+[0, 900*q*q]; x0, y0 = np.floor(z.min(0)).astype(int)-2; x1, y1 = np.ceil(z.max(0)).astype(int)+2; x0, y0, x1, y1 = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
        if x1-x0 < 3 or y1-y0 < 3: continue
        L = np.float32([x0, y0]); M = cv2.getAffineTransform(np.float32(t), np.float32(z-L)); pc = cv2.warpAffine(o, M, (x1-x0, y1-y0), borderMode=cv2.BORDER_REFLECT); mk = np.zeros((y1-y0, x1-x0), np.uint8); cv2.fillConvexPoly(mk, np.int32((z-L)*16), 255, cv2.LINE_AA, 4); pc = cv2.convertScaleAbs(pc, alpha=1+.35*rt*min(1, q*3)); cv2.polylines(pc, [np.int32((z-L)*16)], True, (246, 250, 250), 1+int(p > .05), cv2.LINE_AA, 4); out[y0:y1, x0:x1] = maskmix(out[y0:y1, x0:x1], pc, mk)
    return out
@fx("cube", "transition", "New: cuts")
def cube(c, img, u, e):
    """Cube turn: both shots sit on two sides of a box that swings a quarter turn."""
    p = float(smoothstep(u/e["dur"])); o = c.look(c.other(e, u)); W, H = c.W, c.H; a = p*np.pi/2; f = 2.4; push = .22*np.sin(np.pi*p); out = np.zeros_like(img); F = []
    for s, b in ((o, -a), (img, np.pi/2-a)):
        if np.cos(b) < .02: continue
        q = []
        for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)): X, Z = x*np.cos(b)+np.sin(b), -x*np.sin(b)+np.cos(b); k = f/(f+1-Z+push*2); q.append((W/2+X*W/2*k, H/2+y*H/2*k))
        F.append((np.cos(b), s, q))
    for cb, s, q in sorted(F, key=lambda v: v[0]): i, m = quadwarp(s, q, W, H, .35+.65*cb); out = maskmix(out, i, m)
    return out
@fx("inkbleed", "transition", "New: cuts")
def inkbleed(c, img, u, e):
    """Ink bleed: the next shot soaks through the picture like ink spreading on wet paper."""
    p = clip01(u/e["dur"]); o = c.look(c.other(e, u)); w, h = c.W//3, c.H//3
    if "ink" not in _tex:
        r = np.random.default_rng(12); y, x = np.mgrid[0:h, 0:w].astype(np.float32); d = np.full((h, w), 9, np.float32)
        for _ in range(7): d = np.minimum(d, np.hypot(x-r.uniform(.08, .92)*w, y-r.uniform(.08, .92)*h)/w*r.uniform(1.6, 2.8)+r.uniform(0, .22))
        d = d+(fbm(w, h, 51, base=6, octs=5)-.5)*.62; _tex["ink"] = (d-d.min())/(d.max()-d.min())
    f = cv2.resize(_tex["ink"], (c.W, c.H), interpolation=cv2.INTER_CUBIC); t = smoothstep(p)*1.12-.06; m = np.clip((t-f)/.035, 0, 1); rim = np.exp(-((f-t)/.022)**2)*.8*np.sin(np.pi*clip01(p*1.02)); i = maskmix(o, img, (m*255).astype(np.uint8)); return lit(i, (1-rim).astype(np.float32))
@fx("stretchcut", "transition", "New: cuts")
def stretchcut(c, img, u, e):
    """Pixel stretch: the old shot gets pulled into long lines of color, then the next shot snaps out of them."""
    p = clip01((u+.5/c.fps)/e["dur"]); a = p < .5; i = c.look(c.other(e, u)) if a else img; q = float(smoothstep(p*2 if a else 2-2*p)); o = i.copy()
    if a: x = int(c.W*(1-q)); o[:, x:] = cv2.GaussianBlur(i[:, max(0, x-1):max(1, x)], (1, 5), 1).reshape(c.H, 1, 3)
    else: x = int(c.W*q); o[:, :x] = cv2.GaussianBlur(i[:, min(c.W-1, x):min(c.W-1, x)+1], (1, 5), 1).reshape(c.H, 1, 3)
    return o
@fx("datamosh", "transition", "New: cuts", ask=True)
def datamosh(c, img, u, e):
    """Datamosh: his next move drags the old picture's pixels around until the new one breaks through. It is a broken-video look."""
    st = c.state(e); w, h = c.W//4, c.H//4; g = cv2.resize(gray(c.raw), (w, h), interpolation=cv2.INTER_AREA)
    if "i" not in st: st["i"] = c.look(c.other(e, 0)).copy(); st["g"] = g; st["f"] = np.zeros((h, w, 2), np.float32)
    fl = cv2.DISOpticalFlow_create(1).calc(st["g"], g, None); st["g"] = g; b = cv2.resize(cv2.resize(fl, (w//6, h//6), interpolation=cv2.INTER_AREA), (w, h), interpolation=cv2.INTER_NEAREST); F = cv2.resize(b, (c.W, c.H), interpolation=cv2.INTER_NEAREST)*4*1.5; y, x = np.mgrid[0:c.H, 0:c.W].astype(np.float32); st["i"] = cv2.remap(st["i"], x-F[..., 0], y-F[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT); p = clip01(u/e["dur"]); mag = np.hypot(b[..., 0], b[..., 1]); r = np.random.default_rng(7).random((h//6+1, w//6+1)).astype(np.float32); r = cv2.resize(r, (w, h), interpolation=cv2.INTER_NEAREST); m = ((r < (p-.35)*1.7+np.clip(mag/14, 0, .25)*(p > .2))*255).astype(np.uint8); m = cv2.resize(m, (c.W, c.H), interpolation=cv2.INTER_NEAREST); st["i"] = maskmix(st["i"], img, m); return st["i"].copy()
@fx("planet", "transition", "New: cuts")
def planet(c, img, u, e):
    """Tiny planet: the old shot curls up into a spinning little world and unrolls as the next one."""
    p = clip01((u+.5/c.fps)/e["dur"]); a = p < .5; i = c.look(c.other(e, u)) if a else img; q = float(smoothstep(1-abs(2*p-1))); x, y = grid(c, 4); dx, dy = x-c.W/2, y-c.H/2; r = np.hypot(dx, dy)/(c.H*.62); th = (np.arctan2(dx, -dy)/(2*np.pi)+.5+p*.6) % 1; X = np.abs(((th*2) % 2)-1)*c.W; Y = (1-np.clip(r, 0, 1.5)/1.5*1.35)*c.H; s = 1+.5*q; i2 = warp(c, i, X, Y); sp = aff(i, 1+.9*q, rot=(70 if a else -70)*q); k = float(smoothstep((q-.35)/.4)); return cv2.addWeighted(zoomblur(sp, .25*q, 9, c.W/2, c.H/2), 1-k, i2, k, 0)
@fx("accordion", "transition", "New: cuts")
def accordion(c, img, u, e):
    """Accordion fold: the old shot folds up like a paper fan to one side and uncovers the next."""
    p = float(smoothstep(u/e["dur"])); o = c.look(c.other(e, u)); n = 10; W, H = c.W, c.H; out = lit(img, np.full((H, W), .55+.45*p, np.float32)); w = W/n; fw = w*np.cos(p*np.pi/2*.985); z = np.sin(p*np.pi/2)*H*.07
    for k in range(n-1, -1, -1):
        x0, x1 = k*fw, (k+1)*fw; d0, d1 = (0, z) if k % 2 == 0 else (z, 0); i, m = quadwarp(o[:, int(k*w):int((k+1)*w)], ((x0, d0), (x1+.8, d1), (x1+.8, H-d1), (x0, H-d0)), W, H, 1-(.5 if k % 2 else .16)*p); out = maskmix(out, i, m)
    return out
@fx("pageturn", "transition", "New: cuts")
def pageturn(c, img, u, e):
    """Page turn: the old shot is a page that folds over and turns away to show the next one under it."""
    p = float(smoothstep(u/e["dur"])); o = c.look(c.other(e, u)); W, H = c.W, c.H; X, Y = grid(c, 1); a = .30*(1-p); n = np.float32([np.cos(a), np.sin(a)]); D = W*n[0]+H*n[1]; f = D*(1-1.06*p); d = X*n[0]+Y*n[1]-f; back = cv2.remap(o, X-2*d*n[0], Y-2*d*n[1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT); cov = cv2.remap(np.full((H, W), 255, np.uint8), X-2*d*n[0], Y-2*d*n[1], cv2.INTER_LINEAR); w = W*.10
    sh = 1-.55*np.exp(-np.maximum(d, 0)/(W*.07))*(p < .999); out = lit(img, sh.astype(np.float32)); old = lit(o, (1-.45*np.exp(-((d+np.minimum(D-f, W*.5))/(W*.04))**2)*(d < 0)).astype(np.float32)); out = maskmix(out, old, (np.clip(.5-d, 0, 1)*255).astype(np.uint8)); pap = np.clip(back.astype(np.float32)*.22+np.float32([196, 210, 216])*.78, 0, 255); t = np.clip(-d/w, 0, 1); pap = np.clip(pap*(.58+.42*np.sin(np.pi*np.clip(t*.75+.08, 0, 1)))[..., None], 0, 255).astype(np.uint8); return maskmix(out, pap, cv2.multiply(cov, (d < 0).astype(np.uint8)))
@fx("tileflip", "transition", "New: cuts")
def tileflip(c, img, u, e):
    """Tile flip: the screen is a wall of tiles that turn over one after another to show the next shot."""
    p = clip01(u/e["dur"]); o = c.look(c.other(e, u)); nx, ny = 10, 6; W, H = c.W, c.H; out = mul(cv2.resize(cv2.GaussianBlur(cv2.resize(img, (W//8, H//8), interpolation=cv2.INTER_AREA), (0, 0), 4), (W, H)), .5)
    for j in range(ny):
        for i in range(nx):
            t = float(smoothstep((p*1.75-(i/nx*.55+j/ny*.2))/.9)); k = np.cos(np.pi*t); s = o if k > 0 else img; x0, x1, y0, y1 = W*i//nx, W*(i+1)//nx, H*j//ny, H*(j+1)//ny; w = max(1, int((x1-x0)*abs(k))); pc = cv2.resize(s[y0:y1, x0:x1], (w, y1-y0), interpolation=cv2.INTER_AREA); xs = x0+(x1-x0-w)//2; out[y0:y1, xs:xs+w] = cv2.convertScaleAbs(pc, alpha=.45+.55*abs(k))
    return out
@fx("swirl", "transition", "New: cuts")
def swirl(c, img, u, e):
    """Swirl: the old shot twists down a drain at his face and the next one untwists out of it."""
    p = clip01((u+.5/c.fps)/e["dur"]); a = p < .5; i = c.look(c.other(e, u)) if a else img; cx, cy = c.oanchor if a else c.anchor; q = float(smoothstep(1-abs(2*p-1))); x, y = grid(c, 4); dx, dy = x-cx, y-cy; r = np.hypot(dx, dy)/c.W; t = (1 if a else -1)*q*7.5*np.exp(-r*2.6); s = 1-.35*q; X, Y = cx+(dx*np.cos(t)-dy*np.sin(t))*s, cy+(dx*np.sin(t)+dy*np.cos(t))*s; return warp(c, i, X, Y)
@fx("lumamelt", "transition", "New: cuts")
def lumamelt(c, img, u, e):
    """Light melt: the next shot comes through the bright parts of the picture first, then fills the shadows."""
    p = float(smoothstep(u/e["dur"])); o = c.look(c.other(e, u)); g = cv2.GaussianBlur(gray(o), (0, 0), 5).astype(np.float32)/255; g = (g-g.min())/(g.max()-g.min()+1e-3); m = smoothstep((p*1.5-(1-g))/.5*1.0); return maskmix(o, img, (np.clip(m, 0, 1)*255).astype(np.uint8))
@fx("wallpaint", "title", "New: words")
def wallpaint(c, img, u, e):
    """Wall paint: the title is painted on his real wall. It sticks to the wall as the camera moves, takes the wall's light, and he walks in front of it. color = [b, g, r]."""
    M = roomtrack(c, e); st = c.state(e)
    if "t" not in st:
        k = lambda w: fit(e["text"], "stencil", w, c.H*.30, 6); w = dict(e, dur=min(.5, e["dur"])); m, x, y, _ = place(c, dict(e), k, .5); r = np.random.default_rng(6); h, q = m.shape; n = cv2.GaussianBlur(r.normal(0, 1, (h, q)).astype(np.float32), (0, 0), 1.4)*3; worn = np.clip(1.1-np.clip(n-.9, 0, 1)*1.1, 0, 1); T = np.zeros((c.H, c.W), np.uint8); x0, y0 = int(np.clip(x*c.W-q/2, 0, c.W-q)), int(np.clip(y*c.H-h/2, 0, c.H-h)); T[y0:y0+h, x0:x0+q] = (m*worn).astype(np.uint8)
        for _ in range(7): a = int(r.integers(x0, x0+q)); col = np.flatnonzero(T[:, a] > 120); L = int(r.integers(20, 90)); (cv2.line(T, (a, int(col[-1])-4), (a, min(c.H-1, int(col[-1])+L)), 215, int(r.integers(3, 6)), cv2.LINE_AA) if len(col) else None)
        st["t"] = T
    m = cv2.warpAffine(st["t"], M, (c.W, c.H)); p = float(smoothstep(u/.35)); wipe = np.clip((p*1.15*c.W-np.arange(c.W, dtype=np.float32))/90, 0, 1)[None]; m = (m*wipe).astype(np.uint8); g = cv2.GaussianBlur(gray(img), (0, 0), 1).astype(np.float32); L = np.clip(g/max(40, float(np.percentile(g, 80))), .12, 1.2)[..., None]; pt = np.clip(np.float32(e.get("color", (34, 30, 176)))*L*1.25, 0, 255).astype(np.uint8); return top(c, img, maskmix(img, pt, cv2.multiply(m, .93)))
@fx("wordportrait", "look", "New: words")
def wordportrait(c, img, u, e):
    """Word portrait: he is made out of one word, over and over. text = the word."""
    k = ("wp", e.get("text", "SCAMMER"))
    if k not in _tex:
        f = font("bebas", 17); t = (k[1]+"  ")*70; im = Image.new("L", (c.W+200, c.H), 0); d = ImageDraw.Draw(im)
        for r in range(0, c.H//14+1): d.text((-int((r*53) % 120), r*14-4), t, font=f, fill=255)
        _tex[k] = np.array(im)[:, :c.W]
    i = lit(tone(c.raw, [(0, 0), (36, 24), (62, 62), (92, 128), (115, 172), (150, 214), (200, 236), (255, 255)], 1.5, 1.5, .8), light(c, .16, 1.0, .09)); s = cv2.GaussianBlur(cv2.merge([local(c, v, .7).astype(np.uint8) for v in cv2.split(i)]), (0, 0), 1.3); return cv2.add(cv2.convertScaleAbs(s.astype(np.float32)*(_tex[k][..., None]/255.)*1.5), mul(s, .20))
@fx("tracker", "frame", "New: words")
def tracker(c, img, u, e):
    """Tracking tags: thin corner marks lock on his face and his chain, with a line out to a label in the empty space. labels = [face, chain]."""
    k = io(u, e["dur"], .2, .15); f = c.tr("face", c.x); W, H = c.W, c.H; side = 1 if c.side(e) > c.anchor[0] else -1; lay = np.zeros((H, W), np.uint8); L = e.get("labels", ["PEEZY", "AOB CHAIN"]); o = img; st = c.state(e); fw, fh = f[2]*W, f[3]*H; x, y = c.anchor; out = []
    for j, (cx, cy, w, h, dy) in enumerate(((x, y, fw*.80, fh*.80, -fh*.9), (x, y+fh*2.0, fw*.62, fh*.62, fh*.35))):
        q = float(smoothstep((u-.14*j)/.3)); w, h = w*(1.9-.9*q), h*(1.9-.9*q); n = w*.34
        for sx in (-1, 1):
            for sy in (-1, 1): a = (cx+sx*w, cy+sy*h); cv2.polylines(lay, [np.int32(np.float32([(a[0]-sx*n, a[1]), a, (a[0], a[1]-sy*n)])*8)], False, int(255*q), 3, cv2.LINE_AA, 3)
        if q > .6: ex = np.clip(cx+side*(w+W*.15), W*.06, W*.94); ey = np.clip(cy+dy, H*.14, H*.94); t = float(smoothstep((u-.14*j-.2)/.25)); p0 = np.float32([cx+side*w, cy]); p1 = np.float32([cx+side*(w+W*.06), ey]); p2 = np.float32([ex, ey]); cv2.polylines(lay, [np.int32(np.float32([p0, p0+(p1-p0)*min(1, t*2), p0+(p1-p0)*min(1, t*2)+(p2-p1)*max(0, t*2-1)])*8)], False, 255, 2, cv2.LINE_AA, 3); out.append((j, ex, ey, t))
    o = maskmix(o, np.full_like(o, 246), cv2.multiply(top_mask(c, lay, x, y, fh), k))
    for j, ex, ey, t in out:
        m = st.setdefault(j, fit(L[j], "bebas", W*.16, H*.052, 3)); s = st.setdefault((j, "s"), fit(e.get("sub", ["SACRAMENTO, CA", "REAL ICE"])[j], "dm", W*.13, H*.020, 2)); X = (ex+side*(m.shape[1]/2+14))/W; X = np.clip(X, m.shape[1]/2/W+.02, .98-m.shape[1]/2/W); a = float(smoothstep((t-.5)/.5))*k; o = paste(shadow(o, m, X, ey/H-.018, 1, .6*a, 5), solid(m, (246, 250, 250)), m, X, ey/H-.018, 1, a); o = paste(o, solid(s, (120, 200, 232)), s, X, ey/H+.024, 1, a)
    return o
@fx("poster", "title", "New: words")
def poster(c, img, u, e):
    """Movie poster: the shot freezes into a film poster with the title behind him and small credits at the bottom."""
    st = c.state(e); W, H = c.W, c.H
    if "i" not in st:
        m = c.mask().copy(); b = cv2.addWeighted(cv2.GaussianBlur(img, (0, 0), 2), .55, np.full_like(img, 0), 0, 0); b = cv2.cvtColor(b, cv2.COLOR_BGR2GRAY); b = ramp_color(b, [(0, (14, 8, 6)), (70, (52, 30, 40)), (150, (74, 62, 150)), (255, (150, 190, 255))]); t = fit(e["text"], "bebas", W*.90, H*.60, 4); x, y = .5, .36; b = paste(b, grad(t, [(214, 236, 246), (120, 196, 240)]), t, x, y, 1, 1); me = sat(cv2.LUT(c.clean(img), curve([(0, 0), (40, 26), (128, 140), (255, 255)])), 1.1); i = maskmix(b, me, m); g = np.clip((np.arange(H, dtype=np.float32)/H-.66)/.30, 0, 1)[:, None]; i = lit(i, np.repeat(1-.92*g, W, 1).astype(np.float32)); cr = fit(e.get("credits", "AOB FILMS PRESENTS  A PEEZY PICTURE  SHOT IN SACRAMENTO  MUSIC BY PEEZY"), "bebas", W*.62, H*.036, 5); i = paste(i, solid(cr, (196, 204, 208)), cr, .5, .935, 1, .9); tp = fit(e.get("top", "PEEZY"), "dm", W*.3, H*.03, 14); i = paste(i, solid(tp, (226, 236, 240)), tp, .5, .865, 1, 1); st["i"] = i
    p = u/e["dur"]; i = aff(st["i"], 1+.045*p); q = float(smoothstep(u/.16)); return cv2.addWeighted(img, 1-q, i, q, 0) if q < 1 else i
@fx("tradecard", "frame", "New: words")
def tradecard(c, img, u, e):
    """Trading card: he plays inside a collectible card that turns in the light with a foil shine. text = name, sub = small line."""
    W, H = c.W, c.H; h, w = 940, 680; x = int(np.clip(c.tr("cx", c.x)*W-w*.44*H/h*.92, 0, W-1)); ch = int(H*.98); cw = int(ch*(w-64)/(h-200)); cx = c.tr("cx", c.x)*W; x0 = int(np.clip(cx-cw/2, 0, W-cw)); pic = cv2.resize(img[:ch, x0:x0+cw], (w-64, h-200), interpolation=cv2.INTER_AREA); st = c.state(e)
    if "b" not in st:
        b = ramp_color((np.linspace(0, 255, h)[:, None]*np.ones((1, w))).astype(np.uint8), [(0, (70, 156, 196)), (110, (150, 222, 246)), (180, (60, 130, 176)), (255, (30, 74, 110))]); cv2.rectangle(b, (24, 24), (w-24, h-24), (22, 18, 20), -1); n = fit(e.get("text", "PEEZY"), "bebas", w*.6, 92, 5); b = paste(b, solid(n, (238, 246, 250)), n, .5, (h-108)/h, 1, 1); s = fit(e.get("sub", "SACRAMENTO  NO. 1 OF 1"), "dm", w*.5, 22, 3); b = paste(b, solid(s, (120, 200, 232)), s, .5, (h-48)/h, 1, 1); m = np.zeros((h, w), np.uint8); cv2.rectangle(m, (26, 0), (w-26, h), 255, -1); cv2.rectangle(m, (0, 26), (w, h-26), 255, -1); [cv2.circle(m, q, 26, 255, -1, cv2.LINE_AA) for q in ((26, 26), (w-26, 26), (26, h-26), (w-26, h-26))]; st["b"], st["m"] = b, m
    k = st["b"].copy(); k[32:32+h-200, 32:32+w-64] = cv2.convertScaleAbs(pic, alpha=1.15); a = .42*np.sin(u/e["dur"]*2*np.pi*.9-.9); yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); ph = (xx*.8+yy*.45)/w-(.5+a*1.6); band = np.exp(-((ph-.25)/.16)**2); hue = cv2.cvtColor(np.dstack([((ph*150) % 180), np.full_like(ph, 120), np.full_like(ph, 255)]).astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32); k = np.clip(k+hue*band[..., None]*.26, 0, 255).astype(np.uint8); f = 2600; cs = []
    for X, Y in ((-w/2, -h/2), (w/2, -h/2), (w/2, h/2), (-w/2, h/2)): z = f/(f+X*np.sin(a)); cs.append((W/2+X*np.cos(a)*z, H/2+Y*z))
    bg = mul(cv2.resize(cv2.GaussianBlur(cv2.resize(img, (W//8, H//8), interpolation=cv2.INTER_AREA), (0, 0), 6), (W, H)), .62); P = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(cs)); ci = cv2.warpPerspective(k, P, (W, H), flags=cv2.INTER_LINEAR); cm = cv2.warpPerspective(st["m"], P, (W, H)); sh = cv2.resize(cv2.GaussianBlur(cv2.resize(cm, (W//4, H//4)), (0, 0), 9), (W, H)); bg = lit(bg, 1-np.roll(sh, 18, 0).astype(np.float32)/255*.6); return cv2.addWeighted(img, 1-io(u, e["dur"], .15, .12), maskmix(bg, ci, cm), io(u, e["dur"], .15, .12), 0)
@fx("vinyl", "frame", "New: words")
def vinyl(c, img, u, e):
    """Picture disc: he plays inside a spinning record, with the grooves catching the light and the needle on it."""
    W, H = c.W, c.H; R, r = int(H*.485), int(H*.345); X, Y = W//2, H//2; s = 1.0; cx = np.clip(c.tr("cx", c.x)*W, r, W-r); f = c.tr("face", c.x); cy = np.clip(f[1]*H+f[3]*H*.9, r, H-r); pic = cv2.warpAffine(img, np.float32([[1, 0, X-cx], [0, 1, Y-cy]]), (W, H), borderMode=cv2.BORDER_REFLECT); yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); d = np.hypot(xx-X, yy-Y)
    if "vy" not in _tex: _tex["vy"] = (np.arctan2(yy-Y, xx-X), 24+7*np.sin(d*1.9)+5*np.sin(d*.37))
    th, gr = _tex["vy"]; a = u*2*np.pi*.55; sh = np.abs(np.cos(th-.7))**14*62+np.abs(np.cos(th+.9+a*.0))**26*34; wob = 1+.10*np.sin(th*3+a*6); disc = np.clip((gr+sh*wob), 0, 255); disc = cv2.merge([disc*1.02, disc, disc*.98]).astype(np.uint8); bg = mul(cv2.resize(cv2.GaussianBlur(cv2.resize(img, (W//8, H//8), interpolation=cv2.INTER_AREA), (0, 0), 7), (W, H)), .55); A = lambda q: (np.clip(q, 0, 1)*255).astype(np.uint8); o = maskmix(bg, disc, A(R-d)); o = maskmix(o, cv2.convertScaleAbs(pic, alpha=1.15), A(r-d)); ring = A(1.5-np.abs(d-r)); o = maskmix(o, np.full_like(o, 200), ring)
    for k in (0, np.pi*.667, np.pi*1.333): q = ((R+r)/2-4); p = (int(X+np.cos(a+k)*q), int(Y+np.sin(a+k)*q)); cv2.circle(o, p, 7, (88, 150, 188), -1, cv2.LINE_AA)
    p0, p1, p2 = (X+R+150, 90), (X+R+96, 560), (X+int(R*.80), 742); cv2.polylines(o, [np.int32([p0, p1, p2])], False, (150, 154, 158), 13, cv2.LINE_AA); cv2.polylines(o, [np.int32([p0, p1, p2])], False, (214, 218, 222), 5, cv2.LINE_AA); cv2.circle(o, p0, 44, (54, 54, 58), -1, cv2.LINE_AA); cv2.circle(o, p0, 24, (150, 154, 158), -1, cv2.LINE_AA); return o
@fx("eqwall", "frame", "New: sound")
def eqwall(c, img, u, e):
    """Equalizer wall: bars rise up the wall behind him and move with the real sound of the song."""
    st = c.state(e); s = sound(c, c.n/c.fps)[:32]; s = np.convolve(np.pad(s, 1, mode="edge"), [.25, .5, .25], "valid"); v = st["v"] = np.maximum(s, st.get("v", s)*.84); k = io(u, e["dur"], .25, .2); W, H = c.W, c.H; n = 32; w = W/n; m = np.zeros((H, W), np.uint8)
    for i in range(n): h = int((.05+v[i]*.62)*H*k); x0, x1 = int(i*w+w*.14), int((i+1)*w-w*.14); cv2.rectangle(m, (x0, H-h), (x1, H), 255, -1)
    m[::H//40] = 0; m[1::H//40] = 0; m[2::H//40] = 0; col = np.zeros_like(img); g = np.linspace(0, 1, H)[:, None, None]; col[:] = np.clip(np.float32([150, 206, 236])*(1-g)+np.float32([40, 120, 196])*g, 0, 255); L = np.clip(gray(img).astype(np.float32)/130, .35, 1.1)[..., None]; col = np.clip(col*L, 0, 255).astype(np.uint8); return top(c, img, maskmix(img, col, cv2.multiply(m, .90)))
@fx("speakerpulse", "move", "New: sound")
def speakerpulse(c, img, u, e):
    """Speaker pulse: the whole picture pushes out like a speaker cone, driven by the real bass."""
    st = c.state(e); b = float(sound(c, c.n/c.fps)[32]); v = st["v"] = max(b, st.get("v", 0)*.62); k = v**1.6*.42*io(u, e["dur"], .1, .15); x, y = grid(c, 4); cx, cy = c.W/2, c.H/2; dx, dy = x-cx, y-cy; r = np.hypot(dx, dy)/(c.H*.62); s = 1-k*np.exp(-(r/.75)**2)-.04*k; X, Y = cx+dx*s, cy+dy*s; c._m = warp(c, c.mask(), X, Y); return lit(warp(c, img, X, Y), cv2.resize((1+.5*k*np.exp(-((r-.55)/.22)**2)-.5*k*np.clip(r-.8, 0, 1)).astype(np.float32), (c.W, c.H)))
@fx("soundring", "frame", "New: sound")
def soundring(c, img, u, e):
    """Sound ring: a ring of thin bars on the wall behind his head that jumps with the song."""
    st = c.state(e); s = sound(c, c.n/c.fps)[:32]; s = np.convolve(np.pad(s, 1, mode="edge"), [.25, .5, .25], "valid"); v = st["v"] = np.maximum(s, st.get("v", s)*.80); f = c.tr("face", c.x); R = f[3]*c.H*1.75; k = io(u, e["dur"], .25, .2); x, y = c.anchor; y += f[3]*c.H*.15; lay = np.zeros((c.H, c.W), np.uint8); n = 120
    for i in range(n): a = 2*np.pi*i/n; b = abs(((i/n*2+1.5) % 2)-1)*31; q = float(np.interp(b, np.arange(32), v)); r1 = R+10+q*c.H*.20*k; cv2.line(lay, (int((x+np.cos(a)*R)*8), int((y+np.sin(a)*R)*8)), (int((x+np.cos(a)*r1)*8), int((y+np.sin(a)*r1)*8)), 255, 5, cv2.LINE_AA, 3)
    return top(c, img, maskmix(img, solid(lay, e.get("color", (214, 236, 244))), cv2.multiply(lay, k*.94)))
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
        """His room lights keep changing color. Hold the walls at one color, bring tinted skin back to its own tone, keep black black and his face at one brightness. Everything fades in softly, so there is no line around him."""
        S = cv2.resize(img, None, fx=.125, fy=.125, interpolation=cv2.INTER_AREA).astype(np.float32); h, w = S.shape[:2]; a = cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA); l = S.mean(2); q = np.float32([1, 1, 1]); k = (a < 20) & (l > 140) & (l < 232)
        if k.sum() > 300: u = np.median(S[k], 0); T = np.float32([176, 183, 190]); q = np.clip(T/u*(u.mean()/T.mean()), .78, 1.3)
        f = c.tr("face", x); y = np.arange(h, dtype=np.float32)[:, None]/h; skin = np.maximum(1-smoothstep((y-f[1]-3.3*f[3])/(.6*f[3])), smoothstep((np.abs(np.arange(w, dtype=np.float32)[None]/w-f[0])/f[2]-1.8)/.35))
        k = ((a > 225) & (l > 68) & (l < 165)).astype(np.float32); n = cv2.GaussianBlur(k, (0, 0), 4); u = cv2.GaussianBlur(S*k[..., None], (0, 0), 4)/(n[..., None]+1e-3); W = np.float32([.114, .587, .299]); um = u@W; T = np.float32([.60, .755, 1]); T = T/(T@W); G = np.float32([.98, .995, 1.01]); T = T*skin[..., None]+G*(1-skin[..., None]); g = np.clip(um[..., None]*T/np.maximum(u, 1), .68, 1.45); conf = np.clip(n*6, 0, 1)*(.55+.4*skin); g = q+(g-q)*conf[..., None]
        M = cv2.GaussianBlur(a.astype(np.float32)/255, (0, 0), .8); L = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY); body = cv2.resize(M, (c.W, c.H), interpolation=cv2.INTER_LINEAR)*cv2.LUT(L, np.interp(np.arange(256), [70, 98, 158, 186], [0, 1, 1, 0]).astype(np.float32)); g = cv2.resize(g, (c.W, c.H), interpolation=cv2.INTER_LINEAR); I = img.astype(np.float32); I *= q+(g-q)*body[..., None]
        gray = cv2.cvtColor(I, cv2.COLOR_BGR2GRAY)[..., None]; blk = cv2.LUT(L, np.interp(np.arange(256), [78, 104], [.88, 0]).astype(np.float32)); I += (gray-I)*blk[..., None]; return cv2.convertScaleAbs(np.maximum(I, 0), alpha=float(np.clip(114/c.tr("lum", x), .85, 1.45)))
    def grab(c, k, x):
        i, m = c.at(k, x); m = c.edge(i, c.gaps(i, cv2.LUT(m, curve([(0, 0), (14, 0), (238, 255), (255, 255)])), x), x); return c.steady(i, m, x), m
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
    def edge(c, img, m, x):
        """Redraw the cutout's edge from the real colors. Near the edge, each spot is compared with the wall right next to it and with him right next to it, so wall caught between his arm and shirt or his locs drops out and strands stay."""
        h, w = c.H//2, c.W//2; I = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32); a = cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA); K = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)); bg = (cv2.dilate(a, K(7)) < 10).astype(np.float32); fg = (cv2.erode(a, K(9)) > 250).astype(np.float32)
        def near(k, s): n = cv2.GaussianBlur(k, (0, 0), s); return cv2.GaussianBlur(I*k[..., None], (0, 0), s)/(n[..., None]+1e-3), n
        Bc, bn = near(bg, 9); Bw, bw = near(bg, 26); t = np.clip(bn*14, 0, 1)[..., None]; Bc = Bc*t+Bw*(1-t); ex = np.maximum(I.mean(2)-Bc.mean(2), 0)[..., None]*.75; dB = np.sqrt(((I-ex-Bc)**2).sum(2)); Fc, fn = near(fg, 6); D = Fc-Bc; den = (D*D).sum(2); pr = np.clip(((I-Bc)*D).sum(2)/(den+1), 0, 1); l = I.mean(2); A = a.astype(np.float32)/255
        wall = np.clip((30-dB)/16, 0, 1)*np.clip((l-118)/22, 0, 1)*np.clip(bw*30, 0, 1)       # looks like the wall beside it, and bright
        f = c.tr("face", x); X = (np.arange(w, dtype=np.float32)[None]/w-f[0])/f[2]; Y = (np.arange(h, dtype=np.float32)[:, None]/h-f[1])/f[3]; safe = np.clip(1.25-np.sqrt((X/.55)**2+(Y/.68)**2), 0, 1)*4; safe = np.clip(np.maximum(safe, ((np.abs(X) < np.where(Y < 1.7, .8, .5)) & (Y > .5) & (Y < 3.4)).astype(np.float32)), 0, 1); legs = (Y > 3.5).astype(np.float32); din = cv2.distanceTransform((a > 40).astype(np.uint8), cv2.DIST_L2, 3); reach = np.clip((34-din)/10, 0, 1)
        cut = cv2.GaussianBlur(wall*(1-safe)*(1-.9*legs)*reach, (0, 0), 1); cut = (cv2.morphologyEx((cut > .45).astype(np.uint8), cv2.MORPH_OPEN, K(3))).astype(np.float32); cut = cv2.GaussianBlur(cut, (0, 0), .9); band = np.clip(1-np.abs(A-.5)*2, 0, 1)*np.clip((den-900)/2500, 0, 1)*np.clip(fn*20, 0, 1); A = A*(1-band*.8)+pr*band*.8; A = A*(1-cut); solid_ = cv2.dilate(cv2.morphologyEx((A > .5).astype(np.uint8), cv2.MORPH_OPEN, K(5)), K(7)).astype(np.float32); A = A*cv2.GaussianBlur(solid_, (0, 0), .7)     # no stray lines
        return cv2.resize((np.clip(A, 0, 1)*255).astype(np.uint8), (c.W, c.H), interpolation=cv2.INTER_CUBIC)
    def clean(c, img):
        """The same picture with the wall's color taken out of his soft edge."""
        h, w = c.H//2, c.W//2; s = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32); a = cv2.resize(c._m, (w, h), interpolation=cv2.INTER_AREA); k = (a > 244).astype(np.float32); n = cv2.GaussianBlur(k, (0, 0), 3); q = cv2.GaussianBlur(s*k[..., None], (0, 0), 3)/(n[..., None]+1e-3); ok = np.clip(n*14, 0, 1)[..., None]; return maskmix(cv2.resize(np.clip(q*ok+s*(1-ok), 0, 255).astype(np.uint8), (c.W, c.H)), img, cv2.LUT(c._m, curve([(0, 0), (120, 60), (240, 255), (255, 255)])))
    def other(c, e, u):
        x = (e["b"]+u)*c.fps; i, c._om = c.grab("o", round(x)); c._oraw = i; c.oanchor = (float(c.tr("fx", x)*c.W), float(c.tr("fy", x)*c.H)); c._ox = x; return i
    def mask(c): return c._m
    def look(c, img, m=None):
        """Grade another shot the same way as this one."""
        keep = c.raw, c._m, c.anchor, c.body, c.x; m = c._om if m is None else m; c.raw = img; c._m = c._lm = m
        if m is c._om and hasattr(c, "_ox"): c.anchor = c.oanchor; c.body = c.tr("body", c._ox); c.x = c._ox
        for e in c.looks: img = FX[e["fx"]]["f"](c, img, 0, e)
        c.raw, c._m, c.anchor, c.body, c.x = keep; return img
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
        c.raw, c._m, c._om = img, m, None; c.looks = [e for e in E if FX[e["fx"]]["kind"] == "look"]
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