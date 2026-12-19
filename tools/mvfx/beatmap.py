#!/usr/bin/env python3
"""Beat map for music video edits.

Usage: python3 beatmap.py INPUT_VIDEO_OR_AUDIO OUT.json

Writes {tempo, beats, bars, kicks, snares, hits, cuts} in seconds:
- beats: every beat from the beat tracker
- bars: every 4th beat (bar starts), aligned to the strongest downbeat phase
- kicks: low-end onsets (808s and kicks, 20-150 Hz)
- snares: mid/high onsets (snares and claps, 1.5-6 kHz)
- hits: the strongest 20 percent of kicks and snares, for the biggest effects
- cuts: shot changes in the picture (frame difference), if the input has video
"""
import json, subprocess, sys
import numpy as np

def load_audio(path, sr=22050):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32), sr

def band_onsets(y, sr, lo, hi, delta):
    import librosa
    S = np.abs(librosa.stft(y, n_fft=2048, hop_length=512))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)
    band = S[(freqs >= lo) & (freqs <= hi)]
    env = librosa.onset.onset_strength(S=librosa.amplitude_to_db(band, ref=np.max), sr=sr)
    on = librosa.onset.onset_detect(onset_envelope=env, sr=sr, hop_length=512, delta=delta, wait=4, units="frames")
    times = librosa.frames_to_time(on, sr=sr, hop_length=512)
    strength = env[on] if len(on) else np.array([])
    return times, strength

def video_cuts(path, thresh=0.18):
    """Shot changes from ffmpeg scene detection."""
    out = subprocess.run(["ffmpeg", "-v", "info", "-i", path, "-an", "-vf",
                          f"scale=160:-2,select='gt(scene,{thresh})',showinfo", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    ts = []
    for line in out.splitlines():
        if "pts_time:" in line:
            try:
                ts.append(float(line.split("pts_time:")[1].split()[0]))
            except ValueError:
                pass
    return ts

def main(src, dst):
    import librosa
    y, sr = load_audio(src)
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr, hop_length=512)
    beats = librosa.frames_to_time(beat_frames, sr=sr, hop_length=512)
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=512)
    # bar phase: the beat offset (0-3) whose beats carry the most onset energy
    if len(beat_frames) >= 4:
        phase = int(np.argmax([onset_env[beat_frames[p::4]].mean() for p in range(4)]))
    else:
        phase = 0
    bars = beats[phase::4]
    kicks, ks = band_onsets(y, sr, 20, 150, 0.12)
    snares, ss = band_onsets(y, sr, 1500, 6000, 0.12)
    allt = np.concatenate([kicks, snares]); alls = np.concatenate([ks, ss])
    hits = sorted(allt[alls >= np.quantile(alls, 0.8)].tolist()) if len(alls) else []
    has_video = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=index",
                                "-of", "csv=p=0", src], capture_output=True, text=True).stdout.strip() != ""
    data = {
        "tempo": float(np.atleast_1d(tempo)[0]),
        "duration": float(len(y) / sr),
        "beats": [round(float(t), 3) for t in beats],
        "bars": [round(float(t), 3) for t in bars],
        "kicks": [round(float(t), 3) for t in kicks],
        "snares": [round(float(t), 3) for t in snares],
        "hits": [round(float(t), 3) for t in hits],
        "cuts": [round(t, 3) for t in video_cuts(src)] if has_video else [],
    }
    json.dump(data, open(dst, "w"), indent=1)
    print(f"tempo {data['tempo']:.1f} bpm, {len(data['beats'])} beats, {len(data['bars'])} bars, "
          f"{len(data['kicks'])} kicks, {len(data['snares'])} snares, {len(data['hits'])} hits, {len(data['cuts'])} cuts")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
