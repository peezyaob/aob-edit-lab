#!/usr/bin/env python3
"""The new Lab's one cut (Peezy, 2026-12-30): the Director watches the raw clips and answers with every piece of the finished video in
playing order (`rows`, seconds of the footage). This lays them down, with pictures over the voice, and moves words and graphics along.

Only a plan with `room` comes here. Nothing falls back to an uncut video: without a cut the render fails and says why.
"""
import re


def is_room(job):
    return bool((job.get("plan_snapshot") or {}).get("room"))


def _bare(text):
    return re.sub(r"[^\w'$%]+", "", str(text).lower().replace("\u2019", "'"))


def fixed(words, fixes):
    """The words with what the speech reader got wrong put right. The time a phrase took is shared by its new words."""
    words = [dict(w) for w in words]
    for fix in fixes or []:
        heard, right = [_bare(t) for t in str(fix.get("heard") or "").split()], str(fix.get("right") or "").split()
        heard = [t for t in heard if t]
        if not heard or not right:
            continue
        i = 0
        while i + len(heard) <= len(words):
            if [_bare(w["text"]) for w in words[i:i + len(heard)]] == heard:
                a, b = words[i]["start"], words[i + len(heard) - 1]["end"]
                end = re.search(r"[.!?,]+$", words[i + len(heard) - 1]["text"])
                step, new = (b - a) / len(right), []
                for n, text in enumerate(right):
                    new.append({"start": a + n * step, "end": a + (n + 1) * step, "text": text})
                if end and not re.search(r"[.!?,]$", new[-1]["text"]):
                    new[-1]["text"] += end.group(0)
                words[i:i + len(heard)] = new
                i += len(new)
            else:
                i += 1
    return words


def captions(words, rows):
    """Caption lines in the finished video's own time: only words that are heard, never one line across two pieces."""
    from director_transcription import group_word_timestamps
    out, at = [], 0.0
    for row in rows:
        a, b = row["start"], row["end"]
        inside = [w for w in words if a - 0.02 <= (w["start"] + w["end"]) / 2 <= b + 0.02]
        moved = [{**w, "start": max(0.0, w["start"] - a) + at, "end": min(b, w["end"]) - a + at} for w in inside]
        out += group_word_timestamps(moved)
        at += b - a
    return out


def blurs(rows):
    """When the picture blurs across a cut: the start of each row that asks for it, in the finished video."""
    out, at = [], 0.0
    for row in rows:
        if row.get("move") == "blur" and at > 0.2:
            out.append(round(at, 3))
        at += row["end"] - row["start"]
    return out


def move_filters(plan):
    """A short sideways smear over the cut, strongest on the cut itself."""
    return [f"avgblur=sizeX={size}:sizeY=1:enable='between(t,{at - long:.3f},{at + long:.3f})'"
            for at in plan.get("blurs") or [] for size, long in ((24, 0.14), (70, 0.07))]


def direct(job, source, audio, clips, ask):
    """The Director's plan for this footage, with its rows. `ask` sends the question to room-cut and gives back its answer."""
    import director_story
    seen = director_story.whole_video(source, clips)
    if not seen.get("stills"):
        raise RuntimeError("The clips could not be read.")
    answer = ask({"action": "cut", "jobId": job["id"], **seen, "clips": list(clips), "words": audio.get("words") or []})
    plan = answer.get("plan") or {}
    if not plan.get("rows"):
        raise RuntimeError("The Director returned no cut.")
    job["plan_snapshot"] = plan
    (job.setdefault("source", {}))["palette"] = plan.get("palette") or {}
    return plan


def cut(job, source, tempdir, words, analysis):
    """The cut itself. Returns the file to finish, and leaves the plan on its clock."""
    import director_cloud
    import director_story
    from render_director_jobs import _has_audio_stream
    plan = job["plan_snapshot"]
    rows = plan["rows"]
    keep = [[float(r["start"]), float(r["end"])] for r in rows]
    show = [(float(r["start"]), float(r["end"]), float(r["picture"])) for r in rows if float(r.get("picture", -1)) >= 0]
    if show and _has_audio_stream(source):
        out = director_story.lay_cutaways(source, keep, sorted(show), tempdir, "room.mp4")
    else:
        out = director_cloud._keep_only(source, keep, tempdir, "room.mp4", soft=True)
    moved = director_cloud._remap_plan({**plan, "captionCues": []}, keep)
    moved["captionCues"] = captions(fixed(words, plan.get("fixes")), rows)
    if not moved["captionCues"]:
        moved["captionStyle"] = "none"  # nobody speaks: don't listen a second time for words
    moved["blurs"] = blurs(rows)
    job["plan_snapshot"], job["_analysis"], job["_keep"] = moved, director_story.cut_analysis(analysis, keep), keep
    print(f"Room cut: {sum(b - a for a, b in keep):.1f}s in {len(keep)} pieces, {len(show)} pictures over the voice.")
    return out


def tell_missed(job, ask):
    """Names the sounds and effects that couldn't be made, so the Lab never lists one that isn't in the video."""
    try:
        ask({"action": "missed", "jobId": job["id"], "keys": job["_missed"]})
    except Exception as exc:
        print(f"Could not report what was left out: {str(exc)[:200]}")
