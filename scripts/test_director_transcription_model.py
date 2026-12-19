#!/usr/bin/env python3
"""Smoke-test the real faster-whisper runtime with generated synthetic speech only."""
import os
import pathlib
import shutil
import subprocess
import tempfile
import wave
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from director_transcription import transcribe_audio, transcribe_caption_cues


def run():
    if not shutil.which("espeak-ng"):
        raise SystemExit("espeak-ng is required for the synthetic speech test")
    with tempfile.TemporaryDirectory(prefix="aob-whisper-test-") as td:
        audio = os.path.join(td, "synthetic-speech.wav")
        speech = (
            "Hello there. This is a synthetic A O B caption test. "
            "The words should receive accurate timestamps."
        )
        subprocess.run([
            "espeak-ng", "-v", "en-us", "-s", "145", "-w", audio, speech
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=30)
        with wave.open(audio, "rb") as source:
            duration = source.getnframes() / float(source.getframerate())

        os.environ["DIRECTOR_WHISPER_MODEL"] = "tiny"
        os.environ["DIRECTOR_WHISPER_DEVICE"] = "cpu"
        os.environ["DIRECTOR_WHISPER_COMPUTE_TYPE"] = "int8"
        os.environ["DIRECTOR_WHISPER_CPU_THREADS"] = "2"
        os.environ["DIRECTOR_WHISPER_LANGUAGE"] = "en"
        analysis = transcribe_audio(audio)
        cues = analysis["cues"]
        if not cues:
            raise AssertionError("faster-whisper returned no timed captions for clear synthetic speech")
        if len(analysis["transcript"].split()) < 4:
            raise AssertionError(f"Full speech transcript is missing: {analysis!r}")
        if not analysis["signals"]["audioPresent"] or analysis["signals"]["speechRateWpm"] <= 0:
            raise AssertionError(f"Audio speech signals were not calculated: {analysis['signals']!r}")
        if analysis["language"] != "en":
            raise AssertionError(f"Unexpected detected language: {analysis['language']!r}")
        if transcribe_caption_cues(audio) != cues:
            raise AssertionError("Caption compatibility wrapper diverged from cached full transcription")
        words = " ".join(cue["text"] for cue in cues).split()
        if len(words) < 4:
            raise AssertionError(f"Too few recognized synthetic words: {cues!r}")
        for cue in cues:
            if cue["start"] < 0 or cue["end"] <= cue["start"] or cue["end"] > duration + 0.2:
                raise AssertionError(f"Invalid word-aligned caption timing: {cue!r}")
    print("PASS: faster-whisper returned a full transcript, language and speech signals, plus word-timed caption cues.")


if __name__ == "__main__":
    run()
