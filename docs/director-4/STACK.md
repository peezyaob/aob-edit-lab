# Edit Lab tool stack (decided 2026-12-18)

Peezy's choices: keep HyperFrames (no Remotion) · heavy work on a cloud worker with the Mac as backup · Higgsfield and Runway only when he taps, with the price shown first · DaVinci Resolve as optional pro finishing.

## Where each tool lives

| Tool | Job in the Lab | Runs on | Cost | Status |
|---|---|---|---|---|
| Claude API (Sonnet 5.5, Opus backup) | AI Director: plans the edit | Supabase Edge Function `aob-ai-director` | ~$5–20/mo | Live |
| FFmpeg | Cuts, captions, color, sound, pause list, loudness | Worker | Free | Live in renderer; new pause/loudness checks tested in `worker/` |
| OpenCV | Shot changes | Worker | Free | Tested in `worker/` |
| MediaPipe | Face tracking, caption safe zone, real "Behind the head" cut-out | Worker | Free | Tested in `worker/` on a real Lab clip |
| Librosa | Beats, BPM, emphasis hits (zoom points), sections | Worker | Free | Tested in `worker/` |
| Blender | 3D hook titles (see-through .mov) | Worker | Free | Tested headless in `worker/` |
| HyperFrames | Animated text and graphics (replaces Remotion) | HeyGen HyperFrames | Existing | In use |
| Remotion | — | — | — | Dropped (HyperFrames chosen) |
| Higgsfield API | Cinematic effects, camera moves | Worker, tap-only | ~$10–40/mo | Code ready, needs API key and prices |
| Runway API | Restyle a shot (Aleph 2.0), animate a still, new B-roll | Worker, tap-only | ~$10–40/mo | Code ready, needs API key |
| DaVinci Resolve | Optional hand-finishing | Peezy's Mac | Free version works | FCPXML export ready |
| Supabase Pro | Database, footage storage, functions | Supabase | $25/mo | Decision needed (see below) |
| Rendering worker | Runs everything marked "Worker" | Cloud server + Mac backup | ~$5–25/mo | Code ready, not hosted yet |
| Netlify | Hosts the Lab (lab.aobcg.com) | Netlify Pro | Existing | Live; auto-publish stays off |

## The worker (`peezyaob/aob-edit-lab` → `worker/` + `scripts/director_cloud.py`, moved 2026-12-19)

Moved next to the renderer it runs with. Same code in the cloud (`worker/Dockerfile`, runs `render_director_jobs.py --loop`) and on the Mac (`worker/run_mac.sh render-queue`).

```
python -m aob_worker analyze clip.mp4          # faces, caption zone, shots, pauses, beats, loudness → analysis.json
python -m aob_worker behind clip.mp4 CREDIT    # big word truly behind the head
python -m aob_worker title3d CREDIT            # Blender 3D title, see-through .mov
python -m aob_worker resolve clip.mp4          # DaVinci Resolve timeline (pauses cut, markers)
python -m aob_worker fx-quote runway aleph2 5 "prompt" --source URL   # price only, spends nothing
```

Tested on a real 30-second Lab clip: analysis took 15 seconds on 2 CPU cores, face found in 78% of frames, 10 zoom points found, loudness −14.2 LUFS.

## Paid effects safety

- Nothing runs on its own. `paid_fx.run()` needs the id of a price quote he saw and tapped.
- Monthly cap: `AOB_FX_MONTHLY_CAP_USD` (default $20). Over the cap = blocked, not charged.
- Keys live only in the worker's environment (`RUNWAYML_API_SECRET`, `HF_KEY`), never in this repo or the page.
- Higgsfield prices differ per model and plan, so it stays blocked until real prices are entered.
- Runway prices are from its public price list (Dec 2026); check them before the first live run.

## Built 2026-12-18 (second pass, "do all")

- Worker login for the render queue (`DIRECTOR_WORKER_KEY`), GitHub login still works as a backup
- Renderer: footage analysis goes to the Director, captions placed above Instagram's buttons, real behind-the-head, Resolve timeline per video, loop mode
- Paid effects: `director_fx_jobs` table, price → tap → run, monthly cap on the server, worker never retries a paid call
- GitHub render schedule removed (merge only after the cloud worker is running)
- Lab project screen: "Add a cinematic effect" and "Finish in DaVinci Resolve"

## What's left (Peezy's OK or his own accounts)

Server side is in aob-dispute PR #337. Steps are in `worker/DEPLOY.md` there.

1. **Server:** DigitalOcean Basic 2 vCPU / 4 GB, $24/month. Needs Peezy's OK to buy.
2. **Worker key:** Peezy types it into Supabase secrets and the server settings himself.
3. **Go live:** apply the migration, deploy the two functions, then merge PR #337 once the worker is running.
4. **Paid effects:** Runway and Higgsfield API keys (his own accounts) whenever he wants them.
5. ~~Supabase Pro~~: already on Pro.
