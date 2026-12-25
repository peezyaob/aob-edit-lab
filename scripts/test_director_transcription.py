#!/usr/bin/env python3
"""Deterministic tests for caption timing and source soundscape analysis."""
import math
import pathlib
import struct
import tempfile
import wave

import director_transcription
from director_transcription import analyze_soundscape, group_word_timestamps


def long_sound():
    """A long video is listened to a piece at a time, cut in the quiet, and the words land where they were said."""
    import types
    rate, seconds, quiet = 16000, 130, (52.0, 105.0)
    with tempfile.TemporaryDirectory(prefix="aob-pieces-test-") as td:
        path = pathlib.Path(td) / "long.wav"
        with wave.open(str(path), "wb") as output:
            output.setnchannels(1), output.setsampwidth(2), output.setframerate(rate)
            tone = [int(9000 * math.sin(2 * math.pi * 300 * i / rate)) for i in range(rate // 10)]
            loud, hush = struct.pack(f"<{len(tone)}h", *tone), bytes(len(tone) * 2)
            output.writeframes(b"".join(hush if any(abs(i / 10 - q) < 0.25 for q in quiet) else loud for i in range(seconds * 10)))
        given, asked = [], []

        class Model:
            def transcribe(self, samples, language=None, **_):
                given.append(len(samples) / rate), asked.append(language)
                word = types.SimpleNamespace(word=f" w{len(given)}", start=1.0, end=1.5)
                return iter([types.SimpleNamespace(text=f" w{len(given)}", words=[word])]), types.SimpleNamespace(language="en")
        real, director_transcription._model = director_transcription._model, Model
        try:
            heard = director_transcription._transcribe_uncached(str(path))
        finally:
            director_transcription._model = real
    assert len(given) == 3 and max(given) <= 60 and abs(sum(given) - seconds) < 0.01, given
    starts = [w["start"] - 1 for w in heard["words"]]
    assert starts[0] == 0 and all(abs(a - b) < 0.35 for a, b in zip(starts[1:], quiet)), starts
    assert heard["transcript"] == "w1 w2 w3" and heard["language"] == "en" and asked == [None, "en", "en"], (heard["transcript"], asked)


def run():
    long_sound()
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
