#!/usr/bin/env python3
"""Music video regression (owner, 2026-12-19): clips line up with the song by their sound.

A synthetic song is played back "through a phone" (band-limited, room echo, noise) into two takes
with known start times, plus one clip without the song. The worker must find each take's place
within one frame, use the clip without the song as B-roll, run the full song and keep the song
as the sound. Also checks lyric captions and that music renders keep the song's timing.
"""
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np

os.environ.setdefault("DIRECTOR_RENDER_URL", "https://example.invalid/functions/v1/aob-director-render")
os.environ.setdefault("DIRECTOR_RENDER_TOKEN", "synthetic-test-token")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import director_music as music  # noqa: E402
from director_transcription import lyric_cues  # noqa: E402

SR = 44100
rng = np.random.default_rng(11)


def write_wav(path, y):
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes())


def make_song(seconds=24.0, bpm=100):
    song = np.zeros(int(seconds * SR)); beat = 60 / bpm
    def add(at, sig):
        i = int(at * SR); j = min(len(song), i + len(sig)); song[i:j] += sig[: j - i]
    n = np.arange(int(0.2 * SR))
    kick = np.sin(2 * np.pi * 55 * n / SR) * np.exp(-n / SR * 18)
    snare = rng.normal(0, 0.5, len(n)) * np.exp(-n / SR * 25)
    for k in range(int(seconds / beat)):
        at = k * beat
        add(at, kick if k % 2 == 0 else snare)
        f = 220 * 2 ** (rng.integers(0, 14) / 12); m = np.arange(int(rng.uniform(0.15, beat) * SR))
        add(at + rng.uniform(0, beat / 2), 0.25 * np.sign(np.sin(2 * np.pi * f * m / SR)) * np.minimum(1, m / SR * 30))
    return song / (np.abs(song).max() * 1.1)


def phone(y):
    f = np.fft.rfft(y); fr = np.fft.rfftfreq(len(y), 1 / SR); f *= (fr > 300) & (fr < 5000)
    y = np.fft.irfft(f, len(y))
    ir = rng.normal(0, 1, int(0.3 * SR)) * np.exp(-np.arange(int(0.3 * SR)) / SR * 12); ir[0] = 8
    y = np.convolve(y, ir)[: len(y)]
    return 0.45 * y / np.abs(y).max() + rng.normal(0, 0.02, len(y))


def make_clip(path, wav, seconds, color):
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={color}:s=360x640:r=30:d={seconds:.3f}"]
    if wav:
        cmd += ["-i", wav, "-map", "0:v", "-map", "1:a", "-c:a", "aac"]
    cmd += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-t", f"{seconds:.3f}", path]
    subprocess.run(cmd, check=True)


def check_cuts():
    """Cuts come straight from the upload: right frame, right count and right way up, also for a phone clip
    stored sideways, with far-apart keyframes, at 29.97 or 60 fps, or with a clip that runs out."""
    with tempfile.TemporaryDirectory() as td:
        for fps in ("30", "30000/1001", "60"):
            flat, clip, out = (os.path.join(td, n) for n in ("flat.mp4", "clip.mp4", "cut.mp4"))
            # Every frame says when it was shown: one half is the whole seconds, the other the part of a second.
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                            f"color=black:s=128x72:r={fps}:d=8,format=gray,geq=lum='if(lt(X,64),20+25*floor(T),20+200*mod(T,1)+0.5)',format=yuv420p", "-f", "lavfi", "-i", "sine=d=8.3",
                            "-c:v", "libx264", "-crf", "4", "-g", "240", "-bf", "3", "-c:a", "aac", flat], check=True)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-display_rotation", "90", "-i", flat, "-c", "copy", clip], check=True)
            width, height = music.display_size(clip)
            assert (width, height) == (72, 128), (width, height)
            assert abs(music.picture_seconds(clip) - 8) < 0.05, music.picture_seconds(clip)
            for start, frames, loop in ((0.0, 45, False), (2.417, 61, False), (5.033, 33, False), (7.5, 60, False), (6.0, 120, True)):
                music.film([{"clip": 0, "from": start, "frames": frames, "loop": loop}], [clip], [music._picture(width, height, None)], (width, height), out, music.work_rate(clip))
                raw = subprocess.run(["ffmpeg", "-v", "error", "-i", out, "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout
                shown = np.frombuffer(raw, np.uint8).reshape(-1, height, width).astype(float)
                assert len(shown) == frames, (fps, start, len(shown), frames)
                whole, part = shown[:, 80:120].mean(axis=(1, 2)), shown[:, 8:48].mean(axis=(1, 2))  # the right way up
                seconds = (np.round((whole - 20) / 25) + (part - 20) / 200)[: int(min(frames, (7.9 - start) * 30))]
                late = seconds - (start + np.arange(len(seconds)) / 30)
                assert np.abs(late).max() < 0.034, (fps, start, late.mean(), np.abs(late).max())
            # Shots that carry on in the same clip are read in one go, and come out the same as one shot after the other.
            shots = [{"clip": 0, "start": a, "end": b, "from": a + 1} for a, b in ((0, 1.1), (1.1, 2.03), (2.03, 3))]
            runs = music._runs([*shots, {"clip": 0, "start": 3, "end": 4, "from": 0.5}, {"clip": 0, "start": 4, "end": 4.01, "from": 1.5}])
            assert [(r["from"], r["frames"]) for r in runs] == [(1, 90), (0.5, 30)], runs
            try:  # a clip that stops early must never end in a video that is off the beat
                music.film([{"clip": 0, "from": 20, "frames": 30, "loop": False}], [clip], [music._picture(width, height, None)], (width, height), out, music.work_rate(clip))
                raise AssertionError("a missing stretch went unnoticed")
            except RuntimeError as exc:
                assert "stopped early" in str(exc), exc
    print("cuts from the upload OK: frame, count and rotation")


def main():
    with tempfile.TemporaryDirectory() as td:
        song = make_song()
        write_wav(os.path.join(td, "song.wav"), song)
        song_path = os.path.join(td, "song.mp3")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(td, "song.wav"), "-b:a", "192k", song_path], check=True)
        truth = {"a": 3.0, "b": 11.43}
        for name, (start, end, color) in {"a": (3.0, 13.0, "red"), "b": (11.43, 22.0, "blue")}.items():
            write_wav(os.path.join(td, f"{name}.wav"), phone(song[int(start * SR):int(end * SR)]))
            make_clip(os.path.join(td, f"{name}.mp4"), os.path.join(td, f"{name}.wav"), end - start, color)
        write_wav(os.path.join(td, "c.wav"), rng.normal(0, 0.05, int(6 * SR)))
        make_clip(os.path.join(td, "c.mp4"), os.path.join(td, "c.wav"), 6.0, "green")

        out = os.path.join(td, "out.mp4")
        parts = [os.path.join(td, n + ".mp4") for n in ("c", "a", "b")]
        report = music.build_music_video(parts, song_path, out, td)
        kinds = {r["clip"]: r for r in report["clips"]}
        assert kinds[1]["kind"] == "broll", report
        for clip, name in ((2, "a"), (3, "b")):
            assert kinds[clip]["kind"] == "take", report
            assert abs(kinds[clip]["at"] - truth[name]) < 1 / 30, (name, kinds[clip], truth[name])
        assert abs(music.duration_of(out) - len(song) / SR) < 0.1, music.duration_of(out)
        assert not [f for f in os.listdir(td) if f.startswith("music-cut")], "nothing is kept beside the finished file"
        assert report["timeline"][0]["clip"] == 1 and not report["timeline"][0]["synced"], report["timeline"][:2]
        assert any(c["clip"] == 2 for c in report["timeline"]) and any(c["clip"] == 3 for c in report["timeline"])
        heard = music._audio(out)
        original = music._audio(song_path)
        n = min(len(heard), len(original))
        assert np.corrcoef(heard[:n], original[:n])[0, 1] > 0.98, "the song must be the sound, in time"
        print("music video OK:", report["clips"], f"{report['cuts']} cuts")

        # The worker path: download in the worker, build in its own process, upload the result.
        import shutil
        import render_director_jobs as renderer
        files = {"u-c": parts[0], "u-a": parts[1], "u-b": parts[2], "u-song": song_path}
        sent = []
        renderer.download = lambda url, target: shutil.copyfile(files[url], target)
        renderer.upload = lambda url, path: sent.append((url, os.path.getsize(path)))
        os.environ["DIRECTOR_ISOLATE_STEPS"] = "1"
        job = {"content_video_id": "v1", "source": {"music": True, "join": {"parts": ["u-c", "u-a", "u-b"], "song": "u-song", "uploadUrl": "slot"}}}
        joined, target = {}, os.path.join(td, "source.mp4")
        renderer.get_source(job, target, joined, td)
        assert sent and sent[0][0] == "slot" and sent[0][1] > 0, sent
        assert abs(music.duration_of(target) - len(song) / SR) < 0.1
        print("worker music path OK (isolated step)")

    words = [{"start": 1.0, "end": 1.3, "text": "money"}, {"start": 1.4, "end": 1.6, "text": "on"},
             {"start": 2.4, "end": 2.9, "text": "mine"}, {"start": 3.5, "end": 3.8, "text": "credit"},
             {"start": 3.9, "end": 4.2, "text": "score"}]
    cues = lyric_cues(words, "Money on my mind\ncredit score up")
    assert " ".join(c["text"] for c in cues) == "Money on my mind credit score up", cues
    assert cues[0]["start"] == 1.0 and cues[-1]["end"] > 4.2, cues
    assert lyric_cues(words, "nothing alike at all here today") == [], "unrelated lyrics are not forced onto the song"

    import render_director_jobs as renderer
    job = {"source": {"music": True}}
    assert renderer._is_music(job) and not renderer._is_music({"source": {}})
    filters = renderer._audio_filters({"sound": "voice clarity noise reduction"}, 0, 1.0, music=True)
    assert "afftdn" not in filters and "highpass" not in filters and filters.startswith("atempo=1.0"), filters
    print("lyrics and music render settings OK")


if __name__ == "__main__":
    check_cuts()
    main()
