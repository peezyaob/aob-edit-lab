"""Match grade (owner, 2026-12-21): copy a colour grade made on stills onto the real footage.

Peezy asked for his music videos to be colour graded with Higgsfield while keeping the original
footage quality. Higgsfield grades one still per clip (about 1 credit each). This module learns the
colour change between each original still and its graded copy and applies it to every frame of that
clip with FFmpeg's lut3d filter, so the picture keeps its real detail, faces and lip sync; only the
colour changes.

The learned change is small and stored in the Director plan as `grade`:
    {"by": "higgsfield-match", "parts": [<part params or null>, ...]}
Each part's params are a 3x4 colour mix plus one increasing tone curve per channel (256 points).
Increasing curves cannot flip shadows into odd colours, unlike a free-form polynomial fit.

CLI (used when making a grade, not by the worker):
    python3 scripts/director_grade.py fit out.json orig1.png graded1.png [orig2.png graded2.png ...]
"""
from __future__ import annotations

import json
import sys

import numpy as np

CUBE_SIZE = 33
CURVE_POINTS = 256


def _load_still(path: str) -> np.ndarray:
    from PIL import Image, ImageFilter
    image = Image.open(path).convert("RGB").resize((1920, 1080), Image.LANCZOS)
    # AI edits move small details by a few pixels, so compare blurred, downsized colours only.
    image = image.filter(ImageFilter.GaussianBlur(6)).resize((240, 135), Image.BOX)
    return np.asarray(image, np.float64).reshape(-1, 3) / 255.0


def _curve(x: np.ndarray, y: np.ndarray, bins: int = 64) -> list[float]:
    edges = np.linspace(0, 1, bins + 1)
    idx = np.clip(np.digitize(x, edges) - 1, 0, bins - 1)
    centers, values = [], []
    for k in range(bins):
        inside = idx == k
        if inside.sum() >= 20:
            centers.append(x[inside].mean())
            values.append(np.median(y[inside]))
    if not centers:
        return np.linspace(0, 1, CURVE_POINTS).tolist()
    values = np.maximum.accumulate(np.array(values))
    grid = np.linspace(0, 1, CURVE_POINTS)
    curve = np.interp(grid, np.concatenate([[0], centers, [1]]), np.concatenate([[0], values, [max(values[-1], 1.0)]]))
    smooth = np.convolve(np.pad(curve, 4, mode="edge"), np.ones(9) / 9, mode="valid")
    return np.maximum.accumulate(np.clip(smooth, 0, 1)).round(5).tolist()


def apply(rgb: np.ndarray, params: dict) -> np.ndarray:
    """Apply learned params to an (N, 3) array of 0-1 colours."""
    mix = np.asarray(params["mix"], np.float64)
    grid = np.linspace(0, 1, CURVE_POINTS)
    mixed = np.clip(np.c_[rgb, np.ones(len(rgb))] @ mix, 0, 1)
    return np.stack([np.interp(mixed[:, c], grid, np.asarray(params["curves"][c])) for c in range(3)], 1)


def fit(pairs: list[tuple[str, str]]) -> dict:
    """Learn one grade from (original still, graded still) pairs of the same clip."""
    src = np.concatenate([_load_still(o) for o, _ in pairs])
    dst = np.concatenate([_load_still(g) for _, g in pairs])
    features = np.c_[src, np.ones(len(src))]
    grid = np.linspace(0, 1, CURVE_POINTS)
    params = {"mix": np.r_[np.eye(3), np.zeros((1, 3))].tolist(), "curves": [grid.tolist()] * 3}
    weights = np.ones(len(src))
    for _ in range(4):
        undone = np.stack([np.interp(dst[:, c], params["curves"][c], grid) for c in range(3)], 1)
        mix = np.linalg.lstsq(features * weights[:, None], undone * weights[:, None], rcond=None)[0]
        mixed = np.clip(features @ mix, 0, 1)
        params = {"mix": mix.round(6).tolist(), "curves": [_curve(mixed[:, c], dst[:, c]) for c in range(3)]}
        err = np.abs(apply(src, params) - dst).sum(1)
        weights = 1 / (1 + (err / (np.median(err) * 3 + 1e-6)) ** 2)  # ignore what the AI redrew
    params["error"] = np.round(np.abs(apply(src, params) - dst).mean(0) * 255, 2).tolist()
    return params


def valid(params) -> bool:
    try:
        mix = np.asarray(params["mix"], np.float64)
        curves = [np.asarray(c, np.float64) for c in params["curves"]]
    except (KeyError, TypeError, ValueError):
        return False
    return (mix.shape == (4, 3) and np.isfinite(mix).all() and len(curves) == 3
            and all(c.shape == (CURVE_POINTS,) and np.isfinite(c).all() and (np.diff(c) >= -1e-9).all() for c in curves))


def write_cube(params: dict, path: str) -> str:
    """Bake params into a .cube file for FFmpeg's lut3d (red changes fastest)."""
    grid = np.linspace(0, 1, CUBE_SIZE)
    b, g, r = np.meshgrid(grid, grid, grid, indexing="ij")
    lut = np.clip(apply(np.stack([r.ravel(), g.ravel(), b.ravel()], 1), params), 0, 1)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(f'TITLE "AOB match grade"\nLUT_3D_SIZE {CUBE_SIZE}\n')
        handle.writelines(f"{v[0]:.6f} {v[1]:.6f} {v[2]:.6f}\n" for v in lut)
    return path


def part_luts(grade, count: int, workdir: str) -> list[str | None]:
    """One .cube path (or None) per uploaded clip, from the plan's `grade`."""
    import os
    parts = (grade or {}).get("parts") if isinstance(grade, dict) else None
    out: list[str | None] = []
    for index in range(count):
        params = parts[index] if isinstance(parts, list) and index < len(parts) else None
        if params and valid(params):
            out.append(write_cube(params, os.path.join(workdir, f"grade-{index + 1:02d}.cube")))
        else:
            out.append(None)
    return out


def lut_filter(lut: str | None) -> str:
    if not lut:
        return ""
    escaped = lut.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
    return f"lut3d=file='{escaped}':interp=tetrahedral,"


if __name__ == "__main__":
    if len(sys.argv) < 5 or sys.argv[1] != "fit" or len(sys.argv[3:]) % 2:
        sys.exit(__doc__)
    files = sys.argv[3:]
    result = fit(list(zip(files[::2], files[1::2])))
    with open(sys.argv[2], "w", encoding="utf-8") as handle:
        json.dump(result, handle)
    print("mean colour error (0-255):", result["error"])
