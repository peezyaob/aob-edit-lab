# Studio 3 development tracker

Status words: **Verified** = built and checked by a test that measures the result. **Built** = works in code and unit tests, not checked end to end. **Partial** = some of it works. **Existing** = was already in the Lab and kept. **Not started**.
A screen existing is never enough to call something done.

Last updated 2026-12-23. Nothing here is merged, published or deployed. Work is on `feat/source-only-clips` (PR #91, draft).

## Phases
| Phase | Status |
|---|---|
| 1 Audit | Done (below) |
| 2 Editor | Verified in desktop Chromium; needs a real iPhone |
| 3 Interface | Not started |
| 4 Production workflow | Existing pieces only; unified project not started |
| 5 AI Director | Partial: the plan shows on the timeline and can be added as editable layers |
| 6 Higgsfield | Blocked: the edit endpoint is not verified (see Blockers) |
| 7 Advanced tools | Partial: color sliders, effects, beat marks |
| 8 Finalization | Not started |

## The 20 upgrades
| Upgrade | Status |
|---|---|
| Cinematic Home | Not started (Today tab exists) |
| Premium Glassmorphism | Partial: editor only |
| Visual Video Library | Existing list and board; redesign not started |
| AI Director Command Center | Partial |
| Professional Editing Workspace | Verified in Chromium |
| Motion & Microinteractions | Partial: editor only |
| Redesigned Script Studio | Existing Scripts tab; redesign not started |
| Visual Production Pipeline | Existing board; six phases not started |
| Intelligent Decision Center | Existing Decide tab |
| Signature AOB Branding | Partial: editor only |
| Adaptive Creative Workspaces | Partial: Simple and Professional editor modes |
| Infinity Creative Canvas | Not started |
| AI Creative Copilot | Existing "tell the team"; no live copilot |
| Live Effects & Animation Library | Partial: 9 effects and layer animations in the editor |
| Professional Color Laboratory | Partial: 7 sliders per clip; no scopes, curves or LUTs |
| Smart Multilayer Timeline | Verified in Chromium |
| AOB Brand DNA Engine | Existing profile lists; profiles not started |
| One Video to Complete Campaign | Not started |
| Immersive Review Theater | Existing Results screen; redesign not started |
| Creative Intelligence & Growth Center | Existing analytics; no new center |

## Editor: what works
| Feature | Status | How it was checked |
|---|---|---|
| Filmstrip from the real video, waveform | Built | Seen in screenshots |
| Scrub, split, trim, reorder, undo, pinch zoom by touch | Verified | `tests/browser/touch.mjs` |
| Text, graphics, B-roll, effects, voice, music, sound effect layers | Verified for B-roll, graphics, one effect and music in the saved file; the rest Built | `tests/browser/export.mjs` |
| Hidden layers stay out of the saved file | Verified | export test |
| Keyframes, speed 0.25x to 4x, square canvas, exposure, mono | Verified | export test |
| Music dips under captions, stays on beat across cuts | Verified | export test |
| Layers stay on their moment when earlier footage changes | Verified | `tests/unit/layers.test.ts` |
| Voiceover recording | Built | Not run: the test browser has no microphone |
| Fits 320, 375, 390, 430, 768, 1024 and 1440 wide, 44px controls | Verified at simulated sizes | touch test |

## Test results (2026-12-23)
- `npm test`: 89 pass, 0 fail. `npm run build`: pass.
- `node tests/browser/export.mjs`: all pass. Files were saved by Chromium as WebM and measured with ffmpeg.
- `node tests/browser/touch.mjs`: all pass, simulated phone sizes in Chromium.
- Python worker tests: pass, except `test_director_transcription_model.py`, which needs `espeak-ng` and was not run.
- Deno function tests: not run (Deno isn't installed here).
- **Not done: any test on a real iPhone or in Safari.** iPhone saves MP4 through a different recorder.

## Bugs fixed on the way
- Captions already in the picture were drawn a second time on export.
- The saved file started about 90 ms late, which clipped the first word.
- A save could hang forever; it now stops with a message after 20 seconds without progress.
- PR #91 broke the AI clip idea test. The test now matches the stricter prompt rule and checks that other prompts are refused.

## Known limits
- Saving plays the edit through once in real time with the screen open. A server or WebCodecs export is future work.
- A saved file can start with up to 0.2 s of still first frame.
- Added music, pictures and voice live only in this browser. Clearing site data removes them.
- No dissolves or speed curves. Frame stepping assumes 30 fps.
- Word highlighting is estimated from word length, not from word timings.
- The plan's `gold-sweep` is named as not available, not converted.
- Where the worker removed pauses, caption and mark times can drift from the finished render.
- The beat finder is tested on a synthetic beat, not on a real song.

## Audit
- Production branch `live` is at PR #88. `main` is ahead with PRs #89 and #90. Auto-publish is off.
- Render jobs: 9 completed, 3 failed as "Removed by owner", none stuck. `director_fx_jobs` is empty.
- Edge function `video-script` runs in Supabase but its code isn't in this repo.

## Blockers
- **Higgsfield footage editing.** Text-to-video endpoints are documented, but the field names for editing an existing clip aren't confirmed, nor are price, retention or whether the subscription covers API use. `HF_VIDEO_EDIT_MODEL` stays unset and paid execution stays off. Whether `HF_KEY` and `FX_HIGGSFIELD_PRICES` are set was not checked.

## To deploy later (needs Peezy's go-ahead)
1. Merge PR #91 into `main` (builds nothing on Netlify).
2. Review and deploy PR #91's changes to the Supabase functions and the render worker. The editor needs neither, and no database migration.
3. Fast-forward `live` to `main`, then publish that deploy in Netlify. One production build, about 15 credits.
