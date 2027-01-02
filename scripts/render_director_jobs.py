#!/usr/bin/env python3
"""Render AI Director treatments into distinct vertical edits without modifying source media."""
from __future__ import annotations

import contextlib
import json
import math
import os
import pathlib
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from fractions import Fraction


API = os.environ["DIRECTOR_RENDER_URL"].rstrip("/")
TOKEN = os.environ["DIRECTOR_RENDER_TOKEN"]
FONT = os.getenv("DIRECTOR_FONT", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")  # override only for local tests
FONT_REG = os.getenv("DIRECTOR_FONT_REG", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
W, H = 1080, 1920


def _director_ai_url(render_url):
    suffix = "/aob-director-render"
    base = str(render_url).rstrip("/")
    if not base.endswith(suffix):
        raise ValueError("DIRECTOR_RENDER_URL must end with /aob-director-render")
    return base[:-len(suffix)] + "/aob-ai-director"


# The second look goes through the render function's audio-refine pass-through (owner, 2026-12-19).
# Sent straight to aob-ai-director, the job lease was refused by that function's Supabase sign-in
# check (verify_jwt) every time, so no render ever got its second look.
AI_DIRECTOR_API = API
# The new Lab's own cut. It checks the job's pass itself, so the worker calls it directly.
ROOM_CUT_API = str(API).rstrip("/").rsplit("/", 1)[0] + "/room-cut"


def request(payload, token=TOKEN, endpoint=API, timeout=90):
    data = json.dumps(payload).encode()
    req = urllib.request.Request(endpoint, data=data, headers={
        "Authorization": f"Bearer {token}", "Content-Type": "application/json"
    })
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode())


def download(url, target):
    req = urllib.request.Request(url, headers={"User-Agent": "AOB-Director-Renderer/2.0"})
    with urllib.request.urlopen(req, timeout=300) as response, open(target, "wb") as out:
        expected, got = response.headers.get("Content-Length"), 0
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)
            got += len(chunk)
    # A dropped connection ends the read without an error; a half clip can still decode and render.
    if expected and expected.isdigit() and got != int(expected):
        raise RuntimeError(f"The clip download stopped early ({got} of {expected} bytes).")


def report_result(payload, token, tries=3, wait=5):
    """Send complete or fail, trying again after a dropped connection or a server error.
    Without this, one lost message throws away a finished render. A refusal (4xx) is final."""
    for turn in range(1, tries + 1):
        try:
            return request(payload, token)
        except urllib.error.HTTPError as exc:
            if exc.code < 500 or turn == tries:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if turn == tries:
                raise
        time.sleep(wait * turn)


def upload(url, path, content_type="video/mp4"):
    # Stream large files from disk; never load a complete Reel into memory.
    subprocess.run([
        "curl", "--fail", "--silent", "--show-error", "--request", "PUT",
        "--upload-file", path,
        "--header", f"Content-Type: {content_type}",
        "--header", "x-upsert: true",
        url,
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=600)


def probe_duration(path):
    raw = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", path
    ], text=True).strip()
    return max(0.1, float(raw))


def _has_audio_stream(path):
    raw = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "a:0",
        "-show_entries", "stream=index", "-of", "csv=p=0", path,
    ], text=True, stderr=subprocess.PIPE).strip()
    return bool(raw)


MAX_LEVEL = 52  # H.264 5.2. An iPhone gives up on a file marked higher, whatever is inside it.
RATES = [Fraction(24000, 1001), Fraction(24), Fraction(25), Fraction(30000, 1001), Fraction(30),
         Fraction(50), Fraction(60000, 1001), Fraction(60)]


READ_THREADS = ("-threads", "2")
FILTER_THREADS = ("-filter_threads", "2", "-filter_complex_threads", "2")  # else one per core of the shared machine, each with its own buffers


def output_rate(source, speed, crossfades=False):
    """The frame rate to state for the finished file: the footage's own, times the speed change.

    It has to be stated. FFmpeg 7 forgets the rate after setpts, and the encoder then marks a plain 1080p
    file as level 6.2, which never opened on the iPhone (Rain - Ju, 2026-12-24)."""
    rate = Fraction(30)  # crossfades are built at 30
    if not crossfades:
        try:
            raw = subprocess.check_output([
                "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate",
                "-of", "csv=p=0", source,
            ], text=True, stderr=subprocess.PIPE, timeout=60)
            found = Fraction(raw.split()[0].strip(","))
            near = min(RATES, key=lambda known: abs(known - found))
            rate = near if abs(near - found) <= near / 50 else Fraction(30 if found <= 30 else 60)
        except (subprocess.SubprocessError, ValueError, ZeroDivisionError, IndexError):
            pass
    return rate * Fraction(str(speed)).limit_denominator(1000)


def verify_render(path, *, expect_audio, size=None):
    """Validate the worker's delivery format and decode the finished edit before upload."""
    try:
        metadata = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-show_entries",
            "stream=codec_type,codec_name,width,height,level,sample_aspect_ratio,duration,nb_frames",
            "-of", "json", path,
        ], text=True, stderr=subprocess.PIPE, timeout=60))
        streams = metadata.get("streams", [])
        video = next((s for s in streams if s.get("codec_type") == "video"), {})
        audio = next((s for s in streams if s.get("codec_type") == "audio"), {})
        if video.get("codec_name") != "h264" or (video.get("width"), video.get("height")) != (size or (W, H)):
            raise ValueError("Expected a %d × %d H.264 video." % (size or (W, H)))
        if video.get("sample_aspect_ratio", "1:1") not in ("1:1", "0:1", "N/A"):
            raise ValueError("The pixels are not square, so iPhones may refuse the video.")
        if int(video.get("level") or 0) > MAX_LEVEL:
            raise ValueError(f"The file is marked H.264 level {int(video['level']) / 10}, which iPhones refuse to open.")
        duration = float(video.get("duration", 0))
        if not math.isfinite(duration) or duration <= 0:
            raise ValueError("Video duration is unavailable.")
        if expect_audio and not audio:
            raise ValueError("The source has audio but the render has no audio track.")
        if audio and (audio.get("codec_name") != "aac" or not float(audio.get("duration", 0)) > 0):
            raise ValueError("The audio track is unreadable or empty.")
        progress = subprocess.check_output([
            "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-progress", "pipe:1",
            "-i", path, "-map", "0:v:0", "-map", "0:a:0?", "-fps_mode", "passthrough",
            "-f", "null", "-",
        ], text=True, stderr=subprocess.PIPE, timeout=900)
        counts = re.findall(r"^frame=\s*(\d+)\s*$", progress, re.MULTILINE)
        frames = int(counts[-1]) if counts else 0
        declared = str(video.get("nb_frames", ""))
        if frames < 1 or (declared.isdigit() and frames != int(declared) and
                          frames != int(declared) - _unplayed_frames(path)):
            raise ValueError("The decoder did not reach every declared video frame.")
        return frames
    except (ValueError, subprocess.SubprocessError) as exc:
        if isinstance(exc, subprocess.CalledProcessError):
            raise ValueError("Output QC failed: the media decoder rejected the render.") from exc
        raise ValueError(f"Output QC failed: {exc}") from exc


def _unplayed_frames(path):
    """Frames the file itself marks as not for playback. FFmpeg 7 adds one at the end after crossfades."""
    flags = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=flags",
        "-of", "csv=p=0", path,
    ], text=True, stderr=subprocess.PIPE, timeout=120)
    return sum("D" in line for line in flags.split())


def verify_length(source, output):
    """The finished file must hold most of the footage it was made from. Speed changes and crossfades take
    off well under half, so anything shorter was cut off and must not be shown as finished."""
    want, got = _video_seconds(source), _video_seconds(output)
    if want >= 2 and got < want * 0.5:
        raise ValueError(f"Output QC failed: the render is {got:.1f}s long but its footage is {want:.1f}s.")


def _video_seconds(path):
    raw = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration",
        "-of", "csv=p=0", path,
    ], text=True, stderr=subprocess.PIPE, timeout=60).strip().split("\n")[0].strip(",")
    try:
        return float(raw)
    except ValueError:
        return probe_duration(path)


_COMPLAINT = re.compile(r"error|invalid|failed|unable|cannot|could not|no such|not found|not supported|nan\b|assert", re.I)
_AFTERMATH = re.compile(r"Terminating thread|Nothing was written|Conversion failed|Qavg|Task finished|received no packets", re.I)


def failure_reason(exc, limit=450):
    """A short failure note that leads with why a command failed, not the command itself."""
    if isinstance(exc, subprocess.CalledProcessError):
        tool = os.path.basename(str((exc.cmd or ["command"])[0])) if isinstance(exc.cmd, (list, tuple)) else "command"
        code = exc.returncode
        if code is not None and code < 0:
            name = {9: "SIGKILL (usually out of memory)", 11: "SIGSEGV (crash)", 15: "SIGTERM"}.get(-code, f"signal {-code}")
            head = f"{tool} was stopped by {name}"
        else:
            head = f"{tool} exited with status {code}"
        err = exc.stderr or b""
        if isinstance(err, bytes):
            err = err.decode("utf-8", "replace")
        lines = [ln.strip() for ln in str(err).splitlines() if ln.strip()]
        # The first complaint names what broke; the last lines are only what followed from it (2026-12-23).
        first = [ln for ln in lines if _COMPLAINT.search(ln) and not _AFTERMATH.search(ln)][:3]
        told = " | ".join((first + [ln for ln in lines[-4:] if ln not in first]) if first else lines[-4:])
        return (f"{head}: {told}" if told else head)[:limit]
    if isinstance(exc, subprocess.TimeoutExpired):
        return f"{os.path.basename(str(exc.cmd[0])) if isinstance(exc.cmd, (list, tuple)) else 'command'} timed out after {int(exc.timeout)}s"[:limit]
    return str(exc)[:limit]


def _write_text(tempdir, name, value):
    path = os.path.join(tempdir, name)
    # drawtext reads UTF-8 text files, avoiding filter-graph injection and quote escaping.
    pathlib.Path(path).write_text(str(value or ""), encoding="utf-8")
    return path


def _drawtext(path, *, font=FONT, size=58, color="white", x="(w-text_w)/2",
              y="h*0.15", enable="lt(t,3.2)", border=3):
    return (
        f"drawtext=fontfile={font}:textfile={path}:reload=0:"
        f"fontcolor={color}:fontsize={size}:"
        f"x={x}:y={y}:borderw={border}:bordercolor=black@0.42:"
        f"enable='{enable}'"
    )


def _style_preset(plan, idx):
    explicit = str(plan.get("renderFamily") or "").strip().lower()
    if explicit in {"signature", "impact", "cinematic", "explainer", "raw"}:
        return explicit
    name = str(plan.get("styleName") or plan.get("name") or "").lower()
    style_id = str(plan.get("styleId") or "").lower()
    if style_id == "raw" or any(x in name for x in ("raw", "documentary", "authentic", "minimal")):
        return "raw"
    if style_id == "split" or any(x in name for x in ("split", "explainer", "lesson", "board")):
        return "explainer"
    if any(x in name for x in ("cinema", "film", "editorial", "story")):
        return "cinematic"
    if any(x in name for x in ("bold", "hype", "viral", "impact", "energetic")):
        return "impact"
    return ("signature", "impact", "cinematic")[idx % 3]


def _hook_filters(effect, hook_file, idx):
    """Map the Edit Lab's real HOOKFX IDs to distinct, executable motion treatments."""
    effect = str(effect or "").lower()
    hook = _drawtext(hook_file, size=66 if idx == 1 else 58)
    if effect == "bar":
        return [
            "drawbox=x=110:y=270:w=860:h=8:color=0xB89A55@0.95:t=fill:enable='lt(t,3.2)'",
            hook.replace("y=h*0.15", "y=300"),
        ]
    if effect == "behind":
        return [
            _drawtext(hook_file, size=150, color="0xB89A55@0.30", y="h*0.28", border=0),
            _drawtext(hook_file, size=62, color="white", y="h*0.37"),
        ]
    if effect == "slam":
        return [_drawtext(hook_file, size=104, y="h*0.20+abs(sin(t*8))*18", border=5)]
    if effect == "burst":
        return [
            "drawbox=x=0:y=0:w=iw:h=ih:color=white@0.82:t=fill:enable='lt(t,2.5)*lt(mod(t,0.5),0.055)'",
            _drawtext(hook_file, size=76, y="h*0.32", enable="lt(t,2.5)"),
        ]
    if effect == "card":
        return [
            "drawbox=x=70:y=250:w=940:h=250:color=0x191919@0.86:t=fill:enable='lt(t,3.2)'",
            _drawtext(hook_file, size=58, y="340"),
            "drawbox=x=70:y=250:w=940:h=5:color=0xB89A55@0.95:t=fill:enable='lt(t,3.2)'",
        ]
    if effect == "replay":
        return [
            "drawbox=x=0:y=0:w=iw:h=ih:color=0x191919@0.68:t=fill:enable='lt(t,0.9)'",
            _drawtext(hook_file, size=78, y="h*0.42", enable="lt(t,0.9)"),
        ]
    if effect == "zoom":
        return [
            _drawtext(hook_file, size=108, y="h*0.35", enable="lt(t,1.6)"),
            "drawbox=x=90:y=240:w=900:h=4:color=0xB89A55@0.9:t=fill:enable='lt(t,1.6)'",
        ]
    if effect == "split":
        return [
            "drawbox=x=0:y=950:w=iw:h=5:color=0xB89A55@0.95:t=fill:enable='lt(t,3.2)'",
            _drawtext(hook_file, size=56, y="h*0.12"),
        ]
    if effect == "count":
        return [
            "drawbox=x=70:y=270:w=210:h=210:color=0x6B2438@0.92:t=fill:enable='lt(t,3)'",
            _drawtext(hook_file, size=52, x="310", y="h*0.17", enable="lt(t,3)"),
        ]
    if effect == "typeswap":
        return [
            _drawtext(hook_file, size=72, color="0xF3EBDD", y="h*0.22"),
            "drawbox=x=160:y=465:w=760:h=7:color=0xB89A55@0.95:t=fill:enable='lt(t,3.2)'",
        ]
    if effect == "stamp":
        return [
            "drawbox=x=120:y=250:w=840:h=250:color=0x6B2438@0.88:t=12:enable='lt(t,2.8)'",
            _drawtext(hook_file, size=82, color="0xF3EBDD", y="340", enable="lt(t,2.8)"),
        ]
    if effect == "doodle":
        return [
            "drawbox=x=170:y=490:w=740:h=5:color=0xB89A55@0.95:t=fill:enable='lt(t,3.2)'",
            _drawtext(hook_file, size=58, y="h*0.19"),
        ]
    # "behind the head" and "editor picks" fall back to a clean animated title card.
    return [
        "drawbox=x=80:y=250:w=920:h=190:color=0x191919@0.58:t=fill:enable='lt(t,3.2)'",
        _drawtext(hook_file, size=58, y="310"),
    ]


def _shorter_hook(filters, until):
    """The hook title leaves when the first graphic comes in, so the two never share the top of the frame."""
    if not until:
        return filters
    return [re.sub(r"lt\(t,([\d.]+)\)", lambda m: f"lt(t,{min(float(m.group(1)), until):.2f})", f) for f in filters]


def _caption_filter(plan, tempdir, idx, placement=None, colors=None, title_until=0):
    """Burn timed transcript cues using the Director's explicit caption treatment."""
    cues = plan.get("captionCues")
    if not isinstance(cues, list) or not cues:
        return None
    rows = []
    description = str(plan.get("captionStyle") or "").strip().lower()
    for cue in cues[:500]:
        if not isinstance(cue, dict):
            continue
        try:
            start, end = float(cue.get("start")), float(cue.get("end"))
        except (TypeError, ValueError):
            continue
        text = str(cue.get("text") or "").strip()
        if not text or start < 0 or end <= start:
            continue
        if "uppercase" in description or "all caps" in description:
            text = text.upper()
        rows.append((start, end, text[:180]))
    if not rows:
        return None

    # Only apply clearly stated visual properties; otherwise retain the safe default.
    alignment = 8 if any(k in description for k in ("top", "upper third", "headline area")) else (
        5 if any(k in description for k in ("center", "middle")) else 2
    )
    stated_position = any(k in description for k in ("top", "upper third", "headline area", "center", "middle", "bottom"))
    font_size = 58 if any(k in description for k in ("large", "bold", "impact", "kinetic")) else (
        40 if any(k in description for k in ("small", "minimal", "subtle")) else (54 if idx == 1 else 46)
    )
    bold = -1 if any(k in description for k in ("bold", "heavy", "impact", "kinetic")) else 0
    italic = -1 if any(k in description for k in ("italic", "editorial")) else 0
    boxed = any(k in description for k in ("box", "boxed", "block", "pill", "highlight bar"))
    primary = "&H00FFFFFF"
    if "gold" in description:
        primary = "&H00559AB8"
    elif "burgundy" in description:
        primary = "&H0038246B"
    elif "cream" in description:
        primary = "&H00DDEBF3"
    if colors and primary != "&H00FFFFFF":
        import director_brand
        primary = director_brand.ass(colors["text"] if "cream" in description else colors["pop"])

    ass = os.path.join(tempdir, "captions.ass")
    border_style = 3 if boxed else 1
    outline = 0 if boxed else 3
    back = "&H99000000" if boxed else "&H00000000"
    margin_v = 180 if alignment == 8 else 220
    # No stated position: use the measured free space that avoids the face and Instagram's buttons.
    if placement and not stated_position:
        alignment, margin_v = placement
    with open(ass, "w", encoding="utf-8") as f:
        f.write("[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n")
        f.write("[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n")
        f.write(f"Style: Director,DejaVu Sans,{font_size},{primary},&H000000FF,&H00191919,{back},{bold},{italic},{border_style},{outline},1,{alignment},70,70,{margin_v},1\n\n")
        f.write("[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n")
        def stamp(value):
            cs = int((value % 1) * 100)
            total = int(value)
            return f"{total // 3600}:{(total % 3600) // 60:02d}:{total % 60:02d}.{cs:02d}"
        low = "{\\an2\\pos(540,1700)}" if alignment == 8 else ""  # the opening title has the top of the frame until it leaves
        for start, end, line in rows:
            safe = line.replace("\\", r"\\").replace("{", r"\{").replace("}", r"\}")
            f.write(f"Dialogue: 0,{stamp(start)},{stamp(end)},Director,,0,0,0,,{low if start < title_until else ''}{safe}\n")
    return f"subtitles=filename='{ass}':fontsdir='/usr/share/fonts/truetype/dejavu'"


def _direction_text(plan):
    """Combine readable Director guidance for the renderer's supported heuristics."""
    fields = ("pacing", "motion", "transitions", "why", "cover")
    parts = [str(plan.get(key) or "") for key in fields]
    instructions = plan.get("editorInstructions")
    if isinstance(instructions, list):
        parts.extend(str(item) for item in instructions[:12] if isinstance(item, str))
    return " ".join(parts).lower()

# Delivered quality (owner, 2026-12-21: "keep the original quality"). CRF 17 with the medium preset is
# visually lossless for phone footage at 1080x1920; the old CRF 21 veryfast visibly softened detail.
FINAL_CRF = os.getenv("DIRECTOR_FINAL_CRF", "17")
FINAL_PRESET = os.getenv("DIRECTOR_FINAL_PRESET", "medium")


FINAL_MB = 300  # the most a finished video may take; see WORK_MB in director_join.py


def final_rate(seconds):
    """A ceiling for a long finished video, so its file stays near FINAL_MB: 16 Mbit/s at 2.5 minutes, 8.8 at 4.5,
    never under 6. Up to a minute and a half nothing changes."""
    if seconds <= 90:
        return []
    rate = max(6.0, min(25.0, FINAL_MB * 8 / seconds))
    return ["-maxrate", f"{rate:.1f}M", "-bufsize", f"{rate * 2:.1f}M"]


def render_budget(source, duration):
    """Encoder preset and hard time limit sized to the source (owner, 2026-12-22).

    Heavy sources (above 1080p, or over a minute) encode at veryfast, which keeps CRF quality
    and is several times quicker. The cloud worker is a small shared machine: a 4K music video
    still ran past 15 minutes at veryfast, so the hard limit starts at 30 minutes and grows
    with the clip up to 90 minutes, which stays inside the job's two-hour lease. A stuck encode
    is caught sooner by the stall check in run_encode. DIRECTOR_FINAL_PRESET always wins."""
    try:
        from director_join import display_size
        width, height = display_size(source)
    except Exception:
        width, height = 1920, 1080
    heavy = width * height > 1920 * 1088 or duration > 60
    preset = os.getenv("DIRECTOR_FINAL_PRESET") or ("veryfast" if heavy else "medium")
    scale = max(1.0, (width * height) / (1920 * 1080))
    timeout = int(min(5400, max(1800, duration * 20 * scale)))
    return preset, timeout


STALL_SECONDS = int(os.getenv("DIRECTOR_STALL_SECONDS", "300"))


class EncodeStopped(RuntimeError):
    """An encode stopped by the watchdog; the message says why and how far it got."""


def run_encode(cmd, limit, duration, stall=None, poll=1.0, log_every=60):
    """Run an ffmpeg encode with a progress watchdog instead of a blind wall-clock limit.

    It is stopped only when it makes no progress for `stall` seconds or passes `limit`;
    once a minute it prints how far it is and how fast it runs, so a slow machine shows in
    the log. Failures raise CalledProcessError with the last stderr lines."""
    import collections
    import threading
    import time
    stall = stall or STALL_SECONDS
    if os.path.basename(cmd[0]) == "ffmpeg":
        cmd = [cmd[0], "-nostdin", "-nostats", "-progress", "pipe:1", *cmd[1:]]
    proc = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True, errors="replace")
    tail = collections.deque(maxlen=40)
    state = {"seconds": 0.0, "moved": time.monotonic(), "speed": ""}

    def read_progress():
        for line in proc.stdout:
            key, _, value = line.strip().partition("=")
            if key in ("out_time_us", "out_time_ms") and value.strip().isdigit():
                seconds = int(value) / 1_000_000
                if seconds > state["seconds"]:
                    state["seconds"], state["moved"] = seconds, time.monotonic()
            elif key == "speed":
                state["speed"] = value.strip()

    readers = [threading.Thread(target=read_progress, daemon=True),
               threading.Thread(target=lambda: tail.extend(proc.stderr), daemon=True)]
    for reader in readers:
        reader.start()
    started = last_log = time.monotonic()

    def where():
        done = f"{min(100, 100 * state['seconds'] / duration):.0f}%" if duration > 0 else f"{state['seconds']:.0f}s"
        return f"{done} after {time.monotonic() - started:.0f}s" + (f", speed {state['speed']}" if state["speed"] else "")

    while proc.poll() is None:
        time.sleep(poll)
        now = time.monotonic()
        reason = None
        if now - state["moved"] > stall:
            reason = f"ffmpeg made no progress for {stall}s (stopped at {where()})"
        elif now - started > limit:
            reason = f"ffmpeg ran past its {limit}s limit (stopped at {where()})"
        if reason:
            proc.kill()
            proc.wait()
            raise EncodeStopped(reason)
        if now - last_log >= log_every:
            last_log = now
            print(f"Encoding: {where()}.")
    for reader in readers:
        reader.join(timeout=5)
    if proc.returncode:
        raise subprocess.CalledProcessError(proc.returncode, cmd, stderr="".join(tail))
    print(f"Encoded in {time.monotonic() - started:.0f}s" + (f" (speed {state['speed']})." if state["speed"] else "."))


def _upscale_sharpen(source, zoom):
    """Landscape footage filling a vertical frame is enlarged about 2x; a light luma sharpen after the
    Lanczos scale restores edge crispness without halos. Nothing is added when the source is big enough."""
    try:
        from director_join import display_size
        width, height = display_size(source)
    except Exception:
        return []
    factor = max(1080 * zoom / max(width, 1), 1920 * zoom / max(height, 1))
    if factor <= 1.15:
        return []
    amount = 0.45 if factor > 1.6 else 0.3
    return [f"unsharp=5:5:{amount}:5:5:0"]


def _is_music(job):
    """A music video built from the song (owner, 2026-12-19): timing must never change."""
    return bool((job.get("source") or {}).get("music"))


def _audio_filters(plan, idx, speed, music=False):
    sound = str(plan.get("sound") or "").lower()
    filters = [f"atempo={speed}"]
    if music:
        # The song as mastered: only even out the level for Instagram, no voice processing.
        return ",".join(filters + ["loudnorm=I=-14:TP=-1.5:LRA=14", "alimiter=limit=0.95:attack=5:release=60",
                                   f"afade=t=in:st=0:d={0.12 if idx == 1 else 0.24}"])
    # Process the source dialogue only; never synthesize or substitute music.
    clarity = any(k in sound for k in (
        "voice clarity", "clean dialogue", "podcast", "studio voice", "warm voice",
        "voice only", "dry voice", "noise reduction", "noisy room",
    ))
    impact = any(k in sound for k in ("punch", "impact", "energetic", "bold"))
    if clarity:
        filters += ["highpass=f=75", "lowpass=f=15500"]
        if any(k in sound for k in ("noise reduction", "noisy room")):
            # FFmpeg's built-in spectral denoiser; conservative settings avoid aggressive gating.
            filters += ["afftdn=nf=-25:tn=1"]
        filters += [
            "acompressor=threshold=0.10:ratio=2.5:attack=18:release=220:makeup=1.4",
            "loudnorm=I=-14:TP=-1.5:LRA=11",
        ]
    elif impact:
        filters += [
            "highpass=f=65",
            "acompressor=threshold=0.16:ratio=2.0:attack=8:release=140:makeup=1.2",
            "loudnorm=I=-14:TP=-1.5:LRA=11",
        ]
    else:
        # Gentle output leveling protects quiet dialogue without imposing a strong voice color.
        filters += ["loudnorm=I=-14:TP=-1.5:LRA=14"]
    if any(k in sound for k in ("no music", "voice only", "dry voice")):
        filters += ["anull"]
    filters += ["alimiter=limit=0.95:attack=5:release=60"]
    filters += [f"afade=t=in:st=0:d={0.12 if idx == 1 else 0.24}"]
    return ",".join(filters)


def _prepare_automatic_captions(plan, source):
    """Use source speech when the Director plan has no user-supplied timed cues."""
    existing = plan.get("captionCues")
    if isinstance(existing, list) and existing:
        return
    if str(plan.get("captionStyle") or "").strip().lower() in ("none", "off", "no captions"):
        return
    if os.getenv("DIRECTOR_AUTO_CAPTIONS", "1").strip().lower() in ("0", "false", "no"):
        return
    try:
        from director_transcription import transcribe_caption_cues
        cues = transcribe_caption_cues(source)
        if cues:
            plan["captionCues"] = cues
            print(f"Generated {len(cues)} timed caption phrases from source speech.")
        else:
            print("No speech captions were detected in the source audio.")
    except ModuleNotFoundError as exc:
        print(f"Automatic captions unavailable (transcription dependency missing): {exc}")
    except Exception as exc:
        # A transcription issue must not destroy a valid visual render.
        print(f"Automatic caption extraction failed; rendering without generated captions: {str(exc)[:240]}")


def render(source, output, job, tempdir):
    import director_brand
    colors = director_brand.colors_of(job)  # a client's own colors; None for AOB's videos, which stay as they are
    plan = director_brand.without_aob(dict(job.get("plan_snapshot") or {}), colors)
    analysis = job.get("_analysis")
    cut = None
    if _is_music(job):
        import director_mv
        info = job["source"]
        plan = director_mv.own_words(plan, info.get("lyrics"), info.get("title"), job.get("_lyric_cues"))
        cut = director_mv.read_notes(source)
        print(f"Music video edit: {len(cut['shots'])} shots." if cut else "Music video edit: no shot list in this file.")
    else:
        _prepare_automatic_captions(plan, source)
    idx = int(job.get("version_index", 0))
    idx = max(0, min(2, idx))
    duration = probe_duration(source)
    hook = str(plan.get("hookWord") or "").strip()[:24]
    hook_file = _write_text(tempdir, "hook.txt", hook)
    style = _style_preset(plan, idx)
    direction = _direction_text(plan)
    music = _is_music(job)
    # Exact recipe (owner, 2026-12-22): one role per version with values this renderer follows.
    # Plans without one (made before this change) render exactly as before.
    role, rec, dr = None, None, None
    try:
        import director_recipe as dr
        role, rec = dr.recipe_of(plan, idx)
        if rec and cut:
            rec = director_mv.dress(rec, role, bool(plan.get("revisions")))
            cut = director_mv.recut(cut, role)
    except Exception as exc:
        print(f"Recipe unavailable; using the style family: {str(exc)[:200]}")

    # Three intentional visual languages: branded signature, high-energy impact,
    # and restrained cinematic. Director style names can further select a family.
    if style == "raw":
        contrast, saturation, zoom, base_speed = 1.02, 0.96, 1.035, 1.0
        base = ["drawbox=x=70:y=70:w=940:h=3:color=0xF3EBDD@0.72:t=fill"]
    elif style == "explainer":
        contrast, saturation, zoom, base_speed = 1.06, 1.04, 1.07, 1.0
        base = [
            "drawbox=x=0:y=0:w=iw:h=230:color=0x191919@0.76:t=fill",
            "drawbox=x=0:y=225:w=iw:h=5:color=0xB89A55@0.95:t=fill",
        ]
    elif style == "cinematic":
        contrast, saturation, zoom, base_speed = 1.12, 0.82, 1.045, 0.94
        base = [
            "drawbox=x=0:y=0:w=iw:h=100:color=black@0.30:t=fill",
            "drawbox=x=0:y=ih-100:w=iw:h=100:color=black@0.30:t=fill",
            "drawbox=x=80:y=150:w=920:h=3:color=0xB89A55@0.95:t=fill",
        ]
    elif style == "impact":
        contrast, saturation, zoom, base_speed = 1.16, 1.20, 1.12, 1.06
        base = [
            "drawbox=x=0:y=ih-390:w=iw:h=390:color=0x6B2438@0.74:t=fill",
            "drawbox=x=0:y=ih-398:w=iw:h=8:color=0xB89A55@0.95:t=fill",
        ]
    else:
        contrast, saturation, zoom, base_speed = 1.07, 1.08, 1.075, 1.0
        base = [
            "drawbox=x=56:y=155:w=968:h=5:color=0xB89A55@0.92:t=fill",
            "drawbox=x=56:y=ih-190:w=968:h=2:color=0xF3EBDD@0.55:t=fill",
        ]

    if _is_music(job) and (job.get("source") or {}).get("graded"):
        contrast, saturation = 1.0, 1.0  # the match grade is already in the source; don't stack a second one
    elif _is_music(job):
        contrast, saturation = max(contrast, 1.07), max(saturation, 1.08)  # music videos are always graded
    elif plan.get("color") != "grade":
        contrast, saturation = 1.0, 1.0
    if any(k in direction for k in ("fast", "quick", "snappy", "rapid", "high energy")):
        speed = min(1.12, base_speed if base_speed > 1 else 1.06)
    elif any(k in direction for k in ("slow", "deliberate", "measured", "calm", "cinematic")):
        speed = 0.94 if idx == 2 else 0.97
    else:
        speed = base_speed
    if duration / speed < 1 or _is_music(job):
        speed = 1.0  # a music video plays at the song's own speed

    shake_spans, part_flashes = (dr.shakes(plan) if rec else []), []
    if rec and cut:
        extra, part_flashes = director_mv.hits(cut, role)
        shake_spans = sorted(shake_spans + extra)
    if rec:
        zoom = max(dr.ZOOM[rec["camera"]], 1.07 if shake_spans else 1.0)
        speed = dr.speed_of(rec, music, duration)
        base = dr.frame_filters(rec["frame"], rec.get("bars") or dr.LETTERBOX)
        look = dr.look_filters(rec["look"], graded=bool(music and (job.get("source") or {}).get("graded")))
        if music:
            look = director_mv.look_filters(rec["look"], tempdir)
            if cut and not plan.get("revisions"):  # a style's own look, one of the four picked for music videos
                import director_songfx
                look = director_songfx.look_filters(rec["look"], tempdir)[0]
            if cut and role == "clean" and not plan.get("revisions") and not (job.get("source") or {}).get("graded"):
                look = [*director_mv.neutral(source, cut), *look]
        elif plan.get("room") and (plan.get("clipColor") or {}).get("look"):
            # The user's LUT was already applied to the raw clips. Even "natural" adds
            # contrast and saturation; a stale recipe must not change their chosen colors.
            look = []
        move_x, move_y = dr.camera_offsets(rec["camera"], shake_spans)
        print(f"Recipe: {role} {rec}")
    import director_check
    import director_story
    asked = director_story.wants(plan)
    box = None if music else director_story.whole_box(source, plan)
    crop_x = "(in_w-out_w)/2+sin(t*0.42)*30"
    crop_y = "(in_h-out_h)/2+cos(t*0.31)*18"
    if rec:
        crop_x, crop_y = "(in_w-out_w)/2", "(in_h-out_h)/2"
    subject_crop = None
    bars = (rec or {}).get("bars") or dr.LETTERBOX
    tall = 1920 - 2 * bars if rec and cut and rec["frame"] == "letterbox" else 1920
    if cut:
        from director_join import display_size
        crop_x, crop_y = director_mv.framing(cut, *display_size(source), zoom, tall)
        subject_crop = True  # every shot sits on its own face
    elif not box and os.getenv("DIRECTOR_SUBJECT_FRAMING", "1").strip().lower() not in ("0", "false", "no"):
        try:
            from director_subject_framing import detect_subject_crop
            subject_crop = detect_subject_crop(source, zoom=zoom)
            if subject_crop:
                crop_x, crop_y = subject_crop["x"], subject_crop["y"]
        except Exception as exc:
            print(f"Subject-aware crop unavailable; using center framing: {str(exc)[:200]}")
    if rec:
        crop_x, crop_y = f"{crop_x}+{move_x}", f"{crop_y}+{move_y}"
    # Framing the creator picked (2026-12-26): a wide clip shown whole, or filled as long as that cuts nobody's face.
    if not music and not box and any(asked.values()) and director_check.cuts_faces(source, duration, zoom, crop_x, crop_y, tall):
        box = director_story.whole_box(source, {"wants": {"framing": "whole"}})
        print("Filling the frame would cut faces off, so the clips are shown whole.")
    if box:
        zoom, subject_crop, tall, analysis = 1.0, None, 1920, {**(analysis or {}), "frame": box}
        beside = box["h"] <= director_story.ROOM_FOR
        dark = bool(rec) and rec["frame"] == "letterbox"
        if rec:
            rec["frame"] = "full" if dark else rec["frame"]
            base = dr.frame_filters(rec["frame"])
            if beside:
                rec["low"], rec["popAt"] = True, (max(BAR_ROOM if asked["timeline"] else 230, 230) + box["y"]) / 2
    vf = director_story.whole_filters(box, dark) if box else [
        f"scale=trunc(1080*{zoom}/2)*2:trunc({tall}*{zoom}/2)*2:force_original_aspect_ratio=increase:flags=lanczos",
        f"crop=1080:{tall}:{crop_x}:{crop_y}",
        *_upscale_sharpen(source, zoom * tall / 1920),
    ]
    if tall < 1920:  # the letterbox shows more of a wide shot instead of covering its top and bottom
        vf.append(f"pad=1080:1920:0:{bars}:color=black")
    if rec:
        face = ((analysis or {}).get("face") or {}).get("median") or {}
        center = (face.get("centerX") or 0.5, face.get("centerY") or 0.4)
        vf.extend(look)
        if cut:
            center = (0.5, 0.36)
        if rec and cut and not dr.edit_punches(plan):
            punch = director_mv.moves(cut, role)
        else:
            punch = None if box else dr.punch_graph(dr.edit_punches(plan) + (director_mv.punches(cut, role) if cut else dr.auto_punches(role, rec, plan, analysis, music)), center)
        if punch:
            vf.append(punch)
        if rec and cut:
            vf.extend(director_mv.beat_filters(cut, role))
        vf.extend(director_brand.paint(dr.timed_filters(plan, rec, music, analysis, part_flashes if cut else None), colors))
    else:
        vf.append(f"eq=contrast={contrast}:saturation={saturation}")
        if "monochrome" in direction or "black and white" in direction:
            vf.append("hue=s=0")
        if "grain" in direction or "analog texture" in direction:
            vf.append("noise=alls=3:allf=t+u")
    if plan.get("room"):
        import director_room
        vf.extend(director_room.move_filters(plan))
        rec["safe"] = True  # subtitles stay above the app's own buttons
    under = len(vf)  # reel effects change the picture here, below borders, titles, graphics and captions
    vf.extend(director_brand.paint(base, colors))
    if rec and music and rec["captions"] == "word-pop":
        rec["captions"] = "lyric-line"  # one guessed word at a time never lands on the voice; a whole line does
    if rec and music and rec["captionSize"] == "small":
        rec["captionSize"] = "medium"  # lyrics are read over moving pictures
    placement = None
    try:
        from director_cloud import caption_placement
        placement = caption_placement(analysis)
    except Exception:
        placement = None
    effect, burned = str(plan.get("hookFx") or "").lower(), bool(job.get("_behind_source"))
    lift = director_story.caption_lift(box, rec["captions"] if rec else "")
    if lift is not None:
        placement = (2, lift)
    if box and box["h"] <= director_story.ROOM_FOR:
        plan["visuals"] = [v for v in plan.get("visuals") or [] if str(v).lower() != "pullback"]  # it shows cropped pieces
        effect = {"doodle": "slam", "burst": "slam", "replay": "slam", "split": "slam"}.get(effect, effect)  # so do these, or they circle a face
    bar = None
    if asked["timeline"] and not music:
        try:
            bar = director_story.timeline(plan, duration, tempdir, colors)
        except Exception as exc:
            print(f"Story timeline unavailable: {str(exc)[:200]}")
        if bar:
            vf.append(bar)
            if rec:
                rec["low"], rec["top"] = True, BAR_ROOM
    if hook and (box or bar) and effect not in ("doodle", "zoom", "behind", "slam", "count", "split", "typeswap", "replay", "bar", "burst", "card", "stamp"):
        effect = "bar"  # the plain title has one fixed place, and that is taken here
    spot = {"analysis": analysis, "source": source, "zoom": zoom, "tracked": bool(subject_crop)}
    shown, opener = {"filters": [], "windows": [], "first": None}, None
    try:
        import director_visuals
        spot.update(duration=duration, placement=placement, rec=rec, idx=idx, grade=look if rec else [f"eq=contrast={contrast}:saturation={saturation}"])
        shown = director_visuals.graphics(plan, tempdir, colors=colors, **spot)
        if shown.get("reel"):
            import director_reelfx
            drawn, times = director_reelfx.effects(shown["reel"], tempdir, vf[:under], source=source, duration=duration, plan=plan, colors=colors, head=shown["head"],
                                                   top=director_visuals._top(rec), whole=bool(box and box["h"] <= director_story.ROOM_FOR))
            vf[under:under] = drawn
            shown["windows"] = sorted(shown["windows"] + times, key=lambda w: w[1])
            shown["first"] = shown["windows"][0][1] if shown["windows"] else None
        if not (effect == "behind" and burned):
            opener = director_visuals.hook_opener(effect, plan, tempdir, colors, until=shown["first"], **spot)
    except Exception as exc:
        print(f"Graphics unavailable; rendering without them: {str(exc)[:200]}")
    # The Director's own effects (director_touches.py): the ones that change the picture go under titles and captions, words and graphics over them.
    placed = {"under": [], "over": [], "windows": [], "missed": []}
    if plan.get("touches"):
        import director_touches
        import director_visuals
        placed = director_touches.effects(plan, tempdir, list(vf[:under]), source=source, duration=duration, head=shown.get("head") or director_visuals.face_box(analysis, source, zoom, bool(subject_crop)),
                                          captions=lambda a, b: director_visuals.caption_band(plan, rec, placement, a, b, idx))
        vf[under:under] = placed["under"]
        if plan.get("room"):
            import director_room
            placed["missed"] += director_room.unmade(plan, shown["windows"])
        shown["windows"] = sorted(shown["windows"] + placed["windows"], key=lambda w: w[1])
        shown.setdefault("head", None)
    if hook and not (effect == "behind" and burned):  # without a word there is no title, and its dark box stood there empty. Else the word is already behind the head in the source copy
        vf.extend(opener or director_brand.paint(_shorter_hook(_hook_filters(effect, hook_file, idx), shown["first"]), colors))
    vf.extend(shown["filters"])
    title_until = min(3.2, shown["first"] or 3.2) if hook else 0
    captions = (dr.caption_file(plan, rec, tempdir, placement, colors, title_until) if rec
                else _caption_filter(plan, tempdir, idx, placement, colors, title_until))
    if captions:
        if shown["windows"] or opener:  # a popped word never lands on a graphic or on the opening title
            title = list(opener.windows) if opener else []
            director_visuals.clear_pops(os.path.join(tempdir, "captions.ass"), {"windows": title + shown["windows"], "head": shown.get("head") or opener.head,
                                                                                         "home": (rec or {}).get("popAt"), "top": (rec or {}).get("top")})
        vf.append(captions)
    vf.extend(placed["over"])
    title_window = list(opener.windows) if opener else []
    director_check.fix_words(tempdir, vf, duration, title_window + shown["windows"])
    room_color = bool(plan.get("room") and plan.get("clipColor"))
    if room_color:
        # The LUTs produce SDR Rec.709. Cutting and compositing can drop metadata.
        # Normalize the final matrix/range and explicitly tag the delivery file below.
        vf.extend(["scale=out_color_matrix=bt709:out_range=tv", "format=yuv420p",
                   "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"])

    af = _audio_filters(plan, idx, speed, music=_is_music(job))
    # Detect only actual source-shot boundaries. Crossfades overlap adjacent source
    # scenes; matching audio crossfades keep spoken words aligned with the picture.
    transition = str(plan.get("transitions") or "").lower()
    fade_edges = any(k in transition for k in ("fade", "cinematic", "soft"))
    if rec:
        transition = dr.transition_words(rec)
        fade_edges = rec["transition"] in ("fade", "black")
    scene_graph = None
    scene_audio_graph = None
    if os.getenv("DIRECTOR_SCENE_TRANSITIONS", "1").strip().lower() not in ("0", "false", "no") and not _is_music(job):
        try:
            from director_scenes import (
                build_scene_audio_graph, build_scene_transition_graph,
                detect_scene_boundaries, transition_name,
            )
            cuts = detect_scene_boundaries(source, duration)
            chosen_transition = transition_name(transition)
            if cuts and chosen_transition:
                scene_graph = build_scene_transition_graph(
                    vf, duration, cuts, speed, chosen_transition, fade_edges=fade_edges
                )
                if scene_graph:
                    if _has_audio_stream(source):
                        scene_audio_graph = build_scene_audio_graph(
                            duration, cuts, scene_graph[2], af
                        )
                        if not scene_audio_graph:
                            raise RuntimeError("Could not build synchronized audio transitions")
                    print(f"Detected {len(cuts)} source scene cut(s); applying {chosen_transition} transitions.")
            elif cuts:
                print(f"Detected {len(cuts)} source scene cut(s); Director selected hard cuts.")
        except Exception as exc:
            print(f"Scene-aware transition pass unavailable; keeping source cuts: {str(exc)[:240]}")
            scene_graph = None
            scene_audio_graph = None

    # Without a ceiling FFmpeg takes a thread, and a set of 4K pictures, for every core the host shows,
    # not the two the worker has: 1.3 GB against 0.6 GB on a 4K clip (2026-12-24).
    sources = [*FILTER_THREADS, *READ_THREADS, "-i", source]
    if scene_graph:
        sound_args = ["-filter_complex", scene_audio_graph, "-map", "[aout]"] if scene_audio_graph else None
        video_args = ["-filter_complex", scene_graph[0], "-map", "[vout]"]
    else:
        if fade_edges:
            vf.append("fade=t=in:st=0:d=0.22")
            vf.append(f"fade=t=out:st={max(0.1, duration - 0.24):.3f}:d=0.22")
        vf.append(f"setpts=PTS/{speed}")
        # Filling a 9:16 frame from another shape leaves pixels a hair off square (11008:11007).
        vf.append("setsar=1")
        # Sound that stops before the picture is filled with silence, so -shortest cannot cut the video there.
        sound_args = ["-af", f"apad=whole_dur={duration:.3f},{af}", "-map", "0:a:0"] if _has_audio_stream(source) else None
        video_args = ["-vf", ",".join(vf), "-map", "0:v:0"]
    # The sound can be a little longer than the picture; the finished file ends with the picture.
    try:
        picture = min(duration, _video_seconds(source))
    except (subprocess.SubprocessError, OSError):
        picture = duration
    length = max(0.1, picture - (duration - scene_graph[1] if scene_graph else 0)) / speed
    preset, limit = render_budget(source, duration)
    print(f"Encoding at preset {preset} with a {limit}s limit.")
    settings = [
        "-r", str(output_rate(source, speed, crossfades=bool(scene_graph))),
        "-c:v", "libx264", "-threads", "4", "-preset", preset, "-crf", FINAL_CRF, *final_rate(length), "-profile:v", "high",
        "-pix_fmt", "yuv420p",
        *(["-x264-params", "colorprim=bt709:transfer=bt709:colormatrix=bt709",
           "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"] if room_color else []),
        "-c:a", "aac", "-b:a", "160k", "-ar", "48000",  # leveling leaves the sound at 192 kHz
        # The length is stated. "-shortest" did this before, by holding up to ten seconds of full-size pictures back
        # while it compared picture and sound: 1.5 GB against 0.5 GB, which stopped the cloud worker (2026-12-25).
        "-movflags", "+faststart+write_colr" if room_color else "+faststart", "-t", f"{length:.3f}", output,
    ]
    def encode(sound_from):
        # The sound is finished first, on its own. Leveling holds back three seconds of it, and in one go FFmpeg
        # kept every full-size picture of that wait in memory: 1.2 GB against 0.9 GB (2026-12-25).
        track = _final_sound(sound_from, sound_args, tempdir) if sound_args else None
        if plan.get("touches"):
            track, silent = director_touches.sounds(plan, tempdir, track, speed, length)
            placed["missed"] = [k for k in placed["missed"] if not k.startswith("s")] + silent
        sound = ["-i", track, "-map", "1:a:0"] if track else []
        run_encode(["ffmpeg", "-y", *sources, *sound[:2], *video_args, *sound[2:], *settings], limit, duration / speed)

    try:
        encode(source)
    except subprocess.CalledProcessError as exc:
        # A clip's own soundtrack can stop the encoder (2026-12-23). Rebuild it as a clean track and try once more.
        if exc.returncode < 0 or not _has_audio_stream(source):
            raise
        print(f"Encode failed, trying once more with a rebuilt soundtrack. {str(exc.stderr or '')[-1500:]}")
        try:
            sound = _clean_sound(source, tempdir, duration)
        except (subprocess.SubprocessError, OSError) as sound_exc:
            print(f"The soundtrack could not be rebuilt: {failure_reason(sound_exc)}")
            raise exc
        encode(sound)
    if not os.path.exists(output) or os.path.getsize(output) < 10_000:
        raise RuntimeError("FFmpeg returned without a valid rendered video")
    job["_missed"] = placed["missed"]


def _final_sound(source, sound_args, tempdir):
    """The finished video's sound, crossfaded and leveled, without loss. It becomes AAC once, with the picture."""
    path = os.path.join(tempdir, f"final-{os.path.splitext(os.path.basename(source))[0]}.flac")
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", source, "-vn", *sound_args, "-ar", "48000",
                    "-c:a", "flac", "-sample_fmt", "s32", path],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, timeout=600)
    return path


def _clean_sound(source, tempdir, duration):
    """The clip's sound as plain 48 kHz stereo, in time with the picture and as long as it."""
    path = os.path.join(tempdir, "clean-sound.wav")
    subprocess.run([
        "ffmpeg", "-y", "-v", "error", "-i", source, "-map", "0:a:0", "-vn",
        "-af", f"aresample=48000:async=1:first_pts=0,apad=whole_dur={duration:.3f}",
        "-ac", "2", "-c:a", "pcm_s16le", path,
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, timeout=300)
    return path


def _brand_colors(job):
    import director_brand
    return director_brand.colors_of(job)


def report_stage(job, stage):
    """Tell the Lab which step this render is on. Progress only: never blocks or fails a render."""
    job["_stage"] = stage
    try:
        request({"action": "stage", "jobId": job["id"], "stage": stage}, job["workerToken"])
    except Exception as exc:
        print(f"Progress update skipped ({stage}): {str(exc)[:120]}")


BEAT_SECONDS = 60


@contextlib.contextmanager
def heartbeat(jobs, settled, every=None):
    """Tell the queue once a minute that these renders are alive. If this worker is killed the messages stop,
    and the queue takes the renders back after 5 minutes instead of three hours. Never fails a render."""
    done = threading.Event()

    def beat():
        while not done.wait(every or BEAT_SECONDS):
            for job in jobs:
                if job["id"] in settled:
                    continue
                try:
                    request({"action": "stage", "jobId": job["id"], "stage": job.get("_stage", "waiting"), "beat": True},
                            job["workerToken"], timeout=20)
                except Exception:
                    pass  # the next minute tries again
    thread = threading.Thread(target=beat, daemon=True)
    thread.start()
    try:
        yield
    finally:
        done.set()


CLAIM_LIMIT = max(1, min(3, int(os.getenv("DIRECTOR_CLAIM_LIMIT", "3") or 3)))
_CARRY = {}  # loop mode: per-video work kept between one-job batches (see main)


LOW_MB = int(os.getenv("DIRECTOR_LOW_MEMORY_MB", "160"))


class OutOfRoom(RuntimeError):
    """The step was stopped because the machine was about to run out of memory. Trying again would end the same way."""


def _helpers():
    """Every program this worker has running, newest first."""
    above = {}
    for entry in os.listdir("/proc") if os.path.isdir("/proc") else []:
        try:
            if entry.isdigit():
                above[int(entry)] = int(open(f"/proc/{entry}/stat").read().rsplit(")", 1)[1].split()[1])
        except (OSError, ValueError, IndexError):
            pass
    ours, grew = {os.getpid()}, True
    while grew:
        more = {p for p, parent in above.items() if parent in ours} - ours
        ours |= more
        grew = bool(more)
    return sorted(ours - {os.getpid()}, reverse=True)


@contextlib.contextmanager
def memory_guard(free=None, every=0.5):
    """Stop the running step just before the machine is out of memory (owner, 2027-01-01). Left alone, the host ends the whole
    worker: nothing is reported, and the video starts again from zero. Stopped here, the version fails with the reason."""
    from director_transcription import _free_mb
    free, done, state = free or _free_mb, threading.Event(), {"low": None}

    def watch():
        low = 0
        if free() < LOW_MB * 2:  # not a number to trust: this machine says it is full before any work
            return
        while not done.wait(every):
            left = free()
            low = low + 1 if left < LOW_MB else 0
            if low >= 2:
                low, state["low"] = 0, int(left)
                print(f"Only {left:.0f} MB of memory left: stopping this step.", flush=True)
                for pid in _helpers():
                    try:
                        os.kill(pid, 9)
                    except OSError:
                        pass
    thread = threading.Thread(target=watch, daemon=True)
    thread.start()
    try:
        yield state
    except Exception as exc:
        if state["low"] is None or isinstance(exc, OutOfRoom):
            raise
        raise OutOfRoom("Out of memory: this footage needs more than the video maker has. It was stopped before the machine went down.") from exc
    finally:
        done.set()
        thread.join(5)


def main(carry=None):
    """Claim and render a batch. A job's lease and upload link last two hours from its claim, so
    the cloud worker claims one job at a time (DIRECTOR_CLAIM_LIMIT=1, owner, 2026-12-22): a slow
    first version can no longer use up the later versions' time. In loop mode `carry` keeps each
    video's analysis and joined source for its next version. Plans are not kept: the second look is saved
    on every waiting version, so each claim already brings its current plan, with any change made since."""
    claimed = request({"action": "claim", "limit": CLAIM_LIMIT})
    jobs = claimed.get("jobs", [])
    print(f"Claimed {len(jobs)} Director treatment job(s).")
    if carry is None:
        state = {"audio_refined": set(), "analyses": {}, "joined": {},
                 "join_dir": tempfile.mkdtemp(prefix="aob-join-")}
    else:
        videos = {str(j.get("content_video_id") or "") for j in jobs}
        if carry and jobs and carry.get("video") not in videos:
            shutil.rmtree(carry["join_dir"], ignore_errors=True)
            carry.clear()
        if not carry:
            carry.update({"audio_refined": set(), "analyses": {}, "joined": {},
                          "join_dir": tempfile.mkdtemp(prefix="aob-join-")})
        if jobs:
            carry["video"] = str(jobs[-1].get("content_video_id") or "")
        state = carry
    try:
        _render_jobs(jobs, state["audio_refined"], state["analyses"], state["joined"], state["join_dir"])
    finally:
        if carry is None:
            shutil.rmtree(state["join_dir"], ignore_errors=True)
    return len(jobs)


MUSIC_KEEP_MB = 150  # the most of a music video's clips kept on the machine at once


def get_source(job, source, joined, join_dir):
    """Fetch the job's source video to `source`, joining several uploaded clips first if needed."""
    info = job.get("source") or {}
    join = info.get("join")
    video_id = str(job.get("content_video_id") or "")
    color = None
    if (job.get("plan_snapshot") or {}).get("clipColor"):
        import director_color
        key = json.dumps(job["plan_snapshot"]["clipColor"], sort_keys=True)
        if joined.get(video_id + ":color") != key:  # another color: nothing made with the old one is used again
            for kept in ("", ":light", ":saved"):
                joined.pop(video_id + kept, None)
            joined[video_id + ":color"] = key
        # `graded`: the clips already carry it. A join without a grade is the untouched original, so it never gets color.
        if not (info.get("graded") and not join) and not (join and not join.get("grade")):
            color = director_color.fetch(job, lambda body: request(body, job["workerToken"], endpoint=ROOM_CUT_API), join_dir)
    elif joined.pop(video_id + ":color", None):
        for kept in ("", ":light", ":saved"):
            joined.pop(video_id + kept, None)
    if not join:
        if joined.get(video_id + ":light"):
            _same_file(joined[video_id + ":light"], source)
            return
        # The worker made this file for an earlier version and still has it: fetching it again kept two copies here.
        if not color and joined.get(video_id + ":saved") and joined[video_id + ":saved"] == _stored_as(info["url"]) and os.path.exists(joined.get(video_id) or ""):
            _same_file(joined[video_id], source)
            return
        from director_join import huge, seconds_of
        if video_id and huge(info["url"]):  # too big to keep here: the working copy is made while it arrives
            import director_color
            light = director_color.colored(info["url"], join_dir, color(info["url"]) if color else "")
            if seconds_of(light) < seconds_of(info["url"]) - 1:
                raise RuntimeError("The clip stopped arriving halfway.")
            joined[video_id + ":light"] = light
            _same_file(light, source)
            return
        download(info["url"], source)
        filters = color(source) if color else ""
        light = director_color.colored(source, join_dir, filters) if filters else lighter_copy(source, join_dir) if video_id else None
        if light:
            joined[video_id + ":light"] = light
            os.remove(source)
            _same_file(light, source)
        return
    if video_id not in joined:
        work = tempfile.mkdtemp(prefix="video-", dir=join_dir)
        if join.get("song"):
            # Music video (owner, 2026-12-19): every clip lined up with the song, cut on the beat,
            # with the song as the sound.
            from director_music import build_music_video
            from director_transcription import isolate_steps, run_isolated
            from director_join import fits
            local, room = [], MUSIC_KEEP_MB * 1_000_000
            for index, url in enumerate(join["parts"], start=1):
                # Files count toward the worker's memory. Clips past the limit are read over the network instead.
                size = fits(url, room)
                if size is None:
                    local.append(url)
                    continue
                room -= size
                local.append(os.path.join(work, f"part-{index:02d}"))
                download(url, local[-1])
            song = os.path.join(work, "song")
            download(join["song"], song)
            path = os.path.join(work, "joined-source.mp4")
            # Match grade (owner, 2026-12-21): the Higgsfield look, one learned LUT per clip.
            from director_grade import part_luts
            luts = part_luts(join.get("grade"), len(local), work) if join.get("grade") else None
            if luts and any(luts):
                print(f"Match grade on {sum(1 for l in luts if l)} of {len(luts)} clip(s).")
            report = build_music_video(local, song, path, work, luts, run_isolated if isolate_steps() else None)
            for done in [clip for clip in local if clip not in join["parts"]] + [song]:
                os.remove(done)
            takes = sum(1 for c in report["clips"] if c["kind"] == "take")
            print(f"Music video for {video_id}: {takes} synced take(s), {len(report['clips']) - takes} B-roll, "
                  f"{report['cuts']} cuts over {report['seconds']} s. {report['clips']}")
        else:
            from director_join import join_from_urls
            path = join_from_urls(list(join["parts"]), work, download, join.get("grade"), color)
            print(f"Joined {len(join['parts'])} clips into one source for {video_id}.")
        joined[video_id] = path  # kept even if saving it fails, so the next version doesn't build it again
    if not joined.get(video_id + ":saved"):
        upload(join["uploadUrl"], joined[video_id])
        joined[video_id + ":saved"] = _stored_as(join["uploadUrl"])
    _same_file(joined[video_id], source)


def _stored_as(url):
    """The file behind a signed address. A graded copy has a name of its own."""
    return urllib.parse.urlsplit(str(url)).path.rsplit("/", 1)[-1] or "?"


def _same_file(path, target):
    try:
        os.link(path, target)  # the same file under a second name: no second copy on a small disk
    except OSError:
        shutil.copyfile(path, target)


def lighter_copy(source, folder):
    """A working copy of one very large or HDR clip (4K phone footage), at the finished size and its own frame rate,
    made once for all three versions. None when the clip is small enough or the copy fails: the clip is used as it is."""
    import director_color
    import director_join
    bright = director_color.hdr(source)
    # A joined video lands a little over WORK_MB now and then: that is no reason to make it again.
    if os.path.getsize(source) <= director_join.WORK_MB * 1_250_000 and not bright:
        return None
    out = os.path.join(tempfile.mkdtemp(prefix="light-", dir=folder), "source.mp4")
    try:
        director_join.normalize(source, out, *director_join.display_size(source), None, director_join.seconds_of(source),
                                output_rate(source, 1.0))
        verify_length(source, out)
        before, after = os.path.getsize(source), os.path.getsize(out)
        if after < before or bright:
            print(f"Working copy of a large clip: {before // 1_000_000} MB to {after // 1_000_000} MB.")
            return out
    except (subprocess.SubprocessError, OSError, ValueError) as exc:
        print(f"Large clip used as it is: {failure_reason(exc)}")
    shutil.rmtree(os.path.dirname(out), ignore_errors=True)
    return None


def _render_jobs(jobs, audio_refined, analyses, joined, join_dir):
    settled = set()
    try:
        with heartbeat(jobs, settled):
            _render_each(jobs, settled, audio_refined, analyses, joined, join_dir)
    except Exception:
        raise
    except BaseException:
        # The worker is being stopped (a deploy or restart). Hand back every render not settled yet;
        # otherwise they sit as "rendering" until the three-hour limit.
        for left in jobs:
            if left["id"] in settled:
                continue
            try:
                request({"action": "fail", "jobId": left["id"], "error": "The render worker was restarted."}, left["workerToken"])
            except Exception as report_exc:
                print(f"Could not hand back {left['id']}: {report_exc}")
        raise


BAR_ROOM = 360  # with a story timeline on top, everything else starts under this


def _render_song(job, folder, analyses, join_dir):
    """A music video from the new Lab: cut and finished in one go by director_song, wide or tall."""
    import director_song
    out = os.path.join(folder, "render.mp4")
    report_stage(job, "analyzing")
    ask = lambda body: request(body, job["workerToken"], endpoint=ROOM_CUT_API, timeout=150)
    size = director_song.make(job, out, folder, analyses, join_dir, ask, download, lambda name: report_stage(job, name))
    print(f"Verified {verify_render(out, expect_audio=True, size=size)} decoded frames for job {job['id']}.")
    report_stage(job, "uploading")
    upload(job["output"]["uploadUrl"], out)
    report_result({"action": "complete", "jobId": job["id"], "outputPath": job["output"]["path"]}, job["workerToken"])


def _render_each(jobs, settled, audio_refined, analyses, joined, join_dir):
    import director_story
    from director_join import clips_of
    failures = 0
    for job in jobs:
        jid = job["id"]
        try:
            with memory_guard(), tempfile.TemporaryDirectory(prefix="aob-director-") as td:
                source = os.path.join(td, "source.mp4")
                output = os.path.join(td, "render.mp4")
                if _is_music(job) and (job.get("plan_snapshot") or {}).get("room"):
                    _render_song(job, td, analyses, join_dir)
                    settled.add(jid)
                    continue
                report_stage(job, "analyzing")
                get_source(job, source, joined, join_dir)
                video_id = str(job.get("content_video_id") or "")
                analysis, footage = None, None
                try:
                    import director_cloud
                    if video_id not in analyses:
                        analyses[video_id] = director_cloud.footage_analysis(source)
                    analysis, footage = analyses[video_id]
                except Exception as cloud_exc:
                    print(f"Cloud additions unavailable: {str(cloud_exc)[:200]}")
                job["_analysis"] = analysis
                job["_lyric_cues"] = analyses.get(video_id + ":lyrics")
                import director_room
                room = director_room.is_room(job)
                if video_id and video_id not in audio_refined and not room:
                    audio_refined.add(video_id)
                    try:
                        from director_transcription import transcribe_audio
                        report_stage(job, "transcribing")
                        audio = transcribe_audio(source, sung=True) if _is_music(job) else transcribe_audio(source)
                        lyrics = str((job.get("source") or {}).get("lyrics") or "")
                        if lyrics:
                            from director_transcription import lyric_cues
                            timed = lyric_cues(audio.get("words", []), lyrics)
                            if timed:
                                # Kept here too: when the AI's second look fails, his own words still go on screen.
                                analyses[video_id + ":lyrics"] = job["_lyric_cues"] = timed
                                audio = {**audio, "cues": timed, "transcript": " ".join(lyrics.split())[:12000]}
                                print(f"Captions use the typed lyrics: {len(timed)} timed lines.")
                        report_stage(job, "directing")
                        pictures = {} if _is_music(job) else director_story.whole_video(source, clips_of(joined.get(video_id)))  # a song sets its own shots
                        refined = request({
                            **pictures,
                            "action": "audio-refine",
                            "jobId": jid,
                            "transcript": audio.get("transcript", ""),
                            "signals": {**audio.get("signals", {}), **({"footage": footage} if footage else {})},
                            "cues": audio.get("cues", []),
                        }, job["workerToken"], endpoint=AI_DIRECTOR_API, timeout=170)  # a long answer needs about 2 minutes
                        versions = refined.get("versions", [])
                        if len(versions) == 3:
                            for sibling in jobs:
                                if str(sibling.get("content_video_id") or "") == video_id:
                                    index = int(sibling.get("version_index", 0))
                                    if 0 <= index < len(versions):
                                        sibling["plan_snapshot"] = versions[index]
                            print(f"Audio-aware Director refinement completed for {video_id}: {len(audio.get('cues', []))} timed caption cues.")
                    except Exception as audio_exc:
                        print(f"Audio refinement unavailable for {video_id}; continuing with visual plan: {str(audio_exc)[:240]}")
                render_source, moments = source, None
                if room:
                    from director_transcription import transcribe_audio
                    report_stage(job, "transcribing")
                    heard = transcribe_audio(source) if _has_audio_stream(source) else {}
                    report_stage(job, "directing")
                    ask = lambda body: request(body, job["workerToken"], endpoint=ROOM_CUT_API, timeout=150)
                    director_room.direct(job, source, heard, clips_of(joined.get(video_id)), ask)
                    report_stage(job, "cutting")
                    render_source = moments = director_room.cut(job, source, td, heard.get("words") or [], analysis)
                if not _is_music(job) and director_story.placed(job.get("plan_snapshot")):
                    import director_cloud
                    report_stage(job, "cutting")
                    moments = director_cloud.arrange_cut(job, source, td, analysis)
                    render_source = moments or source
                if not moments and not _is_music(job) and director_story.wants(job.get("plan_snapshot"))["seconds"]:
                    import director_cloud
                    report_stage(job, "cutting")
                    moments = director_cloud.story_cut(job, source, td, analysis)
                    render_source = moments or source
                hook_word = str((job.get("plan_snapshot") or {}).get("hookWord") or "").strip()[:24]
                if str((job.get("plan_snapshot") or {}).get("hookFx") or "").lower() == "behind" and analysis and director_story.wants(job.get("plan_snapshot"))["framing"] != "whole":
                    report_stage(job, "effects")
                    behind = director_cloud.real_behind(render_source, hook_word, td, job.get("_analysis") or analysis, _brand_colors(job))
                    if behind:
                        render_source, job["_behind_source"] = behind, True
                # A music video keeps every frame: cutting pauses would pull the picture off the song.
                if analysis and not moments and not _is_music(job):
                    report_stage(job, "cutting")
                    render_source = director_cloud.pause_cut(job, render_source, td, analysis)
                report_stage(job, "rendering")
                render(render_source, output, job, td)
                if room and job.get("_missed"):
                    director_room.tell_missed(job, ask)
                frames = verify_render(output, expect_audio=_has_audio_stream(source))
                verify_length(render_source, output)
                print(f"Verified {frames} decoded frames for job {jid}.")
                report_stage(job, "uploading")
                upload(job["output"]["uploadUrl"], output)
                if analysis:
                    director_cloud.upload_resolve(job, analysis, source, upload)
                report_result({"action": "complete", "jobId": jid, "outputPath": job["output"]["path"]}, job["workerToken"])
                print(f"Completed treatment {job.get('version_index')} for job {jid}")
        except Exception as exc:
            message = failure_reason(exc)
            try:
                # Out of memory ends the same way every time, so it is not put back in line.
                report_result({"action": "fail", "jobId": jid, "error": message, **({"final": True} if isinstance(exc, OutOfRoom) else {})}, job["workerToken"])
            except Exception as report_exc:
                print(f"Could not report failure for {jid}: {report_exc}")
            print(f"Treatment {jid} failed: {message}")
            failures += 1
        settled.add(jid)
    if failures:
        raise RuntimeError(f"{failures} Director treatment(s) failed; failed jobs were returned to the retry queue when attempts remain.")


if __name__ == "__main__":
    import sys
    if "--loop" in sys.argv or os.getenv("DIRECTOR_WORKER_LOOP") == "1":
        import director_cloud
        director_cloud.loop(lambda: main(_CARRY), request, upload)
    else:
        main()

