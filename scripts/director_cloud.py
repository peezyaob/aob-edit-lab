"""Cloud worker additions for the AI Director renderer (owner, 2026-12-18).

- Footage analysis (MediaPipe faces, OpenCV shots, FFmpeg pauses/loudness, Librosa hits) that the
  Director reads during audio-refine and the renderer uses for caption placement.
- Real "Behind the head" (MediaPipe cut-out) instead of the high-on-frame approximation.
- DaVinci Resolve timeline (FCPXML) uploaded once per video.
- Paid effects runner: only jobs the owner confirmed at a shown price (aob-ai-director fx-confirm).
- Loop mode: checks the queue every DIRECTOR_POLL_SECONDS instead of a GitHub schedule.

Every piece is optional. If the worker package or a model is missing, the renderer behaves
exactly as before.
"""
from __future__ import annotations

import base64
import multiprocessing
import os
import pathlib
import signal
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

WORKER_DIR = pathlib.Path(__file__).resolve().parent.parent / "worker"
if WORKER_DIR.exists() and str(WORKER_DIR) not in sys.path:
    sys.path.insert(0, str(WORKER_DIR))


def _on(name: str, default: str = "1") -> bool:
    return os.getenv(name, default).strip().lower() not in ("0", "false", "no", "")


def _analyze(source: str):
    from aob_worker.analyze import analyze
    return analyze(source)


def footage_analysis(source: str):
    """(analysis dict, Director signal dict) or (None, None) when unavailable."""
    if not _on("DIRECTOR_ANALYSIS"):
        return None, None
    try:
        from director_transcription import isolate_steps, run_isolated
        a = run_isolated(_analyze, source) if isolate_steps() else _analyze(source)
    except Exception as exc:  # analysis must never block a render
        print(f"Footage analysis unavailable: {str(exc)[:200]}")
        return None, None
    face = (a.get("face") or {}).get("median") or {}
    audio = a.get("audio") or {}
    signals = {
        "captionBand": (a.get("captionZone") or {}).get("band"),
        "faceCoverage": face.get("coverage"),
        "faceCenterX": face.get("centerX"),
        "faceCenterY": face.get("centerY"),
        "shotChanges": len(a.get("shots") or []),
        "pauseSecondsCuttable": (a.get("hints") or {}).get("secondsCut"),
        "emphasisHits": (a.get("hints") or {}).get("zoomAt") or [],
        "bpm": audio.get("bpm"),
        "lufs": (a.get("loudness") or {}).get("lufs"),
        "behindHeadPossible": bool((a.get("hints") or {}).get("behindHeadPossible")),
    }
    print(f"Footage analysis: face {signals['faceCoverage']}, captions {signals['captionBand']}, "
          f"{len(signals['emphasisHits'])} hits, {signals['shotChanges']} shot changes.")
    return a, signals


def caption_placement(analysis):
    """(ASS alignment, MarginV on a 1920-high frame) from the measured caption zone, or None.

    Captions stay in the lower part of the frame (the top belongs to the hook text) but are lifted
    above Instagram's bottom buttons. Only when the face sits so low that it would be covered do
    they move to the top.
    """
    zone = (analysis or {}).get("captionZone") or {}
    face = ((analysis or {}).get("face") or {}).get("median") or {}
    if not zone:
        return None
    low_face = face and (face.get("y", 0) + face.get("h", 0)) > 0.74
    if low_face and zone.get("band") == "above-face":
        return 8, int(1920 * float(zone.get("yTop", 0.11))) + 260  # under the hook area
    if zone.get("band") in ("below-face", "lower-third", "lower-middle"):
        return 2, int(1920 * (1 - float(zone.get("yBottom", 0.78))))
    return 2, int(1920 * (1 - 0.78))  # just above Instagram's bottom buttons


# ---- Pause removal (Phase C, owner 2026-12-19) ----
KEEP_PAUSES_WORDS = ("authentic pause", "keep pause", "natural pause", "retain pause", "keep the pauses")


def _keep_pauses(plan: dict) -> bool:
    """Raw treatments and plans that ask to keep pauses are never tightened."""
    if str(plan.get("renderFamily") or "").lower() == "raw":
        return True
    if isinstance(plan.get("recipe"), dict):
        # An exact recipe decides: calm pacing keeps every pause, steady and fast cut them.
        from director_recipe import keeps_pauses
        return keeps_pauses(plan)
    text = " ".join(str(plan.get(k) or "") for k in ("pacing", "transitions", "sound")).lower()
    text += " " + " ".join(str(x) for x in (plan.get("editorInstructions") or [])).lower()
    return any(w in text for w in KEEP_PAUSES_WORDS)


def remap_time(t: float, keep: list) -> float:
    """Where time t of the original clip lands after the cuts (a cut moment snaps to the next kept part)."""
    out, later = 0.0, []
    for a, b in keep:  # the parts may play in another order than they were filmed in
        if a <= t <= b:
            return round(out + (t - a), 3)
        if t < a:
            later.append((a, out))
        out += b - a
    return round(min(later)[1] if later else out, 3)


def remap_span(a: float, b: float, keep: list) -> tuple[float, float]:
    """Where a..b lands. When parts changed places, only the piece inside one part counts: the rest plays somewhere else."""
    if keep != sorted(keep):
        c, d = max(keep, key=lambda k: min(b, k[1]) - max(a, k[0]))
        a, b = max(a, c), min(b, d)
        if b <= a:
            return 0.0, 0.0
        start = remap_time((a + b) / 2, keep) - (b - a) / 2  # the middle is in that part only, also where two parts touch
        return round(start, 3), round(start + b - a, 3)
    return remap_time(a, keep), remap_time(b, keep)


def _remap_plan(plan: dict, keep: list) -> dict:
    plan = dict(plan)
    cues = []
    for c in plan.get("captionCues") or []:
        try:
            a, b = remap_span(float(c["start"]), float(c["end"]), keep)
        except (KeyError, TypeError, ValueError):
            continue
        if b - a >= 0.08:  # a line spoken entirely inside a cut pause would be empty; drop it
            cues.append({**c, "start": a, "end": b})
    if plan.get("captionCues") is not None:
        plan["captionCues"] = sorted(cues, key=lambda c: c["start"])
    moments = []
    for m in plan.get("moments") or []:
        try:
            a, b = remap_span(float(m["at"]), float(m["until"]), keep)
        except (KeyError, TypeError, ValueError):
            continue
        if keep != sorted(keep) and b > a:  # one that now lands on the opening title waits for it
            a = max(a, 1.5)
        if b - a >= 1.0:
            moments.append({**m, "at": a, "until": b})
    if plan.get("moments") is not None:
        # A graphic that lost its moment goes with it. Left in `visuals`, it would come up at some other time without its words.
        shows = lambda rows: {str(m.get("visual") or "").lower() for m in rows if isinstance(m, dict)}
        gone = shows(plan["moments"]) - shows(moments)
        if gone and isinstance(plan.get("visuals"), list):
            plan["visuals"] = [v for v in plan["visuals"] if str(v).lower() not in gone]
        plan["moments"] = sorted(moments, key=lambda m: m["at"])
    if isinstance(plan.get("story"), dict):  # the chapters of the story timeline move with the footage
        rows = []
        for c in plan["story"].get("chapters") or []:
            try:
                rows.append({**c, "at": remap_time(float(c["at"]), keep)})
            except (KeyError, TypeError, ValueError):
                continue
        plan["story"] = {**plan["story"], "chapters": rows}
    total = sum(b - a for a, b in keep)
    for key in ("edits", "animations"):  # zooms, flashes, shakes and popped words follow the words they were set for
        if not isinstance(plan.get(key), list):
            continue
        rows = []
        for x in plan[key]:
            try:
                a0, b0 = float(x["at"]), float(x["until"])
            except (KeyError, TypeError, ValueError):
                continue
            a, b = remap_span(a0, b0, keep)
            if b - a < 0.02:  # all of it was in a cut pause
                continue
            b = min(total, max(b, a + min(0.3, b0 - a0)))  # a flash or shake clipped by a cut still shows
            rows.append({**x, "at": a, "until": round(b, 3)})
        plan[key] = rows
    return plan


def _keep_only(render_source: str, keep: list, tempdir: str, name: str, soft: bool = False) -> str:
    """A copy with only these parts, joined. `soft`: 30 ms of fade at each cut, so sound cut mid-noise doesn't click.

    One part at a time. With all of them in one FFmpeg run, the pictures of later parts piled up in memory while the first
    was still being written: 18 parts of a 272 second vlog ran a 16 GB machine out of memory (2026-12-26)."""
    from director_join import cut_rate, has_audio
    sound, files, rate = has_audio(render_source), [], cut_rate(sum(b - a for a, b in keep))
    for i, (a, b) in enumerate(keep):
        part, long = os.path.join(tempdir, f"keep-{i:02d}.mov"), b - a
        cmd = ["ffmpeg", "-nostdin", "-y", "-v", "error", "-threads", "2", "-ss", f"{a:.3f}", "-i", render_source, "-t", f"{long:.3f}", "-map", "0:v:0"]
        if sound:
            fades = f",afade=t=in:d=0.03,afade=t=out:st={max(0.0, long - 0.03):.3f}:d=0.03" if soft else ""
            cmd += ["-map", "0:a:0", "-af", f"aresample=48000:async=1:first_pts=0,apad=whole_dur={long:.3f},atrim=end={long:.3f}{fades}", "-c:a", "pcm_s16le"]
        cmd += ["-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "18", *rate, "-video_track_timescale", "15360", part]
        subprocess.run(cmd, check=True, timeout=600, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        files.append(part)
    listing, out = os.path.join(tempdir, "keep.txt"), os.path.join(tempdir, name)
    with open(listing, "w", encoding="utf-8") as f:
        f.write("".join(f"file '{p}'\n" for p in files))
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listing, "-c:v", "copy", *(["-c:a", "aac", "-b:a", "192k"] if sound else []),
                    "-movflags", "+faststart", out], check=True, timeout=600, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    for p in files:
        os.remove(p)
    if not os.path.exists(out) or os.path.getsize(out) < 10_000:
        raise RuntimeError("the shorter copy is empty")
    return out


def story_cut(job: dict, source: str, tempdir: str, analysis) -> str | None:
    """The best moments, at the length the creator picked. None when none was picked or the video is short enough already."""
    import director_story
    plan = job.get("plan_snapshot") or {}
    if not director_story.wants(plan)["seconds"]:
        return None
    try:
        from render_director_jobs import probe_duration
        keep = director_story.best_moments(plan, probe_duration(source), analysis)
        if not keep:
            return None
        out = _keep_only(source, keep, tempdir, "moments.mp4", soft=True)
    except Exception as exc:
        print(f"Best moments cut skipped: {str(exc)[:200]}")
        return None
    job["plan_snapshot"], job["_analysis"], job["_keep"] = _remap_plan(plan, keep), director_story.cut_analysis(analysis, keep), keep
    print(f"Best moments: {sum(b - a for a, b in keep):.1f}s in {len(keep)} parts.")
    return out


def arrange_cut(job: dict, source: str, tempdir: str, analysis) -> str | None:
    """Every part where the Director placed it, and clips without talking over the voice. None when nothing moves or it can't be
    done: the clips then play in the order they were uploaded, as before."""
    import director_story
    plan = job.get("plan_snapshot") or {}
    try:
        from render_director_jobs import probe_duration
        duration = probe_duration(source)
        show, _ = director_story.cutaways(plan, duration)
        order = director_story.playing_order(plan, duration)
        if not show and not order:
            return None
        pauses = None
        if _on("DIRECTOR_PAUSE_CUTS") and analysis and not _keep_pauses(plan):
            pauses = [[float(a), float(b)] for a, b in (analysis.get("keep") or []) if float(b) > float(a)]
            pauses = pauses if 2 <= len(pauses) <= 80 else None
        keep = director_story.keep_with_cutaways(plan, duration, analysis, pauses)
        keep = director_story.arrange(keep, order)
        out = director_story.lay_cutaways(source, keep, show, tempdir, "arranged.mp4") if show else _keep_only(source, keep, tempdir, "arranged.mp4", soft=True)
    except Exception as exc:
        print(f"Placing the clips skipped: {str(exc)[:200]}")
        return None
    job["plan_snapshot"], job["_analysis"], job["_keep"] = _remap_plan(plan, keep), director_story.cut_analysis(analysis, keep), keep
    print(f"Clips placed: {'a new order' if keep != sorted(keep) else 'upload order'}, {len(show)} cutaway(s) over the voice, {sum(b - a for a, b in keep):.1f}s in {len(keep)} parts.")
    return out


def pause_cut(job: dict, render_source: str, tempdir: str, analysis) -> str:
    """Cut long pauses from this treatment's source and re-time its captions, visual moments, edits and animations.

    Returns the source to render (the tightened copy, or the original when nothing should be cut).
    Never raises: any problem leaves the render exactly as before.
    """
    if not _on("DIRECTOR_PAUSE_CUTS") or not analysis:
        return render_source
    plan = job.get("plan_snapshot") or {}
    keep = [[float(a), float(b)] for a, b in (analysis.get("keep") or []) if float(b) > float(a)]
    cut = float((analysis.get("hints") or {}).get("secondsCut") or 0)
    if _keep_pauses(plan) or len(keep) < 2 or len(keep) > 80 or cut < 0.5:
        return render_source
    try:
        out = _keep_only(render_source, keep, tempdir, "tightened.mp4")
    except Exception as exc:
        print(f"Pause removal skipped: {str(exc)[:200]}")
        return render_source
    job["plan_snapshot"] = _remap_plan(plan, keep)
    print(f"Pause removal: cut {cut:.1f}s of dead air across {len(keep) - 1} gap(s).")
    return out


def real_behind(source: str, hook: str, tempdir: str, analysis, colors=None) -> str | None:
    """Source copy with the hook word truly behind the head, or None to keep the old effect."""
    if not hook or not _on("DIRECTOR_REAL_BEHIND"):
        return None
    if not ((analysis or {}).get("hints") or {}).get("behindHeadPossible"):
        return None
    try:
        from aob_worker.behind import behind_the_head
        out = os.path.join(tempdir, "source_behind.mp4")
        args = (source, hook, out, 0.2, 3.2, *(["0x" + colors["pop"]] if colors else []))
        from director_transcription import isolate_steps, run_isolated
        # In its own process: the head-masking model otherwise keeps about 0.5 GB for the whole render.
        run_isolated(behind_the_head, *args) if isolate_steps() else behind_the_head(*args)
        return out if os.path.getsize(out) > 10_000 else None
    except Exception as exc:
        print(f"Real behind-the-head unavailable; using the standard effect: {str(exc)[:200]}")
        return None


def upload_resolve(job: dict, analysis, source: str, upload_fn) -> None:
    resolve = (job.get("output") or {}).get("resolve")
    if not resolve or not analysis:
        return
    try:
        from aob_worker.resolve_export import write_fcpxml
        info, plan = job.get("source") or {}, job.get("plan_snapshot") or {}
        # Named like the clip the Lab hands out (a .mov stays a .mov); the working copy here is always source.mp4.
        ext = pathlib.Path(urllib.parse.urlsplit(str(info.get("url") or "")).path).suffix.lower() or pathlib.Path(source).suffix or ".mp4"
        # Cut only what the render cuts: a music video, and a plan that keeps its pauses, stay whole.
        if job.get("_keep"):
            analysis = {**analysis, "keep": job["_keep"]}
        elif info.get("music") or _keep_pauses(plan):
            analysis = {**analysis, "keep": None}
        out = os.path.join(os.path.dirname(source), "resolve.fcpxml")
        hook = str(plan.get("hookWord") or "") or None
        write_fcpxml(analysis, source, out, hook=hook, media_uri=f"file:///AOB/aob-source{ext}",
                     title=str(info.get("title") or "AOB Reel")[:80])
        upload_fn(resolve["uploadUrl"], out, "application/xml")
        print("DaVinci Resolve timeline uploaded.")
    except Exception as exc:
        print(f"Resolve timeline skipped: {str(exc)[:200]}")


def _segment_data_uri(source_url: str, start: float, seconds: int, tempdir: str) -> str:
    """Cut exactly the paid seconds at 720p so the provider bills only what was quoted."""
    out = os.path.join(tempdir, "fx_in.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "quiet", "-ss", str(start), "-t", str(seconds), "-i", source_url,
                    "-vf", "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-an", out], check=True, timeout=300)
    data = pathlib.Path(out).read_bytes()
    if len(data) > 14 * 1024 * 1024:
        raise RuntimeError("Clip piece is too large to send; pick fewer seconds.")
    return "data:video/mp4;base64," + base64.b64encode(data).decode()


def _check_video(path, seconds):
    duration = float(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=duration", "-of", "csv=p=0", str(path)], timeout=30))
    if not abs(duration - seconds) <= 0.12:
        raise ValueError("Video timing differs from the requested excerpt.")


def run_fx_batch(request_fn, upload_fn) -> int:
    """Run confirmed paid effects. Never retries a paid call on its own."""
    claimed = request_fn({"action": "fx-claim"})
    jobs = claimed.get("jobs", [])
    for job in jobs:
        jid, token = job["id"], job["workerToken"]
        charged, task, step = False, "", "read the clip"
        try:
            from aob_worker.paid_fx import execute_confirmed
            with tempfile.TemporaryDirectory(prefix="aob-fx-") as td:
                start = float(job.get("start_seconds") or 0)
                if job["provider"] == "runway" and job["model"] == "aleph2":
                    src = _segment_data_uri(job["source"]["url"], start, int(job["seconds"]), td)
                elif job["provider"] == "runway":
                    src = None  # text to video: no input clip
                else:
                    if job["provider"] != "higgsfield":
                        raise ValueError("Unsupported provider")
                    seconds = int(job["seconds"])
                    if not 1 <= seconds <= 30 or not start >= 0:
                        raise ValueError("Invalid clip range")
                    src = _segment_data_uri(job["source"]["url"], start, seconds, td)
                    _check_video(os.path.join(td, "fx_in.mp4"), seconds)
                charged = True  # from here a provider may bill even if a later step fails
                step = "make the effect"
                url, task = execute_confirmed(job, src)
                step = "download the result"
                out = os.path.join(td, "fx_out.mp4")
                with urllib.request.urlopen(url, timeout=300) as r, open(out, "wb") as f:
                    f.write(r.read())
                if job["provider"] == "higgsfield":
                    step = "match the result to your timing"
                    _check_video(out, seconds)
                    step = "put your original sound back"
                    restored = os.path.join(td, "restored.mp4")
                    subprocess.run(["ffmpeg", "-y", "-v", "quiet", "-i", out,
                        "-ss", str(start), "-i", job["source"]["url"], "-t", str(seconds),
                        "-map", "0:v:0", "-map", "1:a:0?", "-c:v", "copy", "-c:a", "aac",
                        "-movflags", "+faststart", restored], check=True, timeout=300)
                    out = restored
                step = "save the result"
                upload_fn(job["output"]["uploadUrl"], out)
                request_fn({"action": "fx-complete", "jobId": jid, "outputPath": job["output"]["path"],
                            "providerTask": task}, token)
                print(f"Paid effect {jid} done ({job['provider']} {job['model']}, ${job['quote_usd']}).")
        except Exception as exc:
            if type(exc).__name__ == "Blocked":
                charged = False  # stopped before any provider call
            elif task:
                # The provider finished, so it may have billed. Keep its number so the result can be found, not paid for twice.
                exc = RuntimeError(f"The effect was made but we could not {step}. You may have been charged. Don't pay again yet: the result can be looked up as {task}.")
            elif not charged and isinstance(exc, (subprocess.CalledProcessError, subprocess.TimeoutExpired)):
                exc = RuntimeError("Could not read the clip.")  # the real message holds a private link
            elif job["provider"] == "higgsfield":
                exc = RuntimeError("Video preparation or generation failed. Check timing and provider status.")
            print(f"Paid effect {jid} failed: {str(exc)[:300]}")
            try:
                request_fn({"action": "fx-fail", "jobId": jid, "error": str(exc)[:450], "charged": charged, "providerTask": task}, token)
            except Exception as report_exc:
                print(f"Could not report effect failure: {report_exc}")
    return len(jobs)


def _stop(*_args) -> None:
    """A deploy or restart sends SIGTERM. Leave through SystemExit so temp files go and jobs are handed back."""
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    # Analysis and transcription run in a child process, and leaving waits for it. End it, or the host's
    # stop limit runs out before any job is handed back.
    for child in multiprocessing.active_children():
        child.terminate()
    sys.exit(143)


SWEEP_SECONDS = 120


def loop(render_batch, request_fn, upload_fn) -> None:
    """Always-on cloud worker: check the queue, work, wait, repeat."""
    poll = max(10, int(os.getenv("DIRECTOR_POLL_SECONDS", "20")))
    signal.signal(signal.SIGTERM, _stop)
    swept = None
    print(f"AOB render worker running; checking the queue every {poll}s.")
    while True:
        worked = False
        try:
            q = request_fn({"action": "preflight"}).get("queue", {})
            # This worker is idle here, so a job still marked rendering may have been lost with an earlier
            # worker. Only a claim takes lost jobs back (after three silent hours), so ask now and then even
            # when nothing is queued; before, a lost job waited until another video was uploaded.
            lost = int(q.get("rendering", 0)) > 0 and (swept is None or time.monotonic() - swept >= SWEEP_SECONDS)
            if int(q.get("queued", 0)) > 0 or lost:
                swept = time.monotonic()
                try:
                    worked = bool(render_batch())
                except Exception as exc:
                    print(f"Render batch finished with errors: {str(exc)[:300]}")
            if int(q.get("fxConfirmed", 0)) > 0:
                # A paid effect may already be charged, and it is never retried. Let it finish, then stop.
                asked = []
                signal.signal(signal.SIGTERM, lambda *_: asked.append(True))
                try:
                    run_fx_batch(request_fn, upload_fn)
                finally:
                    signal.signal(signal.SIGTERM, _stop)
                    if asked:
                        _stop()
        except Exception as exc:
            print(f"Queue check failed; retrying: {str(exc)[:200]}")
        # One video done: look for the next right away (owner, 2027-01-01). Only an empty line or a failure waits.
        if not worked:
            time.sleep(poll)
