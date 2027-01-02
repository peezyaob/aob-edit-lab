#!/usr/bin/env python3
"""Step 1 for every music video: cut him out of the whole clip and track his face, once. mvlib.py needs both files.

  python3 matte.py VIDEO OUTDIR --model rvm_resnet50_fp32.onnx --face face_detection_yunet_2023mar.onnx

Writes OUTDIR/alpha.mkv (him white, room black, every frame) and OUTDIR/track.npz (face, body, light level). About half a second a frame on 2 cores.
Models (free): RobustVideoMatting v1.0.0 on GitHub releases, YuNet from opencv_zoo.
"""
import argparse, os, subprocess
import numpy as np, cv2

def lift(f):
    """Brighten a dark picture for the model only, so he isn't lost when the light drops."""
    l = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).mean()/255; g = np.clip(np.log(.42)/np.log(max(l, .02)), .45, 1)
    return cv2.LUT(f, (255*(np.arange(256)/255)**g).astype(np.uint8))
def matte(src, out, model):
    import onnxruntime as ort
    s = ort.InferenceSession(model, providers=["CPUExecutionProvider"]); r = [np.zeros((1, 1, 1, 1), np.float32)]*4; c = cv2.VideoCapture(src); W, H = int(c.get(3)), int(c.get(4)); k = min(1, 1280/max(W, H)); w, h = int(W*k/2)*2, int(H*k/2)*2; tmp = out+".part.mkv"
    p = subprocess.Popen(f"ffmpeg -v error -y -f rawvideo -pix_fmt gray -s {w}x{h} -r {c.get(5)} -i - -c:v ffv1 -level 3 -g 1 {tmp}".split(), stdin=subprocess.PIPE); n = 0
    def run(f):
        nonlocal r
        x = cv2.cvtColor(lift(cv2.resize(f, (w, h), interpolation=cv2.INTER_AREA)), cv2.COLOR_BGR2RGB).astype(np.float32).transpose(2, 0, 1)[None]/255
        o = s.run(None, dict(src=x, r1i=r[0], r2i=r[1], r3i=r[2], r4i=r[3], downsample_ratio=np.array([.5], np.float32))); r = o[2:]; return o[1][0, 0]
    while True:
        ok, f = c.read()
        if not ok: break
        for _ in range(8 if n == 0 else 0): run(f)
        p.stdin.write((np.clip(run(f), 0, 1)*255+.5).astype(np.uint8).tobytes()); n += 1
    p.stdin.close(); p.wait(); os.replace(tmp, out)
def smooth(x, s):
    k = np.exp(-.5*(np.arange(-int(3*s), int(3*s)+1)/s)**2); return np.convolve(np.pad(x, int(3*s), mode="edge"), k/k.sum(), "valid")
def track(src, alpha, out, face):
    """Face box and hat, body box, and how bright he is, every frame, smoothed so nothing that follows him jitters. All 0 to 1."""
    c, a = cv2.VideoCapture(src), cv2.VideoCapture(alpha); d = cv2.FaceDetectorYN.create(face, "", (640, 360), .6); F, B, L = [], [], []
    while True:
        ok, f = c.read(); ok2, m = a.read()
        if not (ok and ok2): break
        q = lift(cv2.resize(f, (640, 360), interpolation=cv2.INTER_AREA)); m = cv2.resize(m[..., 0], (640, 360), interpolation=cv2.INTER_AREA); r = d.detect(q)[1]; best = None
        for b in (r if r is not None else []):
            x, y, w, h = b[:4]; i = m[int(np.clip(y+h/2, 0, 359)), int(np.clip(x+w/2, 0, 639))]
            if i > 128 and (best is None or w*h > best[2]*best[3]): best = (x, y, w, h)     # his reflection in the mirror isn't him
        F.append([(best[0]+best[2]/2)/640, (best[1]+best[3]/2)/360, best[2]/640, best[3]/360] if best is not None else [np.nan]*4)
        on = m > 128; xs, ys = np.flatnonzero(on.sum(0) > 6), np.flatnonzero(on.sum(1) > 6); B.append([xs[0]/640, (xs[-1]+1)/640, ys[0]/360, (ys[-1]+1)/360, float((on.sum(0)*np.arange(640)).sum()/on.sum()/640)] if len(xs) and len(ys) else [np.nan]*5)
        g = cv2.cvtColor(cv2.resize(f, (640, 360)), cv2.COLOR_BGR2GRAY)
        if best is not None: x, y, w, h = [int(v) for v in best]; L.append(float(np.median(g[max(0, y):y+h, max(0, x):x+w])))
        else: L.append(np.nan)
    def fill(v):
        v = np.float64(v); i = np.arange(len(v)); ok = ~np.isnan(v); return np.interp(i, i[ok], v[ok])
    F, B = np.array(F), np.array(B); got = ~np.isnan(F[:, 0]); F = np.stack([fill(F[:, k]) for k in range(4)], 1); B = np.stack([fill(B[:, k]) for k in range(5)], 1)
    for k in (2, 3): F[:, k] = smooth(F[:, k], 6)
    np.savez(out, face=np.stack([smooth(F[:, k], 1.6 if k < 2 else 1) for k in range(4)], 1), body=B, cx=smooth(B[:, 4], 14), fx=smooth(F[:, 0], 9), fy=smooth(F[:, 1], 9), lum=smooth(fill(L), 10), got=got)
if __name__ == "__main__":
    p = argparse.ArgumentParser(); p.add_argument("src"); p.add_argument("out"); p.add_argument("--model", required=True); p.add_argument("--face", required=True); a = p.parse_args(); os.makedirs(a.out, exist_ok=True); A = os.path.join(a.out, "alpha.mkv")
    if not os.path.exists(A): matte(a.src, A, a.model)
    track(a.src, A, os.path.join(a.out, "track.npz"), a.face)
