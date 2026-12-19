#!/usr/bin/env python3
"""Optional face-aware crop tracking for vertical Director renders."""
from __future__ import annotations

import math
import os


def _clamp(value, low, high):
    return max(low, min(high, float(value)))


def _piecewise_expression(samples, *, axis, maximum, target):
    """Interpolate sampled crop positions with FFmpeg-safe escaped expressions."""
    points = [(max(0.0, float(t)), _clamp(v, 0, maximum)) for t, v in samples]
    points.sort(key=lambda item: item[0])
    if not points:
        return f"{maximum / 2:.2f}"
    if len(points) == 1:
        return f"{points[0][1]:.2f}"
    expression = f"{points[-1][1]:.2f}"
    for index in range(len(points) - 2, -1, -1):
        t0, v0 = points[index]
        t1, v1 = points[index + 1]
        span = max(0.001, t1 - t0)
        linear = f"({v0:.2f}+({v1-v0:.2f})*(t-{t0:.3f})/{span:.3f})"
        expression = f"if(lt(t\\,{t1:.3f})\\,{linear}\\,{expression})"
    return expression


def smooth_subject_track(samples, *, alpha=0.35, max_step=0.22, max_gap_seconds=3.0):
    """Dampen crop jitter and reject implausible face-detector jumps."""
    alpha = _clamp(alpha, 0.05, 1.0)
    max_step = _clamp(max_step, 0.02, 1.0)
    output = []
    previous = None
    previous_time = -1.0
    for row in samples:
        if not isinstance(row, dict):
            continue
        try:
            timestamp = float(row["time"])
            x = float(row["center_x"])
            y = float(row["center_y"])
        except (KeyError, TypeError, ValueError):
            continue
        if not all(math.isfinite(v) for v in (timestamp, x, y)):
            continue
        if timestamp < 0 or timestamp <= previous_time:
            continue
        if previous is not None and timestamp - previous_time > max_gap_seconds:
            # A long detection gap makes the subject identity uncertain. Reject
            # the entire track so the renderer uses its predictable center crop.
            return []
        x, y = _clamp(x, 0.0, 1.0), _clamp(y, 0.0, 1.0)
        if previous is None:
            current = (x, y)
        else:
            old_x, old_y = previous
            dx, dy = x - old_x, y - old_y
            distance = math.hypot(dx, dy)
            if distance > max_step:
                scale = max_step / distance
                x, y = old_x + dx * scale, old_y + dy * scale
            current = (old_x + alpha * (x - old_x), old_y + alpha * (y - old_y))
        output.append({"time": timestamp, "center_x": current[0], "center_y": current[1]})
        previous, previous_time = current, timestamp
    return output


def build_subject_crop_expressions(samples, *, source_width, source_height,
                                   zoom=1.0, output_width=1080, output_height=1920,
                                   face_target_y=0.36):
    """Convert normalized face centers into bounded, smoothly interpolated crop x/y."""
    if source_width <= 0 or source_height <= 0:
        raise ValueError("Source dimensions must be positive")
    zoom = _clamp(zoom, 1.0, 1.5)
    scaled_width = max(output_width * zoom, output_height * zoom * source_width / source_height)
    scaled_height = max(output_height * zoom, output_width * zoom * source_height / source_width)
    max_x = max(0.0, scaled_width - output_width)
    max_y = max(0.0, scaled_height - output_height)
    x_points, y_points = [], []
    for row in samples:
        if not isinstance(row, dict):
            continue
        try:
            timestamp = float(row["time"])
            cx = float(row["center_x"])
            cy = float(row["center_y"])
        except (KeyError, TypeError, ValueError):
            continue
        if not all(math.isfinite(v) for v in (timestamp, cx, cy)) or timestamp < 0:
            continue
        x_points.append((timestamp, cx * scaled_width - output_width / 2))
        y_points.append((timestamp, cy * scaled_height - output_height * face_target_y))
    if not x_points:
        return None
    return {
        "x": _piecewise_expression(x_points, axis="x", maximum=max_x, target=0.5),
        "y": _piecewise_expression(y_points, axis="y", maximum=max_y, target=face_target_y),
        "sample_count": len(x_points),
        "scaled_width": int(round(scaled_width)),
        "scaled_height": int(round(scaled_height)),
    }


def detect_subject_crop(media_path, *, zoom=1.0, sample_count=32, sample_interval=None):
    """Sample real source frames and track the most consistent frontal face.

    OpenCV is optional. If it is unavailable or confidence is insufficient, return
    None and let the renderer use its established center crop.
    """
    try:
        import cv2
    except ImportError:
        print("Subject-aware crop unavailable: OpenCV is not installed.")
        return None

    capture = cv2.VideoCapture(media_path)
    if not capture.isOpened():
        return None
    try:
        width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
        fps = float(capture.get(cv2.CAP_PROP_FPS) or 0)
        frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration = frame_count / fps if fps > 0 and frame_count > 0 else 0
        if width <= 0 or height <= 0 or duration <= 0:
            return None
        interval = float(sample_interval or max(0.55, duration / max(2, sample_count)))
        cascade_path = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
        detector = cv2.CascadeClassifier(cascade_path)
        if detector.empty():
            print("Subject-aware crop unavailable: face detector could not load.")
            return None

        samples, previous = [], None
        timestamp = 0.0
        while timestamp < duration and len(samples) < sample_count:
            capture.set(cv2.CAP_PROP_POS_MSEC, timestamp * 1000)
            ok, frame = capture.read()
            if ok and frame is not None:
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                small = cv2.resize(gray, (max(1, width // 2), max(1, height // 2)))
                faces = detector.detectMultiScale(
                    small, scaleFactor=1.1, minNeighbors=5,
                    minSize=(max(24, width // 28), max(24, height // 28)),
                )
                candidates = []
                for x, y, w, h in faces:
                    center = ((x + w / 2) * 2 / width, (y + h / 2) * 2 / height)
                    area = w * h
                    distance = abs(center[0] - previous[0]) if previous else 0
                    candidates.append((center, area, distance))
                if candidates:
                    if previous:
                        center, _area, _distance = min(candidates, key=lambda item: item[2] - item[1] / 1_000_000)
                    else:
                        center, _area, _distance = max(candidates, key=lambda item: item[1])
                    previous = center
                    samples.append({"time": timestamp, "center_x": center[0], "center_y": center[1]})
            timestamp += interval

        # Avoid reframing based on one transient or false-positive face.
        if len(samples) < 2:
            print("Subject-aware crop: no stable face track; using center crop.")
            return None
        stable_samples = smooth_subject_track(
            samples, max_gap_seconds=max(3.0, interval * 2.5)
        )
        if len(stable_samples) < 2:
            print("Subject-aware crop: stable tracking unavailable; using center crop.")
            return None
        result = build_subject_crop_expressions(
            stable_samples, source_width=width, source_height=height, zoom=zoom
        )
        if result:
            print(f"Subject-aware crop: tracked a face in {len(samples)} sampled frames.")
        return result
    finally:
        capture.release()
