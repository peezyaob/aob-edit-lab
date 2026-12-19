"""DaVinci Resolve finishing: an FCPXML timeline Resolve opens with File > Import > Timeline.

It holds the clip already cut down to the kept parts (pauses removed), with markers for the
hook, zoom points and beats, so the hand-polish starts where the Editor stopped.
Nothing is rendered here, so it costs nothing.
"""
from __future__ import annotations

from fractions import Fraction
from pathlib import Path
from xml.sax.saxutils import quoteattr


def _t(seconds: float, fd: Fraction) -> str:
    """Seconds -> FCPXML rational time, snapped to whole frames."""
    frames = round(Fraction(seconds).limit_denominator(100000) / fd)
    r = frames * fd
    return f"{r.numerator}/{r.denominator}s" if r.denominator != 1 else f"{r.numerator}s"


def build_fcpxml(analysis: dict, media_path: str, title: str = "AOB Reel", hook: str | None = None,
                 media_uri: str | None = None) -> str:
    """media_uri: where Resolve should look for the clip. The cloud worker uses
    file:///AOB/aob-source.mp4 and Resolve asks to relink it to the downloaded clip."""
    v = analysis["video"]
    rate = Fraction(v["fpsRational"])
    fd = 1 / rate  # one frame
    src = media_uri or Path(media_path).resolve().as_uri()
    keep = analysis.get("keep") or [[0, v["duration"]]]
    fmt = f'<format id="r1" frameDuration="{_t(float(fd), fd)}" width="{v["width"]}" height="{v["height"]}" name="FFVideoFormatRateUndefined"/>'
    asset = (f'<asset id="r2" name={quoteattr(Path(media_path).name)} start="0s" duration="{_t(v["duration"], fd)}" '
             f'hasVideo="1" hasAudio="{1 if v["hasAudio"] else 0}" format="r1">'
             f'<media-rep kind="original-media" src={quoteattr(src)}/></asset>')

    marks = []
    if hook:
        marks.append((0.0, f"HOOK: {hook}"))
    for t in analysis.get("hints", {}).get("zoomAt", []):
        marks.append((t, "Zoom here"))
    for t in analysis.get("shots", []):
        marks.append((t, "Shot change"))

    clips, offset = [], 0.0
    for s, e in keep:
        inside = [(t - s, n) for t, n in marks if s <= t < e]
        mk = "".join(f'<marker start="{_t(s + dt, fd)}" duration="{_t(float(fd), fd)}" value={quoteattr(n)}/>'
                     for dt, n in inside)
        clips.append(f'<asset-clip ref="r2" offset="{_t(offset, fd)}" start="{_t(s, fd)}" '
                     f'duration="{_t(e - s, fd)}" name={quoteattr(Path(media_path).stem)}>{mk}</asset-clip>')
        offset += e - s
    total = _t(offset, fd)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n'
            f'<fcpxml version="1.10"><resources>{fmt}{asset}</resources><library>'
            f'<event name="AOB Edit Lab"><project name={quoteattr(title)}>'
            f'<sequence format="r1" duration="{total}" tcStart="0s" tcFormat="NDF">'
            f'<spine>{"".join(clips)}</spine></sequence></project></event></library></fcpxml>\n')


def write_fcpxml(analysis: dict, media_path: str, out: str, **kw) -> str:
    Path(out).write_text(build_fcpxml(analysis, media_path, **kw))
    return out
