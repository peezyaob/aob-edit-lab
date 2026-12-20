# AI Director 4.0 — Living Checklist

## Report — 2026-12-19: worker live end to end, backend moved, multi-clip uploads

**Completed**
- ✅ Lab backend moved from aob-dispute into this repo (functions, migrations, worker, tests). The DigitalOcean worker builds from aob-edit-lab `main`
- ✅ First live renders on the cloud worker: a Dec 16 clip re-rendered three times, completed and stored each time
- ✅ Out-of-memory crash fixed: analysis and speech-to-text each run in their own short-lived process (#44)
- ✅ Director second look works for the first time: transcript, timed visual moments, audio score and hook word from the real words (#48; it had been refused since Dec 16)
- ✅ Render progress stages, pause removal, render QC before upload
- ✅ Multi-clip upload: up to 10 clips per video, joined by the worker before the Director plans (#45)
- ✅ Studio library, cut comparison and notes (#46); shot-list split and source preview (#47)
- ✅ Footage analysis about 4× faster on 4K: one picture decode instead of four (this PR)

**Tested**
- ✅ Re-render on the cloud worker: claim, stages, second look (200), render, frame check, upload, complete
- ⬜ A real multi-clip upload from the phone
- ⬜ Faster analysis on the cloud box (local 1-core test: 4K 157 s → 41 s, same results)

**Next**
- Render speed beyond analysis: about 40 min per version on 1 vCPU
- `reels` bucket private (content-engine still builds public links; needs checking first)

Branch: `director-4`. Production (lab.aobcg.com, `main`) is unchanged.
Legend: ✅ done and checked · 🟡 partial · ⬜ not started · ⛔ blocked (needs a decision or credentials)

## Report — 2026-12-18 (5): worker live, Phase A batch

**Completed**
- ✅ Render worker hosted (Peezy set up the server and the worker key). The queue is checked every 20 s and every check succeeds.
- ✅ The tool list is published with the Lab build at `/next/tool-registry.json`
- ✅ AI Director reads that list and only offers effects and visuals that are `working` or `approximate`. Approximate ones are offered with a note on what really renders. If the list can't be read, nothing is filtered.
- ✅ Classic Lab: the 5 visuals the renderer ignores are marked "not in renders yet" and are no longer offered by the AI. Saved picks still work.

**Tested**
- ✅ Filter checked against the real tool list: catalog-only visuals dropped, approximate notes added, nothing dropped if the list is missing
- ✅ `npm run typecheck`, `npm run build`, classic page script syntax check; classic `index.html` copied to `dist/` byte-for-byte
- ⬜ First live render on the new worker: upload one test clip in the Lab

**Next**
- Flip the worker tools (behind the head, Blender titles, analysis, Resolve export) to `working` once a live render shows them
- One project record, real render-stage progress

## Report — 2026-12-18 (4): do all

**Completed**
- ✅ aob-dispute PR #337: worker login for the render queue, analysis into the Director and the render, real behind-the-head, Resolve timeline, paid effects (table + price/confirm/cap), loop mode, GitHub render schedule removed
- ✅ Worker moved to aob-dispute `worker/` next to the renderer it runs with
- ✅ New Lab project screen: "Add a cinematic effect" (price → tap → run) and "Finish in DaVinci Resolve"
- ✅ Supabase is already on Pro: nothing to buy

**Tested**
- ✅ Both functions type-check. All 5 existing renderer tests plus the new cloud test pass.
- ✅ Mocked queue, real clip: full render with analysis, real behind-the-head and captions above Instagram's buttons, Resolve upload. Checked by eye.
- ✅ Paid-effects runner with a fake provider (no charge)
- ⬜ Lab buttons not checked signed in (needs the functions deployed)

**Blocked (your call)**
- ⛔ Buy the DigitalOcean server ($24/mo)
- ⛔ Worker key: you type it into Supabase and DigitalOcean
- ⛔ Production deploy of the migration and functions, then the PR #337 merge

## Report — 2026-12-18 (3): tool stack

**Your decisions:** HyperFrames stays (no Remotion) · cloud worker + Mac backup · Higgsfield/Runway only on tap with price shown · DaVinci Resolve as optional finishing. Full map in `STACK.md`.

**Completed**
- ✅ `worker/`: one render worker for the cloud (Dockerfile) and the Mac (`run_mac.sh`)
- ✅ Analysis: faces and caption safe zone (MediaPipe), shot changes (OpenCV), pauses and loudness (FFmpeg), beats and emphasis hits (Librosa)
- ✅ Real "Behind the head" with a MediaPipe cut-out
- ✅ Blender 3D hook titles, see-through .mov
- ✅ DaVinci Resolve timeline export (FCPXML)
- ✅ Paid effects: price quote, tap-to-confirm and monthly cap for Runway and Higgsfield
- ✅ Registry updated with honest statuses (all new tools `unavailable` until the worker is hosted and wired in)

**Tested**
- ✅ On a real 30 s Lab clip: analysis in 15 s, face in 78% of frames, 10 zoom points, −14.2 LUFS
- ✅ "Behind the head" still checked by eye: the word sits behind the head
- ✅ Blender title rendered and checked by eye (~1.5 s/frame); ProRes 4444 overlay with see-through background
- ✅ FCPXML is valid XML (1 clip, 11 markers). Not yet opened in Resolve.
- ✅ Runway quote: 5 s Aleph restyle = $1.40. Higgsfield blocked until prices are entered.
- ⬜ No live Runway/Higgsfield call (no keys) · worker not hosted yet

**Blocked (your call)**
- ⛔ Cloud host for the worker (~$5–25/mo)
- ⛔ Worker login for the render queue (Edge Function change in `aob-dispute`)
- ⛔ Runway / Higgsfield API keys (you add them on the worker)
- ⛔ Supabase Pro ($25/mo)

**Additional costs:** none. Free tools only, no paid calls, no Actions runs, no Netlify build.

## Report — 2026-12-18 (2)

**Your decisions:** Option B (real app) · `reels` stays public · Sonnet 5.5 first, Opus 5.5 as backup · renders start on upload.

**Completed**
- ✅ Opus backup + render-on-upload: aob-dispute PR #336 (not deployed)
- ✅ Option B foundation: React + TypeScript + Vite app in `app/`, served at `/next/`. Classic page still at `/`, byte-identical.
- ✅ New app (read-only): sign-in (same login as the classic Lab), projects list with real statuses, project screen with playback, three treatments, and registry warnings
- ✅ AGENTS.md and netlify.toml updated for Option B

**Tested**
- ✅ `npm run typecheck` and `npm run build` pass. Classic `index.html` is unchanged in the build output.
- ✅ Sign-in screen at 390px: no errors, all tap targets 48px, no sideways scroll
- ✅ Model backup logic tested with a fake provider (5 cases)
- ✅ All 6 real Director treatments checked against the registry: none use a broken effect. "Behind the head" and "Zoom through" are approximations.
- ⬜ Signed-in screens not tested yet (needs your login on a preview)

**Blocked (your call)**
- ⛔ GitHub token for render-on-upload (`GITHUB_RENDER_DISPATCH_TOKEN`)
- ⛔ Deploy `aob-ai-director` after PR #336 is merged
- ⛔ Higgsfield / Runway API accounts and budgets

**Additional costs:** Netlify will now run a ~1-minute build on each deploy (it had no build step before). PR #336 runs one `app-quality` check.

## Report — 2026-12-18 (1)

**Completed**
- ✅ Phase A audit: real upload → Director → render → playback path traced across both repos and Supabase (`CAPABILITY_INVENTORY.md`)
- ✅ Tool registry v0 (`tool-registry.json`): 56 entries made from the real code, each with an honest status

**Tested**
- ✅ Registry statuses checked against renderer branches by script and by reading the code (not by rendering — no paid or Actions runs were used)

**Blocked (your call)**
- ⛔ Make the `reels` footage bucket private (touches locked storage code)
- ⛔ Sonnet 5.5 → Opus 5.5 for the Director (higher cost per video)
- ⛔ Render worker: keep GitHub Actions cron, or move to an on-demand trigger (faster renders, fewer wasted runs)
- ⛔ Higgsfield / Runway: API accounts, keys and budgets

**Additional costs so far:** none. No model calls, no renders, no Actions runs, no Netlify build (`[skip netlify]`).

**Next stage:** once you pick A/B/C → stop offering the 5 catalog-only visuals (or build them), have the Director read the registry instead of hard-coded lists, and add a transcript to the Director's first pass.

---

## Phase A — Foundation
- ✅ Audit existing application
- ✅ Tool registry — published with the build and read by the Director and the new app
- ✅ Hide/flag catalog-only effects so nothing fake is shown as ready
- ⬜ Repair: `reels` bucket public → private + signed URLs
- ⬜ One canonical project record (today: `lab_docs` video card + `content_videos` row + `director_render_jobs`)
- 🟡 Job recovery: real stage progress done; on-demand trigger not needed (worker polls every 20 s)
- 🟡 Upgrade Director architecture to read the registry (effects and visuals done; styles still from the page)

## Phase B — Intelligence
- ✅ Transcript + audio + footage in the Director (second look, working since 2026-12-19)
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
- 🟡 Cuts: pause removal works; filler words, zooms, transitions engine, B-roll not yet

## Phase D — Music video
- ✅ Multi-clip upload · ⬜ song sync · beat/section detection · multicam · Born Peezy profile

## Phase E — Advanced VFX
- 🟡 Higgsfield, Runway (tap-only code ready; needs keys) · 🟡 tracking (MediaPipe, tested) · 🟡 3D titles (Blender, tested)

## Phase F — Finishing
- 🟡 Undo (cards) · 🟡 preference learning (feedback events)
- ✅ QC on rendered file · 🟡 timeline (shot list split/preview) · ⬜ conversational edits · cost center · export presets

## Phase G — Validation
- ⬜ Tests A–F from the master prompt (no test has been run yet)
