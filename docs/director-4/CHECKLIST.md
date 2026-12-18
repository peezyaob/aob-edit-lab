# AI Director 4.0 — Living Checklist

Branch: `director-4`. Production (lab.aobcg.com, `main`) is unchanged.
Legend: ✅ done and checked · 🟡 partial · ⬜ not started · ⛔ blocked (needs a decision or credentials)

## Report — 2026-12-18

**Completed**
- ✅ Phase A audit: real upload → Director → render → playback path traced across both repos and Supabase (`CAPABILITY_INVENTORY.md`)
- ✅ Tool registry v0 (`tool-registry.json`): 56 entries made from the real code, each with an honest status

**Tested**
- ✅ Registry statuses checked against renderer branches by script and by reading the code (not by rendering — no paid or Actions runs were used)

**Blocked (your call)**
- ⛔ Architecture choice A / B / C (inventory §7) — this decides how everything else is built
- ⛔ Make the `reels` footage bucket private (touches locked storage code)
- ⛔ Sonnet 5.5 → Opus 5.5 for the Director (higher cost per video)
- ⛔ Render worker: keep GitHub Actions cron, or move to an on-demand trigger (faster renders, fewer wasted runs)
- ⛔ Higgsfield / Runway: API accounts, keys and budgets

**Additional costs so far:** none. No model calls, no renders, no Actions runs, no Netlify build (`[skip netlify]`).

**Next stage:** once you pick A/B/C → stop offering the 5 catalog-only visuals (or build them), have the Director read the registry instead of hard-coded lists, and add a transcript to the Director's first pass.

---

## Phase A — Foundation
- ✅ Audit existing application
- 🟡 Tool registry — data file done; Director and page don't read it yet
- ⬜ Hide/flag catalog-only effects so nothing fake is shown as ready
- ⬜ Repair: `reels` bucket public → private + signed URLs
- ⬜ One canonical project record (today: `lab_docs` video card + `content_videos` row + `director_render_jobs`)
- ⬜ Job recovery: on-demand render trigger, real stage progress
- ⬜ Upgrade Director architecture to read the registry

## Phase B — Intelligence
- ⬜ Transcript + audio in the Director's first pass (today: 6 stills only)
- ⬜ Content-type detection with manual override
- ⬜ Existing caption/text detection (OCR)
- ⬜ Adaptive frame sampling, faces/safe zones
- ⬜ Decision engine → timestamped edit list

## Phase C — Automatic editing
- 🟡 Captions (phrase-level works; word highlight, safe zones missing)
- 🟡 Hook effects (9 real, 3 approximate)
- 🟡 Visuals (19 approximate, 5 catalog-only)
- 🟡 Color (2 presets; no analysis)
- 🟡 Three treatments (works; plan-level only)
- ⬜ Cuts (silence/filler removal), zooms, transitions engine, B-roll

## Phase D — Music video
- ⬜ Multi-clip upload · song sync · beat/section detection · multicam · Born Peezy profile

## Phase E — Advanced VFX
- ⛔ Higgsfield, Runway (credentials + authorization) · ⬜ tracking, 3D

## Phase F — Finishing
- 🟡 Undo (cards) · 🟡 preference learning (feedback events)
- ⬜ Timeline · conversational edits · QC on rendered file · cost center · export presets

## Phase G — Validation
- ⬜ Tests A–F from the master prompt (no test has been run yet)
