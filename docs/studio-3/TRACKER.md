# Studio 3 development tracker

Status words: **Verified** = built and checked by a test that measures the result. **Built** = works in code and unit tests, not checked end to end. **Partial** = some of it works. **Existing** = was already in the Lab and kept. **Not started**.
A screen existing is never enough to call something done.

Last updated 2026-12-23. Peezy approved the first release on 2026-12-23 with Higgsfield footage editing left off. The assistant and the rest of Projects and Assets are finished on PR #92, not released. Color lab and music video tools are finished there too.

## Phases
| Phase | Status |
|---|---|
| 1 Audit | Done (below) |
| 2 Editor | Verified in desktop Chromium; needs a real iPhone |
| 3 Interface | Built and checked in desktop Chromium against pretend data; needs a real iPhone |
| 4 Production workflow | Built and checked in desktop Chromium against pretend data: start from an idea, script, footage, song or reference; shoot plan and filmed checklist; full-screen review; campaign from one video |
| 5 AI Director | Built and checked in desktop Chromium against pretend data: every decision can be changed on its own. The server part went live 2026-12-23; not yet tried on a real video |
| 6 Higgsfield | Blocked: the edit endpoint is not verified (see Blockers) |
| 7 Advanced tools | Built on PR #92: color lab, music video tools, dissolves, speed curves, suggested effects, Design Studio, brand profiles, approved AI clips in the edit |
| 8 Finalization | Review done on PR #92: five independent reviews, fixes and a recheck. Release, real iPhone and live checks remain |

## The 20 upgrades
| Upgrade | Status |
|---|---|
| Cinematic Home | Built: greeting, big review card with a real still, quick actions, in production, recent projects, top 3 next steps |
| Premium Glassmorphism | Built across the app |
| Visual Video Library | Built: gallery with stills from the real footage, plus list and board |
| AI Director Command Center | Built: every decision listed, changed, turned off, moved or put back; Automatic, Assisted and Professional. Not tried with a real render |
| Professional Editing Workspace | Verified in Chromium |
| Motion & Microinteractions | Built: opening sequence, one set of press, screen, list and sheet motion, pull down to close, a short waveform when a render finishes. The editor keeps its own |
| Redesigned Script Studio | Built: Words, Scenes, Shoot, Post, favorites, duplicate, safe saves, teleprompter from any scene. No AI rewriting: asking Don sends a note |
| Visual Production Pipeline | Built: six phases worked out from existing fields, five ways to start, a filming plan with a checklist on every project |
| Intelligent Decision Center | Existing decisions, now under Intelligence with a count on the dock |
| Signature AOB Branding | Built: mark, opening sequence, palette and type everywhere |
| Adaptive Creative Workspaces | Partial: Simple and Professional editor modes |
| Infinity Creative Canvas | Built: Design Studio with covers, thumbnails, carousels up to 20 pages, quotes, ads and a free canvas; saves real PNGs. Fixed page sizes, not an endless board. Designs stay in one browser |
| AI Creative Copilot | Partial: the search box answers plain questions, opens any page, and prepares ideas, notes and change requests. Word rules, not AI, and it says so |
| Live Effects & Animation Library | Partial: 9 effects and layer animations in the editor |
| Professional Color Laboratory | Verified in Chromium: sliders, curves, shadow/midtone/highlight balance, .cube LUTs, looks, copy and paste, waveform and histogram. Measured in the saved file |
| Smart Multilayer Timeline | Verified in Chromium |
| AOB Brand DNA Engine | Partial: brand profiles for AOB, Born Peezy and custom clients drive colors, fonts, handle, logo and checks in designs. The AI Director's first plan, the Coach and Learn read them (deployed 2026-12-23, not yet tried on real data). A commercial records its client and uses that client's brand in the AI Director, notes, designs and the post preview. The renderer still draws AOB's colors in some graphics |
| One Video to Complete Campaign | Partial: eight pieces per video with what exists, lines and time ranges picked by plain rules (not AI), and requests to the team. Nothing is made automatically |
| Immersive Review Theater | Built: full-screen review, versions at the same second, side by side on wide screens, notes on the scrubber |
| Creative Intelligence & Growth Center | Built: follower progress, saves, shares and follows per video, and patterns only when there are enough videos. No projections. Not checked against real records |

## Interface: where everything went
| Section | Holds |
|---|---|
| Home | Greeting, review card, quick actions, in production, recent, next steps, to-dos, idea box, goal |
| Projects | Videos (gallery, list, board), Scripts and Ideas, Carousels, Calendar (content, posting, mix). A video holds its plan, review and campaign |
| Create | Start a project, upload and auto edit, edit a phone video with no upload, music video, script, teleprompter, design, AI clip, idea |
| Assets | Brand (house style, rotation, guides, brand profiles, creator profile), Library (B-roll, keywords, vault), Effects, This phone |
| Intelligence | Decisions and tell the team, Results, Team (check-ins, weekly report, learn, learned), AI clips, Health |

Old links (`#upload #videos #scripts #plan #inbox #studio`) still open the right place. `tests/browser/shell.mjs` checks that every old screen is still reachable, that browsing writes nothing, and that 16 screens fit at 7 widths.

On PR #92: Designs, project types, drafts, completed and archive in Projects; podcast, commercial, thumbnail and storyboard in Create; Favorites, Templates, Presets (design looks) and Fonts in Assets. Not built because nothing real is behind them: a music library, LUTs and a transitions shelf.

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
| Voiceover recording | Built | Checked in Chromium with a pretend microphone, including an imitation of the iPhone audio rule. Needs a real iPhone |
| Fits 320, 375, 390, 430, 768, 1024 and 1440 wide, 44px controls | Verified at simulated sizes | touch test |

## Test results (2026-12-23)
- PR #92 with everything merged: `npm test` 295 pass, build passes, and every suite in `tests/browser` passes, including all 57 checks in `export.mjs`.
- First release: `npm test` 222 pass, 0 fail. `npm run build`: pass.
- `scripts.mjs`, `director.mjs`, `health.mjs`, `design.mjs`, `growth.mjs`, `production.mjs` in `tests/browser`: all pass, desktop Chromium with pretend data.
- `node tests/browser/export.mjs`: all pass. Files were saved by Chromium as WebM and measured with ffmpeg.
- `node tests/browser/shell.mjs`: all pass. The real app with every Lab call answered by the test, so no live data was read or changed.
- `node tests/browser/touch.mjs`: all pass, simulated phone sizes in Chromium.
- Python worker tests: pass, except `test_director_transcription_model.py`, which needs `espeak-ng` and was not run.
- Deno: both Director functions type-check, 23 function tests pass (run from a scratch copy).
- `touch.mjs` and `editor-fixes.mjs` pass on the release code. `export.mjs` has 8 cases; on a busy machine run them one at a time (`export.mjs cuts`).
- **Not done: any test on a real iPhone or in Safari.** iPhone saves MP4 through a different recorder.

## Bugs fixed on the way
- 18 faults from the editor review, one check each in `tests/browser/editor-fixes.mjs`: expired links during a save, late recordings, undo steps, fades at the end, Director effects after trims, unreadable drafts and more.
- Home was 343 px wide on a 320 px phone. The width checks missed it because they compared against the browser's own widened page; they now use the real screen width.
- Captions already in the picture were drawn a second time on export.
- The saved file started about 90 ms late, which clipped the first word.
- A save could hang forever; it now stops with a message after 20 seconds without progress.
- PR #91 broke the AI clip idea test. The test now matches the stricter prompt rule and checks that other prompts are refused.

## Known limits
- PR #92 server part: `aob-ai-director` v44, `lab-coach` v13 and `lab-learn` v12 deployed 2026-12-23. Not yet run on real data with brand profiles or project notes. Since 2026-12-26 the second look, "Change something" and a new length read them too (last section).
- Dissolves play two videos at once. Try one on a real iPhone before relying on it. They need footage that was cut away; the sheet says when there isn't enough.
- A Higgsfield request marked done without a direct https video link can't go in the edit. The page says so.
- Music video: added sound landed 100 to 120 ms before the picture in saved files; now within 60 ms in Chromium. **Save one short music video on a real iPhone and watch the lips before relying on it.**
- Music video: a 3 minute song takes about 3 minutes to save with the screen on. Beats are loudness jumps, not musical bars. Lining up by sound was only tried on made-up audio.
- Added clips, songs and LUTs live on one phone. If one is missing the editor names it and blocks saving.
- PR #92: podcast and commercial answers don't reach the AI Director. Calendar posts are matched to videos by title only. Archived projects still show on Home, in Decisions, search and the calendar.
- PR #92: if the connection drops just after a note reaches the server, the ask box says it did not save, and sending again makes a second note.
- PR #92: first JavaScript is about 143 KB compressed, 3 KB more than before.
- Closing the Audio sheet while recording throws that recording away. If the phone is offline when a video link runs out, reopen the editor.
- An unreadable draft is copied to `.unread` on the phone; there is no button to reopen it.
- AOB designs carry no Instagram handle, at Peezy's request. One can still be typed in under Assets, Brand.
- Designs, logos and design pictures are kept in one browser only. Clearing its data removes them, and the team can't see them.
- Peezy still needs to give: an AOB logo, the usual call to action, any required disclaimers, the Born Peezy brand details.
- Quote posts and follow-up scripts have no record in the Lab, so Campaign says "Not known" for them. Leads per video are not recorded either.
- The AI Director does not read references or filmed ticks. The filmed checklist is what Peezy ticks; nothing checks the footage.
- Health: "Render again" needs `aob-director-render` v15, deployed 2026-12-23. Not yet tried on a real failed render. Paid effects are not on that screen.
- A paid effect whose worker is killed outright stays "running". It is never retried, because it may have been charged.
- When the worker cuts pauses, zooms and flashes are not re-timed, so they can land off their word in steady and fast versions.
- Footage whose sound covers less than half the video now fails with a reason instead of delivering a short file.
- Nothing in this repo shows whether the team's jobs read the new script fields.
- A project's phase is worked out, not stored, so it can't be set by hand. A phase passed without its work shows as skipped.
- An idea or script with no video yet opens in Scripts, not in its own project page.
- Home and library stills need the video host to allow reading its pixels. If it does not, the card shows its initial instead. Not checked against live footage.
- A video edited straight from the phone is not a Lab project: it stays in this browser and has no review or posting steps.
- Saving plays the edit through once in real time with the screen open. A server or WebCodecs export is future work.
- A saved file can start with up to 0.2 s of still first frame.
- Saving is timing-sensitive. With another test running at the same time, a 4 s save came out 0.16 s long and failed its check; run alone it passed twice. Run `export.mjs` by itself, and expect the same drift on a busy phone.
- Added music, pictures and voice live only in this browser. Clearing site data removes them.
- Frame stepping assumes 30 fps.
- Word highlighting is estimated from word length, not from word timings.
- The plan's `gold-sweep` is named as not available, not converted.
- Where the worker removed pauses, caption and mark times can drift from the finished render.
- The beat finder is tested on a synthetic beat, not on a real song.

## Audit
- `main`, `live` and the published site were all at PR #92 (`61ae3d1`) on 2026-12-23. Auto-publish is off, so the site changes only when Peezy publishes a deploy.
- Render jobs: 9 completed, 3 failed as "Removed by owner", none stuck. `director_fx_jobs` is empty.
- Edge function `video-script` runs in Supabase but its code isn't in this repo.

## Blockers
- **Higgsfield footage editing.** Text-to-video endpoints are documented, but the field names for editing an existing clip aren't confirmed, nor are price, retention or whether the subscription covers API use. `HF_VIDEO_EDIT_MODEL` stays unset, so paid Higgsfield editing stays off. Runway effects are separate: they are still offered and run after a price is approved. Whether `HF_KEY` and `FX_HIGGSFIELD_PRICES` are set was not checked.

## First release, 2026-12-23
Done:
- PR #91 merged into `main`, and `live` fast-forwarded to it. That starts one Netlify production build.
- `aob-ai-director` v43 (sign-in check on) and `aob-director-render` v15 (sign-in check off, as before) deployed. The files sent match the repo exactly. No database change. To go back, redeploy the files from `a1299b6`.
- The corrected monthly effects cap is live with v43.

Waiting on Peezy:
1. Netlify: done with the second release below.
2. DigitalOcean: deploy `aob-render-worker` from `main`. Until then the worker's recovery fixes are not live; the old worker keeps rendering.

Later releases need a new go-ahead from Peezy.

## Second release, 2026-12-23 (PR #92)
Peezy's go-ahead: "Clients and do everything for me then publish".
- Functions deployed first; the files sent match the repo exactly: `aob-ai-director` v44 (sign-in check on), `lab-coach` v13 and `lab-learn` v12 (they check sign-in themselves). No database change. To go back, redeploy the files from `86aab6c`, but keep `lab-learn` v12: the older one has the security hole.
- PR #92 merged (`61ae3d1`), one Netlify build. Peezy published deploy `6b2bdabf5664eae071de9987` on 2026-12-23. Checked after: every file on lab.aobcg.com matches a build of `61ae3d1`, the sign-in page loads without errors at phone and desktop width, old links redirect, and the deploy is still locked. Not checked: anything behind sign-in. To go back, publish `6b2af19084cb669d012e8936`.
- The DigitalOcean step above was done by Peezy on 2026-12-23, 18:03 UTC.

## Client colors in finished videos, 2026-12-23
Peezy's go-ahead: "Do all for me".
- A commercial made for a client is drawn in the client's saved accent, main and words colors: opening text, notes, lines, boxes, frames, captions, popped words and the word behind the head. A client with no saved colors gets plain gray and white. Words that would be too dark to read become white. The two graphics that write AOB's words are left out.
- AOB's own videos: 23 plans covering every opening effect, graphic, style family and caption color give exactly the same drawing instructions as before.
- `aob-director-render` sends the colors with each render, read fresh from the card and its brand. If the card can't be read twice in a row, AOB's colors are used and the log says so. An older worker ignores the colors.
- Labels in What the Director decided no longer say gold, cream or burgundy. They show on the site after the next publish; `aob-ai-director` is redeployed then too. Nothing else waits on that.
- Live: `aob-director-render` v16, and Peezy deployed the DigitalOcean worker on 2026-12-23 (a new machine took over at 18:03 UTC; its exact commit wasn't checked). Not tried yet on a real client video.

## Clips whose sound stops early, 2026-12-23

Found while following a single clip that failed with "ffmpeg exited with status 234" at the sound encoder.

- [x] Sound shorter than the picture: with crossfades the encode hung (FFmpeg 6) or aborted (FFmpeg 7.1, the renderer's version); without them the video was cut off where the sound stopped. Silence now fills the gap.
- [x] A failed encode is tried once more with the clip's sound rebuilt as a clean track, and the full error is printed. No paid step is repeated.
- [x] FFmpeg 7.1 marks the last frame after crossfades as not for playback, and the final check rejected the finished video for it. The check now allows only frames marked that way.
- [x] **Cause of "status 234" found and reproduced:** the gold sweep. It used `t` in FFmpeg's drawbox as time, but there `t` is the box's thickness, so the line never showed in any video. FFmpeg 7.1.6 (December 2026) stops the render on it. The worker installs the newest FFmpeg at each build. All three versions that failed this way had a gold sweep; none of the other three did. The sweep is now a gold strip that really crosses the picture.
- [x] The saved failure note now starts with the first complaint, which names what broke, not only the last four lines.
- [x] Crossfades read the sound from their own copy of the file. Same picture and sound to the frame, peak memory 1,735 MB down to 697 MB on a 30 second clip. The worker restarted at 21:45 UTC while rendering a crossfaded clip; running out of memory is likely but not confirmed.
- [x] The second look (audio-refine) could be cut off at 6,000 tokens (it happened three times on 2026-12-23). Fixed in the 2026-12-24 batch below; live once `aob-ai-director` is deployed.

Tested with generated clips on FFmpeg 6.1, 7.1.1 and 7.1.6 (built here from the release/7.1 branch), not on the real renderer.

## Slow music videos, 2026-12-23

- IMG 2956 (4 clips and a song) was still being combined after 71 minutes. rain-ju, the same clips and song, took at most 37 on 2026-12-21, before the "original quality" change (#58) moved that step to a much slower encoder setting.
- Measured here on generated footage: the newer setting takes about 3 to 4 times as long as the one rain-ju used. The renderer's own log was not readable, so the cause is inferred from this and the timing.
- Changed: `director_music.py` and `director_join.py` encode the working copy with `superfast` at the same CRF 12. In the test that was about 4 times quicker than `fast`, scored slightly higher for detail, and made a larger file.
- Changed: a combined file is kept when saving it fails, so the next version saves it instead of building it again.
- The worker then stopped at about 19:34 UTC, 72 minutes in, without handing version 1 back, and started the combining again for version 2. A normal stop hands the job back, so this looks like a hard kill for memory or disk. Not confirmed: that needs the DigitalOcean log.
- Changed: each large working file is deleted as soon as it is used. One 4K encode here peaked at 1.3 GB with `superfast` and 2.0 GB with `fast`; the worker has 4 GB.
- Deployed 19:52 UTC. The worker stopped again at the same step, after 19 minutes instead of 72. The step is faster, but something at that point still kills the worker. rain-ju passed it with smaller working files, so their size is the likely cause (inferred: no worker log).
- Changed: no full-length copy of every clip is made any more. Each cut is encoded straight from the uploaded clip, with a data-rate ceiling, and the combined file is not copied again for the render. On two generated 8-second 4K clips: 8 s instead of 16, encoder memory 281 MB instead of 456, disk 46 MB instead of 75. Frame timing matches the old way or is closer.
- The second change is not live until the render worker is deployed again from `main`.

## Computer layout, 2026-12-23
Built and checked in desktop Chromium with pretend data, not yet on a real computer or in Safari. Not published.
- From 1024 px wide the menu runs down the left side and covers nothing (icons only below 1280). It stays while a project is open. Phones keep the menu at the bottom.
- Lists, decisions, scripts and the pipeline use the width; all six pipeline columns fit from 1440.
- From 1100 px a project keeps its video, versions and main buttons in view on the right while the rest scrolls.
- Clips can be dropped anywhere on the Upload screen. Dropping sends nothing.
- Editor keys: Space, arrows, Shift + arrows, Home, End, S, Delete, M, + and -, undo, redo, Escape, and ? for the list. `/` opens the search.
- Words say "this device" where they said "this phone".
- Fixed on phones too: Full screen on a project hid the video instead of enlarging it.
- Saved-video test, three runs each in turn: `main` failed 2, 3 and 3 timing checks, this build 0, 2 and 1. Different checks each time, so not caused here, and still open.
- Test: `tests/browser/desktop.mjs` at 1024, 1440 and 1920, plus a 390 phone check.

## iPhone playback, 2026-12-23
From Peezy's screen recording and screenshot. Tested in desktop Chromium at phone size with pretend data. **Not yet checked on a real iPhone.**
- Editor: when the footage loads slowly, playback waits for it instead of restarting over and over. This covers a clip playing with its own sound. With added music or sound layers the earlier restart rule still applies.
- Project page: the player rests on a picture instead of the black first moment, still plays from the start, and is no longer rebuilt every 15 seconds while another version renders.
- Full screen: the published site (`61ae3d18`) hides the whole page, which looks like a freeze. Already fixed on `main` by PR #94; now has its own test.
- "Watch it" links to a video file play inside the Lab (`WatchLink.tsx`). They used to open the file itself. The server log for 2:43-2:44 pm shows a file opened that way, then the old Lab page loading its data on the phone. The old page is off the site, so the phone most likely showed a copy it had kept. The Studio now asks for its addresses again once per device to replace such copies; whether that clears it on that phone is not proven.
- Saved-video test: timing checks still miss on both versions (`main` 3; this build 1 and 3, see the PR for the last run). The preview changes do not apply while a video is being saved.
- Test: `tests/browser/phone-playback.mjs`. On the old code its picture, stutter and same-player checks fail; on the published code its full-screen check fails.

## Resolve, second look, Change something, music, 2026-12-24
PR #98 was published 2026-12-24 00:55 UTC. All six waiting renders finished; nobody on the build side has watched them. **This section is not live yet.**
- "Finish in DaVinci Resolve" had no file behind it: storage refused the timeline because the `director-renders` bucket only takes MP4. Migration `20261224010000_director_resolve_timeline_type.sql` adds the timeline type. **Not applied; needs Peezy's OK.** The timeline also gets real frame rates, whole frames, the right file name and no pause cuts in music videos. A video gets its timeline the next time its first version is rendered. Not opened in real Resolve.
- Second look and "Change something" have room for a full answer, stop before the server's time limit, and say why when the AI refuses.
- "Change something" at 00:39 UTC was refused by the AI provider (a 400). The reason was not logged. The AI account may be out of credit; not confirmed. The next refusal says why.
- Added music no longer makes the editor preview jump and restart when footage is slow: the song stops with the footage and both go on together. The new checks in `phone-playback.mjs` fail on the published player and pass here. Not checked on a real iPhone.
- **Rain - Ju and IMG 2956 never loaded on the iPhone ("This version didn't load on this device").** The first diagnosis (pixels a hair off square) was wrong: Rain - Ju was remade with square pixels on 2026-12-24 and still did not load. **Cause, reproduced with FFmpeg 7.1 (the worker's version family) on the real footage:** renders without crossfades lost their frame rate at the last speed step, so the encoder marked a plain 1080p file as H.264 level 6.2. The phone reads that mark in the first 1,446 bytes and gives up. Crossfade renders come out level 4.0, and those are the ones that play. The renderer now states the frame rate, and refuses to mark anything above level 5.2 finished (`test_render_output_qc.py`). Same clips, old code 6.2, new code 4.0. **Confirmed by the owner on the iPhone 2026-12-24: the remade Rain - Ju Signature plays.** The other six are being remade.
- **The render worker was killed twice while remaking (2026-12-24):** 68 seconds into Rain - Ju Experimental, 22 minutes into Music video "Signature Cut". Rain - Ju Experimental: the "wall of small screens" (pullback) opened the video eight times at once and took 2.4 GB (4.5 GB on 4K); the worker has 4 GB. Reproduced here in a 2 GB container: old code runs out of memory, new code does not, and the pictures are identical. Signature Cut: cause not proven, but its two heavy steps are smaller now: head masking runs in its own process, so its 0.5 GB is given back, and reading and encoding use a fixed number of threads instead of one per core of the host. **Not live until the worker is deployed again.**
- A version whose worker is killed no longer sits at "rendering" for up to three hours. The worker reports in every minute, and the queue takes a silent render back after 15 minutes (an idle worker checks every 10 minutes), up to 3 tries. No migration. Both parts deployed 2026-12-24 (function v17, worker 09:54 UTC); no real crash has tested it yet.
- **All 7 versions that would not load on the iPhone are remade (2026-12-24).** Peezy confirmed Rain - Ju Signature and Experimental and Music video "Signature Cut" on the iPhone. The other four streamed normally to it in the server log. Neither crashed version crashed again.
- **Ended sign-in (2026-12-24):** signing out in the main AOB app ends the sign-in on every device. The Lab kept its old pass, so saved data loaded while videos said "Can't reach the renders right now". It now shows the sign-in screen and says you were signed out. Built and tested; published by Peezy on 2026-12-24 (deploy 6b2cf143).
- **AI key (2026-12-24):** the Lab's AI key now belongs to the organization that has the promo credit. Script writing works again.
- **Save to phone (2026-12-24):** on an iPhone the button only played the video. It now gets the file, then opens the share sheet with Save Video; computers download it. Same for Save the video in Prepare to post. Tested with a pretend share sheet, **not on a real iPhone, not published yet**.
- **The AI account is out of credit** (function log, 2026-12-24 06:08 UTC). IMG 2956 rendered from its first plan, without the second look. "Change something" and new plans fail until credit is added.
- **Live since 2026-12-24:** PR #99 (site published by the owner, AI Director function v45, DaVinci Resolve files saved with new renders).
- AI Director: no blocked styles. Any version may use any look, captions, pace and transition, up to 8 graphics at up to 12 timed moments. Words on a graphic must have been said in the video. No two versions keep the same look and captions.
- New server action `plan-script`: writes a filming plan for one script when Peezy taps for it. Uses the AI account.

### Peezy's five requests, same batch (not live yet)
- **Choosing a version.** Choosing only marks the version to use; the video was always finished already. The page now says so and shows what comes next: Post it, Edit it myself, Change something, Save to phone. Each version shows its state (Your choice, Ready to watch, Rendering, Failed).
- **Less text.** Safety check, script scores, verdicts and most hints are gone from the screens. Hidden only: the saved data stays and Don still runs the checks. Kept: price approval, "nothing posts" lines, errors, and Prepare to post's own check of the finished file.
- **Filming plan fills itself.** Props, angles, wardrobe, lighting, delivery notes, hook, caption and edit notes fill in when a script is opened. What viewers read (caption, cover, on-screen hook, graphics) comes only from the title, the hook and the ask, and skips result claims. Key facts stay blank. Free, never writes over what was typed, never refills a cleared field. "Write these with AI" is a tap and uses the AI account.
- **One mixed style.** No blocked or separate styles for the Director; "Choose myself" stays only for videos without a Director plan. With a plan, that page points to What the Director decided, which really renders a change.
- **Why the visuals looked simple.** The renderer drew plain boxes with fixed labels, and several visuals shared one box. All 24 now have their own drawn, moving graphic (`scripts/director_visuals.py`). Adds about 6 to 33 seconds to a 30-second render. Graphics are in front of the person, not behind.
- All 12 openings are drawn and moving too (big word, countdown, split, type swap, replay, quick cuts, stamp and the rest). Two stay marked approximate: behind and doodle.
- Comment, email, DM and inbox graphics are used only when a keyword is marked Tested. Request changes says so, and never renders the same video again for nothing.
- A title at the start no longer collides with captions placed at the top.

**Tests, 2026-12-24:** 365 app tests, all Python render tests except the transcription model one (its speech tool isn't installed here), and every browser suite except export pass. (Fixed 2026-12-25, see the end.) In export, only the "beats" case fails, on and off, and it does the same on the version live now: the last cut of a video cut on the beat can land about half a second late when saved from the editor. Open, not caused by this batch.
**Not checked:** a real iPhone, real DaVinci Resolve, a live AI answer, the worker's Docker build.

**Order to go live:** 1. storage setting (migration), 2. merge to `main`, 3. Peezy deploys the render worker on DigitalOcean, 4. deploy `aob-ai-director`, 5. site build, 6. Peezy presses Publish. The worker goes before the function: the old worker still prints "AOB / KEY POINT" on graphics a client video may now use. Then re-render the 7 versions that don't load, after asking.

## Final review, 2026-12-23 (PR #92)
Five reviews (data, editor, server, everyday steps, design) gave 52 findings. Almost all were fixed, then rechecked by someone else. After client branding: 316 unit tests, 25 server tests, the build and every browser suite pass in desktop Chromium with pretend data. The saved-video suite had timing failures in full runs on the final code (length up to 0.26 s over, cuts or color marks off by up to 0.07 s). The version before client branding, which passed earlier, failed the same way when rerun, so it is not from that change; the affected sections pass twice each when run alone. Likely the test machine's speed, not proven.

**Security, fixed on the live site 2026-12-23:** `lab-learn` v11 let any signed-in account in the shared project use it, not only the Lab owner. v12 checks for the owner. Unsigned and invalid requests are refused; a signed-in non-owner was not tried live. Whether anyone else used v11 was not checked.

**Left open**
- Cut list and storyboard in a video's settings still save the whole list loaded on open.
- An upload started from one of two waiting cards with the same script or title can land on the other.
- A picked cut shows in lists and on Home only after the project is opened.
- Placeholder text left in a design is still drawn; the check list warns.
- A failed cover save after versions changed shows a general connection message.
- Not tested: an editor draft saved by this build opened in the first release.

**Decided by Peezy, 2026-12-23:** a commercial made for a client uses the client's brand. Built; `aob-ai-director` v44 is deployed. The graphics that write "AOB / KEY POINT" or "JOIN THE CONVERSATION" are never used for a client, and first plans have no gold sweep, burgundy caption box or cream border. Still AOB's colors in the finished video: the renderer's fixed gold, cream and burgundy in hook cards, sticky notes, statement, board and equation cards, scribbles, chat frame, phone outlines and paper strips. That needs a change in `scripts/render_director_jobs.py`. If a client is picked after the first plan and the render can't reach `aob-ai-director` at all, that render still uses the old plan.

**Peezy decides:** whether gold should be for selection only.

## Music videos: real grade, real edit (2026-12-24)

Owner: "How come my edit lab still doesn't color grade or edit music videos correctly". Then: "Don't re-edit the videos just make sure it's working for the next upload". No existing video is remade or queued.

Why it was wrong: every version got one contrast and saturation filter and the clips were never matched; the crop followed one slow face track across all cuts; the clips took turns in the same order every two bars; a take that matched the song at 0.244 (limit 0.25) played as unsynced filler; the plan was a talking-Reel plan (stickers, quote cards, zooms at round seconds); the typed lyrics were lost when the AI's second look failed; and the renderer never read the owner's color and music video notes.

- [x] `scripts/director_mv.py` (new): balance per clip on skin and exposure, a real look per version, a shot list on the beat (about 1 to 1.6 seconds a shot, bursts into new parts, longer holds on calm bars), the crop set per shot
- [x] `director_music.py`: a clear match counts as a take, so lips stay in sync. The shot list travels in the joined file's comment tag
- [x] Music videos show only typed lyrics, never guessed words, stickers or quote cards. Changes he asks for himself stay
- [x] `aob-ai-director`: told when an upload is a music video. Type check passed; not yet run with the live AI
- [x] Tests: `test_director_mv.py`, plus the existing renderer tests and full local renders of real footage
- [x] Merged (PR #106), render worker deployed by the owner, `aob-ai-director` v46 live
- [ ] Check the first new music video upload

Limits: one song file has to be attached at upload, otherwise the video is treated as a normal Reel. Older joined files have no shot list and keep their old cut. No app change, so no Netlify build.

Also: Save to phone has been published since 2026-12-24.

## Small leftovers (2026-12-25)

- [x] Stories in Video settings: Save puts the picture or video in Photos on a phone, or downloads it on a computer. "Open to save" only opened it
- [x] Client videos: the step badge and the chat frame no longer disappear on near-black brands. AOB's own colors are unchanged
- [x] A graphic that says "Step 1 of 3" shows badge 1 without a stray "Of 3"
- [x] Merged (PR #107) and published 2026-12-25 (`599662f`). The owner said the render worker was deployed; not checked from here

## No flash at the end of a saved edit (2026-12-25)

- [x] A video saved from the editor could flash a frame or so of footage from past a cut or past the end. That was the open "beats" failure: the cuts themselves were on the beat. The save now holds the last good frame. New test `ahead` makes footage run fast on purpose: the old code failed 5 of 5 runs, the new code passed 5 of 5. The whole export suite passes
- [x] Merged (PR #108) and published 2026-12-25 (`2c17b07`)

## Uploads survive a locked phone (2026-12-25)

Seen live: a nine-clip upload stopped after 75 MB, and the second try started again from zero under a new upload. Most likely the phone locked and then handed the clips over in another order; the logs can't show either for certain.

- [x] The screen stays on while an upload runs, where the phone allows it
- [x] A dropped connection or a locked phone no longer needs a tap: the upload waits and carries on by itself. It gives up after four goes in a row that saved nothing
- [x] After the page is closed, picking the same clips in any order continues the unfinished upload. Clips moved by hand start a new one
- [x] Tests: `tests/unit/uploadResume.test.ts`, `tests/browser/upload.mjs` (12 checks; the old code fails 7 of them)
- [x] Merged (PR #109)
- [x] Published 2026-12-26 with the next site build (no worker, database or function change)

Limits: the page still has to stay open. If the phone converts a clip again and its size changes, it is another file, so the upload starts over. Not tried on a real iPhone. The first try's 75 MB is dropped by storage after 24 hours; its `content_videos` row stays at `uploading`.

## The first plan no longer says a clip has no sound (2026-12-25)

- [x] The first plan is made from still pictures, before the worker listens. It was told `audioPresent: false`, so it wrote "no audio was detected" about nine clips that all have a sound track. It is now told the sound wasn't measured yet
- [x] Merged, and `aob-ai-director` updated (verify_jwt true). Not yet seen in a live run

## Long videos made of many clips stop killing the worker (2026-12-25)

Seen live: nine 4K clips (272 s, 559 MB). Every try died about 13 minutes in, while joining, and started again from nothing.

- [x] Cause, measured with the same clips: the join kept the uploads, a converted copy of each and the joined file together, 2,760 MB of disk, and FFmpeg had no thread limit on 4K. The worker's own log wasn't readable, so whether disk or memory ended it is inferred
- [x] Each upload is deleted once converted, all copies share a 600 MB budget, and FFmpeg uses two threads: 1,218 MB of disk, 363 MB of memory instead of 543. Same length and frame count
- [x] The size budget also covers music videos, and cutting pauses uses two threads
- [x] Merged in #110 and deployed 2026-12-25. The join passed on the real worker: joined video saved 17:41 UTC, 20 minutes after it started
- [x] When every version failed, the project page said "Watch the 3 versions and choose one". It now says none finished, that the clips are saved, and why in plain words
- [x] Slow upload of the same video: 2 clips took 12 minutes, nothing arrived for 37 minutes, then 7 clips took 45 seconds. That stop is what #109 handles; it isn't on the live site yet

## The worker also stopped while listening to a long video (2026-12-25)

After the join passed, two versions stopped 2 to 3 minutes into speech-to-text, the worker restarting both times.

- [x] Sound is listened to at most a minute at a time, cut where it is quietest, so memory no longer grows with length
- [x] The speech model (about 480 MB) is built into the worker image instead of being downloaded after every start
- [x] The final video's sound is finished before the picture is encoded. Same picture to the pixel, matching sound; peak 886 MB down to 779 MB on a 24 s crossfaded clip
- [x] The worker is the 2 GB, 1 vCPU size ($25 a month), as the numbers suggested. 4 GB with 2 vCPU is $50. Owner's choice, not made yet
- [x] Merged in #112 and deployed 2026-12-25. Listening passed on the real worker at 19:12 UTC and the second look ran

## The final render also stopped (2026-12-25)

Both versions that reached the last step stopped a few minutes into it.

- [x] Found by measuring: FFmpeg's `-shortest` held about ten seconds of full-size pictures back to compare picture and sound. On the vlog, memory went from 575 MB to 1,489 MB within 17 seconds of video. Without it, it stays near 510 MB
- [x] The finished length is stated instead (`-t`), so the video still ends with the picture. The same setting is gone from joining clips without sound
- [x] Merged in #113 and deployed 2026-12-25. The full 272 s vlog then got much further but still stopped after 65 to 69 minutes on the 2 GB worker. Not solved for long full-length videos; its three versions were cancelled and a short cut was made by hand

## Best moments, whole framing, story timeline, better captions, final check (2026-12-26)

The owner liked a cut made by hand and asked for the lab to do the same. Draft until the owner says so. No database change: a plan without the new `wants` field renders as before, and music videos ignore it.

- [x] Upload has a Length (Full, 30, 60, 90 seconds). The AI reads the timed words and small pictures from the whole video and picks what stays; the worker cuts on whole spoken lines. Without an answer the worker picks by itself
- [x] "Keep my framing, no zoom" is on by default: a wide clip is shown whole over a soft copy of itself, with titles, graphics and captions beside it
- [x] Story timeline with chapter names, on by itself when a length is picked
- [x] Better captions: NVIDIA Parakeet (free, English) listens twice in 20 second pieces and lines it is unsure of get no caption. The small Whisper model still tells the language, does songs and other languages, and takes over when under 1.3 GB of memory is free
- [x] Final check before each render: overlapping words are taken out (all videos), and a filled frame that would cut faces becomes whole clips
- [x] Cutting runs one part at a time. All 18 parts in one FFmpeg run ran a 16 GB machine out of memory
- [x] The owner's vlog rendered at 60 seconds in all three styles with the real worker code, using moments written by hand
- [x] Tests: `scripts/test_director_story.py`, `tests/unit/story.test.ts`, `tests/browser/upload.mjs`
- [ ] Not yet run: the live AI choosing the moments, the new worker image, the speech reader on the 2 GB worker
- [x] Live 2026-12-26: `aob-ai-director` v48, render worker deployed by the owner, site published 01:57 UTC

Limits: a length can be changed after the first render (next section). The worker image grows by about 660 MB. Captions in a loud room still have mistakes.

## Long videos on the 2 GB worker (2026-12-26)

- [x] Measured the full 272 s vlog in a 2 GB box where files count as memory: it climbs to 2,003 of 2,048 MB just before the end, where the worker stopped. Working copy, finished file and FFmpeg together; the real worker also holds its speech and face tools. Its logs were never readable, so this is the likely cause, not a proven one
- [x] Same video, same box, new code: finishes with a peak of 1,577 MB, 285 MB file instead of 396, same length, no visible difference side by side
- [x] Working copies of one video now stay near 400 MB together (was 600), and a finished video over 90 seconds near 300 MB (8.8 Mbit/s at 4.5 minutes, never under 6). Shorter finished videos are unchanged
- [x] Zooms enlarge only the seconds they show. Before, every frame of the video was enlarged once per zoom size. Same frames, checked on FFmpeg 6.1, 7.0 and 9.0
- [x] FFmpeg's filters use two threads instead of one per core of the shared machine
- [x] Merged in #115; render worker deployed by the owner, new one took over 02:50 UTC
- [x] One very large clip (over 400 MB, such as long 4K phone footage) gets a single lighter working copy for all three versions, at the finished size and its own frame rate. If that fails the clip is used as it is
- [x] Large-clip copy merged in #116
- [ ] Deploy the render worker for the large-clip copy (no hurry: the largest single clip so far is 308 MB)
- [ ] See a full-length video over 3 minutes finish on the real worker
- Limits: an encode stops after 90 minutes, so on 1 vCPU a full-length video tops out near 5 to 6 minutes.

## Change the length after the first render (2026-12-26)

Draft until the owner says so. No database change and no worker change. Nothing already made renders again by itself.

- [x] A finished version shows Length (Full, 30, 60, 90 seconds), "Keep my framing, no zoom" and "Story timeline" above what the Director decided. They wait in the same list as other changes, with before and after, and only that version renders again
- [x] "Put back the settings from before the last change" also brings back the old length, framing and moments
- [x] A new length or a timeline without chapters asks the AI once, when that version renders, to choose the moments again. It keeps his graphics and adds new ones only in empty kept parts. If the AI can't answer, the worker picks. Changing only the framing asks nothing
- [x] Music videos don't show it, because the song sets their length. The site hides it until the updated `aob-ai-director` is live, so the order of going live doesn't matter
- [x] Tests: `tests/unit/decisions.test.ts`, `tests/unit/clientServer.test.ts`, `tests/browser/director.mjs`
- [x] Merged in #117, `aob-ai-director` v49 live, Netlify build made
- [x] Published 04:58 UTC
- [ ] Not yet run: the live AI choosing moments again for a real video

## Brand profile and project notes in every look (2026-12-26)

Draft until the owner says so. Server only: no database, worker or site change.

- [x] The second look, "Change something" and a new length read the same brand profile and project notes as the first plan. A client's commercial still gets only the client's
- [x] In "Change something" the notes guide how his request is done and never change something he didn't ask for
- [x] Tests: `tests/unit/clientServer.test.ts`
- [x] Merged in #118
- [ ] Not yet run with the live AI

## The Director watches and listens to the whole video first (2026-12-26)

Draft until the owner says so. No database or site change.

- [x] Before: the first plan saw six pictures. Before the edit the AI got the timed words and sound measurements, and pictures of the whole video only when a length or timeline was picked
- [x] Now every upload except a music video sends up to 36 pictures from start to end (one every 1.5 s on a short video) and the loudness all through it, before anything is cut
- [x] The AI is told to watch them in order first, open on the strongest moment, and keep graphics off faces, food, text and what is being shown
- [x] If a picture or the sound can't be read, the video is made as before
- [x] Tests: `tests/unit/clientServer.test.ts`, `scripts/test_director_story.py`
- [x] Merged in #119, live as version 51. The owner deployed the render worker the same night (also brings #116)
- [ ] Not yet run with the live AI

Limits: pictures and loudness, not moving video or real hearing. It can't tell a laugh from music. That needs another AI service with its own key and bill, which the owner has to approve. Music videos keep their own rules.

## Write scripts in sections (2026-12-26)

From the owner's screen recording: a script split into named sections, orange for where to go, blue for what to do while saying it.

- [x] "Write a script" starts a new one on a page with the sections in place. "Write in sections" opens any older script the same way
- [x] Buttons add a section or a cue at the cursor. The saved script reads in color, and the teleprompter shows each cue small above its line
- [x] "Add sections and cues for me" asks the AI (`section-script`) on a tap. It never changes a word or a cue already written, and nothing saves until Save
- [x] Words still live in `hook`, `hooks`, `body` and `cta`. Cues are one new optional field, `beats`, so captions, videos and Don never read a cue as speech
- [x] Tests: `tests/unit/scriptDoc.test.ts`, `clientServer.test.ts`, `tests/browser/scripts.mjs`
- [x] Merged in #119, live as version 51, site published 06:21 UTC
- [ ] Not yet run with the live AI

## A first draft from an idea (2026-12-26)

- [x] On an empty script page: type an idea, pick 15, 30, 60 or 90 seconds, and the AI (`draft-script`) writes sections, cues and words
- [x] It reads the AOB brand profile and up to four recent scripts to sound like the owner. It may not promise results or invent facts, and lists facts to check before filming
- [x] Only on a tap, only onto an empty page, and nothing saves until Save
- [x] Tests: `clientServer.test.ts`, `scriptDoc.test.ts`, `tests/browser/scripts.mjs`
- [x] Merged in #120, live as version 52, site published 18:05 UTC
- [ ] Not yet run with the live AI

## The edit follows the script's sections (2026-12-26)

- [x] When a video is uploaded for a script with sections or cues, every AI look gets them: open strong on the claim, break the rhythm at the pattern interrupt, keep the planned move in the cut
- [x] What is really in the footage wins. A script without sections, a missing script and music videos work as before
- [x] Tests: `clientServer.test.ts`
- [x] Merged in #121, live as version 53
- [ ] Not yet run with the live AI

## Scripts sorted by topic (2026-12-26)

- [x] The Scripts list has topic buttons with counts. Film day and search follow the picked topic
- [x] An Approved filter next to Favorites, shown once a script is approved
- [x] A Topic picker on each script. It saves the existing `topic` field, with Undo. A script started inside a topic gets that topic
- [x] Tests: `scriptTopics.test.ts`, `tests/browser/scripts.mjs`
- [x] Merged in #122, site published 23:14 UTC Dec 26. No server or worker change

## Shot plan, places and filming plan (2026-12-28)

The edit follows the shot plan:
- [x] The AI Director reads each line of a script's shot plan (`plan.beats`): on camera or cutaway, what is seen, the mood, the words for the screen
- [x] A clip without talking can cover the picture while the voice of another clip goes on. The AI picks which clip fits which line from what is really in it, and the server drops anything that can't be made
- [x] A clip used that way leaves its own place in the video. The original upload is never changed. If the cutaways can't be made, the clips play in upload order as before
- [x] Planned screen words may be used, exactly as written, only when at least 60% of their line was really said
- [x] Only for a script with planned cutaways, two or more clips, at least one with talking and one without. Music videos, single clips and freestyle uploads work as before
- [x] Works with a picked length, the pause cuts, captions and graphics. The DaVinci Resolve file has the cuts but not the cutaways

Film day and calendar:
- [x] Film day and Home group about 30 spots into a few places. "Couch or kitchen" goes to the place with the most scripts. The saved `setup` is not changed
- [x] Calendar has a Filming plan: approved scripts over the next seven days, up to five a day, at most two places. Shown first, saved on a tap, with Undo
- [x] One new optional field on a script, `filmDate`. It never touches `postDate`. Also a "Filming day" on each script
- [x] Tests: `filmPlan.test.ts`, `clientServer.test.ts`, `scripts/test_director_story.py`, `test_director_join.py`, `tests/browser/scripts.mjs`
- [x] Merged in #123
- [x] Render worker deployed and site published 2026-12-28
- [ ] Not yet run with the live AI or real multi-clip footage

## The AI places every clip (2026-12-28)

From the owner: a clip filmed at the beginning can be used at the end. Place clips where they fit best, not in order.

- [x] With several clips the AI picks the playing order of the whole video, can split a clip, and opens on the strongest moment. With a picked length it does this for one long clip too
- [x] Clips without talking can go over the voice on any upload, not only with a shot plan
- [x] Captions, graphics, zooms, chapters and the DaVinci Resolve cuts move with their part
- [x] Rules: a question before its answer, steps in order, no half sentences joined, nobody made to say something they didn't. A part the AI forgets stays next to what it was filmed with
- [x] "Play my clips in this order" on the upload page keeps the uploader's order (`wants.order: "mine"`, optional)
- [x] Music videos and videos made before this are unchanged. If placing fails, the clips play in upload order
- [x] Tests: `story.test.ts`, `clientServer.test.ts`, `scripts/test_director_story.py`. The upload page checkbox itself has no browser test yet
- [x] Live since 2026-12-28 (with #123 and #125)
- [x] Moving a clip by hand ticks "Play my clips in this order"; untick it to let the AI place them (2027-01-01, `tests/browser/upload.mjs`)
- [ ] Not yet run with the live AI or real footage

## Reel effects (2026-12-28)

- [x] 20 new visuals in the group "Reel effects": neon sign, text behind you, orbit, frame break, paper cut, doodle boil, sticker pop, vertigo, spotlight, color pop, phone mockup, polaroid drop, highlighter swipe, glass type, glitch cut, VHS rewind, storyboard deck, clone split, before and after slider, notification stack. The idea list came from a PDF Peezy sent; its prompts are not in it, so these are our own versions
- [x] `scripts/director_reelfx.py` draws them picture by picture in the video's own colors, under borders, titles, graphics and captions. The person is cut out on the worker with the model it already has. No paid service
- [x] Neon sign, glitch cut and VHS rewind break the "no neon, no glitch slices" rule, so the AI never picks them by itself. They come in when Peezy picks one or names it in a change
- [x] Words are only words said in the video. The notification stack never shows sales or messages nobody said. The slider compares the edit, not a client's result
- [x] No word over the face: with no room above the head it goes under the chin. At most 24 seconds of these per video. If one can't be drawn, the render goes on without it
- [x] A wide clip shown whole gets only the ones that don't need one face filling the frame
- [x] Tests: `scripts/test_director_reelfx.py`, `test_director_visuals.py`, `decisions.test.ts`, `videoCard.test.ts`
- [ ] Merge, deploy the render worker, update `aob-ai-director`, publish the site, in that order. An older worker skips effects it doesn't know
- [ ] Not yet run on real footage. Plans made before the update don't list the new effects; a new plan does

## Post kit, Sounds and Home numbers (2026-12-29)

- [x] Trial hooks and an approved caption for each video, prompts to copy, a sound pool, and numbers on Home
- [x] Tests: `postKit.test.ts`, `tests/browser/postkit.mjs`, and both pages in `shell.mjs` and `a11y.mjs`, all with the pretend Lab
- [ ] Merge and publish the site. No server, worker or database change
- [ ] Not yet used with the real Lab data

## Dashboard look (2026-12-29)

- [x] Peezy's dashboard design on every screen: cream page, white cards, serif headings with gold italics, pill tabs, dark number cards. The editor, players and teleprompter stay dark, in the same warm colors
- [x] No change to what any button saves
- [x] Tests: contrast, text size, tap size and focus in `a11y.mjs`, and the browser tests for each screen, all with the pretend Lab
- [ ] Merge and publish the site
- [ ] Not yet seen on a real phone
