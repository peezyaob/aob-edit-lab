"""DaVinci Resolve finishing: an FCPXML timeline Resolve opens with File > Import > Timeline.

It holds the clip already cut down to the kept parts (pauses removed), with markers for the
hook, zoom points and beats, so the hand-polish starts where the Editor stopped.
Nothing is rendered here, so it costs nothing.
"""
from __future__ import annotations

from fractions import Fraction
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.sax.saxutils import quoteattr


RATES = [Fraction(24000, 1001), Fraction(24), Fraction(25), Fraction(30000, 1001), Fraction(30),
         Fraction(50), Fraction(60000, 1001), Fraction(60)]


def _rate(measured: Fraction) -> Fraction:
    """Phones report an average such as 53940/1799. Editing apps only know the standard rates."""
    best = min(RATES, key=lambda r: abs(r - measured))
    return best if abs(best - measured) / best < Fraction(1, 100) else measured


def _f(seconds: float, fd: Fraction) -> int:
    return round(Fraction(seconds).limit_denominator(100000) / fd)


def _t(frames: int, fd: Fraction) -> str:
    """Whole frames -> FCPXML rational time."""
    r = frames * fd
    return f"{r.numerator}/{r.denominator}s" if r.denominator != 1 else f"{r.numerator}s"


def build_fcpxml(analysis: dict, media_path: str, title: str = "AOB Reel", hook: str | None = None,
                 media_uri: str | None = None) -> str:
    """media_uri: where Resolve should look for the clip. The cloud worker uses
    file:///AOB/aob-source.mp4 and Resolve asks to relink it to the downloaded clip."""
    v = analysis["video"]
    rate = _rate(Fraction(v["fpsRational"]))
    fd = 1 / rate  # one frame
    src = media_uri or Path(media_path).resolve().as_uri()
    name = Path(unquote(urlsplit(src).path)).name  # the name of the file that is downloaded, so Resolve can match it
    length = max(1, _f(v["duration"], fd))
    # Counted in whole frames, so the kept parts meet exactly: no gap or overlap of one frame.
    keep = [(max(0, _f(s, fd)), min(length, _f(e, fd))) for s, e in analysis.get("keep") or [[0, v["duration"]]]]
    keep = [(s, e) for s, e in keep if e > s] or [(0, length)]
    fmt = f'<format id="r1" frameDuration="{_t(1, fd)}" width="{v["width"]}" height="{v["height"]}" name="FFVideoFormatRateUndefined"/>'
    asset = (f'<asset id="r2" name={quoteattr(name)} start="0s" duration="{_t(length, fd)}" '
             f'hasVideo="1" {'hasAudio="1" audioSources="1" audioChannels="2" ' if v["hasAudio"] else ""}format="r1">'
             f'<media-rep kind="original-media" src={quoteattr(src)}/></asset>')

    marks = []
    if hook:
        marks.append((keep[0][0], f"HOOK: {hook}"))
    for t in analysis.get("hints", {}).get("zoomAt", []):
        marks.append((_f(t, fd), "Zoom here"))
    for t in analysis.get("shots", []):
        marks.append((_f(t, fd), "Shot change"))

    clips, offset = [], 0
    for s, e in keep:
        mk = "".join(f'<marker start="{_t(t, fd)}" duration="{_t(1, fd)}" value={quoteattr(n)}/>'
                     for t, n in marks if s <= t < e)
        clips.append(f'<asset-clip ref="r2" offset="{_t(offset, fd)}" start="{_t(s, fd)}" '
                     f'duration="{_t(e - s, fd)}" name={quoteattr(Path(name).stem)}>{mk}</asset-clip>')
        offset += e - s
    total = _t(offset, fd)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n'
            f'<fcpxml version="1.10"><resources>{fmt}{asset}</resources><library>'
            f'<event name="AOB Edit Lab"><project name={quoteattr(title)}>'
            f'<sequence format="r1" duration="{total}" tcStart="0s" tcFormat="NDF">'
            f'<spine>{"".join(clips)}</spine></sequence></project></event></library></fcpxml>\n')


def write_fcpxml(analysis: dict, media_path: str, out: str, **kw) -> str:
    Path(out).write_text(build_fcpxml(analysis, media_path, **kw), encoding="utf-8")
    return out
