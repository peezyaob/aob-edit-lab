"""Music videos: the grade and the edit (owner, 2026-12-24: "my edit lab still doesn't color grade or
edit music videos correctly").

Follows the owner's two playbooks (Lab documents profile/colorgrade and profile/musicvideo):
  Grade: exposure, white balance on skin, then match every clip to the same target (`balance`, one LUT per
  clip, baked into the joined cut). The look comes last, once per version (`look_filters`).
  Edit: cut on the beat at 1 to 1.6 seconds on average, short bursts into a new part of the song, longer
  holds on calm parts (`plan_shots`). The crop belongs to each shot, so a cut never drags the framing along.

The shot list travels inside the joined MP4 as its comment tag, so every version reads the same one.
Nothing here is used for talking videos.
"""
from __future__ import annotations

import colorsys
import json
import os
import subprocess

import numpy as np

TAG = "aob-mv1:"
W, H = 1080, 1920
SKIN_RG, SKIN_BG = 1.36, 0.76   # red/green and blue/green of well-lit skin on the skin-tone line
FACE_LUMA = 0.47                # how bright a face is after the balance (0 to 1)
LUMA = np.array([0.2126, 0.7152, 0.0722])


# ---- What each clip looks like ----
LOOKS_PER_SECOND = 3


def _finders():
    """(face finder, body finder) on a BGR frame, as 0-1 values: every (score, face), and one body. The worker's own MediaPipe
    models when they are there; otherwise OpenCV's face finder alone."""
    import cv2
    models = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "worker", "models")
    try:
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision
        faces = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(
            base_options=BaseOptions(model_asset_path=os.path.join(models, "face_detector.tflite")), min_detection_confidence=0.55))
        people = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
            base_options=BaseOptions(model_asset_path=os.path.join(models, "selfie_segmenter.tflite")), output_confidence_masks=True))
        image = lambda f: mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(f[:, :, ::-1]))

        def face(frame):
            # The model sees a small square, so a face in a wide shot is looked for in three overlapping squares too.
            h, w = frame.shape[:2]
            side, out = min(h, w), []
            for x0 in sorted({0, (w - side) // 2, w - side}):
                for y0 in sorted({0, (h - side) // 2, h - side}):
                    for d in faces.detect(image(frame[y0:y0 + side, x0:x0 + side])).detections:
                        box, score = d.bounding_box, d.categories[0].score
                        found = ((x0 + box.origin_x + box.width / 2) / w, (y0 + box.origin_y + box.height / 2) / h, box.height / h)
                        out.append((score, found))
            return out

        def body(frame):
            mask = np.squeeze(people.segment(image(frame)).confidence_masks[0].numpy_view()) > 0.6
            if mask.mean() < 0.02:
                return None
            rows = np.flatnonzero(mask.sum(axis=1) > 0.02 * mask.shape[1])
            top = rows[0]
            head = mask[top: top + max(2, (rows[-1] - top) // 3)]  # the head and shoulders, not the arms
            return float((head.sum(axis=0) * np.arange(mask.shape[1])).sum() / head.sum() / mask.shape[1]), top / mask.shape[0]
        return face, body, lambda: (faces.close(), people.close())
    except Exception as exc:
        print(f"MediaPipe unavailable for framing; using OpenCV: {str(exc)[:120]}")
    finder = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")

    def simple(frame):
        h, w = frame.shape[:2]
        found = finder.detectMultiScale(cv2.equalizeHist(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)), 1.1, 6, minSize=(max(22, h // 14),) * 2)
        if not len(found):
            return []
        x, y, fw, fh = max(found, key=lambda b: b[2] * b[3])
        return [(1.0, ((x + fw / 2) / w, (y + fh / 2) / h, fh / h))]
    return simple, lambda _frame: None, lambda: None


def _frames(path: str, every: int, width: int):
    """Small upright BGR frames, `every` a second, one at a time so a long clip never fills the memory."""
    from director_join import display_size, net
    w, h = display_size(path)
    k = min(1.0, width / max(w, h))
    w, h = int(w * k) // 2 * 2, int(h * k) // 2 * 2
    proc = subprocess.Popen(["ffmpeg", "-v", "error", "-nostdin", "-threads", "2", *net(path), "-i", path, "-an", "-sn", "-vf",
                             f"fps={every}:start_time=0,scale={w}:{h}:flags=area", "-pix_fmt", "bgr24", "-f", "rawvideo", "-"],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    try:
        while len(data := proc.stdout.read(w * h * 3)) == w * h * 3:
            yield np.frombuffer(data, np.uint8).reshape(h, w, 3)
    finally:
        proc.stdout.close()
        proc.kill()
        proc.wait()


def look_at(path: str, seconds: float, width: int = 640, frames=None, rate: int = LOOKS_PER_SECOND) -> dict:
    """The colours for the balance, and where the performer is for the crop, all through one clip.
    `frames`: upright BGR pictures already on their way, `rate` a second, so a clip isn't read twice."""
    colours, skin, faces = [], [], []
    try:
        import cv2
        face_in, body_in, close = _finders()
        size = 0.18
        for k, frame in enumerate(frames if frames is not None else _frames(path, rate, width)):
            h, w = frame.shape[:2]
            if k % rate == 0:
                small = cv2.resize(frame, (64, max(2, 64 * h // w)), interpolation=cv2.INTER_AREA)[:, :, ::-1]
                colours.append(small.reshape(-1, 3) / 255.0)
            # Shadows and rivets on a wall can pass for a face, so a face has to sit on the performer's body.
            seen, body = face_in(frame), body_in(frame)
            if body:
                seen = [f for f in seen if abs(f[1][0] - body[0]) < 0.07 + f[1][2] * 0.25]
            found = max(seen)[1] if seen else None
            if found:
                x, y, size = found
                faces.append((k / rate, *found))
                half_w, half_h = max(2, int(size * h * 0.22)), max(2, int(size * h * 0.25))
                cx, cy = int(x * w), int(y * h)
                patch = frame[max(0, cy - half_h): cy + half_h, max(0, cx - half_w): cx + half_w, ::-1].reshape(-1, 3) / 255.0
                if len(patch):
                    skin.append(np.median(patch, axis=0))
            elif body:  # turned away or in shadow: the body still says where to look
                faces.append((k / rate, body[0], min(1.0, body[1] + size * 0.6), size))
        close()
    except Exception as exc:  # no picture facts: the clip is used as it is, in a centred crop
        print(f"Clip look unavailable: {str(exc)[:200]}")
    return {"colours": np.concatenate(colours) if colours else np.zeros((0, 3)), "skin": np.array(skin) if skin else np.zeros((0, 3)),
            "faces": _steady(faces), "seconds": seconds}


def _steady(faces):
    """The middle of every five looks: one false face, or one missed one, never moves the frame."""
    if len(faces) < 3:
        return faces
    rows = np.array(faces)
    padded = np.pad(rows[:, 1:], ((2, 2), (0, 0)), mode="edge")
    middle = np.median(np.stack([padded[i: i + len(rows)] for i in range(5)]), axis=0)
    return [(float(t), *map(float, m)) for t, m in zip(rows[:, 0], middle)]


def face_at(look: dict, t: float, reach: float = 1.5):
    """(centre x, centre y, height) of the face at a second of the clip, or None when none was seen near it."""
    faces = look.get("faces") or []
    if not faces or min(abs(f[0] - t) for f in faces) > reach:
        return None
    times = [f[0] for f in faces]
    return tuple(float(np.interp(t, times, [f[k] for f in faces])) for k in (1, 2, 3))


# ---- Grade, step 1: every clip to the same target ----
def balance(look: dict) -> dict | None:
    """Exposure and white balance for one clip, in director_grade's format. Skin decides both, so clips shot
    under a street lamp and under a phone light end up matching. Small, capped moves: it can't break a picture."""
    colours, skin = look["colours"], look["skin"]
    if len(colours) < 500:
        return None
    if len(skin) >= 3:
        face = np.median(skin, axis=0)
        want = np.array([SKIN_RG / max(0.05, face[0] / max(face[1], 0.02)), 1.0, SKIN_BG / max(0.05, face[2] / max(face[1], 0.02))])
        gains = np.clip(want ** 0.62, 0.80, 1.45)
    else:
        face, mean = None, colours.mean(axis=0)
        gains = np.clip((mean.mean() / np.maximum(mean, 0.02)) ** 0.35, 0.85, 1.2)
    middle = face if face is not None else np.median(colours, axis=0)
    gains = gains * float(middle @ LUMA) / max(1e-3, float((middle * gains) @ LUMA))  # colour only, not brightness
    luma = np.clip(colours * gains, 0, 1) @ LUMA
    black = float(min(np.percentile(luma, 1), 0.07))
    white = float(np.clip(np.percentile(luma, 99.7), 0.72, 1.0))
    level = lambda v: float(np.clip((v - black) / (white - black), 0.02, 0.98))
    now, goal = (level(float((face * gains) @ LUMA)), FACE_LUMA) if face is not None else (level(float(np.median(luma))), 0.30)
    gamma = float(np.clip(np.log(goal) / np.log(now), 0.62, 1.50))
    grid = np.linspace(0, 1, 256)
    curve = np.clip((grid - black) / (white - black), 0, 1) ** gamma
    # Lifting a dark clip must not turn its night sky gray: the lift fades out in the deepest shadows.
    if gamma < 1:
        plain = np.clip((grid - black) / (white - black), 0, 1)
        hold = np.clip(plain / 0.22, 0, 1)
        curve = plain + (curve - plain) * hold * hold * (3 - 2 * hold)
    curve = np.maximum.accumulate(curve).round(5).tolist()
    return {"mix": np.r_[np.diag(gains), np.zeros((1, 3))].round(6).tolist(), "curves": [curve] * 3}


# ---- Grade, step 2: the look of a version ----
def _smooth(x, a, b):
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


# contrast, black (above 0 lifts, below 0 crushes), saturation, shadow tint, highlight tint, strength of the hue moves
LOOKS = {
    "natural": (0.16, 0.0, 1.03, (0, 0, 0), (0, 0, 0), 0.5),
    "punchy": (0.34, -0.008, 1.10, (-0.022, 0.006, 0.040), (0.024, 0.006, -0.024), 1.0),   # crushed street
    "film": (0.24, 0.045, 0.80, (-0.040, 0.014, 0.034), (0.030, 0.012, -0.034), 1.0),      # washed film
    "warm": (0.28, 0.0, 1.06, (0.006, 0.000, 0.004), (0.040, 0.012, -0.040), 1.0),         # golden
    "cool": (0.34, 0.012, 0.66, (-0.050, 0.004, 0.066), (-0.034, 0.002, 0.040), 1.0),      # cool, one colour pops
    "mono": (0.44, -0.010, 0.00, (0, 0, 0), (0, 0, 0), 0.0),                               # black and white street
}


def grade_colours(rgb: np.ndarray, name: str) -> np.ndarray:
    """One look on an (N, 3) array of 0-1 colours. Skin keeps its own hue and most of its saturation."""
    contrast, black, saturation, low, high, moves = LOOKS.get(name, LOOKS["natural"])
    hsv = np.array([colorsys.rgb_to_hsv(*c) for c in rgb])
    hue, sat = hsv[:, 0] * 360, hsv[:, 1]
    skin = np.exp(-((hue - 20) / 13) ** 2) * _smooth(sat, 0.08, 0.25) * (1 - _smooth(sat, 0.72, 0.92))
    # Yellow-green lamp light turns to amber; grass and other greens calm down.
    yellow = np.exp(-((hue - 54) / 13) ** 2) * _smooth(sat, 0.25, 0.55) * moves
    green = np.exp(-((hue - 105) / 38) ** 2) * _smooth(sat, 0.08, 0.25) * moves
    hsv[:, 0] = ((hue - 13 * yellow + 10 * green) % 360) / 360
    hsv[:, 1] = np.clip(sat * (1 - 0.14 * yellow - 0.45 * green), 0, 1)
    out = np.array([colorsys.hsv_to_rgb(*c) for c in hsv])
    luma = (out @ LUMA)[:, None]
    sat_now = saturation + (max(saturation, 0.94) - saturation) * skin[:, None] * (saturation > 0)
    if name == "cool":  # reds and burgundy stay rich while the rest cools down
        red = np.exp(-(np.minimum(hue, 360 - hue) / 14) ** 2) * _smooth(sat, 0.4, 0.7)
        sat_now = sat_now + 0.35 * red[:, None]
    sat_now = sat_now * (0.72 + 0.28 * _smooth(luma, 0.02, 0.20)) * (1 - 0.35 * _smooth(luma, 0.82, 1.0))
    out = luma + (out - luma) * sat_now
    # The S-curve turns at a third of the way up, so night footage keeps its dark clothes and background.
    curve = lambda v: v + contrast * np.where(v < 0.34, (v / 0.34) ** 1.6 * 0.34 - v, 0.9 * (_smooth(v, 0.0, 0.92) - v) + 0.07 * (1 - v)) \
        * np.where(v < 0.34, 1.0, _smooth(v, 0.34, 0.5))
    out = np.clip(curve(np.clip(out, 0, 1)), 0, 1)
    out = out * (1 - max(0, black)) + black if black > 0 else out + black * (1 - out)
    luma = np.clip(out @ LUMA, 0, 1)[:, None]
    keep = 1 - 0.55 * skin[:, None]
    out = out + np.array(low) * (1 - _smooth(luma, 0.05, 0.50)) * _smooth(luma, -0.04, 0.10) * keep \
        + np.array(high) * _smooth(luma, 0.40, 0.90) * keep
    return np.clip(out, 0, 1)


def look_filters(name: str, workdir: str) -> list[str]:
    """The version's look as FFmpeg filters: one LUT, then the vignette, grain or detail that belongs to it."""
    from director_grade import CUBE_SIZE, lut_filter
    path = os.path.join(workdir, f"look-{name}.cube")
    if not os.path.exists(path):
        grid = np.linspace(0, 1, CUBE_SIZE)
        b, g, r = np.meshgrid(grid, grid, grid, indexing="ij")
        lut = grade_colours(np.stack([r.ravel(), g.ravel(), b.ravel()], 1), name)
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(f'TITLE "AOB {name}"\nLUT_3D_SIZE {CUBE_SIZE}\n')
            handle.writelines(f"{v[0]:.6f} {v[1]:.6f} {v[2]:.6f}\n" for v in lut)
    extra = {"film": ["vignette=angle=PI/5.5", "noise=c0s=3:c0f=t"], "mono": ["vignette=angle=PI/5", "noise=c0s=4:c0f=t"],
             "punchy": ["vignette=angle=PI/6.5"], "cool": ["vignette=angle=PI/6.5"]}
    return [lut_filter(path).rstrip(","), *extra.get(name, [])]


# ---- Edit: the shot list ----
def song_map(song: np.ndarray, sr: int, hop: int, length: float) -> dict:
    """Beats, bars and how hard each bar hits: 0 calm, 1 normal, 2 the loud parts."""
    beats: list[float] = []
    try:
        import librosa
        _tempo, found = librosa.beat.beat_track(y=song, sr=sr, hop_length=hop, units="time")
        beats = [float(b) for b in np.atleast_1d(found) if 0 < b < length]
        env = librosa.onset.onset_strength(y=song, sr=sr, hop_length=hop)
    except Exception as exc:
        print(f"Beat tracking unavailable; using an even grid: {str(exc)[:120]}")
    if len(beats) < 8:
        beats, env = [float(t) for t in np.arange(0.5, length, 0.5)], None
    step = float(np.median(np.diff(beats)))
    while beats[0] - step > 0.05:  # the tracker starts late and stops early on a quiet intro or ending
        beats.insert(0, beats[0] - step)
    while beats[-1] + step < length - 0.05:
        beats.append(beats[-1] + step)
    phase = 0
    if env is not None:
        hit = lambda t: float(env[min(len(env) - 1, int(t * sr / hop))])
        phase = max(range(4), key=lambda p: sum(hit(b) for b in beats[p::4]))
    bars = beats[phase::4]
    level = []
    for a, b in zip(bars, [*bars[1:], length]):
        part = song[int(a * sr): max(int(a * sr) + 1, int(b * sr))]
        level.append(float(np.sqrt(np.mean(part ** 2))) if len(part) else 0.0)
    level = np.convolve(np.pad(level, 1, mode="edge"), [0.25, 0.5, 0.25], mode="valid") if len(level) else np.array([])
    top = float(np.percentile(level, 90)) if len(level) else 1.0
    energy = [0 if v < 0.55 * top else 2 if v > 0.88 * top else 1 for v in level]
    return {"beats": beats, "bars": bars, "energy": energy, "beat": step}


# How a bar is cut, in beats, over four bars. The eighth bar of a phrase is a burst into the next part.
CUTTING = {0: ([4], [4], [2, 2], [4]), 1: ([4], [2, 2], [2, 2], [2, 2]), 2: ([2, 2], [2, 2], [4], [1, 1, 2])}
BURST = [1, 1, 0.5, 0.5, 1]


def plan_shots(length: float, takes: list[dict], broll: list[dict], song: dict, looks: list[dict]) -> list[dict]:
    """The shot list. takes: {i, offset, dur, sharp}, shown at (song time - offset) so lips stay in sync.
    broll: {i, dur, sharp}, played on from where it stopped."""
    bars, beat = song["bars"], song["beat"]
    marks = [0.0]
    phrase = set()
    for k, bar in enumerate(bars):
        end = bars[k + 1] if k + 1 < len(bars) else bar + 4 * beat  # the song may stop inside its last bar
        burst = k % 8 == 7 and song["energy"][k] > 0
        if k % 8 == 0:
            phrase.add(round(bar, 3))
        t, span = bar, end - bar
        cut = BURST if burst else CUTTING[song["energy"][k]][k % 4]
        for n in cut:
            marks.append(t)
            t += span * n / 4
    marks = sorted(m for m in set(round(m, 3) for m in marks) if 0 <= m < length)
    edges = sorted({round(e, 3) for t in takes for e in (t["offset"], t["offset"] + t["dur"]) if 0 < e < length})
    spans, least = [], 0.45 * beat
    for a, b in zip(marks, [*marks[1:], length]):
        if spans and (b - a < least or (a == marks[1] and a < 2 * beat)):
            spans[-1][1] = b  # a sliver, or a pickup before the first bar, joins the shot before it
        else:
            spans.append([a, b])
    # Where every take has run out, or none has started, the picture changes there and not on the next beat.
    inside = lambda t, a, b: t["offset"] <= a + 1e-3 and t["offset"] + t["dur"] >= b - 1e-3
    for e in edges:
        for k, (a, b) in enumerate(spans):
            if a + 0.2 < e < b - 0.2 and not any(inside(t, a, b) for t in takes):
                spans[k: k + 1] = [[a, e], [e, b]]
                break

    rng = np.random.default_rng(7)  # the same song always gets the same edit
    uses = {c["i"]: 0.0 for c in takes + broll}
    spare = {c["i"]: 0.0 for c in takes + broll}
    sharpest = max([c["sharp"] for c in takes + broll] + [1e-6])
    home, last, before, shots = None, None, None, []
    for a, b in spans:
        ready = [t for t in takes if inside(t, a, b)]
        if round(a, 3) in phrase and ready:  # each part of the song leans on one place, and it isn't the last part's
            home = min(ready, key=lambda t: (t["i"] == home, uses[t["i"]]))["i"]
        if ready:
            def worth(t):
                face = face_at(looks[t["i"]], (a + b) / 2 - t["offset"], 2.5)
                close = min(1.0, face[2] / 0.22) if face else 0.0
                return (-9.0 * (t["i"] == last and len(ready) > 1) - 1.2 * (t["i"] == before and len(ready) > 2)
                        + 1.3 * (t["i"] == home) + (1.2 if b - a > 1.5 * beat else 0.4) * close
                        + 0.5 * t["sharp"] / sharpest - 0.22 * (uses[t["i"]] - min(uses[r["i"]] for r in ready)) + rng.uniform(0, 1.3))
            pick = max(ready, key=worth)
            start, synced = a - pick["offset"], True
        else:
            pool = [c for c in broll if c["i"] != last] or broll or [t for t in takes if t["i"] != last] or takes
            pick = min(pool, key=lambda c: (uses[c["i"]], -c["sharp"]))
            start, synced = spare[pick["i"]], False
            if start + (b - a) > pick["dur"]:
                start = 0.0
            spare[pick["i"]] = start + (b - a)
        uses[pick["i"]] += b - a
        shots.append({"start": a, "end": b, "clip": pick["i"], "from": start, "synced": synced,
                      "loop": not synced and b - a > pick["dur"]})
        before, last = last, pick["i"]
    return shots


def notes(shots: list[dict], song: dict, looks: list[dict]) -> str:
    """What a render needs to know about the cut: each shot's start, end and face, the hits and the new parts."""
    rows = []
    for s in shots:
        look, t, d = looks[s["clip"]], s["from"], s["end"] - s["start"]
        # The two ends are read a little inside the shot, where the performer spends the time.
        a, b = face_at(look, t + d * 0.15), face_at(look, t + d * 0.85)
        a, b = a or b, b or a
        spot = [round(v, 3) for v in (a[0], b[0], (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)] if a and b else []
        rows.append([round(s["start"], 3), round(s["end"], 3), s["clip"], *spot])
    loud = [round(b, 2) for b, e in zip(song["bars"], song["energy"]) if e == 2]
    return TAG + json.dumps({"shots": rows, "loud": loud, "parts": [round(b, 2) for b in song["bars"][::8]],
                             "beat": round(song["beat"], 4)}, separators=(",", ":"))


def read_notes(path: str) -> dict | None:
    """The shot list inside a joined music video, or None for any other file."""
    try:
        text = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format_tags=comment", "-of", "default=nk=1:nw=1", path],
                                       text=True, timeout=60).strip()
        found = json.loads(text[len(TAG):]) if text.startswith(TAG) else None
        return found if found and found.get("shots") else None
    except Exception:
        return None


# ---- Edit: what a version does with the shot list ----
def _steps(rows: list[tuple[float, str]]) -> str:
    """An FFmpeg expression that switches value at each time. A balanced tree, so long songs stay shallow."""
    if len(rows) == 1:
        return rows[0][1]
    half = len(rows) // 2
    return f"if(lt(t\\,{rows[half][0]:.3f})\\,{_steps(rows[:half])}\\,{_steps(rows[half:])})"


def framing(cut: dict, wide: int, tall: int, zoom: float, height: int = H) -> tuple[str, str]:
    """Crop x and y with every shot framed on its own face. Inside a shot the crop may only ease along."""
    sw = max(W * zoom, height * zoom * wide / tall)
    sh = max(height * zoom, W * zoom * tall / wide)
    xs, ys = [], []
    for s in cut.get("cuts") or []:  # cut again for a style: the frame follows the face from one point to the next
        place = lambda c: min(sw - W, max(0.0, c * sw - W / 2))
        points = s["track"] or [(s["a"], None, None)]
        ys.append((s["a"] - 0.5 / 30, f"{min(sh - height, max(0.0, float(np.mean([p[2] for p in points])) * sh - height * 0.36)):.1f}" if s["track"] else f"{(sh - height) * 0.4:.1f}"))
        if not s["track"]:
            xs.append((s["a"] - 0.5 / 30, f"{(sw - W) / 2:.1f}"))
            continue
        for k, ((t0, c0, _), (t1, c1, _)) in enumerate(zip(points, points[1:])):
            if t1 - t0 < 0.02:
                continue
            x0, x1, a = place(c0), place(c1), t0 - 0.5 / 30
            xs.append((a, f"({x0:.1f}+{x1 - x0:.1f}*(t-{a:.3f})/{t1 - t0:.3f})" if abs(x1 - x0) > 6 else f"{x0:.1f}"))
    if xs:
        return _steps(xs), _steps(ys)
    for a, b, _clip, *spot in cut["shots"]:
        a -= 0.5 / 30  # frame times are rounded: switch with the cut, never a frame after it
        if not spot:
            xs.append((a, f"{(sw - W) / 2:.1f}"))
            ys.append((a, f"{(sh - height) * 0.4:.1f}"))
            continue
        place = lambda c: min(sw - W, max(0.0, c * sw - W / 2))
        x0, x1 = place(spot[0]), place(spot[1])
        x1 = x0 + max(-160.0 * (b - a), min(160.0 * (b - a), x1 - x0))
        xs.append((a, f"({x0:.1f}+{x1 - x0:.1f}*(t-{a:.3f})/{max(0.1, b - a):.3f})" if abs(x1 - x0) > 6 else f"{x0:.1f}"))
        ys.append((a, f"{min(sh - height, max(0.0, spot[2] * sh - height * 0.36)):.1f}"))
    return _steps(xs), _steps(ys)


# The same song and takes, edited three ways (2027-01-01: "all the styles for music video look the same"). They used to share one list of
# cuts, one framing and nearly one grade. The grade is one of the four looks picked for music videos; the sizes of the lyrics follow.
DRESS = {
    "cinematic": {"look": "cool", "frame": "letterbox", "bars": 400, "camera": "steady", "captions": "film-subtitle", "captionSize": "large", "captionColor": "cream", "transition": "cut"},
    "hype": {"look": "dark", "frame": "full", "camera": "steady", "captions": "lyric-line", "captionSize": "huge", "captionColor": "gold", "transition": "flash"},
    "clean": {"look": "bright", "frame": "border", "camera": "steady", "captions": "lower-clean", "strong": True, "captionSize": "medium", "captionColor": "white", "transition": "cut"},
}
CLOSER = {"hype": (1.0, 1.38, 1.14, 1.5), "clean": (1.0, 1.16)}


def recut(cut: dict, role: str) -> dict:
    """The shared shot list cut again for one style: cinematic holds two bars, clean one bar, hype a beat or two. A cut where the clip
    changes stays where it is, so every mouth stays on the song. `track` is where the face is through a shot that was several."""
    beat, out = float(cut.get("beat") or 0.5), []
    least = {"cinematic": 7.5, "clean": 3.5}.get(role, 0) * beat
    for a, b, clip, *spot in cut["shots"]:
        points = [(a, spot[0], spot[2]), (b, spot[1], spot[2])] if spot else []
        old = out[-1] if out else None
        if least and old and old["clip"] == clip and bool(old["track"]) == bool(points) and old["b"] - old["a"] < least:
            old["b"], old["size"] = b, max(old["size"], spot[3] if spot else 0)
            old["track"] += points
        else:
            out.append({"a": a, "b": b, "clip": clip, "track": points, "size": spot[3] if spot else 0})
    if role == "hype":
        loud, whole = cut.get("loud") or [], out
        out = []
        for s in whole:
            hard = any(s["a"] - 0.05 <= t < s["b"] or t <= s["a"] < t + 2 * beat for t in loud)
            n = max(1, round((s["b"] - s["a"]) / (beat if hard else 2 * beat)))
            edges = [s["a"] + (s["b"] - s["a"]) * k / n for k in range(n + 1)]
            at = lambda t, k: float(np.interp(t, [p[0] for p in s["track"]], [p[k] for p in s["track"]]))
            out += [{**s, "a": x, "b": y, "track": [(x, at(x, 1), at(x, 2)), (y, at(y, 1), at(y, 2))] if s["track"] else []} for x, y in zip(edges, edges[1:])]
    for k, s in enumerate(out):
        levels = CLOSER.get(role, (1.0,))
        zoom = levels[k % len(levels)]
        s["zoom"] = max(1.0, min(zoom, 0.46 / s["size"])) if s["size"] else zoom  # never closer than the whole face
    return {**cut, "cuts": out}


def moves(cut: dict, role: str) -> str:
    """How close each shot is, as one scale and crop. Cinematic creeps in through every shot, the others jump on the cut."""
    rows = []
    for s in cut["cuts"]:
        a = s["a"] - 0.5 / 30
        rows.append((a, f"(1+{0.10:.2f}*(t-{a:.3f})/{max(0.5, s['b'] - s['a']):.3f})" if role == "cinematic" else f"{s['zoom']:.3f}"))
    z = _steps(rows)
    w, h = f"2*trunc(540*{z})", f"2*trunc(960*{z})"
    return f"scale=w={w}:h={h}:eval=frame:flags=bicubic,crop=1080:1920:({w}-1080)*0.5:({h}-1920)*{0.5 if role == 'cinematic' else 0.34}"


def dress(rec: dict, role: str, revised: bool) -> dict:
    """The style's own look, frame and lyrics, unless he already asked for changes to this version."""
    return rec if revised else {**rec, **DRESS[role]}


def cast_of(rgb: np.ndarray) -> tuple[float, float]:
    """How far the bright parts of a picture (walls, sky, a white shirt) are from gray: (blue, red), in parts of 1. `rgb`: n x 3, 0 to 1."""
    light = rgb @ np.array([0.2126, 0.7152, 0.0722])
    some = (light >= max(0.35, float(np.percentile(light, 55)))) & (light < 0.97)
    if some.mean() < 0.05:
        return 0.0, 0.0
    r, _g, b = rgb[some].mean(axis=0)
    y = float(light[some].mean())
    return float(b - y) / 1.8556, float(r - y) / 1.5748


def uncast(blue: float, red: float) -> tuple[float, float]:
    """Most of a color cast, to take out. A small move at most: a scene lit red on purpose stays red. In steps, so equal shots share a filter."""
    return tuple(round(float(np.clip(-0.5 * v, -0.06, 0.06)) * 100) / 100 for v in (blue, red))


def uncast_filter(blue: float, red: float) -> list[str]:
    return [f"colorcorrect=rl={red:.2f}:rh={red:.2f}:bl={blue:.2f}:bh={blue:.2f}"] if blue or red else []


def neutral(path: str, cut: dict) -> list[str]:
    """The room's color cast (yellow bulbs, LED strips, a phone that keeps changing its mind) taken out shot by shot, so clean looks clean."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-i", path, "-an", "-vf", "fps=2:start_time=0,scale=48:48:flags=area,format=rgb24", "-f", "rawvideo", "-"],
                         capture_output=True, timeout=900).stdout
    seen = [cast_of(f) for f in np.frombuffer(raw[:len(raw) // 6912 * 6912], np.uint8).reshape(-1, 48 * 48, 3) / 255.0]
    spans: dict = {}
    for s in cut["cuts"] if seen else []:
        part = seen[int(s["a"] * 2 + 0.5): int(s["b"] * 2 + 0.5)] or [seen[min(len(seen) - 1, int(s["a"] + s["b"]))]]
        spans.setdefault(uncast(*np.median(part, axis=0)), []).append(f"gte(t,{s['a'] - 0.5 / 30:.3f})*lt(t,{s['b'] - 0.5 / 30:.3f})")
    return [f"{uncast_filter(*move)[0]}:enable='{'+'.join(when)}'" for move, when in spans.items() if any(move)]


def beat_filters(cut: dict, role: str) -> list[str]:
    """Hype: a beat of hard black and white every four bars. Cinematic: a blink of black into each new part of the song."""
    beat, out = float(cut.get("beat") or 0.5), []
    if role == "hype":
        hits = [t for p, q in zip(cut.get("parts") or [], [*(cut.get("parts") or [])[1:], 1e9]) for t in (p + 14 * beat, p + 30 * beat) if t < q]
        if hits:
            out.append("hue=s=0:enable='" + "+".join(f"between(t,{t:.3f},{t + beat:.3f})" for t in hits[:60]) + "'")
    if role == "cinematic":
        parts = [p for p in cut.get("parts") or [] if p > 1]
        if parts:
            out.append("drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='" + "+".join(f"between(t,{p - 0.14:.3f},{p - 0.01:.3f})" for p in parts[:60]) + "'")
    return out


def punches(cut: dict, role: str) -> list[tuple[float, float, float]]:
    """Punch-ins on whole shots, from cut to cut. A face that is already close is left alone."""
    out = []
    levels = {"hype": (1.0, 1.12, 1.0, 1.22), "clean": (1.0, 1.0, 1.08), "cinematic": (1.0, 1.0, 1.0, 1.08)}[role]
    for k, (a, b, _clip, *spot) in enumerate(cut["shots"]):
        zoom = levels[k % len(levels)]
        if spot and spot[3] > 0.30:
            zoom = 1.0
        if zoom > 1:
            out.append((a - 0.015, b - 0.018, zoom))
    return out[:200]


def hits(cut: dict, role: str) -> tuple[list[tuple[float, float]], list[tuple[float, float]]]:
    """(shakes, flashes): a flash only where a new part of the song starts, a shake on the loud bars after it."""
    flashes = [(p, p + 0.07) for p in cut.get("parts", []) if p > 1] if role == "hype" else []
    shakes = [(p, p + 0.28) for p in cut.get("loud", [])[::2]][:60] if role == "hype" else []
    return shakes, flashes


def _plain(text) -> str:
    return "".join(c if c.isalnum() or c.isspace() else "" for c in str(text or "").lower())


def own_words(plan: dict, lyrics: str, title: str, timed: list | None = None) -> dict:
    """The plan without what belongs to a talking Reel: stickers, quote cards, timings in round seconds, and an
    opening word that is not in the song. Captions stay only when he typed the lyrics; heard words come out wrong."""
    plan = dict(plan)
    if not plan.get("revisions"):  # changes he asked for himself stay
        plan.update(visuals=[], moments=[], edits=[], animations=[])
    typed = set(_plain(lyrics).split())
    if not typed:
        plan["captionStyle"] = "none"
    if timed and not plan.get("revisions"):
        plan["captionCues"] = timed
    heard = _plain(" ".join(str(c.get("text") or "") for c in plan.get("captionCues") or [] if isinstance(c, dict))).split()
    if sum(w in typed for w in heard) < 0.9 * max(1, len(heard)):
        plan["captionCues"] = []
    word = _plain(plan.get("hookWord")).strip()
    if word and f" {word} " not in f" {' '.join(_plain(f'{lyrics} {title}').split())} ":
        plan["hookWord"] = ""
    return plan
