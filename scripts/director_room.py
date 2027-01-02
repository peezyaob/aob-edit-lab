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


def _over(word, spans):
    """This word is inside one of the spans."""
    return any(float(s["start"]) - 0.03 <= (word["start"] + word["end"]) / 2 <= float(s["end"]) + 0.03 for s in spans or [])


def starred(words, hush):
    """The words that are muted, with only their first letter left."""
    return [{**w, "text": re.sub(r"(\w)[\w'\u2019]*", lambda m: m.group(1) + "***", w["text"], count=1)} if _over(w, hush) else w for w in words]


def yap_captions(words, rows, punches):
    """A yap's captions: a few words at a time, every word, and the punchlines marked `loud` so they come up bigger."""
    out, at = [], 0.0
    from director_transcription import group_word_timestamps
    for row in rows:
        a, b = row["start"], row["end"]
        inside, runs = [w for w in words if a - 0.02 <= (w["start"] + w["end"]) / 2 <= b + 0.02], []
        for w in inside:  # a punchline never shares a line with the words around it
            loud = _over(w, punches)
            if not runs or runs[-1][0] != loud:
                runs.append((loud, []))
            runs[-1][1].append({**w, "start": max(0.0, w["start"] - a) + at, "end": min(b, w["end"]) - a + at})
        for loud, run in runs:
            out += [{**c, **({"loud": True} if loud else {})} for c in group_word_timestamps(run, max_words=3, max_chars=18 if loud else 22)]
        at += b - a
    return out


def hushed(source, spans, keep, tempdir):
    """The same video with these spoken words silent. The picture isn't touched."""
    import os
    import subprocess
    out, at, quiet = os.path.join(tempdir, "hushed.mp4"), 0.0, []
    for a, b in keep:
        quiet += [(max(a, float(s["start"]) - 0.03) - a + at, min(b, float(s["end"]) + 0.03) - a + at) for s in spans if float(s["start"]) < b and float(s["end"]) > a]
        at += b - a
    if not quiet:
        return source
    when = "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b in quiet)
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-i", source, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", "-af", f"volume=0:enable='{when}'", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out],
                   check=True, timeout=600, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return out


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
    # One blur of each size for the whole video: one per cut held its own pictures, and sixteen cuts took 400 MB (2027-01-01).
    at = plan.get("blurs") or []
    return [f"avgblur=sizeX={size}:sizeY=1:enable='" + "+".join(f"between(t,{t - long:.3f},{t + long:.3f})" for t in at) + "'" for size, long in ((24, 0.14), (70, 0.07))] if at else []


def scenes(plan):
    """The Director's own visuals it placed among its effects (`visual.<id>`, 2027-01-02: one list, one editor), as the graphics
    director_visuals.py draws. Their times are already seconds of the finished video. `key` says which one couldn't be made."""
    rows = []
    for t in ((plan.get("touches") or {}).get("effects") or []) if isinstance(plan.get("touches"), dict) else []:
        if str(t.get("id") or "").startswith("visual.") and not t.get("off"):
            lines = [x.strip() for x in str(t.get("text") or "").split("\n") if x.strip()]
            words = {"items": lines} if len(lines) > 1 else {"text": lines[0]} if lines else {}
            rows.append({"at": float(t["start"]), "until": float(t["end"]), "visual": t["id"].split(".", 1)[1], "key": str(t.get("key")), **words})
    return rows


def with_scenes(plan):
    rows = scenes(plan)
    if not rows:
        return plan
    moments = sorted([*(plan.get("moments") or []), *rows], key=lambda m: m["at"])
    return {**plan, "moments": moments, "visuals": list(dict.fromkeys([*(plan.get("visuals") or []), *(m["visual"] for m in rows)]))}


def unmade(plan, windows):
    """Keys of the scenes that aren't in the picture. `windows` is what was drawn: (id, start, end, ...)."""
    return [m["key"] for m in plan.get("moments") or [] if m.get("key") and not any(w[0] == m["visual"] and w[1] < m["until"] and w[2] > m["at"] for w in windows)]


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
    if plan.get("hush") and _has_audio_stream(out):
        loud, out = out, hushed(out, plan["hush"], keep, tempdir)  # a cuss word he wants muted. If this fails the render fails: it never goes out loud
        if out != loud:
            import os
            os.remove(loud)  # files count toward the worker's memory: two copies of a six-minute yap filled it (2027-01-01)
    moved = director_cloud._remap_plan({**plan, "captionCues": []}, keep)
    heard = starred(fixed(words, plan.get("fixes")), plan.get("hush"))
    moved["captionCues"] = yap_captions(heard, rows, plan.get("punches")) if plan.get("yap") else captions(heard, rows)
    if not moved["captionCues"]:
        moved["captionStyle"] = "none"  # nobody speaks: don't listen a second time for words
    moved["blurs"] = blurs(rows)
    moved = with_scenes(moved)
    job["plan_snapshot"], job["_analysis"], job["_keep"] = moved, director_story.cut_analysis(analysis, keep), keep
    print(f"Room cut: {sum(b - a for a, b in keep):.1f}s in {len(keep)} pieces, {len(show)} pictures over the voice.")
    return out


def tell_missed(job, ask):
    """Names the sounds and effects that couldn't be made, so the Lab never lists one that isn't in the video."""
    try:
        ask({"action": "missed", "jobId": job["id"], "keys": job["_missed"]})
    except Exception as exc:
        print(f"Could not report what was left out: {str(exc)[:200]}")
