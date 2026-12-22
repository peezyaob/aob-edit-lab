"""Tests for the match grade (scripts/director_grade.py). Synthetic data only; no network."""
import json
import os
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import director_grade as g  # noqa: E402


def known_grade():
    """A warm-highlights, cool-shadows, more-contrast look, as params."""
    grid = np.linspace(0, 1, g.CURVE_POINTS)
    s_curve = np.clip(grid + 0.12 * np.sin(2 * np.pi * grid) * -0.5 * 0 + 0.15 * (grid - 0.5) * (1 - np.abs(2 * grid - 1)), 0, 1)
    s_curve = np.maximum.accumulate(s_curve)
    mix = np.array([[0.95, 0.02, 0.0], [0.05, 0.92, 0.02], [0.0, 0.04, 1.02], [0.01, 0.0, -0.01]])
    return {"mix": mix.tolist(), "curves": [s_curve.tolist(), s_curve.tolist(), (s_curve * 0.97).tolist()]}


def test_apply_is_identity_for_identity_params():
    grid = np.linspace(0, 1, g.CURVE_POINTS)
    params = {"mix": np.r_[np.eye(3), np.zeros((1, 3))].tolist(), "curves": [grid.tolist()] * 3}
    rgb = np.random.default_rng(1).random((500, 3))
    assert np.abs(g.apply(rgb, params) - rgb).max() < 1e-3


def test_valid_rejects_bad_params():
    assert g.valid(known_grade())
    assert not g.valid(None)
    assert not g.valid({"mix": [[1, 0, 0]], "curves": []})
    bad = known_grade(); bad["curves"][0] = bad["curves"][0][::-1]  # decreasing curve would flip shadows
    assert not g.valid(bad)


def test_part_luts_only_for_valid_parts_and_cube_shape():
    with tempfile.TemporaryDirectory() as d:
        luts = g.part_luts({"parts": [known_grade(), None, {"mix": "nope"}]}, 4, d)
        assert luts[0] and luts[1:] == [None, None, None]
        lines = open(luts[0]).read().splitlines()
        assert lines[1] == "LUT_3D_SIZE 33" and len(lines) == 2 + 33 ** 3
        values = np.array([list(map(float, l.split())) for l in lines[2:]])
        assert values.min() >= 0 and values.max() <= 1
        assert g.part_luts(None, 2, d) == [None, None]


def test_lut_filter_escapes_paths():
    assert g.lut_filter(None) == ""
    f = g.lut_filter("/tmp/a b/it's:x.cube")
    assert f.startswith("lut3d=file='") and "\\:" in f and "\\'" in f and f.endswith("interp=tetrahedral,")


def test_ffmpeg_applies_the_grade_like_numpy():
    params = known_grade()
    with tempfile.TemporaryDirectory() as d:
        cube = g.write_cube(params, os.path.join(d, "grade.cube"))
        src = os.path.join(d, "src.png")
        out = os.path.join(d, "out.png")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x180", "-frames:v", "1", src], check=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-vf", g.lut_filter(cube).rstrip(","), out], check=True)
        def rgb(path):
            raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                                 capture_output=True, check=True).stdout
            return np.frombuffer(raw, np.uint8).reshape(-1, 3) / 255.0
        expected = g.apply(rgb(src), params)
        assert np.abs(rgb(out) - expected).mean() * 255 < 2.0


def test_fit_recovers_a_known_grade_from_stills():
    try:
        from PIL import Image
    except ImportError:
        print("skip: Pillow not installed (only needed when making a grade, not in the worker)")
        return
    params = known_grade()
    with tempfile.TemporaryDirectory() as d:
        orig = os.path.join(d, "o.png")
        graded = os.path.join(d, "g.png")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1920x1080", "-frames:v", "1", orig], check=True)
        pixels = np.asarray(Image.open(orig).convert("RGB"), np.float64).reshape(-1, 3) / 255
        Image.fromarray((g.apply(pixels, params).reshape(1080, 1920, 3) * 255).round().astype(np.uint8)).save(graded)
        fitted = g.fit([(orig, graded)])
        assert g.valid(fitted)
        assert max(fitted["error"]) < 3.0, fitted["error"]
        json.dumps(fitted)  # stored in the Director plan, so it must be plain JSON


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok", name)
