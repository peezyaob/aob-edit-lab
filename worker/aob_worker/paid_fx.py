"""Paid cinematic effects (Runway, Higgsfield). Tap-only, price shown first.

Rules (Peezy, 2026-12-18): these never run on their own. The Lab shows the price, he taps,
then the worker runs it. A monthly cap stops anything past budget.

Flow:   quote(...) -> show quote["usd"] -> run(quote, confirmed_quote_id=quote["id"])
Keys come from the worker's environment only: RUNWAYML_API_SECRET, HF_KEY ("id:secret").
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

# Prices per second of output. Check them against each provider's pricing page before the
# first live run; None means "unknown, blocked until filled in".
PRICES = {
    # Runway Dev API (api.dev.runwayml.com), $0.01 per credit.
    ("runway", "aleph2"): {"usdPerSec": 0.28, "minUsd": 0.56, "what": "Restyle or change a clip you shot"},
    ("runway", "gen4_turbo"): {"usdPerSec": 0.05, "minUsd": 0.10, "what": "Animate a still (cover, B-roll)"},
    ("runway", "gen4.5"): {"usdPerSec": 0.12, "minUsd": 0.24, "what": "New B-roll shot from a prompt"},
    # Higgsfield API (api.higgsfield.ai). Prices depend on the model and your plan.
    ("higgsfield", "*"): {"usdPerSec": None, "minUsd": None, "what": "Cinematic effects and camera moves"},
}
MONTHLY_CAP_USD = float(os.environ.get("AOB_FX_MONTHLY_CAP_USD", "20"))
LEDGER = Path(os.environ.get("AOB_FX_LEDGER", Path.home() / ".aob-worker" / "fx-spend.json"))


class Blocked(Exception):
    """Raised instead of spending money."""


def _price(provider: str, model: str) -> dict:
    return PRICES.get((provider, model)) or PRICES.get((provider, "*")) or {}


def spent_this_month() -> float:
    if not LEDGER.exists():
        return 0.0
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    return round(sum(r["usd"] for r in json.loads(LEDGER.read_text()) if r["at"].startswith(month)), 2)


def quote(provider: str, model: str, seconds: float, prompt: str, source_url: str | None = None) -> dict:
    p = _price(provider, model)
    if not p or p.get("usdPerSec") is None:
        raise Blocked(f"No confirmed price for {provider}/{model}. Add it to PRICES before use.")
    secs = max(1, math.ceil(seconds))
    usd = round(max(p["minUsd"], p["usdPerSec"] * secs), 2)
    body = {"provider": provider, "model": model, "seconds": secs, "prompt": prompt, "source": source_url}
    qid = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()[:12]
    left = round(MONTHLY_CAP_USD - spent_this_month(), 2)
    return {**body, "id": qid, "usd": usd, "what": p["what"], "budgetLeft": left, "fitsBudget": usd <= left}


def _log(q: dict, task_id: str) -> None:
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    rows = json.loads(LEDGER.read_text()) if LEDGER.exists() else []
    rows.append({"at": datetime.now(timezone.utc).isoformat(), "id": q["id"], "provider": q["provider"],
                 "model": q["model"], "usd": q["usd"], "task": task_id})
    LEDGER.write_text(json.dumps(rows, indent=1))


def _runway(q: dict, log: bool = True) -> tuple[str, str]:
    key = os.environ.get("RUNWAYML_API_SECRET")
    if not key:
        raise Blocked("RUNWAYML_API_SECRET is not set on this worker.")
    h = {"Authorization": f"Bearer {key}", "X-Runway-Version": "2024-11-06", "Content-Type": "application/json"}
    base = "https://api.dev.runwayml.com/v1"
    if q["model"] == "aleph2":
        url, body = f"{base}/video_to_video", {"model": "aleph2", "videoUri": q["source"],
                                               "promptText": q["prompt"], "ratio": "720:1280"}
    elif q["model"] == "gen4_turbo":
        url, body = f"{base}/image_to_video", {"model": "gen4_turbo", "promptImage": q["source"],
                                               "promptText": q["prompt"], "ratio": "720:1280",
                                               "duration": q["seconds"]}
    else:
        url, body = f"{base}/text_to_video", {"model": q["model"], "promptText": q["prompt"],
                                              "ratio": "720:1280", "duration": q["seconds"]}
    r = requests.post(url, headers=h, json=body, timeout=60)
    r.raise_for_status()
    task = r.json()["id"]
    if log:
        _log(q, task)
    for _ in range(180):  # up to ~15 minutes
        time.sleep(5)
        s = requests.get(f"{base}/tasks/{task}", headers=h, timeout=30).json()
        if s.get("status") == "SUCCEEDED":
            return s["output"][0], task
        if s.get("status") in ("FAILED", "CANCELLED"):
            raise RuntimeError(f"Runway task {task} {s.get('status')}: {s.get('failure')}")
    raise TimeoutError(f"Runway task {task} still running")


def _higgsfield(q: dict, log: bool = True) -> tuple[str, str]:
    key = os.environ.get("HF_KEY")
    if not key:
        raise Blocked("HF_KEY is not set on this worker.")
    try:
        import higgsfield_client  # official Python SDK; reads HF_KEY
    except ImportError as e:
        raise Blocked("Install Higgsfield's Python SDK on the worker first.") from e
    if not q["model"] or q["model"] != os.getenv("HF_VIDEO_EDIT_MODEL"):
        raise Blocked("No verified video editing model for this request.")
    if not q["prompt"].endswith("Edit the supplied footage only. Keep the original performer visible throughout. Preserve face, skin tone, tattoos, build, wardrobe, movements, lip sync, timing and original audio. No new people, face swaps, duplicates, stock shots, text or cutaways. If the performer is absent or unclear, skip generation."):
        raise Blocked("Request a new source-only prompt.")
    if not q.get("source") or not q["source"].startswith("data:video/mp4;base64,"):
        raise Blocked("An MP4 excerpt is required.")
    try:
        import base64
        data = base64.b64decode(q["source"].split(",", 1)[1], validate=True)
        if data[4:8] != b"ftyp":
            raise ValueError()
        response = requests.post("https://api.higgsfield.ai/files/generate-upload-url",
            headers={"Authorization": f"Key {key}"}, json={"content_type": "video/mp4"},
            timeout=30, allow_redirects=False)
        response.raise_for_status()
        slot = response.json()
        if not all(slot[k].startswith("https://") for k in ("upload_url", "public_url")):
            raise ValueError()
        sent = requests.put(slot["upload_url"], headers=slot["upload_headers"],
                            data=data, timeout=120, allow_redirects=False)
        if not 200 <= sent.status_code < 300:
            raise ValueError()
    except Exception:
        raise Blocked("Could not upload the video excerpt. Generation was not submitted.") from None
    args = {"prompt": q["prompt"], "duration": q["seconds"], "video_url": slot["public_url"]}
    res = higgsfield_client.subscribe(q["model"], arguments=args)
    task = str(res.get("request_id", ""))
    if log:
        _log(q, task)
    return (res["video"]["url"] if isinstance(res.get("video"), dict) else res["video"]), task


def run(q: dict, confirmed_quote_id: str) -> str:
    """Spend money. Only with the id of a quote Peezy saw and tapped."""
    if confirmed_quote_id != q["id"]:
        raise Blocked("This effect wasn't confirmed at this price.")
    if q["usd"] > MONTHLY_CAP_USD - spent_this_month():
        raise Blocked(f"Over the ${MONTHLY_CAP_USD:.0f} monthly effects budget.")
    return (_runway(q) if q["provider"] == "runway" else _higgsfield(q))[0]


def execute_confirmed(job: dict, source: str) -> tuple[str, str]:
    """Cloud worker path. The server already checked his tap and the monthly cap
    (aob-ai-director fx-confirm), so this only calls the provider. Returns (video URL, task id)."""
    q = {"provider": job["provider"], "model": job["model"], "seconds": int(job["seconds"]),
         "prompt": job["prompt"], "source": source}
    return _runway(q, log=False) if q["provider"] == "runway" else _higgsfield(q, log=False)
