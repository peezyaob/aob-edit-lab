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

## The worker (`worker/`)

One Python package, same code in the cloud (Dockerfile) and on the Mac (`run_mac.sh`).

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

## What's left, in order (each needs Peezy's OK)

1. **Host the worker.** A small cloud server, about $5–25 a month. The Mac backup works now.
2. **Let the worker take render jobs.** Today the queue (`aob-director-render`, in `aob-dispute`) only accepts GitHub Actions. It needs a worker login. That's an Edge Function change.
3. **Turn off the GitHub Actions render schedule** once the worker is live. Faster renders and no more GitHub minutes.
4. **Director reads `analysis.json`** instead of guessing from 6 stills: real caption placement, zoom timing and pause cuts.
5. **Lab buttons:** "Add cinematic effect" (shows the price, he taps) and "Open in Resolve" on each video.
6. **Runway and Higgsfield API accounts.** He creates them and adds the keys himself. A Runway Dev connector is also available in Claude.
7. **Supabase Pro ($25/mo)** when footage storage outgrows the current plan.
