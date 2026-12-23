#!/usr/bin/env python3
"""Synthetic-only regression test for the AI Director FFmpeg renderer."""
import hashlib
import importlib.util
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
os.environ["DIRECTOR_RENDER_URL"] = "https://example.invalid/functions/v1/aob-director-render"
os.environ["DIRECTOR_RENDER_TOKEN"] = "synthetic-test-token"
os.environ.setdefault("DIRECTOR_AUTO_CAPTIONS", "0")
os.environ.setdefault("DIRECTOR_SCENE_TRANSITIONS", "0")
spec = importlib.util.spec_from_file_location("render_director_jobs", ROOT / "scripts" / "render_director_jobs.py")
renderer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(renderer)


def assert_director_plan_fields(tempdir):
    plan = {
        "captionStyle": "bold gold uppercase captions at top in a solid box",
        "captionCues": [{"start": 0.2, "end": 1.1, "text": "A synthetic caption"}],
        "editorInstructions": ["Use a monochrome treatment for the opening."],
    }
    filter_value = renderer._caption_filter(plan, tempdir, 0)
    if not filter_value or "subtitles=" not in filter_value:
        raise AssertionError("Director caption styling did not produce a subtitle filter")
    ass_path = pathlib.Path(tempdir) / "captions.ass"
    ass = ass_path.read_text(encoding="utf-8")
    for expected in ("&H00559AB8", ",-1,0,3,0,1,8,", "A SYNTHETIC CAPTION"):
        if expected not in ass:
            raise AssertionError(f"Caption treatment did not apply {expected!r}")
    direction = renderer._direction_text(plan)
    if "monochrome" not in direction:
        raise AssertionError("Director editorInstructions were not passed to render guidance")
    print("PASS: Director caption style and executable editor guidance are consumed.")


def assert_timed_visual_moments(tempdir):
    hook = renderer._write_text(tempdir, "hook_test.txt", "TEST")
    timed = renderer._visual_filters(["statement", "step"], tempdir, hook, 0,
                                     [{"at": 4.2, "until": 7.5, "visual": "statement"},
                                      {"at": 0.5, "until": 30, "visual": "step"},
                                      {"at": "x", "until": 9, "visual": "statement"}])
    joined = "\n".join(timed)
    if "between(t,4.20,7.50)" not in joined:
        raise AssertionError("Timed Director moment did not set the visual's window")
    if "between(t,0.50,30.00)" in joined or "gte(t,2)" not in joined:
        raise AssertionError("An over-long moment was not ignored, or the default start was lost")
    plain = "\n".join(renderer._visual_filters(["statement"], tempdir, hook, 0))
    if "gte(t,2)" not in plain or "between(" in plain:
        raise AssertionError("Visuals without moments changed behavior")
    print("PASS: Director moments time each visual; plans without moments render as before.")


def assert_progress_never_blocks():
    calls = []
    original = renderer.request
    def fake(payload, token=None, endpoint=None):
        calls.append(payload)
        if payload.get("stage") == "cutting":
            raise RuntimeError("network down")
        return {"ok": True}
    renderer.request = fake
    try:
        job = {"id": "00000000-0000-0000-0000-000000000001", "workerToken": "lease"}
        renderer.report_stage(job, "analyzing")
        renderer.report_stage(job, "cutting")  # a failed progress update must not raise
    finally:
        renderer.request = original
    if [c["stage"] for c in calls] != ["analyzing", "cutting"] or any(c["action"] != "stage" for c in calls):
        raise AssertionError("Progress updates were not sent as job-scoped stage actions")
    print("PASS: render progress is reported per step and a failed update never blocks the render.")


def assert_failure_reason():
    killed = subprocess.CalledProcessError(-9, ["ffmpeg", "-y", "-i", "x" * 900], stderr=b"frame= 10\n")
    note = renderer.failure_reason(killed)
    if not note.startswith("ffmpeg was stopped by SIGKILL (usually out of memory)"):
        raise AssertionError(f"An out-of-memory stop is not named first: {note!r}")
    failed = subprocess.CalledProcessError(1, ["ffmpeg", "-i", "x" * 900], stderr=b"banner\nline\n[Parsed_crop_1] Invalid too big or non positive size\n")
    note = renderer.failure_reason(failed)
    if "status 1" not in note or "Invalid too big" not in note or "xxxx" in note or len(note) > 450:
        raise AssertionError(f"The ffmpeg reason is missing or the command was kept: {note!r}")
    if renderer.failure_reason(ValueError("plain")) != "plain":
        raise AssertionError("Other errors should pass through unchanged")
    print("PASS: a failed render records ffmpeg's own reason (exit status, signal, last error lines), not the command.")


def assert_render_budget():
    import director_join
    real = director_join.display_size
    saved = os.environ.pop("DIRECTOR_FINAL_PRESET", None)
    try:
        director_join.display_size = lambda path: (3840, 2160)
        preset, limit = renderer.render_budget("x", 95.0)
        if preset != "veryfast" or limit != 5400:
            raise AssertionError(f"A 95s 4K source should encode fast with the 90-minute cap: {preset}, {limit}")
        director_join.display_size = lambda path: (1080, 1920)
        preset, limit = renderer.render_budget("x", 30.0)
        if preset != "medium" or limit != 1800:
            raise AssertionError(f"A short 1080p source should keep medium and 30 minutes: {preset}, {limit}")
        if renderer.render_budget("x", 120.0)[1] != 2400:
            raise AssertionError("The limit must grow with the clip's length")
        director_join.display_size = lambda path: (3840, 2160)
        if renderer.render_budget("x", 900.0)[1] != 5400:
            raise AssertionError("The limit must stop at 90 minutes, inside the two-hour lease")
        os.environ["DIRECTOR_FINAL_PRESET"] = "slow"
        if renderer.render_budget("x", 95.0)[0] != "slow":
            raise AssertionError("DIRECTOR_FINAL_PRESET must override the automatic preset")
    finally:
        director_join.display_size = real
        os.environ.pop("DIRECTOR_FINAL_PRESET", None)
        if saved is not None:
            os.environ["DIRECTOR_FINAL_PRESET"] = saved
    print("PASS: heavy sources encode at veryfast; limits run from 30 to 90 minutes with the clip's length.")


def assert_run_encode():
    import time
    started = time.monotonic()
    try:
        renderer.run_encode(["sleep", "30"], 60, 10, stall=2, poll=0.2)
    except renderer.EncodeStopped as exc:
        if "no progress for 2s" not in str(exc) or time.monotonic() - started > 10:
            raise AssertionError(f"A stalled encode should stop quickly with a clear reason: {exc}")
    else:
        raise AssertionError("A stalled encode was not stopped")
    if shutil.which("ffmpeg"):
        with tempfile.TemporaryDirectory() as td:
            out = os.path.join(td, "ok.mp4")
            renderer.run_encode(["ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30:duration=2",
                                 "-c:v", "libx264", "-preset", "ultrafast", out], 120, 2, stall=30, poll=0.2)
            if not os.path.getsize(out) > 1000:
                raise AssertionError("A working encode should write its output")
            try:
                renderer.run_encode(["ffmpeg", "-y", "-f", "lavfi", "-re", "-i", "testsrc=size=320x240:rate=30:duration=30",
                                     "-c:v", "libx264", "-preset", "ultrafast", out], 2, 30, stall=20, poll=0.2)
            except renderer.EncodeStopped as exc:
                if "past its 2s limit" not in str(exc) or "%" not in str(exc):
                    raise AssertionError(f"The hard limit should say how far the encode got: {exc}")
            else:
                raise AssertionError("An encode past its limit was not stopped")
            try:
                renderer.run_encode(["ffmpeg", "-y", "-i", os.path.join(td, "missing.mp4"), out], 60, 2, stall=20, poll=0.2)
            except subprocess.CalledProcessError as exc:
                if "missing.mp4" not in renderer.failure_reason(exc):
                    raise AssertionError(f"A failed encode should keep ffmpeg's own reason: {renderer.failure_reason(exc)}")
            else:
                raise AssertionError("A failed encode did not raise")
    print("PASS: encodes stop on a stall or the hard limit with how far they got; failures keep ffmpeg's reason.")


def assert_one_job_claims():
    calls, rendered = [], []
    real_request, real_render, real_limit = renderer.request, renderer._render_jobs, renderer.CLAIM_LIMIT
    video = {"n": "v1"}

    def fake_request(payload, *args, **kwargs):
        calls.append(payload)
        return {"jobs": [{"id": f"j{len(calls)}", "content_video_id": video["n"], "version_index": len(calls) - 1}]}

    def fake_render(jobs, audio_refined, analyses, joined, join_dir, refined):
        rendered.append((jobs[0]["id"], join_dir))
        analyses.setdefault(jobs[0]["content_video_id"], ("analysis", None))
        refined.setdefault(jobs[0]["content_video_id"], ["a", "b", "c"])

    renderer.request, renderer._render_jobs, renderer.CLAIM_LIMIT = fake_request, fake_render, 1
    carry = {}
    try:
        renderer.main(carry)
        renderer.main(carry)
        if [c.get("limit") for c in calls] != [1, 1]:
            raise AssertionError(f"The worker must ask for one job per claim: {calls}")
        if rendered[0][1] != rendered[1][1] or "v1" not in carry["analyses"] or carry["refined"]["v1"] != ["a", "b", "c"]:
            raise AssertionError("A video's analysis and refined plans must carry to its next version")
        video["n"] = "v2"
        renderer.main(carry)
        if os.path.exists(rendered[0][1]) or "v1" in carry["analyses"]:
            raise AssertionError("A new video must start with fresh work and remove the old join folder")
        shutil.rmtree(carry["join_dir"], ignore_errors=True)
    finally:
        renderer.request, renderer._render_jobs, renderer.CLAIM_LIMIT = real_request, real_render, real_limit
    print("PASS: the cloud worker claims one version at a time and reuses its video's analysis and plans.")


def run():
    expected_ai_url = "https://example.invalid/functions/v1/aob-director-render"
    if renderer.AI_DIRECTOR_API != expected_ai_url:
        raise AssertionError(f"Audio refinement is routed to {renderer.AI_DIRECTOR_API!r}, expected the render function's pass-through {expected_ai_url!r}")
    expected_host_ai_url = "https://host.example/functions/v1/aob-ai-director"
    if renderer._director_ai_url("https://host.example/functions/v1/aob-director-render") != expected_host_ai_url:
        raise AssertionError("AI Director endpoint derivation failed")
    try:
        renderer._director_ai_url("https://host.example/functions/v1/not-the-renderer")
    except ValueError:
        pass
    else:
        raise AssertionError("Unexpected renderer endpoint was accepted")
    print("PASS: audio refinement goes through the render function's pass-through, which forwards it to the AI Director.")
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise SystemExit("ffmpeg and ffprobe are required for the synthetic renderer test")
    with tempfile.TemporaryDirectory(prefix="aob-director-test-") as td:
        assert_director_plan_fields(td)
        assert_timed_visual_moments(td)
        assert_progress_never_blocks()
        source = os.path.join(td, "synthetic-source.mp4")
        subprocess.run([
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", "testsrc2=size=540x960:rate=24:duration=2.5",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=2.5",
            "-shortest", "-c:v", "libx264", "-preset", "ultrafast",
            "-pix_fmt", "yuv420p", "-c:a", "aac", source
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120)
        original_hash = hashlib.sha256(pathlib.Path(source).read_bytes()).hexdigest()
        plans = [
            {
                "styleId": "full", "styleName": "Full frame", "renderFamily": "signature", "name": "Signature Cut",
                "hookFx": "bar", "hookWord": "KNOW THIS", "color": "grade",
                "visuals": ["step", "scribble"], "pacing": "steady, clear pacing",
                "transitions": "soft fade", "sound": "clean dialogue and voice clarity",
            },
            {
                "styleId": "split", "styleName": "Split explainer", "renderFamily": "impact", "name": "Impact Cut",
                "hookFx": "slam", "hookWord": "STOP", "color": "grade",
                "visuals": ["checklist", "chatframe"], "pacing": "fast, punchy, high energy",
                "transitions": "hard cuts", "sound": "bold impact voice",
            },
            {
                "styleId": "raw", "styleName": "Raw style", "renderFamily": "cinematic", "name": "Cinematic Cut",
                "hookFx": "stamp", "hookWord": "THE FACTS", "color": "grade",
                "visuals": ["statement", "papercut"], "moments": [{"at": 1.6, "until": 2.4, "visual": "statement"}, {"at": 2.6, "until": 3.4, "visual": "statement"}], "pacing": "slow, deliberate, cinematic",
                "transitions": "cinematic fade", "sound": "voice only",
                "captionCues": [{"start": 0.2, "end": 1.1, "text": "This is a synthetic caption test."}],
            },
        ]
        expected_families = ["signature", "impact", "cinematic"]
        for idx, plan in enumerate(plans):
            if renderer._style_preset(plan, idx) != expected_families[idx]:
                raise AssertionError(f"AI-selected render family was overridden for treatment {idx}")
        outputs = []
        for idx, plan in enumerate(plans):
            target = os.path.join(td, f"treatment-{idx}.mp4")
            work = os.path.join(td, f"work-{idx}")
            os.makedirs(work)
            renderer.render(source, target, {"version_index": idx, "plan_snapshot": plan}, work)
            probe = subprocess.check_output([
                "ffprobe", "-v", "error", "-select_streams", "v:0",
                "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", target
            ], text=True).strip()
            if probe != "1080x1920":
                raise AssertionError(f"Treatment {idx} has unexpected dimensions: {probe}")
            if os.path.getsize(target) < 10_000:
                raise AssertionError(f"Treatment {idx} output is unexpectedly small")
            outputs.append(hashlib.sha256(pathlib.Path(target).read_bytes()).hexdigest())
        if len(set(outputs)) != 3:
            raise AssertionError("The three Director treatments did not produce distinct MP4 files")
        # Exercise the full render() integration on a synthetic multi-shot source:
        # scene detection, video xfade, matching audio crossfade, and timed captions.
        scene_source = os.path.join(td, "synthetic-three-scenes.mp4")
        scene_output = os.path.join(td, "synthetic-three-scenes-rendered.mp4")
        subprocess.run([
            "ffmpeg", "-y",
            "-f", "lavfi", "-i", "color=c=red:s=540x960:r=30:d=1.6",
            "-f", "lavfi", "-i", "color=c=blue:s=540x960:r=30:d=1.6",
            "-f", "lavfi", "-i", "color=c=green:s=540x960:r=30:d=1.6",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=4.8",
            "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[v]",
            "-map", "[v]", "-map", "3:a", "-c:v", "libx264", "-preset", "ultrafast",
            "-pix_fmt", "yuv420p", "-c:a", "aac", scene_source
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=120)
        scene_source_hash = hashlib.sha256(pathlib.Path(scene_source).read_bytes()).hexdigest()
        os.environ["DIRECTOR_SCENE_TRANSITIONS"] = "1"
        os.environ["DIRECTOR_SCENE_THRESHOLD"] = "0.25"
        os.environ["DIRECTOR_SCENE_MIN_GAP"] = "0.5"
        os.environ["DIRECTOR_SCENE_MAX_CUTS"] = "5"
        scene_plan = {
            "styleId": "full", "styleName": "Full frame", "name": "Scene Integration",
            "hookFx": "card", "hookWord": "THREE REAL SHOTS", "color": "grade",
            "visuals": ["step"], "pacing": "steady, clear pacing",
            "transitions": "soft fade between scenes", "sound": "clean dialogue and voice clarity",
            "captionCues": [
                {"start": 0.2, "end": 1.1, "text": "Synthetic first scene."},
                {"start": 1.8, "end": 2.7, "text": "Synthetic second scene."},
                {"start": 3.4, "end": 4.4, "text": "Synthetic third scene."},
            ],
        }
        scene_work = os.path.join(td, "scene-work")
        os.makedirs(scene_work)
        renderer.render(
            scene_source, scene_output,
            {"version_index": 0, "plan_snapshot": scene_plan}, scene_work
        )
        os.environ["DIRECTOR_SCENE_TRANSITIONS"] = "0"
        scene_dimensions = subprocess.check_output([
            "ffprobe", "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", scene_output
        ], text=True).strip()
        video_duration = float(subprocess.check_output([
            "ffprobe", "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=duration", "-of", "default=noprint_wrappers=1:nokey=1", scene_output
        ], text=True).strip())
        audio_duration = float(subprocess.check_output([
            "ffprobe", "-v", "error", "-select_streams", "a:0",
            "-show_entries", "stream=duration", "-of", "default=noprint_wrappers=1:nokey=1", scene_output
        ], text=True).strip())
        if scene_dimensions != "1080x1920":
            raise AssertionError(f"Scene integration output has unexpected dimensions: {scene_dimensions}")
        if abs(video_duration - 4.44) > 0.12 or abs(video_duration - audio_duration) > 0.12:
            raise AssertionError(f"Scene integration audio/video timing mismatch: {video_duration} vs {audio_duration}")
        if hashlib.sha256(pathlib.Path(scene_source).read_bytes()).hexdigest() != scene_source_hash:
            raise AssertionError("The scene integration render modified its original source")
        if os.path.getsize(scene_output) < 10_000:
            raise AssertionError("Scene integration output is unexpectedly small")
        print("PASS: full render() integration with detected scene transitions, timed captions, and synchronized audio.")

        after_hash = hashlib.sha256(pathlib.Path(source).read_bytes()).hexdigest()
        if original_hash != after_hash:
            raise AssertionError("The renderer modified the original source video")
    print("PASS: three distinct 1080x1920 synthetic treatments; source preserved; timed-caption path exercised.")


if __name__ == "__main__":
    assert_failure_reason()
    assert_render_budget()
    assert_run_encode()
    assert_one_job_claims()
    run()
    # The exact-recipe roles (clean, hype, cinematic) run in the same CI step.
    subprocess.run([sys.executable, str(ROOT / "scripts" / "test_director_recipe.py")], check=True)
