# AI Director 4.0 — Capability Inventory (Phase A audit)

Audited 2026-12-18 against the real code, not the screens:
- `peezyaob/aob-edit-lab` @ `1ca355f` (the page, `index.html`, 3,220 lines)
- `peezyaob/aob-dispute` @ `cbe56c5` (holds the Edge Function source and the render worker)
- Supabase project `fdcaugbezpkwortcfeph` (read-only queries only)
- Netlify project `aob-edit-lab` (lab.aobcg.com)

Nothing in production was changed during this audit.

## 1. The real path from upload to export

```
Phone (index.html)
  │ 1. Pick clip → tus resumable upload → Supabase Storage bucket `reels`
  │    (RPCs lab_new_upload / lab_finish_upload → row in content_videos)
  │ 2. Browser grabs 6 stills (grabFrames, ≤560px JPEG)
  │ 3. functions.invoke("aob-ai-director") with stills + script + catalogs
  ▼
Edge Function aob-ai-director  (Claude claude-sonnet-5-5, 1 call, 1 retry)
  │ → 3 treatments (directorPlan) → saved to lab_docs video card + content_videos.director_plan
  │ → queues 3 rows in director_render_jobs, logs styles to lab_style_history
  ▼
GitHub Actions `director-renderer.yml` in aob-dispute (cron */15, really ~4 runs/day)
  │ claims jobs via aob-director-render (GitHub OIDC) → downloads source
  │ faster-whisper transcript → "audio-refine" Claude pass → FFmpeg drawtext/filters
  │ uploads MP4 → private bucket `director-renders`
  ▼
Page polls render-status → signed playback URLs → pick a version → content-engine / posting
```

Last render jobs: 6 completed on 2026-12-16, none since, 0 failed.
Current Lab videos: 3 (1 in review, 2 in variants).

## 2. What already works (verified in code)

| Area | What exists |
|---|---|
| Upload | Resumable tus upload, retry without re-picking, duplicate-clip guard, "Finish saving" recovery |
| Director | Frame-based analysis, 3 distinct treatments, a recommended default, retry from saved upload (no re-upload), stuck-detection at 3 min |
| Style rotation | Avoids styles from last 5 videos (`lab_style_history`) |
| Preference learning | `lab_director_feedback` events when you apply a treatment or change a tracked field |
| Rendering | Real server-side queue: claim/lease, 3 attempts, stale-lease recovery, survives closing the phone |
| Captions | Whisper transcript, timed burned-in cues |
| Audio | Dialogue cleanup chain (denoise, compression, loudness −14 LUFS, limiter) |
| Hook effects | 9 of 12 render as named; 3 are approximations (see registry) |
| Undo | Undo on card edits |
| Learning | "Learn from this" (links, screenshots, video frames) → rules/styles |

## 3. Partly built / approximations

- **23 tools render as simpler versions than their names promise.** All 24 page "visuals" except 5 are drawn as FFmpeg boxes and text, not designed motion graphics. "Behind the head" has no subject cut-out, so the word sits high on the frame instead of behind you.
- **Director sees only 6 still frames.** It has no audio, transcript or motion at plan time. Audio is only used later in the render pass.
- **Color:** two options (original / one fixed light grade). No exposure, skin-tone or shot-matching analysis.
- **Captions:** phrase-level, not word-by-word highlight. No safe-zone or face avoidance.

## 4. Offered but not working (catalog-only)

5 visuals are offered to you and to the Director, but the renderer ignores them: `commentthread`, `email`, `dm`, `inbox`, `beforeafter`. If the Director picks one, it silently doesn't appear. **This is a "fake working feature" by your own rules.**

## 5. Missing entirely

Editable timeline · multi-clip / multi-camera upload · music-video mode and song sync · beat/section detection · content-type detection · existing-caption/text detection (OCR) · subject tracking/segmentation · Remotion · Higgsfield · Runway · Blender · automated QC on the rendered file · usage/cost center · creative profiles per brand (AOB / personal / Born Peezy) · export presets (16:9, 1:1, 4:5, 4K, fps).

## 6. Problems found (need repair or a decision)

1. **Original footage bucket `reels` is public.** Anyone with a file's URL can watch raw footage. Your prompt says "protect all original footage" and "private storage". Fix = make bucket private and switch reads to signed URLs (touches upload/playback code — needs your OK because AGENTS.md locks storage code).
2. **Director runs Sonnet 5.5, not Opus 5.5.** On Dec 16 you said "use opus 5.5 for everything". Opus costs more per video.
3. **Render worker is a scheduled GitHub Action** in `aob-dispute` (cron every 15 min). GitHub currently throttles it to ~4 runs/day, which is why renders can take hours. It also conflicts with your "no always-on workflows" rule. It's been billing as 0 so far.
4. **Shared database.** The Lab lives in the same Supabase project as AOB Dispute client data (clients, dispute items, documents). Row security is on everywhere, but any Lab migration must be extra careful.
5. **Edge Function source lives in `aob-dispute`, not the Lab repo.** A real Director 4.0 change spans both repos, so it can't be "one pull request".

## 7. The big rule conflict (decide before Phase A code)

Your master prompt asks for Remotion, Python CV, a pro timeline, a tool registry the Director reads, and dedicated render workers. The Lab's own `AGENTS.md` (your approved rules) says:

- everything stays in one `index.html`, **no frameworks, no npm, no build step**
- **don't touch** Supabase client, storage, upload or login code
- **don't add GitHub Actions** in this repo
- don't modify `content-engine` without separate approval

Most of Director 4.0 can't be built under those rules. Options:

- **A. Keep the page simple, grow the backend.** Page stays one file. New intelligence lives in Edge Functions and the render worker in `aob-dispute`, where npm/Python are already allowed. Timeline stays light (cards, not a pro NLE). *Recommended: cheapest, least breakage.*
- **B. Rebuild the Lab as a real app** (React/Vite + Remotion) in this repo. Unlocks the timeline and Remotion, but it's a rewrite and AGENTS.md has to change.
- **C. Hybrid:** A now, B later only for the timeline screen.

## 8. Credentials and costs

| Item | Status |
|---|---|
| Anthropic API | Configured (`app_secrets.anthropic`) — pay per call |
| Firecrawl | Configured (Supabase secret) — used by `lab-learn` |
| Higgsfield / Runway | Not configured. A consumer subscription ≠ API access. Paid. Disabled until you authorize. |
| GitHub Actions | Render worker uses minutes in `aob-dispute`; billable reported $0 |
| Netlify | Static page, no build command; this branch's commit uses `[skip netlify]` |
