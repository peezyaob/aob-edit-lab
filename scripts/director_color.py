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


def hdr_table(transfer, path):
    """HDR (what an iPhone films by default) to normal color, as a table: white and skin stay where they were, and only the brightest light is rolled off."""
    steps = np.linspace(0, 1, SIZE)
    b, g, r = np.meshgrid(steps, steps, steps, indexing="ij")  # red fastest, as write_table does
    seen = np.stack([r, g, b], -1).reshape(-1, 3)
    if transfer == "smpte2084":
        root = seen ** (1 / 78.84375)
        nits = 10000 * (np.maximum(root - 0.8359375, 0) / (18.8515625 - 18.6875 * root)) ** (1 / 0.1593017578125)
    else:
        scene = np.where(seen <= 0.5, seen ** 2 / 3, (np.exp((seen - 0.55991073) / 0.17883277) + 0.28466892) / 12)
        light = scene @ np.array([0.2627, 0.6780, 0.0593])
        nits = 1000 * scene * np.where(light > 0, light, 1)[:, None] ** 0.2
    # 203 nits is white in both kinds of HDR (ITU-R BT.2408). Then the wide colors become the usual ones.
    x = np.maximum(nits / 203 @ np.array([[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]]).T, 0)
    most, knee = np.maximum(x.max(1), 1e-6), 0.6
    kept = np.where(most <= knee, most, knee + (1 - knee) * (1 - np.exp(-(most - knee) / (1 - knee))))
    out = np.clip(x * (kept / most)[:, None], 0, 1) ** (1 / 2.4)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(f"LUT_3D_SIZE {SIZE}\n")
        np.savetxt(handle, out, fmt="%.6f")
    return path


def hdr(path):
    """Whether a clip is HDR. One that can't be read counts as no."""
    try:
        return about(path)[1] in HDR
    except (subprocess.SubprocessError, OSError, ValueError):
        return False


def normal(path, folder, width, height):
    """Legacy and non-room HDR normalization, before any creative grade."""
    try:
        meta = metadata(path)
    except (subprocess.SubprocessError, OSError, ValueError):
        return ""
    if meta["transfer"] not in HDR:
        return ""
    print("Color: HDR clip, made normal.", flush=True)
    return hdr_filter("hlg" if meta["transfer"] == HDR[0] else "pq", meta, folder, (width, height))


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


def hdr_filter(profile, meta, folder, size=None):
    """Calibrated display SDR before a creative grade. Both room and older jobs use
    the same HDR table; manual choices assume standard BT.2020 HDR. Source range is
    respected. The constant-luminance matrix uses zscale to decode RGB correctly."""
    from director_grade import lut_filter
    transfer = "arib-std-b67" if profile == "hlg" else "smpte2084"
    full = meta["range"] == "pc"
    table = os.path.join(folder, f"hdr-{transfer}.cube")
    if not os.path.isfile(table):
        hdr_table(transfer, table)
    flags = "accurate_rnd+full_chroma_int"
    fitting = f"{size[0]}:{size[1]}:force_original_aspect_ratio=decrease:" if size else ""
    if meta["matrix"] == "bt2020c":
        rgb = (f"zscale=matrixin=bt2020c:rangein={'full' if full else 'limited'}:"
               f"transferin={transfer}:primariesin=bt2020:matrix=gbr:range=full,format=gbrp16le,")
        if size:
            rgb += f"scale={fitting}flags=lanczos+{flags},"
    else:
        rgb = f"scale={fitting}in_color_matrix=bt2020:in_range={'pc' if full else 'tv'}:flags=lanczos+{flags},format=gbrp16le,"
    return (rgb + lut_filter(table) +
            f"scale=out_color_matrix=bt709:out_range=tv:flags={flags},format=yuv420p,"
            "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv,")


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

    balance = snapshot.get("balance") if version == 2 else None
    if balance is not None and (not isinstance(balance, list) or len(balance) != len(profiles)
                                or any(type(x) is not bool for x in balance)):
        raise ValueError("The shot balance choices do not match the uploaded parts.")
    specs, corrections, decisions, evidence = {}, {}, {}, {}

    def spec(path, index):
        from director_join import seconds_of
        if (path, index) in specs:
            return specs[path, index]
        meta = metadata(path)
        matrix = meta["matrix"]
        if version == 2:
            if index < 0 or index >= len(profiles):
                raise ValueError("The clip color profiles do not match the uploaded parts.")
            profile, reason = classify(meta, profiles[index], snapshot.get("cameraProfile"), lambda: flat(path, seconds_of(path)))
            log = profile == "dlogm"
            if log and not camera and not (look and for_log):
                raise ValueError("A D-Log M conversion LUT is missing. Add DJI's file before rendering.")
            prefix = hdr_filter(profile, meta, work) if profile in ("hlg", "pq") else ""
            if prefix:
                matrix = "bt709"
            if profiles[index] == "rec709":
                matrix = ""
        else:
            log = meta["transfer"] not in HDR and not meta["phone"] and flat(path, seconds_of(path))
            profile, reason, prefix = ("dlogm" if log else "rec709"), "legacy snapshot", ""
        combined = bool(log and look and for_log)
        technical = camera if log and not combined else None
        creative = look if combined or not for_log else None
        result = (profile, reason, prefix, matrix, technical, creative, combined)
        specs[path, index] = result
        return result

    def rgb_filters(prefix, matrix):
        known = "" if matrix not in ("", "unknown", "unspecified") else "in_color_matrix=bt709:"
        return prefix + f"scale={known}flags=accurate_rnd+full_chroma_int,format=gbrp16le,"

    def prepare(paths):
        if not balance or not any(balance):
            return
        if len(paths) != len(balance):
            raise ValueError("The shot balance choices do not match the uploaded parts.")
        from director_join import seconds_of
        from director_balance import stats, corrections as estimate, table
        shots = []
        for index, path in enumerate(paths):
            if not balance[index]:
                decisions[index] = ("off", 0., [1., 1., 1.])
                shots.append(None)
                continue
            try:
                _, _, prefix, matrix, technical, _, combined = spec(path, index)
            except (subprocess.SubprocessError, OSError):
                shots.append(None)
                continue
            if combined:
                decisions[index] = ("combined", 0., [1., 1., 1.])
                shots.append(None)
                continue
            chain = rgb_filters(prefix, matrix) + lut_filter(technical) + "scale=160:90,format=rgb24"
            frames = []
            try:
                duration = seconds_of(path)
                for part in (.2, .5, .8):
                    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-filter_threads", "1",
                        "-threads", "2", "-ss", f"{duration*part:.3f}", "-i", path, "-map", "0:v:0", "-frames:v", "1",
                        "-vf", chain, "-f", "rawvideo", "-"], timeout=30)
                    if len(raw) == 160*90*3:
                        frames.append(np.frombuffer(raw, np.uint8).reshape(-1, 3)/255.)
                shots.append(stats(np.concatenate(frames)) if len(frames) == 3 else None)
            except (subprocess.SubprocessError, OSError, ValueError):
                # Optional balance must never ruin otherwise usable footage.
                print(f"Auto balance clip {index+1}: sampling unavailable; original balance kept.", flush=True)
                shots.append(None)
        for index, (stops, gains) in enumerate(estimate(shots)):
            if index not in decisions:
                decisions[index] = ("uncertain" if shots[index] is None else "unchanged", 0., [1., 1., 1.])
            if abs(stops) < .025 and np.max(np.abs(gains-1)) < .012:
                continue
            target = os.path.join(work, f"balance-{index}.cube")
            with open(target, "w", encoding="utf-8") as handle:
                handle.write(f"LUT_3D_SIZE {SIZE}\n")
                np.savetxt(handle, table(SIZE, stops, gains), fmt="%.6f")
            corrections[index] = target
            decisions[index] = ("applied", round(stops, 4), gains.round(4).tolist())
            print(f"Auto balance clip {index+1}: {stops:+.2f} EV, WB gains {gains.round(3)}.", flush=True)

    def still(path, at, chain):
        # Same source timestamp for both previews; no padding, captions or effects.
        try:
            raw = subprocess.check_output(["ffmpeg", "-v", "error", "-filter_threads", "1",
                "-threads", "2", "-ss", f"{at:.3f}", "-i", path, "-map", "0:v:0", "-frames:v", "1",
                "-vf", chain + "scale=256:144:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuvj420p",
                "-c:v", "mjpeg", "-threads", "1", "-q:v", "5", "-f", "image2pipe", "-"], timeout=25)
            data = base64.b64encode(raw).decode()
            return data if raw.startswith(b"\xff\xd8\xff") and len(data) <= 24000 else ""
        except (subprocess.SubprocessError, OSError, ValueError):
            return ""

    def filters(path, index=0):
        profile, reason, prefix, matrix, technical, creative, combined = spec(path, index)
        luts = [x for x in (technical, corrections.get(index), creative) if x]
        print(f"Color clip {index + 1}: {profile} ({reason}), {len(luts)} LUT(s).", flush=True)
        if not luts:
            known = "in_color_matrix=bt709:" if matrix in ("", "unknown", "unspecified") else ""
            chain = f"scale={known}out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p," if version == 2 and not prefix else prefix
        else:
            chain = (rgb_filters(prefix, matrix) + "".join(lut_filter(x) for x in luts)
                     + "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p,")
        if version == 2 and snapshot.get("inspector") == 1 and index not in evidence:
            from director_join import seconds_of
            at = round(seconds_of(path) * .5, 3)
            state, ev, gains = decisions.get(index, ("combined" if combined else "off", 0., [1., 1., 1.]))
            evidence[index] = {"index": index, "profile": profile, "reason": reason,
                "conversion": "combined" if combined else "camera" if technical else "hdr" if prefix else "none",
                "look": "combined" if combined else "creative" if creative else "none",
                "balance": state, "ev": ev, "gains": gains, "at": at,
                "before": still(path, at, ""), "after": still(path, at, chain)}
        return chain

    def report():
        if snapshot.get("inspector") == 1 and len(evidence) == len(profiles or []):
            return {"version": 1, "clips": [evidence[i] for i in range(len(profiles))]}
        return None

    filters.managed = version == 2
    filters.report = report
    filters.prepare = prepare
    return filters


def colored(source, folder, filters, managed=False):
    """One clip with its color on, at the finished size and its own frame rate."""
    import director_join
    from render_director_jobs import output_rate, verify_length
    out = os.path.join(tempfile.mkdtemp(prefix="light-", dir=folder), "source.mp4")
    director_join.normalize(source, out, *director_join.display_size(source), None, director_join.seconds_of(source), output_rate(source, 1.0), filters, managed=managed)
    verify_length(source, out)
    return out

