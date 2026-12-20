"""What the camera sees: shot changes (OpenCV) and where Peezy's face is (MediaPipe).

Both read a downscaled sample of frames, so a 60-second phone clip takes seconds, not minutes.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import cv2
import numpy as np

MODELS = Path(__file__).resolve().parent.parent / "models"


def _frames(path: str, every_s: float, max_w: int):
    """Small frames every `every_s` seconds, decoded once by FFmpeg (owner, 2026-12-19).

    FFmpeg decodes with all cores, resizes and drops the frames we don't need before they reach
    Python. Falls back to OpenCV if FFmpeg can't read the clip.
    """
    produced = False
    try:
        for item in _frames_ffmpeg(path, every_s, max_w):
            produced = True
            yield item
    except (OSError, ValueError, subprocess.SubprocessError):
        if produced:
            raise
    if not produced:
        yield from _frames_cv(path, every_s, max_w)


def _frames_ffmpeg(path: str, every_s: float, max_w: int):
    from .media import probe
    info = probe(path)
    W, H = info["width"], info["height"]
    if W <= 0 or H <= 0:
        raise ValueError("no picture size")
    ow = min(max_w, W) // 2 * 2
    oh = max(2, round(H * ow / W / 2) * 2)
    proc = subprocess.Popen([
        "ffmpeg", "-v", "error", "-nostdin", "-i", path, "-an", "-sn",
        "-vf", f"fps={1 / every_s:.6f},scale={ow}:{oh}:flags=area",
        "-pix_fmt", "bgr24", "-f", "rawvideo", "-",
    ], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    size = ow * oh * 3
    k = 0
    try:
        while True:
            buf = proc.stdout.read(size)
            if len(buf) < size:
                break
            yield k * every_s, np.frombuffer(buf, np.uint8).reshape(oh, ow, 3)
            k += 1
    finally:
        proc.stdout.close()
        proc.kill()
        proc.wait()


def _frames_cv(path: str, every_s: float, max_w: int):
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    step = max(1, round(fps * every_s))
    i = 0
    while True:
        ok = cap.grab()
        if not ok:
            break
        if i % step == 0:
            ok, frame = cap.retrieve()
            if not ok:
                break
            h, w = frame.shape[:2]
            if w > max_w:
                frame = cv2.resize(frame, (max_w, round(h * max_w / w)), interpolation=cv2.INTER_AREA)
            yield i / fps, frame
        i += 1
    cap.release()


def shot_changes(path: str, every_s: float = 1 / 6, threshold: float = 0.45) -> list[float]:
    """Times where the picture jumps (a cut or a new angle). Histogram distance on HSV."""
    cuts, prev = [], None
    for t, f in _frames(path, every_s, 160):
        prev, jumped = _shot_cut(prev, f, threshold)
        if jumped and (not cuts or t - cuts[-1] > 0.5):
            cuts.append(round(t, 2))
    return cuts


def _shot_cut(prev, frame, threshold):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1], None, [32, 32], [0, 180, 0, 256])
    cv2.normalize(hist, hist)
    jumped = prev is not None and cv2.compareHist(prev, hist, cv2.HISTCMP_BHATTACHARYYA) > threshold
    return hist, jumped


def scan(path: str, every_s: float = 1 / 6, threshold: float = 0.45) -> tuple[list[float], dict]:
    """Shot changes and the face track from ONE decode of the clip (what analyze() uses)."""
    engine, find = _face_detector()
    cuts, prev, samples = [], None, []
    for t, f in _frames(path, every_s, 480):
        small = cv2.resize(f, (160, max(2, round(f.shape[0] * 160 / f.shape[1]))), interpolation=cv2.INTER_AREA)
        prev, jumped = _shot_cut(prev, small, threshold)
        if jumped and (not cuts or t - cuts[-1] > 0.5):
            cuts.append(round(t, 2))
        samples.append(_face_sample(t, f, find))
    if hasattr(find, "close"):
        find.close()
    return cuts, {"engine": engine, "samples": samples, "median": _face_summary(samples)}


def _face_detector():
    """MediaPipe face detector when the model is present, else OpenCV's built-in one."""
    model = MODELS / "face_detector.tflite"
    if model.exists():
        try:
            import mediapipe as mp
            from mediapipe.tasks.python import BaseOptions, vision as mpv

            det = mpv.FaceDetector.create_from_options(
                mpv.FaceDetectorOptions(base_options=BaseOptions(model_asset_path=str(model)),
                                        running_mode=mpv.RunningMode.IMAGE, min_detection_confidence=0.5))

            def find(frame):
                img = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
                res = det.detect(img)
                boxes = [(d.bounding_box.origin_x, d.bounding_box.origin_y, d.bounding_box.width,
                          d.bounding_box.height, d.categories[0].score) for d in res.detections]
                return boxes
            find.close = det.close
            return "mediapipe", find
        except Exception:  # noqa: BLE001 - fall through to OpenCV
            pass
    casc = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")

    def find(frame):
        g = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        return [(x, y, w, h, 0.6) for (x, y, w, h) in casc.detectMultiScale(g, 1.1, 5, minSize=(30, 30))]
    return "opencv-haar", find


def face_track(path: str, every_s: float = 0.2) -> dict:
    """Largest face per sample, as 0-1 fractions of the frame (x, y = top-left)."""
    engine, find = _face_detector()
    samples = [_face_sample(t, f, find) for t, f in _frames(path, every_s, 480)]
    if hasattr(find, "close"):
        find.close()
    return {"engine": engine, "samples": samples, "median": _face_summary(samples)}


def _face_sample(t, f, find):
    H, W = f.shape[:2]
    boxes = find(f)
    if not boxes:
        return {"t": round(t, 2), "x": None}
    x, y, w, h, s = max(boxes, key=lambda b: b[2] * b[3])
    return {"t": round(t, 2), "x": round(x / W, 3), "y": round(y / H, 3),
            "w": round(w / W, 3), "h": round(h / H, 3), "score": round(float(s), 2)}


def _face_summary(samples):
    seen = [s for s in samples if s["x"] is not None]
    if not seen:
        return None
    a = np.array([[s["x"], s["y"], s["w"], s["h"]] for s in seen])
    mx, my, mw, mh = np.median(a, axis=0)
    return {"x": round(float(mx), 3), "y": round(float(my), 3), "w": round(float(mw), 3),
            "h": round(float(mh), 3), "centerX": round(float(mx + mw / 2), 3),
            "centerY": round(float(my + mh / 2), 3), "coverage": round(len(seen) / len(samples), 2)}


def caption_zone(face: dict | None) -> dict:
    """Where captions can sit without covering the face or Instagram's buttons.

    Instagram covers roughly the top 11% and bottom 22% of a 9:16 Reel. Captions go in the
    larger free band left between the face and those areas.
    """
    top_safe, bottom_safe = 0.11, 0.78
    if not face:
        return {"band": "lower-middle", "yTop": 0.62, "yBottom": bottom_safe, "reason": "no face found"}
    face_top, face_bot = face["y"], face["y"] + face["h"]
    above = face_top - top_safe
    below = bottom_safe - face_bot
    if below >= above and below > 0.08:
        return {"band": "below-face", "yTop": round(face_bot + 0.02, 3), "yBottom": bottom_safe,
                "reason": "free space under the face"}
    if above > 0.08:
        return {"band": "above-face", "yTop": top_safe, "yBottom": round(face_top - 0.02, 3),
                "reason": "free space over the head"}
    return {"band": "lower-third", "yTop": 0.64, "yBottom": bottom_safe, "reason": "face fills the frame"}


def subject_matte(path: str, out_path: str, width: int | None = None) -> str:
    """Black/white video: white = Peezy, black = background (MediaPipe selfie segmenter).

    Used for "Behind the head": text is drawn on the background, then Peezy is laid back on top.
    """
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision as mpv

    model = MODELS / "selfie_segmenter.tflite"
    if not model.exists():
        raise FileNotFoundError("selfie_segmenter.tflite missing: run fetch_models.sh")
    seg = mpv.ImageSegmenter.create_from_options(
        mpv.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=str(model)),
                                  running_mode=mpv.RunningMode.VIDEO, output_confidence_masks=True))
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    if width and W > width:
        W, H = width, round(H * width / int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))) // 2 * 2
    writer = cv2.VideoWriter(out_path, cv2.VideoWriter_fourcc(*"mp4v"), fps, (W, H), isColor=False)
    i, prev = 0, None
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        small = cv2.resize(frame, (256, round(256 * frame.shape[0] / frame.shape[1])), interpolation=cv2.INTER_AREA)
        img = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
        conf = seg.segment_for_video(img, int(i * 1000 / fps)).confidence_masks[-1].numpy_view()
        m = cv2.resize((conf * 255).astype(np.uint8), (W, H), interpolation=cv2.INTER_LINEAR)
        if prev is not None:  # light smoothing so the edge doesn't flicker
            m = cv2.addWeighted(m, 0.7, prev, 0.3, 0)
        prev = m
        writer.write(cv2.GaussianBlur(m, (0, 0), 2))
        i += 1
    writer.release()
    cap.release()
    seg.close()
    return out_path
