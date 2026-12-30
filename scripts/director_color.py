#!/usr/bin/env python3
"""His own color on the raw clips (Peezy, 2026-12-30), before the Director watches them.

A room job carries an immutable clipColor snapshot. Version 2 checks each source separately.
Explicit profile choices win. Automatic HDR uses transfer metadata; explicit D-Log M metadata or DJI
camera metadata plus the flatness heuristic can identify log. Untagged material is left normal rather
than guessing from flatness alone. A log-specific look replaces the conversion; other looks follow it.
Legacy snapshots keep their previous behavior so a retry is not recolored unexpectedly.
"""
import base64
import json
import os
import re
import subprocess
import tempfile

import numpy as np

SIZE = 33
BLACK = 0.04
HDR = ("arib-std-b67", "smpte2084")


def write_table(data, path):
    """A packed table (16-bit steps, red fastest) as the .cube file FFmpeg reads."""
    values = np.frombuffer(base64.b64decode(data), "<u2")
    if values.size != SIZE ** 3 * 3:
        raise ValueError("A color file is damaged.")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(f"LUT_3D_SIZE {SIZE}\n")
        np.savetxt(handle, values.reshape(-1, 3) / 65535.0, fmt="%.6f")
    return path


def metadata(path):
    raw = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                              "stream=color_space,color_transfer,color_primaries,color_range:stream_tags:format_tags",
                                              "-of", "json", path], text=True, timeout=60))
    stream = (raw.get("streams") or [{}])[0]
    tags = {k.lower(): str(v).lower() for k, v in {**(raw.get("format", {}).get("tags") or {}), **(stream.get("tags") or {})}.items()}
    camera = " ".join(v for k, v in tags.items() if k in ("make", "model", "camera_make", "camera_model") or
                      k.endswith((".make", ".model", ".camera_make", ".camera_model")))
    phone = bool(re.search(r"\b(apple|iphone|samsung|pixel|google pixel|android)\b", camera)) or any(k.startswith("com.android") for k in tags)
    dji = bool(re.search(r"\b(dji|osmo pocket 3)\b", camera))
    explicit_log = any(re.search(r"\bd[ -]?log[ -]?m\b", v) for k, v in tags.items()
                       if any(word in k for word in ("color", "profile", "gamma", "transfer", "log")))
    return {"matrix": stream.get("color_space") or "", "transfer": stream.get("color_transfer") or "",
            "range": stream.get("color_range") or "", "phone": phone, "dji": dji, "explicit_log": explicit_log}


def about(path):
    """Legacy tuple for older calls and tests."""
    m = metadata(path)
    return m["matrix"], m["transfer"], m["phone"]


PROFILES = ("auto", "dlogm", "rec709", "hlg", "pq")


def classify(meta, chosen, configured, is_flat):
    """Return a profile and a truthful reason. Never infer D-Log M from 10-bit or flatness alone."""
    if chosen not in PROFILES:
        raise ValueError("Invalid clip color profile")
    if chosen != "auto":
        return chosen, "manual override"
    if meta["transfer"] in HDR:
        return ("hlg" if meta["transfer"] == HDR[0] else "pq"), "HDR transfer tag"
    if meta["phone"]:
        return "rec709", "phone camera, no HDR tag"
    if meta["explicit_log"]:
        return "dlogm", "explicit D-Log M metadata"
    if meta["dji"] and configured == "dlogm" and is_flat():
        return "dlogm", "DJI camera and flat image; estimate"
    return "rec709", "no reliable D-Log M tag; kept normal"


def hdr_filter(profile, meta):
    """Convert BT.2020 HLG/PQ to display SDR before a creative grade. An explicit HDR choice
    assumes standard BT.2020 HDR; use source range when tagged, otherwise video range."""
    transfer = "arib-std-b67" if profile == "hlg" else "smpte2084"
    matrix = "bt2020c" if meta["matrix"] == "bt2020c" else "bt2020nc"
    full = "full" if meta["range"] == "pc" else "limited"
    return (f"zscale=transferin={transfer}:primariesin=bt2020:matrixin={matrix}:rangein={full}:transfer=linear:npl=100,"
            "format=gbrpf32le,zscale=primaries=bt709,tonemap=tonemap=hable:desat=1.5,"
            "zscale=transfer=bt709:primaries=bt709:matrix=bt709:range=limited,format=yuv420p10le,")


def flat(path, seconds):
    """Whether the darkest half percent of the picture, over the whole clip, never gets near black."""
    seen = []
    for part in (0.1, 0.3, 0.5, 0.7, 0.9):
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{seconds * part:.2f}", "-i", path, "-frames:v", "1", "-vf", "scale=160:-2,format=rgb24",
                              "-f", "rawvideo", "-"], capture_output=True, timeout=120).stdout
        if raw:
            seen.append(np.frombuffer(raw, np.uint8)[:len(raw) // 3 * 3].reshape(-1, 3))
    if not seen:
        return False
    light = np.concatenate(seen) @ np.array([0.2126, 0.7152, 0.0722]) / 255.0
    return float(np.quantile(light, 0.005)) >= BLACK


def fetch(job, ask, folder):
    """A function that gives the color filters for one clip. A failed fetch stops the job: he never gets the wrong color quietly."""
    from director_grade import lut_filter
    answer = ask({"action": "color", "jobId": job["id"]})
    work = tempfile.mkdtemp(prefix="color-", dir=folder)
    camera = write_table(answer["camera"], os.path.join(work, "camera.cube")) if answer.get("camera") else None
    look = write_table(answer["look"], os.path.join(work, "look.cube")) if answer.get("look") else None
    for_log = bool(answer.get("log"))

    snapshot = (job.get("plan_snapshot") or {}).get("clipColor") or {}
    version = snapshot.get("version")
    profiles = snapshot.get("profiles") if version == 2 else None
    if version == 2 and (not isinstance(profiles, list) or not profiles or any(p not in PROFILES for p in profiles)):
        raise ValueError("The clip color profiles are missing or invalid.")

    def filters(path, index=0):
        from director_join import seconds_of
        meta = metadata(path)
        matrix = meta["matrix"]
        if version == 2:
            if index < 0 or index >= len(profiles):
                raise ValueError("The clip color profiles do not match the uploaded parts.")
            profile, reason = classify(meta, profiles[index], snapshot.get("cameraProfile"), lambda: flat(path, seconds_of(path)))
            log = profile == "dlogm"
            if log and not camera and not (look and for_log):
                raise ValueError("A D-Log M conversion LUT is missing. Add DJI's file before rendering.")
            prefix = hdr_filter(profile, meta) if profile in ("hlg", "pq") else ""
            if prefix:
                matrix = "bt709"
            # A manually confirmed normal clip may have stale HDR tags; interpret as display SDR.
            if profiles[index] == "rec709":
                matrix = ""
        else:
            log = meta["transfer"] not in HDR and not meta["phone"] and flat(path, seconds_of(path))
            profile, reason, prefix = ("dlogm" if log else "rec709"), "legacy snapshot", ""
        luts = [look] if log and look and for_log else [log and camera, None if for_log else look]
        luts = [x for x in luts if x]
        print(f"Color clip {index + 1}: {profile} ({reason}), {len(luts)} LUT(s).", flush=True)
        if not luts:
            # Explicit SDR interpretation and normalization of ungraded slices prevents a mixed
            # joined copy from carrying the first clip's HDR tags into the finished SDR video.
            if version == 2 and not prefix:
                known = "in_color_matrix=bt709:" if matrix in ("", "unknown", "unspecified") else ""
                return f"scale={known}out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p,"
            return prefix
        known = "" if matrix not in ("", "unknown", "unspecified") else "in_color_matrix=bt709:"
        return (prefix + f"scale={known}flags=accurate_rnd+full_chroma_int,format=gbrp16le," + "".join(lut_filter(x) for x in luts)
                + "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p,")

    return filters


def colored(source, folder, filters):
    """One clip with its color on, at the finished size and its own frame rate."""
    import director_join
    from render_director_jobs import output_rate, verify_length
    out = os.path.join(tempfile.mkdtemp(prefix="light-", dir=folder), "source.mp4")
    director_join.normalize(source, out, *director_join.display_size(source), None, director_join.seconds_of(source), output_rate(source, 1.0), filters)
    verify_length(source, out)
    return out

