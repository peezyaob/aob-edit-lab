#!/usr/bin/env python3
"""Fast regression checks for AI Director dialogue audio treatment selection."""
import importlib.util
import os
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
os.environ["DIRECTOR_RENDER_URL"] = "https://example.invalid/functions/v1/aob-director-render"
os.environ["DIRECTOR_RENDER_TOKEN"] = "synthetic-test-token"
spec = importlib.util.spec_from_file_location(
    "render_director_jobs", ROOT / "scripts" / "render_director_jobs.py"
)
renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renderer)


def check(label, plan, expected, forbidden=()):
    result = renderer._audio_filters(plan, 1, 1.0)
    for token in expected:
        if token not in result:
            raise AssertionError(f"{label}: expected {token!r} in {result!r}")
    for token in forbidden:
        if token in result:
            raise AssertionError(f"{label}: unexpected {token!r} in {result!r}")


def run():
    check(
        "clean dialogue",
        {"sound": "clean dialogue, warm voice, noise reduction"},
        ["highpass=f=75", "lowpass=f=15500", "afftdn=nf=-25:tn=1",
         "acompressor=", "loudnorm=I=-14:TP=-1.5:LRA=11", "alimiter="],
    )
    check(
        "impact voice",
        {"sound": "bold impact voice"},
        ["highpass=f=65", "acompressor=", "loudnorm=I=-14:TP=-1.5:LRA=11", "alimiter="],
        ["afftdn="],
    )
    check(
        "neutral source",
        {"sound": "natural source audio"},
        ["loudnorm=I=-14:TP=-1.5:LRA=14", "alimiter="],
        ["afftdn="],
    )
    check(
        "voice only",
        {"sound": "voice only, no music"},
        ["anull", "loudnorm=", "alimiter="],
    )
    print("PASS: dialogue clarity, optional denoise, loudness leveling, limiting, and neutral audio paths.")


if __name__ == "__main__":
    run()
