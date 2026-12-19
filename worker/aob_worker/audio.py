"""What the mic hears: beats, emphasis hits and song sections (Librosa)."""
from __future__ import annotations

import numpy as np


def analyze_audio(wav_path: str, sr: int = 22050) -> dict:
    import librosa

    y, sr = librosa.load(wav_path, sr=sr, mono=True)
    dur = len(y) / sr
    if dur < 0.5 or float(np.max(np.abs(y))) < 1e-4:
        return {"duration": round(dur, 2), "silent": True}

    onset_env = librosa.onset.onset_strength(y=y, sr=sr)
    tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr)
    beat_times = librosa.frames_to_time(beats, sr=sr)

    # Emphasis hits: the strongest onsets, at least 1.2 s apart. In a talking clip these are
    # the punchy words, which is where zooms and sound hits land best.
    times = librosa.times_like(onset_env, sr=sr)
    order = np.argsort(onset_env)[::-1]
    hits: list[float] = []
    floor = float(np.percentile(onset_env, 90))
    for i in order:
        if onset_env[i] < floor or len(hits) >= max(3, int(dur / 3)):
            break
        t = float(times[i])
        if all(abs(t - h) > 1.2 for h in hits):
            hits.append(t)

    # Sections: group similar stretches (music videos: verse/hook; talking: topic shifts).
    k = int(min(8, max(2, dur // 12)))
    feats = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13)
    bounds = librosa.segment.agglomerative(feats, k)
    section_times = [round(float(t), 2) for t in librosa.frames_to_time(bounds, sr=sr)]

    rms = librosa.feature.rms(y=y)[0]
    return {
        "duration": round(dur, 2),
        "silent": False,
        "bpm": round(float(np.atleast_1d(tempo)[0]), 1),
        "beats": [round(float(t), 3) for t in beat_times],
        "emphasis": sorted(round(h, 2) for h in hits),
        "sections": section_times,
        "energy": {"mean": round(float(rms.mean()), 4), "peak": round(float(rms.max()), 4)},
    }
