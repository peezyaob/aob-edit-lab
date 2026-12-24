"""Real "Behind the head": the big word sits on the background and Peezy stays in front of it.

Today's renderer only fakes this (word placed high on the frame). This version cuts Peezy out
with a MediaPipe matte, so the word truly goes behind him.
"""
from __future__ import annotations

from pathlib import Path

from . import media, vision


def _esc(text: str) -> str:
    return text.replace("\\", "\\\\").replace(":", r"\:").replace("'", r"\'").replace("%", r"\%")


def behind_the_head(src: str, word: str, out: str, start: float = 0.0, end: float = 3.0,
                    color: str = "0xB89A55", font: str | None = None, matte: str | None = None) -> str:
    info = media.probe(src)
    W, H = info["width"], info["height"]
    matte = matte or str(Path(out).with_suffix(".matte.mp4"))
    if not Path(matte).exists():
        vision.subject_matte(src, matte, width=W)
    # Fit the word to ~90% of the width (caps run about 0.68 x font size per letter).
    size = int(min(W * 0.90 / (0.68 * max(len(word), 1)), H * 0.2))
    # Sit the word so its lower part is hidden by the head: anchored to the face top.
    face = vision.face_track(src, every_s=0.5)["median"]
    y = f"{face['y']:.3f}*h-text_h*0.55" if face else "h*0.22"
    if not font:
        for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/Library/Fonts/Arial Bold.ttf",
                  "/System/Library/Fonts/Supplemental/Arial Bold.ttf"):
            if Path(f).exists():
                font = f
                break
    fontopt = f":fontfile='{font}'" if font else ""
    fade = f"if(lt(t,{start}),0,if(lt(t,{start}+0.25),(t-{start})/0.25,if(lt(t,{end}-0.25),1,max(0,({end}-t)/0.25))))"
    graph = (
        f"[0:v]drawtext=text='{_esc(word.upper())}'{fontopt}:fontsize={size}:fontcolor={color}"
        f":x=(w-text_w)/2:y={y}:alpha='{fade}'[bg];"
        f"[1:v]scale={W}:{H},format=gray[m];"
        f"[0:v][m]alphamerge[fg];"
        f"[bg][fg]overlay=0:0:format=auto,format=yuv420p[v]"
    )
    cmd = ["ffmpeg", "-y", "-v", "error", "-threads", "2", "-i", src, "-threads", "2", "-i", matte, "-filter_complex", graph,
           "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-threads", "4", "-preset", "veryfast", "-crf", "20",
           "-c:a", "copy", out]
    media.run(cmd)
    return out
