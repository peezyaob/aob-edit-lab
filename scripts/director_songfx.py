"""Music video effects and looks, picked by Peezy from samples on his own clips (2026-12-31): 27 effects and 4 looks, all free and drawn here.

`FX` holds what changes a frame, by the ids in supabase/functions/_shared/songEffects.ts. Each gets the frame, the song's second, the effect
({id, start, end, at, hits, word}) and the shot it is in, and gives a frame back. Only shots with one of them pass through here: the machine is
small, and the rest are cut by FFmpeg alone. Lengths and sizes are the ones he saw. Never rename an id.
"""
from __future__ import annotations

import os
from collections import deque

import cv2
import numpy as np

import director_mv

FONT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts", "BarlowCondensed-ExtraBold.ttf")
#: Drawn elsewhere: `ramp`, `slow`, `panels` and `clones` in how a shot is read, `grain` and `bars` with FFmpeg over the whole video (director_song.py).
ELSEWHERE = ("ramp", "slow", "panels", "clones", "grain", "bars")


# ---- Looks ----
_S = director_mv._smooth
_L = lambda x: (x @ director_mv.LUMA)[:, None]


def _dark(c):  # faces hold, everything else falls away
    x = director_mv.grade_colours(c, "punchy")
    x = x * (0.50 + 0.50 * _S(_L(x), 0.06, 0.60))
    l = _L(x)
    x = l + (x - l) * 0.80
    return x + np.array([-0.014, 0.0, 0.020]) * (1 - _S(l, 0.0, 0.35)) * _S(l, -0.02, 0.06)


def _bright(c):  # lifted and crisp, honest skin
    x = np.clip(director_mv.grade_colours(c, "natural"), 0, 1) ** 0.70
    l = _L(x)
    x = l + (x - l) * 1.10
    x = x + 0.12 * x * (1 - x) * (2 * x - 1) * 2
    return x * np.array([0.985, 1.0, 1.025]) * 1.03


def _cool(c):  # steel blue, reds survive
    x = director_mv.grade_colours(c, "cool")
    l = _L(x)
    return x * np.array([0.90, 0.985, 1.10]) + np.array([-0.02, 0.004, 0.045]) * (1 - _S(l, 0.05, 0.5)) * _S(l, -0.02, 0.08)


def _film(c):  # milky blacks, soft top
    x = 0.075 + director_mv.grade_colours(c, "film") * 0.84
    l = _L(x)
    x = l + (x - l) * 0.82
    return x + np.array([-0.02, 0.014, 0.016]) * (1 - _S(l, 0.05, 0.45)) + np.array([0.030, 0.014, -0.030]) * _S(l, 0.35, 0.8)


LOOKS = {"dark": (_dark, ["vignette=angle=PI/4.6"], 0), "bright": (_bright, [], 0), "cool": (_cool, ["vignette=angle=PI/6.5"], 0), "film": (_film, ["vignette=angle=PI/5.5"], 6)}


def look_filters(name, folder):
    """(FFmpeg filters, how much grain belongs to it). Each table already holds the grade it was built on."""
    if name not in LOOKS:
        return director_mv.look_filters("natural", folder), 0
    from director_grade import CUBE_SIZE, lut_filter
    make, extra, grain = LOOKS[name]
    path = os.path.join(folder, f"song-look-{name}.cube")
    if not os.path.exists(path):
        grid = np.linspace(0, 1, CUBE_SIZE)
        b, g, r = np.meshgrid(grid, grid, grid, indexing="ij")
        table = np.clip(make(np.stack([r.ravel(), g.ravel(), b.ravel()], 1)), 0, 1)
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(f"LUT_3D_SIZE {CUBE_SIZE}\n")
            handle.writelines(f"{v[0]:.6f} {v[1]:.6f} {v[2]:.6f}\n" for v in table)
    return [lut_filter(path).rstrip(","), *extra], grain


# ---- Kicks ----
def kicks_in(song, sr, a, b):
    """Seconds where the low end hits between a and b, at least a fifth of a second apart."""
    lead = 0.3
    y = np.asarray(song[max(0, int((a - lead) * sr)):int(b * sr)], dtype=np.float32)
    hop, size = int(sr * 0.01), int(sr * 0.046)
    if len(y) < size * 4:
        return []
    frames = np.lib.stride_tricks.sliding_window_view(y, size)[::hop] * np.hanning(size)
    freq = np.fft.rfftfreq(size, 1 / sr)
    low = np.log1p(200 * np.abs(np.fft.rfft(frames, axis=1))[:, (freq >= 30) & (freq <= 130)].sum(axis=1) / size)
    rise = np.maximum(0, low[4:] - low[:-4])
    if rise.max() < 0.1:
        return []
    out, first = [], max(0, a - lead)
    for k in np.argsort(-rise):
        t = first + (k + 4) * hop / sr + size / sr / 2 - 0.02
        if rise[k] < 0.4 * np.percentile(rise, 99):
            break
        if a - 0.03 <= t < b and all(abs(t - o) > 0.2 for o in out):
            out.append(float(t))
    return sorted(out)


# ---- Drawing ----
class Shot:
    """What an effect may need to know about the shot it is on. `ahead()` is the next shot's first frame, `behind` the last one of the shot before."""
    def __init__(self, size, fps, start, end, n=0, ahead=None, behind=None):
        self.W, self.H = size
        self.S, self.fps, self.start, self.end, self.n, self.behind = min(size), fps, start, end, n, behind
        self._ahead, self._next, self.keep, self.past = ahead, None, {}, deque(maxlen=max(2, int(fps * 0.27)))

    def ahead(self):
        if self._next is None and self._ahead:
            self._next = self._ahead()
        return self._next


def ease(x):
    x = float(np.clip(x, 0, 1))
    return x * x * (3 - 2 * x)


def zoom(im, k, dx=0.0, dy=0.0, rot=0.0, middle=0.5):
    h, w = im.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h * middle), rot, k)
    m[:, 2] += (dx, dy)
    return cv2.warpAffine(im, m, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)


FACE = 0.42  # how far down the picture faces are placed: what a zoom closes in on


def _mean(frames):
    total, n = None, 0
    for f in frames:
        total = f.astype(np.float32) if total is None else cv2.accumulate(f, total)
        n += 1
    return (total / n).astype(np.uint8)


def radial(im, s, n=9):
    return _mean(zoom(im, 1 + s * j / n) for j in range(n))


def white(im, a):
    return cv2.addWeighted(im, 1 - a, np.full_like(im, 255), a, 0) if a > 0 else im


def hblur(im, px):
    return cv2.blur(im, (int(px), 1)) if px >= 3 else im


def over(bg, fg, m):
    return (bg * (1 - m) + fg * m).astype(np.uint8)


def gray(im, alpha, beta=0):
    return cv2.cvtColor(cv2.convertScaleAbs(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), alpha=alpha, beta=beta), cv2.COLOR_GRAY2BGR)


_people = {}


def person(im, before=None):
    """(mask to draw with, mask to pass on): the biggest person, soft edged, steady from frame to frame."""
    if "model" not in _people:
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "worker", "models", "selfie_segmenter.tflite")
        _people["model"] = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=path), output_confidence_masks=True))
        _people["image"] = lambda f: mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(f[:, :, ::-1]))
    h, w = im.shape[:2]
    k = 576 / min(h, w)
    small = cv2.resize(im, (int(w * k), int(h * k)), interpolation=cv2.INTER_AREA)
    now = np.squeeze(_people["model"].segment(_people["image"](small)).confidence_masks[0].numpy_view()).astype(np.float32)
    now = now if before is None else 0.65 * now + 0.35 * before
    m = np.clip((cv2.GaussianBlur(now, (0, 0), 1.5) - 0.35) / 0.4, 0, 1)
    n, label, stats, _ = cv2.connectedComponentsWithStats((m > 0.4).astype(np.uint8))
    if n > 1:
        m = m * cv2.dilate((label == 1 + np.argmax(stats[1:, 4])).astype(np.uint8), np.ones((9, 9)))
    return cv2.resize(m, (w, h), interpolation=cv2.INTER_LINEAR)[..., None], now


def _mask(im, s, key):
    m, s.keep[key] = person(im, s.keep.get(key))
    return m


# ---- Clones: the artist two more times in the same shot, from other seconds of the same clip ----
SMALL = 270  # how high the pictures are that everything is measured on


def _parts(part):
    """(how likely each spot is a person, where the skin of a face is) in a small copy of a picture, that copy's size, and where arms and hands are."""
    k = min(1.0, 512 / max(part.shape[:2]))
    small = cv2.resize(part, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    parts = _people["close"].segment(_people["image"](small)).confidence_masks  # 0 is the room, 2 arms and hands, 3 the skin of the face
    m = 1 - np.squeeze(parts[0].numpy_view()).astype(np.float32)
    return np.clip((cv2.GaussianBlur(m, (0, 0), 1.0) - 0.35) / 0.4, 0, 1), np.squeeze(parts[3].numpy_view()) > 0.5, small.shape, np.squeeze(parts[2].numpy_view()) > 0.5


def _legs(im, out, box):
    """Pale trousers in front of a pale room get lost. A second, closer look from the waist down finds most of them."""
    h, w = im.shape[:2]
    side = int(min(h, w, max((h - box[1]) * 0.62, (box[2] - box[0]) * 1.1)))
    x = int(np.clip((box[0] + box[2]) / 2 - side / 2, 0, w - side))
    m = _parts(im[h - side:, x:x + side])[0]
    m = cv2.resize(m, (side, side), interpolation=cv2.INTER_LINEAR)
    wide = box[2] - box[0]
    a, b = int(max(0, box[0] - wide * 0.1 - x)), int(box[2] + wide * 0.1 - x)
    m[:, :a], m[:, max(0, b):] = 0, 0
    m[:max(0, int(min(box[3] - h * 0.12, (box[1] + h) / 2) - (h - side)))] = 0  # the arms and the head are found already
    out[h - side:, x:x + side] = np.maximum(out[h - side:, x:x + side], m)
    label = cv2.connectedComponents((out > 0.4).astype(np.uint8))[1]
    top = label[:max(1, int((box[1] + h) / 2))]
    kept = np.bincount(top[top > 0]).argmax() if (top > 0).any() else 0  # a loose scrap of the room isn't a leg
    out = out * cv2.dilate((label == kept).astype(np.uint8), np.ones((7, 7))) if kept else out
    low = np.flatnonzero((out[:, int(max(0, box[0])):int(box[2]) + 1] > 0.5).sum(1) > wide * 0.15)
    return out, (*box[:3], float(max(box[3], low[-1] + 1 if len(low) else 0)))


def cutout(im, box=None, sure=False):
    """(mask, where the person is, the middle of the face and how high it is) in the picture's own size. A stronger cut than `person`: arms, hands and legs hold in a wide shot. It looks
    closely at the part where the person was a moment ago, and `sure` looks at the legs once more."""
    if "close" not in _people:
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision
        path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "worker", "models", "selfie_multiclass.tflite")
        _people["close"] = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=path), output_confidence_masks=True))
        _people["image"] = lambda f: mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(f[:, :, ::-1]))
    h, w = im.shape[:2]
    for _ in range(1 if box else 2):  # the first time it looks at the whole picture, then closer
        x0, y0, x1, y1 = (0, 0, w, h) if box is None else around(box, w, h)
        part = im[y0:y1, x0:x1]
        m, skin, small, _ = _parts(part)
        n, label, stats, _ = cv2.connectedComponentsWithStats((m > 0.4).astype(np.uint8))
        if n < 2:
            return np.zeros((h, w), np.float32), None, None
        best = 1 + np.argmax(stats[1:, 4])
        a, c = stats[best, 0], stats[best, 0] + stats[best, 2]
        # Legs and hands a belt or a sleeve cut loose still belong to the same person.
        mine = [i for i in range(1, n) if i == best or stats[i, 4] > 0.03 * stats[best, 4] and a <= stats[i, 0] + stats[i, 2] / 2 <= c]
        m = m * cv2.dilate(np.isin(label, mine).astype(np.uint8), np.ones((7, 7)))
        fx, fy = part.shape[1] / small[1], part.shape[0] / small[0]
        box = (x0 + min(stats[i, 0] for i in mine) * fx, y0 + min(stats[i, 1] for i in mine) * fy,
               x0 + max(stats[i, 0] + stats[i, 2] for i in mine) * fx, y0 + max(stats[i, 1] + stats[i, 3] for i in mine) * fy)
    face = np.argwhere(skin & (m > 0.5))
    spot = (x0 + face[:, 1].mean() * fx, y0 + face[:, 0].mean() * fy, float(np.ptp(np.percentile(face[:, 0], (5, 95)))) * fy + 1) if len(face) > 12 else (None, None, None)
    out = np.zeros((h, w), np.float32)
    out[y0:y1, x0:x1] = cv2.resize(m, (x1 - x0, y1 - y0), interpolation=cv2.INTER_LINEAR)
    if sure or box[3] < h * 0.95:
        out, box = _legs(im, out, box)
    return out, box, spot


def can_cut():
    home = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "worker", "models")
    return all(os.path.exists(os.path.join(home, f)) for f in ("selfie_multiclass.tflite", "isnet.onnx"))


def fine(im, rough, box):
    """The clean edge: every lock of hair, finger and sleeve, from a stronger model that looks closely at the person. That one also likes furniture, so `rough` says
    who is meant: thin things that stick out of the person without being part of them go, and holes inside the person close."""
    if "fine" not in _people:
        import onnxruntime as ort
        o = ort.SessionOptions()
        o.enable_cpu_mem_arena, o.intra_op_num_threads = False, max(1, min(4, os.cpu_count() or 1))
        _people["fine"] = ort.InferenceSession(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "worker", "models", "isnet.onnx"), o, providers=["CPUExecutionProvider"])
    h, w = im.shape[:2]
    x0 = int(np.clip((box[0] + box[2]) / 2 - h / 2, 0, max(0, w - h)))  # as wide as it is high, so nothing of a stretched arm is missing
    x1, y0, y1 = min(w, x0 + h), 0, h
    part = cv2.resize(im[:, x0:x1], (1024, 1024), interpolation=cv2.INTER_AREA)
    net = _people["fine"]
    a = net.run(None, {net.get_inputs()[0].name: (part[:, :, ::-1].astype(np.float32) / 255 - 0.5).transpose(2, 0, 1)[None]})[0][0, 0]
    a = np.clip((a - a.min()) / max(1e-6, a.max() - a.min()) * 1.04 - 0.02, 0, 1)
    who = (cv2.resize(rough[y0:y1, x0:x1], (1024, 1024)) > 0.5).astype(np.uint8)
    disc = lambda d: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (d, d))
    sure = cv2.morphologyEx((a > 0.5).astype(np.uint8), cv2.MORPH_OPEN, disc(75))  # as thick as a leg
    keep, hip = cv2.dilate(who, disc(31)), int((box[1] + (h - box[1]) * 0.62 - y0) / (y1 - y0) * 1024)
    keep[:hip] |= cv2.dilate(sure, disc(25))[:hip]
    hands = cv2.dilate(cv2.resize(_parts(part)[3].astype(np.uint8), (1024, 1024), interpolation=cv2.INTER_NEAREST), disc(41))
    if sure[hip:].any():  # furniture hides between legs, and there `rough` can't tell: legs are thick, and arms and hands are skin
        keep[hip:] = (cv2.dilate(sure, disc(21)) | hands)[hip:]
    label = cv2.connectedComponents(((a > 0.3) & (keep > 0)).astype(np.uint8))[1]
    most = np.bincount(label[(who > 0) & (label > 0)], minlength=2)
    keep = cv2.dilate((label == most.argmax()).astype(np.uint8), disc(7)) if most.any() else keep
    a = a * cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 1.5)
    n, hole, stats, _ = cv2.connectedComponentsWithStats((a < 0.5).astype(np.uint8))  # a cap's badge or a print, never the gap under an arm
    inside = cv2.erode(who, disc(21))
    for i in range(1, n):
        x, y, bw, bh, size = stats[i]
        if size < 6000 and x > 0 and y > 0 and x + bw < 1024 and y + bh < hip and inside[hole == i].mean() > 0.6:
            a = np.maximum(a, cv2.GaussianBlur(cv2.dilate((hole == i).astype(np.uint8), disc(9)).astype(np.float32), (0, 0), 1.5))
    lost = cv2.morphologyEx(((who > 0) & (a < 0.85)).astype(np.uint8), cv2.MORPH_OPEN, disc(33))  # a whole piece gone, like a fast arm or half a shirt
    lost[hip:] &= (hands | (a > 0.12))[hip:]  # between legs `rough` alone isn't enough
    if lost.any():
        a = np.maximum(a, cv2.GaussianBlur((cv2.dilate(lost, disc(21)) & cv2.erode(who, disc(5))).astype(np.float32), (0, 0), 3))
    if (a[-40:] > 0.5).sum(1).mean() < 0.6 * (who[-40:] > 0).sum(1).mean():  # trousers as pale as the room, lost: what `rough` saw of them is better than none
        low = cv2.GaussianBlur(cv2.morphologyEx(who, cv2.MORPH_OPEN, disc(41)).astype(np.float32), (0, 0), 4)
        low[:hip] = cv2.GaussianBlur(cv2.erode(who, disc(25)).astype(np.float32), (0, 0), 4)[:hip]
        a = np.maximum(a, np.clip((low - 0.3) / 0.5, 0, 1))
    wide = (a > 0.5).sum(1)
    full = np.flatnonzero(wide > 0.45 * np.percentile(wide[hip - 200:hip + 1] if hip > 200 else wide, 50))
    if len(full) and 850 < full[-1] < 1020:  # the shirt ends just above the lower edge and both models missed the belt: the person goes on straight down
        last = max(0, full[-1] - 12)
        on = np.flatnonzero(a[last] > 0.5)
        x, far = (on[0] + on[-1]) // 2, int((on[-1] - on[0]) * 0.44)
        down = np.zeros_like(a)
        down[last:, max(0, x - far):x + far] = 1
        a = np.maximum(a, cv2.GaussianBlur(down, (0, 0), 2, borderType=cv2.BORDER_REPLICATE))
    out = np.zeros((h, w), np.float32)
    out[y0:y1, x0:x1] = cv2.resize(a, (x1 - x0, y1 - y0), interpolation=cv2.INTER_LINEAR)
    return out


def own(im, m):
    """The person's own color in the half-clear edge, without the wall they were filmed against."""
    x, y, w, h = cv2.boundingRect((m > 0.005).astype(np.uint8))
    whole, im, m, size = im.astype(np.float32), im[y:y + h, x:x + w], m[y:y + h, x:x + w], max(5, im.shape[0] // 60) | 1
    if not w:
        return whole
    f, a = im.astype(np.float32), m[..., None]
    fore = cv2.blur(f * a, (size, size)) / (cv2.blur(m, (size, size))[..., None] + 1e-4)
    back = cv2.blur(f * (1 - a), (size, size)) / (cv2.blur(1 - m, (size, size))[..., None] + 1e-4)
    edge = np.clip(fore + a * (f - a * fore - (1 - a) * back), 0, 255)
    whole[y:y + h, x:x + w] = np.where((a > 0.01) & (a < 0.98), edge, f)
    return whole


def around(box, w, h):
    """A square with room for arms around where somebody is, inside the picture where it can be. It always reaches the lower edge: that's where legs get lost."""
    box = (box[0], box[1], box[2], h)
    side = max((box[2] - box[0]) * 1.4, (box[3] - box[1]) * 1.25)
    spot = lambda a, b, far: (int(max(0, min((a + b) / 2 - side / 2, far - side))), int(min(far, max((a + b) / 2 + side / 2, side))))
    (x0, x1), (y0, y1) = spot(box[0], box[2], w), spot(box[1], box[3], h)
    return x0, y0, x1, y1


def watch(frames, every):
    """A shot seen small, every few pictures: (left, top, right, bottom of the person, how much of a side of the picture cuts them off, the face's x, y and height), or None where nobody is."""
    seen, box = [], None
    for k, im in enumerate(frames):
        if k % every == 0:
            m, box, spot = cutout(im, box)
            seen.append(box and (*box, max((m[:, :2] > 0.5).any(1).mean(), (m[:, -2:] > 0.5).any(1).mean()), *spot))
    return seen


def whole(seen, w, h):
    """Can the person be copied from this shot? Not when they are gone, turned away, cut off at a side, without legs, or filling the picture."""
    if not seen or any(s is None for s in seen):
        return False
    face = [s[5] is not None for s in seen]
    return max(s[4] for s in seen) <= 0.04 and sum(s[3] < h * 0.95 for s in seen) <= 1 and min(s[1] for s in seen) >= 1 \
        and np.median([s[2] - s[0] for s in seen]) <= 0.5 * w and np.mean(face) >= 0.7


def follow(seen, step, count, fps, big):
    """How high and how far across the face is in each of `count` pictures, and how big, in full size and calm: a copy goes along with the shot, not with
    every step. `seen` has a look every `step` seconds."""
    t, n = np.arange(len(seen)) * step * fps, int(fps * 0.5) | 1

    def line(of, slow=1):
        known, wide = [(a, s[of]) for a, s in zip(t, seen) if s and s[of] is not None], n * slow
        full = np.interp(np.arange(-wide, count + wide), [a for a, _ in known], [v for _, v in known]) * big
        kernel = np.hanning(wide + 2)[1:-1]
        return np.convolve(full, kernel / kernel.sum(), "same")[wide:-wide]
    return line(6), line(5), line(7, 2)


def grown(mine, theirs, high):
    """How much bigger a copy is drawn in each picture, so that its head is level with the artist's and the picture's lower edge cuts both."""
    return np.maximum(0.2, (high - mine[0]) / np.maximum(1, high - theirs[0]))


def places(me, wide, W):
    """How far beside the artist the copies stand: one at each side, or both where there is room, or just one. Everybody gets their own space; nobody hides anybody."""
    need, left, right = max(0.2 * W, 0.8 * wide), me - 0.14 * W, 0.86 * W - me
    if min(left, right) >= need:
        return [-min(left, 0.34 * W), min(right, 0.34 * W)]
    far, side = (right, 1) if right > left else (left, -1)
    return [side * far / 2, side * far] if far / 2 >= need else [side * min(far, 0.34 * W)] if far >= need * 0.9 else []


def stand(mine, theirs, size, off):
    """Where a copy's pictures go in the shot, one (size, x, y) a picture: `off` beside the artist but always in the picture, heads level, both cut by the picture's lower edge.
    `mine` and `theirs` come from `follow`."""
    W, H = size
    k, to = grown(mine, theirs, H), np.clip(mine[1] + off, 0.1 * W, 0.9 * W)
    return [(float(a), float(x - a * u), float(H - a * H)) for a, x, u in zip(k, to, theirs[1])]


def clean(m):
    """How unsure a cut is: soft edges against the whole person. Under 0.1 is clean; a blurred or half-lost person is far above."""
    return float(((m > 0.08) & (m < 0.92)).sum() / max(1, (m > 0.5).sum())) if (m > 0.5).any() else 9.0


def pose(m, spot, size):
    """What somebody is doing, as a small picture of their outline around the head, to tell two moments apart."""
    x, y, face = spot
    k = 48 / size
    return cv2.warpAffine(m, np.float32([[k, 0, 32 - k * x], [0, k, 12 - k * y]]), (64, 48), flags=cv2.INTER_AREA)


def unlike(a, b):
    return float(np.abs(a - b).sum() / max(1, np.maximum(a, b).sum()))


def _light(im, m):
    """The mean color of the person, in Lab."""
    k = 270 / im.shape[0]
    a, b = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.resize(m, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    return np.average(cv2.cvtColor(np.clip(a, 0, 255).astype(np.float32) / 255, cv2.COLOR_BGR2Lab).reshape(-1, 3), axis=0, weights=b.reshape(-1) + 1e-6)


def _copy(pic, state, key):
    """A copy's (picture, mask) for one moment. Legs the cut loses for a moment are kept from the picture before, for a third of a second at most."""
    was, box, kept = state.get(key) or (None, None, 0)
    rough, now, _ = cutout(pic, box, True)
    m = fine(pic, rough, now or box) if now or box else rough
    hip = len(m) * 3 // 5
    if was is not None and kept < 10 and (m[hip:] > 0.5).sum() < 0.7 * (was[hip:] > 0.5).sum():
        m, kept = np.concatenate([m[:hip], np.maximum(m[hip:], was[hip:])]), kept + 1
    else:
        kept = 0
    state[key] = (m, now or box, kept)
    return own(pic, m), m


def clones(im, copies, t, state):
    """The shot with its copies. Each `copies` entry: (picture, its (size, x, y), the second it lands, how far it is from the artist). They step out from behind the
    artist. Colored lamps change through a take, so each copy gets the light the artist stands in now."""
    h, w = im.shape[:2]
    out, mine, all_of = im, None, np.zeros((h, w), np.float32)
    for j, (pic, (k, x, y), lands, far) in enumerate(copies):
        d = t - lands
        if d < -1e-4:
            continue
        fg, m = _copy(pic, state, j)
        if mine is None:
            small = cv2.resize(im, (w * SMALL // h, SMALL), interpolation=cv2.INTER_AREA)
            rough, state["box"], _ = cutout(small, state.get("box"))
            mine, lit = cv2.resize(rough, (w, h)), _light(small, rough) if state["box"] else None
        if lit is not None:
            shift = np.clip((lit - _light(fg, m)) * (0, 0.8, 0.8), -14, 14).astype(np.float32)  # its color, never how bright: that turns black gray
            shift = state[f"light{j}"] = shift * 0.3 + state.get(f"light{j}", shift) * 0.7
            x0, y0, bw, bh = cv2.boundingRect((m > 0.01).astype(np.uint8))
            part = cv2.cvtColor(fg[y0:y0 + bh, x0:x0 + bw].astype(np.float32) / 255, cv2.COLOR_BGR2Lab) + shift
            fg[y0:y0 + bh, x0:x0 + bw] = np.clip(cv2.cvtColor(part, cv2.COLOR_Lab2BGR), 0, 1) * 255
        gone = (1 - min(1, (d + 0.03) / 0.24)) ** 3
        move = np.float32([[k, 0, x - far * gone], [0, k, y]])
        fg, m = cv2.warpAffine(fg, move, (w, h), borderMode=cv2.BORDER_REPLICATE), cv2.warpAffine(m, move, (w, h))
        if gone * abs(far) > 20:
            fg, m = hblur(np.clip(fg, 0, 255).astype(np.uint8), abs(far) * gone * 0.35), hblur(m, abs(far) * gone * 0.35)
        small = cv2.GaussianBlur(cv2.resize(m, (w // 8, h // 8), interpolation=cv2.INTER_AREA), (0, 0), h * 0.03 / 8)
        out = over(out * (1 - cv2.resize(small, (w, h))[..., None] * 0.16), fg, m[..., None])
        all_of = np.maximum(all_of, m)
    if mine is None:
        return im
    if ((cv2.dilate(mine, np.ones((15, 15))) > 0.3) & (all_of > 0.05)).any() and state["box"]:  # only where they meet does the artist need a cut too
        out = over(out, im, fine(im, mine, [v * h / SMALL for v in state["box"]])[..., None])
    return out


def opened(im, t, at, size):
    """A tall video has no room for three people. The moment the first copy lands the picture opens up, between black bars."""
    (W, H), (h, w) = size, im.shape[:2]
    p = ease(min(1, max(0, (t - at + 0.1) / 0.22)))
    k = 1 + (W / w - 1) * p
    return cv2.warpAffine(im, np.float32([[k, 0, W / 2 - k * w / 2], [0, k, H / 2 - k * h / 2 - p * H * 0.03]]), (W, H), flags=cv2.INTER_AREA if k >= 1 else cv2.INTER_LINEAR)


# ---- Over a cut ----
def flash(im, t, e, s):
    return white(im, 0.85 * max(0, 1 - (t - e["at"]) / 0.2) ** 1.5) if t >= e["at"] else im


def buildflash(im, t, e, s):
    d = t - e["at"]
    a = max(0, 1 + d / 0.42) ** 2.2 if d < 0 else max(0, 1 - d / 0.2) ** 1.6
    if a <= 0:
        return im
    lit = im.astype(np.float32) * (1 + 3.2 * a)
    small = cv2.resize(np.clip(lit - 150, 0, 400), (s.W // 8, s.H // 8), interpolation=cv2.INTER_AREA)
    glow = cv2.resize(cv2.GaussianBlur(small, (0, 0), s.S * 0.02 / 8), (s.W, s.H))
    return np.clip(lit + glow * a * 0.9, 0, 255).astype(np.uint8)


def flicker(im, t, e, s):  # two lifts with a dip between, a fifth of a second
    k = int((t - e["at"]) * 30 + 0.01)
    return np.clip(im.astype(np.float32) * 2.0 ** (1.1, 1.1, -1.2, -1.2, 0.9, 0.4)[k], 0, 255).astype(np.uint8) if 0 <= k < 6 else im


def blink(im, t, e, s):
    return np.zeros_like(im) if t < e["at"] else im


def slam(im, t, e, s):  # the camera throws itself around, then settles
    d = t - e["at"]
    if not 0 <= d < 0.4:
        return im
    ks = [0, 0.12, 0.28, 0.5, 0.72, 1]
    at = lambda x: (np.interp(x, ks, [1.5, 1.8, 1.3, 1.5, 1.1, 1]), np.interp(x, ks, [0.18, -0.2, 0.15, -0.07, 0.03, 0]) * s.W, np.interp(x, ks, [0, 0.09, -0.08, 0.05, 0, 0]) * s.H)
    return _mean(zoom(im, *at(min(1, max(0, d / 0.4 + (j - 5) * 0.01)))) for j in range(11))


def whip(im, t, e, s):
    w, d = 0.17, t - e["at"]
    a, z = (im, s.ahead()) if d < 0 else (s.behind, im)
    if a is None or z is None or abs(d) >= w:
        return im
    p = ease((d + w) / (2 * w))
    off = int(p * s.W)
    return hblur(np.concatenate([a[:, off:], z[:, :off]], 1), np.sin(np.pi * p) * s.W * 0.30)


def zoomthru(im, t, e, s):
    d = t - e["at"]
    p = ease(1 + d / 0.16) if d < 0 else 1 - ease(d / 0.16)
    if p <= 0.01:
        return im
    return radial(zoom(im, 1 + 0.9 * p), 0.45 * p) if d < 0 else radial(zoom(im, 1 + 0.35 * p), 0.35 * p)


def leak(im, t, e, s):
    p = (t - e["at"] + 0.38) / 0.76
    if not 0 < p < 1:
        return im
    h, w = s.H // 8, s.W // 8
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    middle, strong = w * (-0.2 + 1.4 * p), np.sin(np.pi * p) ** 1.3
    wide, core = np.exp(-((x - middle - (y - h / 2) * 0.25) / (w * 0.42)) ** 2), np.exp(-((x - middle) / (w * 0.16)) ** 2)
    light = np.clip(strong * (wide[..., None] * np.float32([0.18, 0.50, 1.0]) + core[..., None] * np.float32([0.45, 0.6, 0.5])), 0, 1)
    return (255 - (255 - im.astype(np.float32)) * (1 - cv2.resize(light, (s.W, s.H)))).astype(np.uint8)


def cutin(im, t, e, s):  # the next shot's artist jumps in before their shot does
    left = e["at"] - t
    if left <= 0:
        return white(im, 0.55 * max(0, 1 + left / 0.13) ** 1.5)
    fg = s.ahead()
    if fg is None:
        return im
    if "cut" not in s.keep:
        s.keep["cut"] = person(fg)[0][..., 0]
    p = 1 - (1 - min(1, (0.42 - left) / 0.2)) ** 3
    move, k = np.float32([[1, 0, 0], [0, 1, (1 - p) * s.H]]), int((1 - p) * s.H * 0.12)
    fg, m = cv2.warpAffine(fg, move, (s.W, s.H)), cv2.warpAffine(s.keep["cut"], move, (s.W, s.H))
    if k > 2:
        fg, m = cv2.blur(fg, (1, k)), cv2.blur(m, (1, k))
    small = cv2.GaussianBlur(cv2.resize(m, (s.W // 8, s.H // 8), interpolation=cv2.INTER_AREA), (0, 0), s.S * 0.02 / 8)
    shade = cv2.resize(small, (s.W, s.H))[..., None] * 0.55
    return over(im * (1 - shade), fg, m[..., None])


def glitch(im, t, e, s):
    d = t - e["at"]
    if not 0 <= d < 0.3:
        return im
    r, k, W, H = np.random.default_rng(int(d * 15) + 7), 1 - d / 0.3, s.W, s.H
    im = apart(im, int(W * 0.03 * k))
    for _ in range(9):
        y, h = int(r.integers(0, H - 20)), int(r.integers(H // 60, H // 11))
        im[y:y + h] = np.roll(im[y:y + h], int(r.normal(0, W * 0.13 * k)), 1)
    for _ in range(3):
        y, x, h, w = int(r.integers(0, H - H // 12)), int(r.integers(0, W - W // 4)), int(r.integers(6, H // 16)), W // 4
        im[y:y + h, x:x + w] = im[y:y + h, x:x + w][..., ::-1]
    return im


# ---- Inside a bar ----
def punch(im, t, e, s):
    return zoom(im, 1 + 0.22 * ease((t - e["start"] + 0.5 / s.fps) / 0.09), middle=FACE)


def bwhit(im, t, e, s):
    return gray(im, 1.35, -22)


def _since(t, hits):
    past = [t - h for h in hits or [] if h <= t + 1e-6]
    return (past[-1], len(past)) if past else (9.0, 0)


def shake(im, t, e, s):
    d, i = _since(t, e.get("hits"))
    a = max(0, 1 - d / 0.26) ** 2
    if a <= 0:
        return zoom(im, 1.07)
    far = 0.028 * s.S * a
    return zoom(im, 1.07, far * np.sin(t * 95 + i), far * np.cos(t * 81 + 2 * i), 1.1 * a * np.sin(t * 70))


def apart(im, by):
    if by < 1:
        return im
    b, g, r = cv2.split(im)
    return cv2.merge([np.roll(b, -by, 1), g, np.roll(r, by, 1)])


def split(im, t, e, s):
    return apart(im, int(s.S * 0.035 * max(0, 1 - _since(t, e.get("hits"))[0] / 0.32) ** 1.4))


def freeze(im, t, e, s):
    if "freeze" not in s.keep:
        s.keep["freeze"] = gray(im, 1.12)
    d = t - e["start"]
    return white(zoom(s.keep["freeze"], 1.06 + 0.05 * d / max(0.1, e["end"] - e["start"]), middle=FACE), 0.7 * max(0, 1 - d / 0.12))


def bgspin(im, t, e, s):
    d, i = _since(t, e.get("hits"))
    if d >= 0.6:
        s.keep.pop("spin", None)
        return im
    v = (1 - d / 0.6) ** 3
    turn = 360 * (1 - v) * (1 if i % 2 else -1)
    return over(_mean(zoom(im, 1 + 0.45 * v, rot=turn - j * v * 7) for j in range(5)), im, _mask(im, s, "spin"))


def _word(text, s):
    """The word as big as it goes, stretched no more than looks meant."""
    from PIL import Image, ImageDraw, ImageFont
    font = ImageFont.truetype(FONT, 400)
    x0, y0, x1, y1 = font.getbbox(text)
    a = Image.new("L", (x1 - x0 + 4, y1 - y0 + 4), 0)
    ImageDraw.Draw(a).text((2 - x0, 2 - y0), text, 255, font=font)
    shape, h = a.width / a.height, int(s.H * 0.42)
    w = int(min(s.W * 0.94, h * shape * 1.5))
    return np.array(a.resize((w, int(min(h, w / shape * 1.6))), Image.LANCZOS))


def wordbehind(im, t, e, s):
    if "word" not in s.keep:
        s.keep["word"] = _word(e["word"], s)
    if s.keep["word"] is None:
        return im
    word, m = s.keep["word"], np.zeros((s.H, s.W), np.uint8)
    p = 1 - (1 - min(1, (t - e["start"]) / 0.22)) ** 3
    h, w = word.shape
    x, top = (s.W - w) // 2, int(s.H * (0.10 if s.H > s.W else 0.06))
    y, front = top + int((1 - p) * s.H * 0.25), _mask(im, s, "person")
    if "seen" not in s.keep:  # in a close shot nobody could read it
        s.keep["seen"] = 1 - float((front[top:top + h, x:x + w, 0] * (word > 128)).sum()) / max(1, int((word > 128).sum()))
        if s.keep["seen"] < 0.5:
            s.keep["word"] = None
            return im
    m[y:y + h, x:x + w] = word
    return over(over(im, np.float32([218, 236, 244]), (m.astype(np.float32) * (p / 255))[..., None]), im, front)


# ---- A whole shot ----
def push(im, t, e, s):
    return zoom(im, 1 + 0.17 * min(1.0, (t - e["start"]) / max(0.1, e["end"] - e["start"])), middle=FACE)


def shutter(im, t, e, s):  # seven pictures a second, each with the ones before it trailing
    d, q = t - e["start"], 1 / 7
    if "shutter" not in s.keep or int(d / q + 1e-6) != s.keep["shutter"][0]:
        total = im.astype(np.float32)
        for j, strong in enumerate((0.72, 0.5, 0.34), start=1):
            old = min(s.past, key=lambda p: abs(p[0] - (t - j * q * 0.55)), default=None)
            if old is not None and old[0] <= t - j * q * 0.3:
                total = np.maximum(total, old[1].astype(np.float32) * strong)
        s.keep["shutter"] = (int(d / q + 1e-6), cv2.blur(np.clip(total * 1.08, 0, 255).astype(np.uint8), (int(s.S / 115) | 1, 1)))
    s.past.append((t, im))
    return s.keep["shutter"][1]


def tape(im, t, e, s):
    W, H, f, n = s.W, s.H, s.S / 540, int(round((t - e["start"]) * s.fps))
    small = cv2.resize(im, (int(W / f / 2.8), int(H / f / 2.8)), interpolation=cv2.INTER_AREA)
    y = cv2.cvtColor(cv2.resize(small, (W, H)), cv2.COLOR_BGR2YCrCb)
    for c in (1, 2):
        y[..., c] = np.roll(cv2.blur(y[..., c], (int(25 * f) | 1, int(3 * f) | 1)), int(6 * f), 1)
    out = cv2.convertScaleAbs(cv2.cvtColor(y, cv2.COLOR_YCrCb2BGR), alpha=0.86, beta=22)
    if "tape" not in s.keep:
        r, thick = np.random.default_rng(5), max(1, round(f))
        noise = lambda: cv2.resize(cv2.GaussianBlur(r.normal(0, 1, (int(H / f), int(W / f))).astype(np.float32), (0, 0), 0.8), (W, H)) * 21
        s.keep["tape"] = (np.where((np.arange(H) // thick) % 3 == 0, 0.86, 1.0).astype(np.float32)[:, None, None], [noise()[..., None] for _ in range(4)])
    lines, noises = s.keep["tape"]
    band = int((t * 0.35 % 1) * H)
    out[band:band + H // 26] = cv2.add(np.roll(out[band:band + H // 26], int(14 * f), 1), (18, 18, 18, 0))
    foot = H - H // 40
    out[foot:] = np.roll(out[foot:], int((20 + 8 * np.sin(n)) * f), 1)
    out = np.clip(out * lines + noises[n % 4], 0, 255).astype(np.uint8)
    # Clear of a phone's own bar at the top of a Reel.
    top = 0.09 * H if H > W else 0
    cv2.putText(out, "REC", (int(48 * f), int(top + 52 * f)), cv2.FONT_HERSHEY_SIMPLEX, 0.8 * f, (235, 235, 235), max(2, round(2 * f)), cv2.LINE_AA)
    if int(t * 2) % 2 == 0:
        cv2.circle(out, (int(32 * f), int(top + 43 * f)), int(7 * f), (40, 40, 230), -1, cv2.LINE_AA)
    return out


# ---- With their own shots ----
def hold(im, t, e, s):  # a calm shot creeps in, then a new one on every beat
    if t < e["at"]:
        return zoom(im, 1 + 0.10 * (t - e["start"]) / max(0.1, e["at"] - e["start"]), middle=FACE)
    return zoom(im, 1 + 0.08 * (s.n % 2) + 0.10 * max(0, 1 - (t - s.start) / 0.12), middle=FACE)


def zoomchain(im, t, e, s):
    a = min(1.0, (t - s.start) / max(0.05, s.end - s.start)) ** 2.4
    im = zoom(im, 1 + 1.4 * a)
    return radial(im, 0.22 * a, 7) if a > 0.05 else im


FX = {"flash": flash, "buildflash": buildflash, "flicker": flicker, "blink": blink, "slam": slam, "whip": whip, "zoomthru": zoomthru, "leak": leak, "cutin": cutin, "glitch": glitch,
      "punch": punch, "bwhit": bwhit, "shake": shake, "split": split, "freeze": freeze, "bgspin": bgspin, "wordbehind": wordbehind, "push": push, "shutter": shutter, "tape": tape, "hold": hold, "zoomchain": zoomchain}


def panels(three, t, start, beat, size):
    """Three angles, each landing half a beat after the last. `three`: a frame of each, already cut to its own panel."""
    (W, H), g = size, max(3, min(size) // 130)
    out = np.zeros((H, W, 3), np.uint8)
    for j, im in enumerate(three):
        d = t - start - j * beat / 2
        if d < 0:
            continue
        h, w = im.shape[:2]
        gone = (1 - min(1, d / 0.16)) ** 3 * (1 if j % 2 else -1)  # slides in from alternate sides
        im = cv2.warpAffine(im, np.float32([[1, 0, 0 if W > H else gone * w], [0, 1, gone * h if W > H else 0]]), (w, h)) if gone else im
        if W > H:
            out[:, j * (w + g):j * (w + g) + w] = im
        else:
            out[j * (h + g):j * (h + g) + h] = im
    return out


def panel_size(size):
    (W, H), g = size, max(3, min(size) // 130)
    return ((W - 2 * g) // 3 // 2 * 2, H) if W > H else (W, (H - 2 * g) // 3 // 2 * 2)


def ramped(frames, rate, length, count, fps):
    """`count` frames of a shot `length` seconds long that plays fast, slow, then fast. `frames` come at `rate` a second, once."""
    where = lambda x: length * float(np.interp(x, [0, 0.28, 0.36, 0.72, 0.80, 1], [0, 0.42, 0.47, 0.55, 0.60, 1])) * rate
    n, last, new = -1, None, None
    for k in range(count):
        want, passed = where(k / count), []
        while n < want + 1e-6:
            frame = next(frames, None)
            if frame is None:
                break
            last, new, n = new, frame, n + 1
            passed.append(frame)
        if new is None:
            return
        if len(passed) > 2:  # fast: what went by melts together, as a camera would see it
            yield _mean(passed)
        elif last is None or n <= want:
            yield new.copy()
        else:
            a = float(n - want)
            yield cv2.addWeighted(last, min(1, a), new, 1 - min(1, a), 0)


def draw(im, t, events, shot):
    """Every effect on this frame, in the plan's order."""
    for e in events:
        if e["id"] in FX and e["start"] - 1e-4 <= t < e["end"] - 1e-4:
            im = FX[e["id"]](im, t, e, shot)
    return im
