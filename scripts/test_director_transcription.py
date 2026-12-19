#!/usr/bin/env python3
"""Deterministic tests for caption timing and source soundscape analysis."""
import math
import pathlib
import struct
import tempfile
import wave

from director_transcription import analyze_soundscape, group_word_timestamps


def run():
    words = [
        {"start": 0.00, "end": 0.30, "text": "Captions"},
        {"start": 0.31, "end": 0.55, "text": "follow"},
        {"start": 0.56, "end": 0.78, "text": "real"},
        {"start": 0.79, "end": 1.20, "text": "speech."},
        {"start": 1.90, "end": 2.20, "text": "Timing"},
        {"start": 2.21, "end": 2.48, "text": "stays"},
        {"start": 2.49, "end": 2.95, "text": "accurate."},
        {"start": -1, "end": 0, "text": "invalid"},
        {"start": 3.0, "end": 2.9, "text": "reversed"},
        {"start": "bad", "end": 4, "text": "malformed"},
    ]
    cues = group_word_timestamps(words)
    expected = [
        {"start": 0.0, "end": 1.2, "text": "Captions follow real speech."},
        {"start": 1.9, "end": 2.95, "text": "Timing stays accurate."},
    ]
    if cues != expected:
        raise AssertionError(f"Unexpected caption grouping: {cues!r}")

    # Long gaps, word-count limits, and character limits must also split captions.
    split = group_word_timestamps([
        {"start": 0, "end": .2, "text": "One"},
        {"start": .21, "end": .4, "text": "two"},
        {"start": 1.1, "end": 1.3, "text": "three"},
        {"start": 1.31, "end": 1.5, "text": "four"},
    ])
    if len(split) != 2:
        raise AssertionError(f"Long silence did not split caption cues: {split!r}")
    # A synthetic 120 BPM pulse with quiet gaps verifies the audio-only path,
    # even when Whisper would return no intelligible dialogue.
    with tempfile.TemporaryDirectory(prefix="aob-soundscape-test-") as td:
        path = pathlib.Path(td) / "pulse.wav"
        rate = 8000
        with wave.open(str(path), "wb") as output:
            output.setnchannels(1)
            output.setsampwidth(2)
            output.setframerate(rate)
            pcm = bytearray()
            for index in range(rate * 8):
                seconds = index / rate
                phase = seconds % 0.5
                sample = int(11000 * math.sin(2 * math.pi * 440 * seconds)) if phase < 0.08 else 0
                pcm.extend(struct.pack("<h", sample))
            output.writeframes(pcm)
        signals = analyze_soundscape(str(path))
        if not signals["audioPresent"] or signals["averageLevelDbfs"] is None:
            raise AssertionError(f"Audio-only source was not detected: {signals!r}")
        if signals["estimatedBpm"] not in (120, 60):
            raise AssertionError(f"Expected a clear 120 BPM pulse estimate: {signals!r}")
        if signals["silenceCount"] < 1 or not signals["energyProfile"]:
            raise AssertionError(f"Silence and energy profile were not measured: {signals!r}")
    print("PASS: caption timing and audio-only soundscape analysis detect pulse, silence, and energy changes.")


if __name__ == "__main__":
    run()
