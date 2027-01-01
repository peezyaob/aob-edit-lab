"""Read the final, QC-adjusted ASS captions, never the uncut script."""
import math
import re

def _second(stamp):
    h, m, s = stamp.split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)

def final_map(path, duration, clock_seconds, speed, crossfades):
    """Fail closed on a changed clock, unreadable captions, or overlapping dialogue.
    None path means the render explicitly had no subtitle filter. Pop graphics are not captions.
    """
    if (crossfades or speed != 1 or not math.isfinite(duration) or
            not math.isfinite(clock_seconds) or not 0.1 <= duration <= 3600 or abs(duration-clock_seconds) > .12):
        return None
    cues = []
    try:
        if path:
            with open(path, encoding="utf-8") as f:
                lines = f.readlines()
                if not any(line.strip() == "[Events]" for line in lines):
                    return None
                for line in lines:
                    if not line.startswith("Dialogue:"):
                        continue
                    parts = line.rstrip("\r\n").split(",", 9)
                    if len(parts) != 10:
                        return None
                    if parts[3] == "Pop":
                        continue  # independent animated graphic
                    if parts[3] not in ("Cap", "Director"):
                        return None
                    a, b = _second(parts[1]), _second(parts[2])
                    # Strip only leading override blocks emitted by our caption generators.
                    text = re.sub(r"^(?:\{\\[^}]*\})+", "", parts[9])
                    text = text.replace(r"\{", "{").replace(r"\}", "}").replace(r"\\", "\\")
                    if not math.isfinite(a) or not math.isfinite(b) or a < 0 or b < a or not text.strip() or len(text) > 180:
                        return None
                    b = min(b, duration)
                    if b <= a:
                        continue  # zero-length or past the rendered picture
                    cues.append({"start": a, "end": b, "text": text})
        cues.sort(key=lambda c: c["start"])
        if len(cues) > 4000 or any(a["end"] > b["start"] for a, b in zip(cues, cues[1:])):
            return None
        return {"version": 1, "duration": duration, "cues": cues}
    except (OSError, ValueError, TypeError):
        return None
