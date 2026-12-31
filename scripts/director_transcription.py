#!/usr/bin/env python3
"""CPU speech transcription and readable, word-timed caption cue generation."""
from __future__ import annotations

import hashlib
import math
import os
import re

_MODEL_CACHE = {}
_TRANSCRIPT_CACHE = {}


def isolate_steps():
    """Cloud worker (owner, 2026-12-19): run heavy steps in their own process so each one
    returns its memory when it finishes, and an out-of-memory kill ends that step, not the worker."""
    return os.getenv("DIRECTOR_ISOLATE_STEPS", "0").strip().lower() in ("1", "true", "yes")


def run_isolated(fn, *args):
    """Call fn(*args) in a fresh child process and return its result. Raises if the child dies."""
    import multiprocessing
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(max_workers=1, mp_context=multiprocessing.get_context("spawn")) as pool:
        return pool.submit(fn, *args).result()


def group_word_timestamps(words, *, max_words=5, max_chars=34, max_duration=2.2, max_gap=0.42):
    """Group accurate word timestamps into short readable caption phrases."""
    cues = []
    current = []

    def flush():
        if not current:
            return
        text = " ".join(item["text"] for item in current).strip()
        if text:
            cues.append({
                "start": round(current[0]["start"], 3),
                "end": round(current[-1]["end"], 3),
                "text": text[:180],
            })
        current.clear()

    for raw in words:
        if not isinstance(raw, dict):
            continue
        text = str(raw.get("text") or "").strip()
        try:
            start, end = float(raw.get("start")), float(raw.get("end"))
        except (TypeError, ValueError):
            continue
        if not text or start < 0 or end <= start:
            continue
        text = re.sub(r"\s+", " ", text)
        item = {"start": start, "end": end, "text": text}
        if current:
            combined = " ".join(x["text"] for x in current + [item])
            gap = start - current[-1]["end"]
            elapsed = end - current[0]["start"]
            sentence_end = bool(re.search(r"[.!?]$", current[-1]["text"]))
            if (sentence_end or gap > max_gap or len(current) >= max_words
                    or len(combined) > max_chars or elapsed > max_duration):
                flush()
        current.append(item)
    flush()
    return cues


def _word_rows(segments):
    words = []
    for segment in segments:
        for word in getattr(segment, "words", None) or []:
            text = str(getattr(word, "word", "") or "").strip()
            try:
                start = float(word.start)
                end = float(word.end)
            except (AttributeError, TypeError, ValueError):
                continue
            if text and start >= 0 and end > start:
                words.append({"start": start, "end": end, "text": text})
    words.sort(key=lambda row: (row["start"], row["end"]))
    return words


def _model():
    name = os.getenv("DIRECTOR_WHISPER_MODEL", "small").strip() or "small"
    if name not in _MODEL_CACHE:
        from faster_whisper import WhisperModel
        device = os.getenv("DIRECTOR_WHISPER_DEVICE", "cpu")
        compute = os.getenv("DIRECTOR_WHISPER_COMPUTE_TYPE", "int8")
        _MODEL_CACHE[name] = WhisperModel(
            name, device=device, compute_type=compute,
            cpu_threads=max(1, int(os.getenv("DIRECTOR_WHISPER_CPU_THREADS", "4"))),
            num_workers=1,
        )
    return _MODEL_CACHE[name]


def analyze_soundscape(media_path):
    """Measure waveform level, silence, energy changes and a cautious beat estimate; do not classify sound sources."""
    import array
    import math
    import shutil
    import subprocess

    empty = {
        "audioPresent": False, "averageLevelDbfs": None, "peakLevelDbfs": None,
        "dynamicRangeDb": None, "estimatedBpm": None, "beatConfidence": 0.0,
        "silenceCount": 0, "energyProfile": "no source audio detected",
    }
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        return {**empty, "notes": "Audio signal analysis unavailable: FFmpeg is not installed."}
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0",
         "-show_entries", "stream=index", "-of", "csv=p=0", media_path],
        capture_output=True, text=True, timeout=30,
    )
    if probe.returncode or not probe.stdout.strip():
        return empty
    decoded = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", media_path, "-map", "0:a:0", "-vn",
         "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1"],
        capture_output=True, timeout=180,
    )
    if decoded.returncode or len(decoded.stdout) < 1600:
        return {**empty, "audioPresent": True, "notes": "Audio stream exists but could not be measured."}
    samples = array.array("h")
    samples.frombytes(decoded.stdout)
    if not samples:
        return {**empty, "audioPresent": True}
    window = 800
    rms = []
    peaks = []
    for offset in range(0, len(samples), window):
        chunk = samples[offset:offset + window]
        if not chunk:
            continue
        squares = sum(int(x) * int(x) for x in chunk)
        rms.append(math.sqrt(squares / len(chunk)))
        peaks.append(max(abs(int(x)) for x in chunk))
    if not rms:
        return {**empty, "audioPresent": True}
    db = lambda value: round(20 * math.log10(max(1.0, value) / 32768.0), 1)
    ordered = sorted(rms)
    p20 = ordered[int((len(ordered) - 1) * 0.20)]
    p90 = ordered[int((len(ordered) - 1) * 0.90)]
    average = math.sqrt(sum(x * x for x in rms) / len(rms))
    silence_frames = [x <= 260 for x in rms]
    silence_count = 0
    run = 0
    for silent in silence_frames + [False]:
        if silent:
            run += 1
        else:
            if run >= 4:
                silence_count += 1
            run = 0
    thirds = []
    for part in range(3):
        start = len(rms) * part // 3
        end = max(start + 1, len(rms) * (part + 1) // 3)
        level = math.sqrt(sum(x * x for x in rms[start:end]) / max(1, end - start))
        thirds.append((("opening", "middle", "ending")[part], db(level)))
    labels = [name + " " + ("quiet" if level < -35 else "moderate" if level < -22 else "strong")
              for name, level in thirds]
    onset = [max(0.0, rms[i] - rms[i - 1]) for i in range(1, len(rms))]
    best_lag, best_score = 0, 0.0
    for lag in range(3, min(11, len(onset) // 3 + 1)):
        left, right = onset[lag:], onset[:-lag]
        denom = math.sqrt(sum(x * x for x in left) * sum(x * x for x in right))
        score = sum(x * y for x, y in zip(left, right)) / denom if denom else 0.0
        if score > best_score:
            best_lag, best_score = lag, score
    bpm = round(60.0 / (best_lag * 0.1)) if best_lag and best_score >= 0.42 else None
    return {
        "audioPresent": True,
        "averageLevelDbfs": db(average),
        "peakLevelDbfs": db(max(peaks)),
        "dynamicRangeDb": round(max(0.0, db(p90) - db(p20)), 1),
        "estimatedBpm": bpm,
        "beatConfidence": round(best_score, 2),
        "silenceCount": silence_count,
        "energyProfile": "; ".join(labels),
        "notes": "Measured from the source waveform. Tempo is approximate and only reported when a repeating pulse is clear; these measurements do not identify instruments, genre, or specific sound effects.",
    }


PIECE_SECONDS = 60
RATE = 16000


def speech_pieces(media_path, seconds=PIECE_SECONDS, tail=15, first=None):
    """(start in seconds, samples) for up to a minute (or `seconds`) of sound at a time, cut where it is quietest.

    Handing over a whole long video made memory grow with its length, and the cloud worker was killed here on a
    272 second vlog (2026-12-25)."""
    import subprocess
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", media_path, "-map", "0:a:0?", "-vn", "-ac", "1",
                          "-af", "aresample=async=1:first_pts=0", "-ar", str(RATE), "-f", "s16le", "pipe:1"],
                         capture_output=True, timeout=300).stdout
    sound = np.frombuffer(raw[:len(raw) // 2 * 2], np.int16)
    step, at, full = RATE // 10, 0, seconds * RATE
    while at < len(sound):
        end = len(sound)
        if first and at == 0 and first * RATE < end:  # a second listen starts its pieces somewhere else
            end = int(first * RATE)
        elif end - at > full:  # look for the quietest tenth of a second in the last `tail` seconds of the piece
            near = sound[at + full - tail * RATE:at + full].astype(np.float32).reshape(-1, step)
            end = at + full - tail * RATE + int((near ** 2).mean(axis=1).argmin()) * step + step // 2
        if end - at >= step:
            yield at / RATE, sound[at:end].astype(np.float32) / 32768.0
        at = end


# ---- The stronger speech reader (owner, 2026-12-26) ----
# NVIDIA's Parakeet through sherpa-onnx. On a noisy vlog it heard lines the small Whisper model missed or got wrong. It only
# knows English, so Whisper still says which language is spoken, and still does everything else, songs included.
# Measured: 1.1 GB of memory at its highest with 20 seconds of sound at a time, 1.5 GB with 40.
STRONG_PIECE, STRONG_MB = 20, 1300


def _free_mb():
    """Memory this container can still use. A cloud container has its own limit, which /proc/meminfo doesn't show."""
    free = [float("inf")]
    try:
        free.append(int(re.search(r"MemAvailable:\s+(\d+)", open("/proc/meminfo").read())[1]) / 1024)
    except (OSError, TypeError):
        pass
    for most, used, stat in (("/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory.stat"),
                             ("/sys/fs/cgroup/memory/memory.limit_in_bytes", "/sys/fs/cgroup/memory/memory.usage_in_bytes", "/sys/fs/cgroup/memory/memory.stat")):
        try:
            limit, now = int(open(most).read()), int(open(used).read())
            cached = re.search(r"^(?:total_)?inactive_file (\d+)", open(stat).read(), re.M)  # given back when it is needed
            free.append((limit - now + int(cached[1] if cached else 0)) / 1048576)
        except (OSError, ValueError):  # "max": no limit of its own
            pass
    return min(free)


def _strong_folder():
    """The stronger reader's folder when it is switched on, stored here and fits the free memory; else None."""
    folder = os.getenv("DIRECTOR_STRONG_SPEECH", "").strip()
    if not folder or not os.path.exists(os.path.join(folder, "encoder.int8.onnx")):
        return None
    free = _free_mb()
    if free < STRONG_MB:
        print(f"Only {free:.0f} MB of memory free: listening with the small speech model.")
        return None
    return folder


def _spoken_language(media_path):
    model = _model()
    for _start, samples in speech_pieces(media_path, 30):
        segments, info = model.transcribe(samples, beam_size=1, vad_filter=True, without_timestamps=True)
        if next(iter(segments), None) is not None:
            return str(getattr(info, "language", "") or "")
    return ""


def token_words(tokens, times, start=0.0, until=None, sure=None):
    """Timed words from a reader that gives pieces of words and when each begins. A piece that opens a word starts with a space.
    `sure`: how certain it was of each piece (log), kept on the word as its weakest piece."""
    rows = []
    for i, (token, at) in enumerate(zip(tokens, times)):
        certain = math.exp(min(0.0, sure[i])) if sure and i < len(sure) else 1.0
        text = token.replace("\u2581", " ")
        if not rows or (text.startswith(" ") and text.strip(" .,!?;:")):
            rows.append([at, at, text.strip(), certain])
        else:
            if text.strip(" .,!?;:"):  # a full stop can come seconds after the word
                rows[-1][1] = at
                rows[-1][3] = min(rows[-1][3], certain)
            rows[-1][2] = rows[-1][2] + text.strip()
    out = []
    for i, (a, last, text, certain) in enumerate(rows):
        end = min(last + 0.28, a + 1.2)
        if i + 1 < len(rows):
            end = min(end, rows[i + 1][0])
        if until is not None:
            end = min(end, until)
        if text.strip(" .,!?;:"):
            out.append({"start": round(start + a, 3), "end": round(start + max(end, a + 0.06), 3), "text": text, "sure": round(certain, 2)})
    return out


def clear_lines(words):
    """Only the lines it was fairly sure of. Someone talking in the background comes out as a guess, and a wrong caption is
    worse than none. Measured on a restaurant vlog: real lines average 0.61 to 0.99, guesses mostly under 0.6."""
    out, line = [], []
    for i, w in enumerate(words):
        line.append(w)
        if i + 1 == len(words) or w["text"][-1:] in ".!?" or words[i + 1]["start"] - w["end"] > 0.6:
            marks = [x.get("sure", 1.0) for x in line]
            mean = sum(marks) / len(marks)
            if mean >= 0.6 and not (min(marks) < 0.25 and mean < 0.72):
                out += line
            line = []
    return out


def _strong_words(media_path, folder):
    import sherpa_onnx
    at = lambda name: os.path.join(folder, name)
    reader = sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=at("encoder.int8.onnx"), decoder=at("decoder.int8.onnx"), joiner=at("joiner.int8.onnx"), tokens=at("tokens.txt"),
        model_type="nemo_transducer", num_threads=max(1, int(os.getenv("DIRECTOR_WHISPER_CPU_THREADS", "4"))))

    def listen(first=None):
        words = []
        for start, samples in speech_pieces(media_path, STRONG_PIECE, 8, first):
            stream = reader.create_stream()
            stream.accept_waveform(RATE, samples)
            reader.decode_stream(stream)
            words += token_words(stream.result.tokens, stream.result.timestamps, start, len(samples) / RATE,
                                 getattr(stream.result, "ys_log_probs", None))
        return clear_lines(words)
    # In a noisy room a line near the edge of a piece can be missed, so it listens twice with the edges in other places.
    return fill_gaps(listen(), listen(STRONG_PIECE / 2))


def fill_gaps(words, more, room=0.35):
    """`words`, plus the lines only the second listen heard. Where both heard something, the first one stands."""
    out, line = list(words), []
    for w in [*more, None]:
        if w and any(w["start"] < x["end"] + room and w["end"] > x["start"] - room for x in words):
            w = None
        if w and (not line or w["start"] - line[-1]["end"] < 0.6):
            line.append(w)
            continue
        out += line if len(line) > 1 else []  # a single stray word is more often noise
        line = [w] if w else []
    return sorted(out, key=lambda w: w["start"])


def _transcribe_strong(media_path, folder):
    """The same answer as _transcribe_uncached from the stronger reader, or None when the small model should do it."""
    run = run_isolated if isolate_steps() else (lambda fn, *args: fn(*args))
    try:
        language = run(_spoken_language, media_path)
        if language != "en":
            return None
        words = run(_strong_words, media_path, folder)
    except Exception as exc:  # out of memory ends that step only
        print(f"Stronger speech reader unavailable, using the small one: {str(exc)[:200]}")
        return None
    if not words:
        return None
    print(f"Stronger speech reader: {len(words)} words.")
    return _heard(media_path, " ".join(w["text"] for w in words), words, language)


def transcribe_audio(media_path, sung=False):
    """Transcribe source speech and return text, word-timed captions, and speech signals. `sung`: a song, which Whisper hears better."""
    digest = hashlib.sha256()
    with open(media_path, "rb") as media:
        for chunk in iter(lambda: media.read(1024 * 1024), b""):
            digest.update(chunk)
    key = digest.hexdigest()
    folder = None if sung or key in _TRANSCRIPT_CACHE else _strong_folder()
    if folder:
        strong = _transcribe_strong(media_path, folder)
        if strong:
            _TRANSCRIPT_CACHE[key] = strong
    if key not in _TRANSCRIPT_CACHE:
        if isolate_steps():
            _TRANSCRIPT_CACHE[key] = run_isolated(_transcribe_uncached, media_path)
        else:
            _TRANSCRIPT_CACHE[key] = _transcribe_uncached(media_path)
    cached = _TRANSCRIPT_CACHE[key]
    return {**cached, "cues": list(cached["cues"])}


def _transcribe_uncached(media_path):
    model = _model()
    language = os.getenv("DIRECTOR_WHISPER_LANGUAGE", "").strip() or None
    texts, words, heard = [], [], ""
    for start, samples in speech_pieces(media_path):
        segments, info = model.transcribe(
            samples,
            language=language,
            beam_size=5,
            word_timestamps=True,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        segments = list(segments)
        texts += [str(getattr(segment, "text", "") or "").strip() for segment in segments]
        words += [{**row, "start": row["start"] + start, "end": row["end"] + start} for row in _word_rows(segments)]
        if segments and not heard:  # one language for the whole video, from the first piece with speech in it
            heard = str(getattr(info, "language", "") or "")
            language = language or heard or None
    return _heard(media_path, " ".join(text for text in texts if text).strip(), words, heard)


def _heard(media_path, transcript, words, heard):
    """What the Director reads: the words, caption lines and measurements of the sound."""
    soundscape = analyze_soundscape(media_path)
    cues = group_word_timestamps(words)
    speech_duration = sum(max(0.0, row["end"] - row["start"]) for row in words)
    pauses = sum(1 for left, right in zip(words, words[1:]) if right["start"] - left["end"] >= 0.6)
    elapsed = max(0.1, words[-1]["end"] - words[0]["start"]) if words else 0.0
    signals = {
        "language": heard,
        "speechRateWpm": round(len(words) / (elapsed / 60.0), 1) if elapsed else 0,
        "speechDurationSeconds": round(speech_duration, 2),
        "pauseCount": pauses,
        "audioPresent": soundscape["audioPresent"],
        "hasSpeech": bool(transcript),
        "averageLevelDbfs": soundscape.get("averageLevelDbfs"),
        "peakLevelDbfs": soundscape.get("peakLevelDbfs"),
        "dynamicRangeDb": soundscape.get("dynamicRangeDb"),
        "estimatedBpm": soundscape.get("estimatedBpm"),
        "beatConfidence": soundscape.get("beatConfidence", 0.0),
        "silenceCount": soundscape.get("silenceCount", 0),
        "energyProfile": soundscape.get("energyProfile", ""),
        "notes": soundscape.get("notes", "") + " Speech timing estimated from the word timestamps; no specific instrument, genre, or sound effect is inferred.",
    }
    return {"transcript": transcript[:12000], "language": signals["language"], "signals": signals, "cues": cues,
            "words": words[:4000]}


def lyric_cues(words, lyrics):
    """Music videos (owner, 2026-12-19): captions in the exact lyrics he typed, timed to the song.

    Whisper hears sung words imperfectly, so his lyrics are lined up with what it heard: words that
    match take Whisper's timing, and words it missed are spread evenly between their neighbours.
    Returns [] when too little matches to trust the timing (then the heard words are used as before).
    """
    return group_word_timestamps([w for w in lyric_words(words, lyrics) if w["end"] > w["start"]])


def lyric_words(words, lyrics):
    """Every typed word in order with its time: {start, end, text, heard}. `heard` is False for one timed only by its neighbours.
    [] when too little matches."""
    import difflib
    tokens = [t for t in re.split(r"\s+", str(lyrics or "").replace("\r", " ").strip()) if t][:3000]
    heard = [w for w in (words or []) if isinstance(w, dict) and w.get("text")]
    if not tokens or not heard:
        return []
    key = lambda text: re.sub(r"[^a-z0-9']", "", str(text).lower())
    matcher = difflib.SequenceMatcher(None, [key(t) for t in tokens], [key(w["text"]) for w in heard], autojunk=False)
    times = [None] * len(tokens)
    matched = 0
    for block in matcher.get_matching_blocks():
        for k in range(block.size):
            w = heard[block.b + k]
            times[block.a + k] = (float(w["start"]), float(w["end"]))
            matched += 1
    if matched < max(3, 0.25 * min(len(tokens), len(heard))):
        return []
    known = [i for i, t in enumerate(times) if t]
    out, sure = [], set(known)
    for i, token in enumerate(tokens):
        if times[i] is None:
            before = max((k for k in known if k < i), default=None)
            after = min((k for k in known if k > i), default=None)
            if before is None:   # words sung before the first one heard: just ahead of it
                b = times[after][0]
                times[i] = (max(0.0, b - 0.3 * (after - i)), max(0.01, b - 0.3 * (after - i - 1) - 0.01))
            elif after is None:  # words after the last one heard: just after it
                a = times[before][1]
                times[i] = (a + 0.3 * (i - before - 1) + 0.01, a + 0.3 * (i - before))
            else:
                a, b = times[before][1], times[after][0]
                span = (b - a) / (after - before)
                times[i] = (a + span * (i - before - 1) + 0.01, a + span * (i - before))
        start, end = times[i]
        out.append({"start": start, "end": end, "text": token, "heard": i in sure})
    return out


def transcribe_caption_cues(media_path):
    """Compatibility wrapper returning only timed caption phrases."""
    return transcribe_audio(media_path)["cues"]
