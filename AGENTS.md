# AOB Edit Lab: rules for any AI working in this repo

This is Peezy's AOB Edit Lab, a phone-first control room for his Reels, scripts and carousels (AOB Capital Group). It is one static page, `index.html`, served by Netlify at https://aob-edit-lab.netlify.app. It reads and writes Supabase directly from the browser.

## What you may change
The look, layout, spacing, structure, readability and visual hierarchy. Moving sections, regrouping cards, making the Today screen clearer, better empty states, better tap targets, better dark mode, smoother motion. Plain-English labels and helper text.

## What you must never change
Peezy's AI team and a sync task read and write the same data. If any of these change, the whole system breaks.
- Collection names and document ids (videos, scripts, ideas, inbox, notes, carousels, styles, cuts, boards, vault, broll, reports, health, profile, calendar).
- Field names and their values (stage, turn, color, layout, hookFx, approved, pickedVariant, variants, notes, draft, preview, flagCleared and every other field). Don't rename, restructure, add required fields or change what a value means.
- Anything that talks to Supabase: the client setup, table `lab_docs`, queries, writes, realtime listeners, storage uploads, the tus upload code, login and session code.
- What each button does. A button may move or get restyled, but it must still save exactly the same thing.
- Links to the content engine (pick, approve, drop box links). Never call them in code.
- The Supabase URL and publishable key already in the page. Never add any other key, secret or token to this repo.

## Brand
- Colors: cream #F3EBDD, charcoal #191919, burgundy #6B2438, muted gold #B89A55. Keep the dark-mode versions already in the page.
- Fonts: Playfair Display (headings), DM Sans (body). Captions in the videos use Coolvetica, but the app itself doesn't need it.
- Phone-first: one column, 44px minimum tap targets, readable at arm's length. Peezy has zero editing background, so every screen should be obvious with no instructions.
- No hype words, no emoji strings.

## How to work
- One pull request per change, with a short plain-English list of what changed and a screenshot description of before and after.
- Keep everything in `index.html` (markup, styles and script in one file). No build step, no frameworks, no npm packages.
- Don't add GitHub Actions workflows for the Lab pages. Netlify makes a preview link for every pull request, and that is the only check the pages need. The exception is the Lab backend (see "Lab backend" below): `director-tests.yml` and the backup `director-renderer.yml`.
- Test the preview link on a phone-sized screen before asking for a merge.

## Approved AI Director expansion (2026-12-15)
Peezy explicitly authorized expanding the AOB Edit Lab scope to add the AI Director and persistent creative-preference learning.
- The Director may add the video document fields `directorPlan`, `directorStatus`, and `directorError` to the existing `videos` collection. Do not rename or reinterpret existing fields.
- The Director may use the authenticated Supabase Edge Function `aob-ai-director` and the private `lab_director_feedback` table. Keep provider credentials server-side in Supabase secrets/app_secrets; never put them in `index.html` or Git.
- The Director also writes its approved plan to `content_videos.director_plan` for the scheduled Editor API. The `content-engine` `videos` action exposes it as `directorPlan`; keep the existing `content_videos` upload, status, and posting fields intact.
- The Director analyzes sampled frames from uploaded footage, recommends one default treatment, and supplies three distinct treatment plans. Applying a treatment or manually changing a tracked creative field can create a feedback event.
- Feedback is private to the authenticated Lab owner and must never contain client-sensitive information.
- Do not modify the existing `content-engine` function, its posting/approval rules, upload RPCs, or authentication model as part of this feature without a separate explicit approval.
- Keep the original collection names, document IDs, and meanings of existing fields unchanged. New Director fields and feedback storage are the approved exception.

## Approved Learn from this, Rules editor and style rotation (2026-12-16)
Peezy explicitly approved these additions on Dec 16 2026.
- "Learn from this" (top of the Plan tab) sends a link, pasted text, screenshots or frames from a screen recording to the authenticated Edge Function `lab-learn`, which returns lessons. Nothing is saved until he taps Add.
- On Add, items are appended (never replacing existing items) to: `profile/hooks2027.list`, `profile/playbook.don|editor|film` (with `level: "testing"`), `profile/growth.list` (new doc, marketing and Instagram growth), `profile/hookfx.more`, `profile/visuals.more`, `profile/formats.list`, `profile/carousel.design` (plain strings), `profile/style.rules`, and new docs in `styles` (`from: "learn"`). Every object item carries `learnedId`.
- New collection `learned` logs each save (`at, link, source, kind, summary, items[]`) so "Remove what this added" can take it back out. Keep `learnedId` on items and never rename these fields.
- The Style profile has an "Add a rule" form and a Remove button per rule. Both write `profile/style.rules` in the existing `{label, value}` shape.
- One mixed style (Peezy, 2026-12-24, replaces the rotation that blocked styles): the Director picks any graphic, effect, edit or caption that fits each moment. Styles from recent videos (table `lab_style_history` plus the video cards) are only a hint, never blocked. No two versions of a video share both look and captions.

## Approved Your studio (2026-12-16)
Peezy approved a "Your studio" box at the top of the Plan tab: House style (edit, add and remove the rules in `profile/style.rules`), Style rotation (read-only: blocked styles from the last 5 videos, never-tried styles, last 5 videos) and Your team (what each teammate reads and its last `health` run).
- Rules in `profile/style.rules` may carry an optional `group` (one of: Style and look, Hooks, Captions, Cutting and pacing, Sound, Versions and posting, Hard rules) and `added`/`edited` dates. Keep `{label, value}` as is; the Editor and AI Director read these rules before every video.
- The page reads table `lab_style_history` (select only, owner RLS) for the rotation view. Never write it from the page.
- Video links (Dec 16 2026): for Instagram, TikTok and YouTube links, `lab-learn` reads the caption and spoken words through Firecrawl providers (key in the Supabase secret FIRECRAWL_API_KEY, never in this repo) and may answer `{needFrames, videoUrl, prep}`. The page then takes stills from that copied video and calls `lab-learn` again with `frames` and `prep`. Copies live under `reels/lab/learn/`.

## Approved Option B: the Lab becomes a real app (2026-12-18)
Peezy chose to rebuild the Lab as a full app (AI Director 4.0, `docs/director-4/`). This replaces the "one file, no build step, no npm" rule for new work only:
- The new app lives in `app/` (React 18 + TypeScript + Vite). `npm run build` puts it in `dist/next/` and copies the classic `index.html` to `dist/` byte-for-byte. The classic page stays the live Lab at `/` until the new app reaches parity. Then `/` switches over with Peezy's approval.
- Every rule in "What you must never change" still applies to the new app: same `lab_docs` collections, ids, fields and meanings, same Supabase project and publishable key, same buttons saving the same things. The AI team must not notice the switch.
- The new app starts read-only. Each write path is ported one screen at a time and checked against what the classic page saves.
- `docs/director-4/tool-registry.json` lists every editing tool and its real status. Nothing that isn't `working` or `approximate` may be shown as ready.
- Look of the new app: the cream dashboard look under "Dashboard look (2026-12-29)" below. It replaces the Director 4.0 look (Barlow Condensed and DM Sans), which now appears only in designs and videos.
- No GitHub Actions for the Lab pages. `npm run typecheck` and `npm run build` run locally before pushing.

## Approved Guides and AI clips (2026-12-18)
Peezy approved two more tabs in Your studio on Dec 18 2026.
- Guides (read-only): shows the Lab documents `profile/colorgrade`, `profile/musicvideo` and `profile/higgsfield`. Never write them from the page; the team and Claude keep them.
- AI clips: new collection `higgsfield`, one document per requested clip: `{title, ask, kind (cutaway|background|restyle|other), duration, aspect, by ("Peezy" or a teammate), why?, videoId?, status, credits?, model?, quoteAt?, approvedCredits?, approvedAt?, result? {url, jobId}, note?, at, updatedAt}`.
- Status flow: `suggested` (asked for, no price yet) → `quoted` (the Higgsfield runner task priced it) → `approved` (Peezy tapped Approve; `approvedCredits` is the price he saw) → `making` → `done` or `failed`; `skipped` at any point before making. Only Peezy's tap in the page sets `approved`. The page never calls Higgsfield and never spends credits; the scheduled Higgsfield runner does, and only for `approved` documents whose new quote is at or below `approvedCredits`.
- The page reads the balance from `profile/higgsfield.status` (written by the runner).

## Approved effects kit, song lyrics and camera angles (2026-12-18)
Peezy approved these on Dec 18 2026.
- `tools/mvfx/` holds the Editor's music video scripts (beat map and beat-synced effects). The page never runs them. Rules live in the Lab doc `profile/fxkit`.
- The upload form has an optional "Add the song" box. It saves `songTitle` and `lyrics` on the video document. The Editor uses these words for captions and only times them; empty means not given.
- AI clips has one more kind, `angles`: new camera angles of one frame (Higgsfield model `3d_jutsu_angles`). Same status flow and approval rules as the other kinds.

## Approved delete buttons (2026-12-18)
Peezy asked for a way to delete Lab items that had no delete. Carousels, inbox messages, vault items and AI clip requests now have a "Delete" button: tap twice, then Undo puts the whole document back for 30 seconds. It deletes only that `lab_docs` document, never files in storage. AI clip requests can't be deleted while `approved` or `making`, so the Higgsfield runner never loses a paid job mid-way.

## Lab backend (moved here from aob-dispute, owner 2026-12-19)
Everything the Lab runs on now lives in this repo, next to the pages:
- `supabase/functions/`: `aob-ai-director`, `aob-director-render`, `lab-learn`, `lab-coach`, `lab-notify`, `lab-posts`, `lab-delete`. Same Supabase project and function names as before. See `supabase/README.md` for each function's sign-in setting; deploy with exactly that setting.
- `supabase/migrations/`: the Lab and Director migrations. The database is shared with the AOB Dispute app (its `content-engine` reads `content_videos` and `director_render_jobs`), so never drop or rename those without checking aob-dispute.
- `scripts/*director*.py`, `worker/`: the render worker. The DigitalOcean app `aob-render-worker` builds `worker/Dockerfile` from this repo, branch `main`, autodeploy off.
- GitHub Actions, backend only: `director-tests.yml` runs on pull requests that touch the backend (path filters, cancels older runs, 15-minute cap, no schedule). `director-renderer.yml` is a hand-started emergency backup for the cloud worker (no schedule). Don't add others, or a schedule, without asking.
- The render leases and the backup workflow's GitHub sign-in are tied to `peezyaob/aob-edit-lab` (`REPOSITORY` in `aob-director-render`, the lease check in `aob-ai-director`). Change both together if the repo is ever renamed.

## Approved multi-clip uploads (2026-12-19)
Peezy asked to upload more than one clip per video. This is the approved exception to "don't change the upload RPCs or tus upload code": both upload boxes take up to 10 clips (the new Lab's Cinematic takes 30, see below), sorted by when they were filmed.
- One clip uses the existing `lab_new_upload` / `lab_finish_upload` and `window.labUpload`, unchanged.
- Several clips use `window.labUploadClips` and the new RPCs `lab_new_upload_parts` / `lab_finish_upload_parts` (migration `20261219220000_lab_multi_clip_upload.sql`). Parts land as `reels/incoming/<id>/part-01.<ext>`…; `content_videos.source_parts` lists them in order and `source_path` is `incoming/<id>/source.mp4`.
- The render worker (`scripts/director_join.py`) joins the parts into `source_path` the first time one of the video's versions renders. After that the video is read like any single upload. Until then `source-url` answers "being joined" and a paid effect on that video waits for the join.
- The video document's `upload` keeps its shape: `name` reads "N clips: first name" and `size` is the total.

## Approved Studio review screen (2026-12-19)
Peezy asked for a simpler Studio: upload, let the AI edit, then revise easily. Built in the new app (`/next/`).
- Dashboard groups videos into Needs you, Being edited, Waiting for footage and Done, from existing fields only.
- Review screen: one player with one finished video; the other styles wait under "Try another style" (see "One video, one process", 2027-01-01). "Change something" and "Liked" taps stay.
- The new app's first write path is `saveVideo` in `app/src/lib/labDocs.ts`: "Post this one" saves exactly what the classic post button saves (`pickedVariant`, `turn: "editor"`, `approved.variants`), the same way (fresh read, top-level merge, upsert), and the link opens the same content-engine pick page.
- "Use this cut" calls `aob-ai-director` action `choose`, which sets `content_videos.director_plan.recommended` (the field the Editor already reads) and `chosenAt`. The button says "Use <style> instead", and posting the video he sees also sends it. The choice is also saved on the video card. Choosing renders nothing by itself.
- "Change something" calls action `revise`: the Director revises that one treatment (same style, effects only from the saved catalog), keeps the last 5 changes in `versions[i].revisions`, and re-queues only that render. Quick taps are guaranteed in `supabase/functions/aob-ai-director/revise.ts`.
- "Liked" taps send `liked_style` feedback through the existing `feedback` action.
- The second look runs once per video; a re-render reuses the saved plan so a revision is not undone.

## Approved Inbox in the Studio (2026-12-21)
Peezy asked to keep moving the old Lab into the Studio; Inbox is the next screen. `app/src/screens/Inbox.tsx` and `app/src/lib/inbox.ts` port the classic Inbox (index.html `inboxBox` / `msgEl`) with the same collection (`inbox`), fields and writes: `read: true`, `answers` (keyed "0", "1", ...) with `answeredAt` and `read: true`, and delete with a 30-second Undo that puts the whole message back. Same limits: 20 messages shown, 14 lines, 6 https links, 6 questions. The classic Inbox stays as it is.
- "Tell your team" sits under the Inbox (`app/src/screens/TellTeam.tsx`, `app/src/lib/notes.ts`), ported from the classic `tellBox`: it adds a `notes` document `{to, text, at, status: "new"}` with a random 16-character id, and lists the last 4 notes with `seenBy` and `reply` (written by the team). It never edits or deletes a note.

## Approved resumable uploads (2026-12-21)
Peezy approved changing the upload code so an interrupted upload picks up where it stopped. The RPCs, storage paths, upload settings and saved fields are unchanged.
- Both pages send files through `sendAll` / `tusPut` (`index.html` and `app/src/lib/upload.ts`; keep the two in step). `window.labUpload` and `window.labUploadClips` keep their names, inputs and results.
- The unfinished upload's id, paths and finished-file count sit in that browser's localStorage under `labup::…` for up to 23 hours (Supabase drops unfinished uploads after 24). The same files (name and size) for the same card continue it; anything else starts a new upload.
- Every upload request asks for the current sign-in instead of reusing the one from the start.

## Approved Scripts in the Studio, part 1 (2026-12-21)
Next screen of the move: a Scripts tab (`app/src/screens/Scripts.tsx`, `app/src/lib/scripts.ts`) ported from the classic `scriptCard` / `scriptActions` / `hookField`. Same collection (`scripts`) and the same writes, each a fresh read and top-level merge like the classic `update`: `approved` (+ `approvedAt`), `status` ("filmed", "new", "skipped"), `hookPick` ("0", "1", ... or "all"), Undo the rewrite (puts `prevText` back and clears it), and trash (deletes the document) with a 30-second Undo that puts back the old values or the whole document. Edit, Regenerate, teleprompter, recording, film hook, post date and the personal questions stay in the classic page until the next parts.

## Approved Scripts in the Studio, part 2 (2026-12-21)
Edit, planned post date, visual hook to film and the personal questions, ported from the classic `scriptEdit`, `dateField`, `FILMHOOKS`/`FILMHOW` and `qSection`. Same writes: Edit saves `{hook, body, cta: "", editedAt, recheck: true}` and, when the script has hooks, `hooks` with the edited hook's text replaced (30-second Undo); the date saves `{postDate}` ("" clears it; a plan, nothing posts from it); the film hook saves `{filmHook}`, and "Use it" copies `filmHookPick.id`; the questions save `{answers: {0: ..}, answeredAt}`. Every write adds `updatedAt`. Regenerate stays in the classic page: it uses the classic page's built-in AI helper, which the Studio does not have, and moving it needs a server function that Peezy has not approved.

## Approved Scripts in the Studio, part 3 (2026-12-21)
Teleprompter (`app/src/screens/Teleprompter.tsx`, a port of the classic `openTp`/`tpTick`/`tpStart`: 3-second count-in, speed 10-160, text 22-62 px, stops at each new script on Film day), Film day (classic `filmDay`/`setupOf`), the To film / Search switch (classic library: filmed scripts, posted or finished videos and carousels by topic) and Repurpose this script (classic `scriptFormats`). All of these only read; the only writes on the Scripts tab are still the ones listed in parts 1 and 2. The "Everything about this video" panel (classic `records`/`recOf`/`recordBox`) is ported in `app/src/lib/record.ts` and also only reads: when a script has several non-personal videos it uses the first by id, like the classic page.

## Approved Scripts Create tools in the Studio (2026-12-22)
`app/src/screens/Create.tsx`, under the To film list: the classic script builder (`renderSB`), Plan the shoot (`renderPL`), Shoot day kit, Hook starters and Five checks. Same writes: "Save to my scripts" adds a `scripts` document with the classic fields (`source: "you"`, `setup: "Any spot"`, `structure`, `openLoop`...); "Send to Don to polish" adds an `ideas` document `{text, from: "script builder", status: "new", createdAt}`; "Save my filming plan" updates `scripts/<id>` with `{plan: {beats, gather, madeAt}, shots, filming, updatedAt}`. Filming spots come from `profile/voice.spots`. Nothing here uses AI.

## Approved search, Add a video and How it works in the Studio (2026-12-22)
- `Assistant.tsx` (the search button in the top bar, was `LabSearch.tsx`), rules in `lib/assistant.ts`: the classic "Search clips, scripts and notes" matching and 14-result limit, plus plain questions. Fixed word rules, no AI, and the box must keep saying so. Exact title matches must always show. It reads only, except a note (`sendNote`) and an idea, each behind its own button. A change request only fills the project's Request changes box and never sends. "What's rendering" and "what failed" read `render-status` for the 6 newest uploads, only when asked. A new page needs its words in `PLACES`.
- `AddVideo.tsx` (bottom of the Videos list): the classic `#add` form. Same write: a `videos` document `{title, kind, source, stage: "dropped", turn: "editor", color, layout, code, draftFirst, notes: [], createdAt, updatedAt}`; `code` is 4 characters from the classic alphabet. It has its own `newCode` so `upload.ts` stays untouched.
- `HowItWorks.tsx` (bottom of Today): the classic `#howto` timeline, copied word for word.
- "Put the Lab on your Mac" stays classic-only: it uses the Claude app's desktop install, which the Studio page doesn't have.

## Approved Style mixer in the Studio (2026-12-22)
`StyleMixer.tsx` at the bottom of Team → Style rotation: the classic `#mixform` (`fillMix`, `mixParts`, `saveMix`). Same choices (base layouts plus saved styles, never earlier mixes) and the same write: `styles/mix<8 chars>` `{name, what, from: "mix", parts: {layout, captions, extras}, film, rules, madeAt}`. `buildMix` was checked against the classic `saveMix` code on 6 inputs and matched exactly.

## Approved upload in the Studio (2026-12-19)
Peezy asked to move the old Lab into the Studio, starting with upload. `app/src/lib/upload.ts` is a line-by-line port of the classic upload: the same RPCs (`lab_new_upload` / `lab_finish_upload`, `lab_new_upload_parts` / `lab_finish_upload_parts`), the same resumable upload settings and storage paths, the same card reuse (the script's waiting card, or a dropped card with the same title), and the same `videos` fields written the same way (`code`, `sentAt`, `upload`, `directorStatus`, `directorPlan`, `suggest`, `layout`, `color`, `hookFx`, `visuals`, `songTitle`, `lyrics`).
- The Director catalog (hook effects, visuals, base styles) lives in `app/src/lib/catalog.ts` (moved from the classic `index.html` on 2026-12-22, unchanged). Every Studio screen and the upload read it from there. Edit the lists there.
- The review screen's "Try the AI Director again" follows the classic retry rule (failed, never started, or stuck for 3 minutes) and re-reads the saved upload; it never uploads again.

## Approved music videos with the song (2026-12-19)
Peezy asked to upload the song with his clips and have the clips lined up with it. His answers: he films a mix of takes with the song playing and B-roll without it; the AI Director decides the cuts; the video runs the full song.
- Upload: the Studio's "Music video: add the song" box takes an .mp3, .m4a, .wav or .aac file. With a song, the clips (1 to 10) and the song go through the new RPCs `lab_new_music_upload` / `lab_finish_music_upload` (migration `20261220090000_lab_music_video_upload.sql`): parts land as `reels/incoming/<id>/part-NN.<ext>`, the song as `reels/incoming/<id>/song.<ext>`, `content_videos.song_path` names it and `source_path` is `incoming/<id>/source.mp4`. Without a song nothing changes.
- The render worker (`scripts/director_music.py`) finds where each clip sits in the song by its sound (takes within a frame; clips without the song are B-roll), cuts between takes about every two bars, fills uncovered parts with B-roll, runs the full song and puts the original song under the picture. The result is saved to `source_path` the first time a version renders.
- 2027-01-01: on the cloud worker files count toward its 2 GB of memory. `film()` therefore reads every stretch straight into the one finished file, with no file per shot and no second copy, and clips past `MUSIC_KEEP_MB` are read over the network. Color goes on after 4K is made smaller (`_picture`, `normalize`): before, it was most of the work. Never go back to a file per shot.
- 2027-01-01, no more crash loops: `memory_guard` watches the memory during every version and stops the step just before the machine is full. The version then fails once, with the reason (`final`), and nothing else waits for it. If the whole worker still dies on the same version twice, `quietAgain` (`retry.ts`) ends it instead of a third try from zero.
- 2027-01-01, for anything added to the worker: an FFmpeg filter that changes the whole picture (blur, scale, overlay) is added once with every moment in its `enable`, never once per cut: each keeps its own pictures in memory. A temporary copy is deleted as soon as the next one is made, and every copy has a data-rate ceiling (`work_rate`, `cut_rate`).
- 2027-01-01, he asked for each video to start right after the one before: the worker waits 20 seconds only when the queue is empty or a render failed (`director_cloud.loop`), and a render that stopped checking in is taken back after 5 minutes (`retry.ts`), looked for every 2.
- Music renders keep the song's timing: no speed change, no pause cuts, no scene crossfades, and no voice processing on the song (level only).
- Captions use his typed `lyrics` (Lab card field), timed to what Whisper hears in the song (`lyric_cues` in `director_transcription.py`); when too little matches, the heard words are used as before.

## Approved music video quality and match grade (2026-12-21)
Peezy asked to keep the original footage quality and to colour grade every music video using Higgsfield.
- Quality: the join and music working copies are near-lossless (CRF 12) and scale with Lanczos; the final render is CRF 17, preset medium (`DIRECTOR_FINAL_CRF`, `DIRECTOR_FINAL_PRESET`), with a light luma sharpen only when footage is enlarged (landscape filling a vertical frame). He chose to keep filling the vertical frame.
- Music videos are always graded, whatever a version's `color` says.
- Match grade: Higgsfield grades one still per clip (about 1 credit each, only with his OK on the cost). `scripts/director_grade.py fit` learns each clip's colour change and the result is stored in `content_videos.director_plan.grade` (`{by: "higgsfield-match", parts: [...]}`). `aob-director-render` then has the worker build a graded copy `incoming/<id>/graded-<hash>.mp4` beside the original join and renders from it. `source_path`, the uploaded parts and the original join are never overwritten; a changed grade gets a new copy. A graded source gets no second contrast/saturation boost.

## Approved Studio timeline editor and creative controls (2026-12-21)
Peezy asked for batches 2 and 3 of the Studio brief. The editor opens a finished version as a draft on top of it; the render and the original footage never change.
- The draft (`app/src/lib/editModel.ts`, schema 1) lives only in that browser's localStorage under `studio.edit.v1.<video>.<version>.<render>`. The editor writes nothing to `lab_docs` or the database, uploads nothing, and never calls the content engine, approve, schedule or post.
- Creative settings are per clip (`fx`), with `locked` clips skipped by edits, Apply to all and one-tap revisions. One-tap revisions are local proposals (`app/src/lib/revisions.ts`): shown with timestamped changes, applied only on Accept, and taken back with Undo. They never change the words or spend credits.
- Export (`app/src/lib/renderDraft.ts`) records the draft in the browser and saves the file to the phone; it is labelled approximate. Anything the registry doesn't list as working or approximate stays disabled with the reason shown.

## Approved Studio look, publishing preparation and results (2026-12-21)
Peezy asked for batches 4 to 6 of the Studio brief.
- Look: the Studio uses a cream canvas with charcoal type, burgundy for the main action and gold for selected markers; phones set to dark mode keep the dark version. The video viewer stays near-black; since Creator Vault the timeline and tools are light.
- Projects show a thumbnail (only for videos with a finished `link`, drawn one at a time), the status and the next step, and a "Pick up where you left off" row from this browser's `studio.lastOpen`. Read-only; no new fields.
- Prepare to post (`app/src/screens/Publish.tsx`, `app/src/lib/qc.ts`) is planning only. Drafts live in this browser's localStorage under `studio.pub.v1.<video>.<render>.<destination>`. It never posts, schedules, approves or changes posting fields; the planned time is a note. "Posted" shows only when the video's `stage` is `posted`. Checks read the real file; anything not measured says Unchecked, and a failed check blocks Ready for review.
- Results (`app/src/screens/Results.tsx`, `app/src/lib/analytics.ts`) read the existing `debrief` fields only: rates are count ÷ views × 100 with positive views, totals are summed counts (never averaged percentages), blank is "not recorded" and 0 is zero, personal videos are excluded, and "vs usual" uses the median of the 10 earlier posts on the same platform and window (at least 5). The classic page's usual-views score is unchanged.

## Approved Your studio and ideas in the Studio (2026-12-21)
Peezy asked to move everything from the classic page into the Studio before `/` switches over.
- Style & team tab (`app/src/screens/YourStudio.tsx`, `app/src/lib/studioDocs.ts`) ports the classic Your studio. House style edits `profile/style` exactly like the classic `stSave`: `{rules, updatedAt: "YYYY-MM-DD"}`, updating the document when it exists and setting it when it doesn't; rules keep `{label, value}` with optional `group`, `added`, `edited`. Style rotation, Your team (`health`), Learned (`profile/playbook`) and Guides (`profile/colorgrade|musicvideo|higgsfield`) are read-only. AI clips writes `higgsfield` documents like the classic `stAi`: new requests `{title, ask, kind, duration, aspect: "9:16", by: "Peezy", status: "suggested", at}`, Approve `{status: "approved", approvedCredits, approvedAt, updatedAt}`, Skip, Ask again, and Delete (tap twice, 30-second Undo; not while approved or making). The page never calls Higgsfield.
- Under Scripts, Send Don an idea (`app/src/screens/Ideas.tsx`) adds `ideas` documents `{text, link, status: "new", createdAt}` (link must start with https://), lists ideas that aren't done with Remove (deletes the document, 30-second Undo), and "What your comments keep asking" (`profile/comments`) adds `{text, from: "comments", status: "new", createdAt}`.
- Plan tab (`app/src/screens/Plan.tsx`) ports the classic Plan boxes: content calendar (ideas, scripts, videos and `calendar/current` by date; Add an idea saves `{text, from: "calendar", status: "new", createdAt, postDate?}`), posting calendar, this week's mix (`profile/mix`), team check-ins (`health`), keywords and freebies ("I tested it" updates `profile/keywords {list}` with `verified` and `verifiedAt`), the latest weekly report (`reports`), the old videos vault (Release updates `{release: true, requestedAt}`; Delete is tap twice with a 30-second Undo) and the B-roll library search (read-only).
- Today tab (`app/src/screens/Today.tsx`) ports the classic `renderToday`: the same list of things that need Peezy (each opens the right Studio tab), the quick idea box (`ideas` add `{text, link: "", status: "new", at, createdAt}`), to-dos (`profile/todos` set `{list, updatedAt}`) and the goal (`profile/goal` set `{label, days, postsPerWeek, startDate, updatedAt}`).
- Carousels sit at the top of the Plan tab (`app/src/screens/Carousels.tsx`), ported from `renderCars`: version switcher, slides, safety check, caption, Copy caption, "Post this one" (opens `pickUrl`, saves `{pickedVersion, updatedAt}`), "Approve this Reel" (opens `reel.approveUrl`, saves `reel.approved`), and Delete (tap twice, 30-second Undo). The content-engine links open only on Peezy's tap.
- Results has the classic Scoreboard (read-only, `profile/hookscores` plus debriefs), with the classic page's own math.
- At the bottom of Plan (`app/src/screens/Profile.tsx`): your creator profile (`profile/voice` set `{level, spots, samples, uses, never, updatedAt}`), your story bank (`profile/stories` set `{list, updatedAt}`, items `{id, text, kind, at}`, last 60 kept), the hook templates (`profile/hooks2027`, read-only with Copy), the formats (`profile/formats`, read-only) and the content playbook (the classic page's static text, now kept only in `app/src/screens/playbook.html`).

## Approved video settings in the Studio (2026-12-21)
Next part of the move: the classic card's per-video settings sit in the Studio review screen under "Edit settings and notes" (`app/src/screens/VideoSettings.tsx`, `app/src/lib/videoCard.ts`). Every write is the classic one, through `saveVideo` (fresh read, top-level merge, Director feedback) with Undo putting the old values back like the classic `save` / `snapPrev`:
- `videos` fields: `color`, `layout` (base styles plus the `styles` collection), `postDate`, `hookFx`, `hookWord` (24 characters), `visuals` (up to 6, "not in renders yet" flagged), `sugKept`, the Editor's picks ("Use this pick" / "Use it"), `draftFirst`, `notes` (`{t, text}` sorted by time), `coverFrame` + `coverRequested`, cover studio `variants[].coverEdit` + `coverRequested`, `retest: {approved: true}` (the approve link opens only on Peezy's tap), the stage approvals (`turn: "editor"`, `approved: {<stage>: time}`), `redraft` and `fixRequested`.
- `cuts/<video>` `{lines, updatedAt}` and `boards/<video>` `{beats, updatedAt}` are updated like the classic cut list and storyboard, one change at a time; `profile/words` `{list, updatedAt}` like the classic caption word fix.
- Read-only: checklist, Did the Editor use your picks, safety check, covers, stories, audio check and activity.
- "Remove from the Lab" deletes only the `videos` document (tap twice, 30-second Undo puts it back).
- "Delete video and files" (only when the card has `engineId` or `upload.id`) calls `lab-delete` with `{cardId}` exactly like the classic `window.labDeleteVideo`: tap twice, no Undo; the function refuses while posts are waiting or scheduled and removes the clip, every version, `cuts`, `boards` and the card.
- Stored media ids resolve through the video's own links like the classic `labBlob` (`mediaMap`), then `/_blob/<id>`.

## Approved Learn from this in the Studio (2026-12-21)
Learn from this sits at the top of the Studio's Plan tab (`app/src/screens/Learn.tsx`, `app/src/lib/learn.ts`, pure logic in `app/src/lib/learnModel.ts`), ported from the classic `lrWire` / `renderLearnResult` / `lrSave` / `lrUndo`. Same calls and writes:
- Reads go to `lab-learn` with `{url, text, want, frames (up to 12 data URLs), prep}`; screenshots plus stills from one screen recording; a video link that answers `{needFrames, videoUrl}` gets 10 stills from the copy and a second call with `prep`. Nothing is saved until Add.
- Add appends each ticked lesson (never replaces) to the same profile documents and keys, with the same row shapes and `learnedId`, sets new `styles/learn-…` documents (`from: "learn"`), then writes `learned/<lid>` with the log. `profile/style` keeps a date-only `updatedAt`.
- "Remove what this added" (tap twice) deletes the style documents, filters this save's items out of each profile list (plain-string carousel rules by text) and deletes the `learned` document.
- A reading waiting in the `learnq` tray shows when the Plan tab opens; Add or Skip deletes that `learnq` document, like the classic `lrDone`.

## The Studio is the Lab (2026-12-21)
Peezy approved the switch once every classic feature had moved. `/` now serves the Studio (`app/`, Vite `base: "/"`, built into `dist/`). The classic `index.html` is copied, byte-for-byte, to `/classic/` with its manifest and icons as a backup; keep it working. Since 2026-12-22 the Studio no longer reads anything from it: the catalog is `app/src/lib/catalog.ts` and the playbook text is `app/src/screens/playbook.html`. New work goes into the Studio only; the classic page is a frozen backup that can be removed with Peezy's OK (drop it from `scripts/assemble.mjs`).
- Old `/next/` links and home-screen icons get a 301 to `/`. `/next/tool-registry.json` is still published as a real file (as well as `/tool-registry.json`), because `aob-ai-director` reads that address by default.
- Same data, collections, fields and functions as before; nothing changed for the team.
- Where this file says "the new app" or "/next/", read the Studio at `/`; "the classic page" now lives at `/classic/`.

- **Classic Lab removed from the site (owner, 2026-12-22).** `/classic/` and `/classic/*` 301 to `/`, and the Studio footer link is gone. The root `index.html` stays in the repo only as the reference the Studio was ported from (and for `tests/export`); it is not built or served. Don't add features to it.

## Publishing runs from the `live` branch (owner, 2026-12-21)
Netlify charges 15 credits for every production build, and this month's credits ran out. Peezy approved moving production to a separate branch:
- Netlify's production branch is `live`, not `main`. Merging into `main` builds nothing on Netlify and costs nothing. Pull request previews still build and are free. Branch previews stay off.
- To publish (at most once a day, batched): fast-forward `live` to `main` (`git push origin origin/main:live`). That makes one production build. Then, in Netlify, open that deploy, check its commit, and tap Publish deploy (auto-publish stays off).
- Netlify skips a build when the newest commit's message has `[skip netlify]` in it. Before you move `live`, check `git log -1 origin/main`: if it has the tag, merge one more change without it first.
- Never push anything to `live` that isn't already merged into `main`. To roll back, publish an earlier production deploy in Netlify (free) or move `live` back.
- Never start Netlify Agent Runners: two runs used about half of a month's credits.
## Approved stage colors (2026-12-22)
Design "12 features" #6, approved by Peezy. `app/src/lib/stage.ts` maps the existing plain status (`statusOf` in Projects.tsx) and script state to one of seven looks (`.stamp.st-*` in styles.css): script, film, edit, review (gold, your turn), ready, posted, stuck. Words never change; only how the label is drawn. The Studio is always dark, so there is one palette; every label passes 4.5:1 on --paper, --card and --field. Gold is only for "your turn". No data, collection or field changes.

## Approved one home per video (2026-12-22)
Design "12 features" #1, approved by Peezy. The video page (Project.tsx) opens with a "Next step" card (the same `nextOf` words as the Videos list, with a Go button that scrolls to the right section) and a row of section jumps: Watch, Changes, Settings, Notes. "Watch the N versions" now uses the real version count. Layout only: no data, collection or field changes.

## Approved Decide tab (2026-12-22)
Design "12 features" #5, approved by Peezy. The Inbox tab is now **Decide**: first every decision waiting on Peezy (`app/src/lib/decide.ts`, same rules as Today's "needs you" list, plus scripts to approve), each with what it holds up, Open and Later; then the team's messages, unchanged. Later only hides a card on that device until the end of the day (localStorage `aob.decide.later`); it never writes data. The tab badge counts unread messages plus decisions. No data, collection or field changes.

## Studio files are cached on phones (2026-12-22)
`netlify.toml` gives `/assets/*` a one-year `immutable` cache. Vite puts a content hash in every file name there, so a changed file always gets a new name and a publish still shows at once (`index.html` is not cached). Never put a file without a hash under `/assets/`.
## Approved pipeline board (2026-12-22)
Design "12 features" #2, approved by Peezy. Videos has a List / Board switch (remembered on the device, localStorage `studio.videosView`). Board shows the same filtered videos in five swipeable columns (Footage, Editing, Your turn, Ready, Posted) from the stage look (`app/src/lib/board.ts`). Gold edge = your turn; "Stuck · N days" when an unfinished video hasn't changed (`updatedAt`) for 3+ days. No data, collection or field changes.

## Phone fixes from Peezy's screen recording (2026-12-22)
- Personal videos can retry the AI Director like any other (the classic page hid it; the Studio's status, Today and Decide already asked for it).
- The AI Director's three-version call has `max_tokens` 32000 (was 12000). The model thinks before answering and that counts toward the limit; 1 of 4 plans was cut off.
- Video page: Compare's two players load only while its section is open (phones limit how many videos load at once). If the main player fails, it shows "Reload video", which fetches fresh links.
- Opening a carousel from Decide or Today scrolls Plan to that carousel.
- `lib/cache.ts`: list loads (`loadVideos`, `loadCollection`) are shared for 15 s. Every write helper calls `forget()`; so must any new direct write to `lab_docs`. `upload.ts` doesn't call it, so App and Project call `forget()` before reloading after an upload or retry.
- Retrying the AI Director streams the saved clip from storage to take its stills. Reading stills now stops only after 60 s without a new one (30 s for a file on the phone), with a 4-minute cap, and waits up to 20 s for each still from storage. A 308 MB .mov had hit the old 30-second total.
- If the phone loses the AI Director's answer (screen locked, app switched), the plan is still saved on the server. The video page asks `aob-ai-director` action `saved-plan` when it opens and before any retry, then saves it on the card with the same fields the upload flow writes (`app/src/lib/recover.ts`). The versions come from the render jobs when all three exist, because that is what is rendering. A retry never runs while a finished plan is waiting.

## Approved three truly different versions (2026-12-22)
Peezy: "include animations and edits and the Higgsfield plan/prompt in the ai director plans … each of the 3 versions very unique and different". New optional fields on each version (`content_videos.director_plan.versions[i]`, the render job's `plan_snapshot` and the card's `directorPlan`); nothing existing changes meaning:
- `archetype`: `clean`, `hype` or `cinematic`, one each (`supabase/functions/aob-ai-director/recipe.ts`). `recipe`: exact values `{look, frame, captions, captionSize, captionColor, pace, camera, transition}`; each role may only use its own looks, caption styles and pace, so the three can't come out alike.
- `edits` (timed `punch-in`, `hard-punch`, `mono`) and `animations` (timed `flash`, `shake`, `word-pop`, `gold-sweep`); the second look re-times them to the real words. A popped word must be something actually said.
- `higgsfield`: up to two AI clip ideas `{idea, prompt, at, seconds, why}`. Ideas only. "Ask for this AI clip" on the video page adds a normal `higgsfield` request (`status: "suggested"`, `by: "AI Director"`, `videoId`, `why`); the usual price-then-approve flow applies and nothing is spent without his tap.
- The renderer (`scripts/director_recipe.py`) follows the recipe exactly; plans without one render as before. Music videos keep the song's timing: the hype version punches in on every other shot and flashes on the cuts.
- "Change something" quick taps set recipe values (`revise.ts`): bigger/smaller captions → `captionSize`, faster/slower → `pace`, grade/original → `look`, fewer effects halves timed edits and animations.

## Studio 3 editing workspace (owner's brief, 2026-12-23)
Status, limits and test results live in `docs/studio-3/TRACKER.md`; keep it current and never mark something done because its screen exists.
- The editor (`Editor.tsx`, `Timeline.tsx`, `LayerSheets.tsx`, `lib/layers.ts`, `lib/compose.ts`, `lib/player.ts`) adds optional draft fields: `layers`, `markers`, `canvas`, clip `speed` and `fx.color`. Old drafts still open.
- `compose.ts` draws both the preview and the saved file. Never add an effect to one without the other.
- Added music, pictures and voice are kept in IndexedDB `studio-media` on the device. The editor still writes nothing to `lab_docs` and uploads nothing.
- The original footage has its own draft (`source-<uploadId>`); the finished render's draft is separate.
- Palette: replaced on 2026-12-29, see "Dashboard look" below. The old colors (Champagne #E8C581, Crimson #E32661 and the rest) are still choices for text and shapes inside a video.
- Five destinations: Home, Create, Calendar, Library, Brain (since 2026-12-30, see "Creator Vault" at the end; before that Home, Projects, Create, Assets, Intelligence). Old hash links must keep working. Moving a screen is fine; losing one is not: update `tests/browser/shell.mjs` when you move something.
- `theme.css` loads after `styles.css` and holds the visual system. Put new shared styling there.
- The six project phases (`lib/phases.ts`) are read from existing fields (`stage`, `directorStatus`, `scriptId`). Never store a phase, and never show a skipped phase as done.
- The Create sheet lists only things that work. Add a tile when the feature is real, not before.
- Library stills (`lib/stills.ts`) are drawn from the real video and kept in the browser cache `studio-stills`. Never show stock or generated art as a video's thumbnail. Since 2027-01-02 the cache is `studio-stills-2` and keeps each video's own shape; a Cinematic, Yap or Music video takes its picture from its finished cut (`room-cut` status, read only), and a card whose link is a page uses the Editor's own frame or cover.
- "Edit it myself" opens a phone file in the editor with `local`; its draft key starts with `phone-` and nothing is uploaded.
- Lab links stop working after 10 minutes (original footage) or 60 minutes (finished versions). `saveVideo` takes a `fresh()` link; never rely on the one the editor opened with.
- Every draft change in `Editor.tsx` goes through `put`, `apply` or `edit.live`. Use `fitLayers` wherever layers are drawn or played, and `phrases` to list captions. An unreadable draft is kept under its key plus `.unread`.
- `app/dev/` is a test page for `tests/browser`; Vite builds only `app/index.html`, so it never ships.

## Script Studio, Director decisions and Health (2026-12-23)
- An opened script is `ScriptStudio.tsx` (Words, Scenes, Shoot, Post). `Scripts.tsx` keeps the list, which stays mounted but hidden. Logic: `lib/scriptModel.ts`, `lib/scriptForm.ts`, `lib/scenes.ts`.
- Only changed fields are saved. Spoken words go through `editPatch` and set `recheck: true`; plans and notes never do. `patchScript` can check the fresh copy, so someone else's change is never saved over without asking. Unsaved text: localStorage `studio.script.v1.<id>`.
- New optional `scripts` fields: `favorite`, `keyFacts`, `delivery`, `stressWords`, `targetSec`, `cameraAngles`, `props`, `wardrobe`, `lighting`, `graphics`, `interrupts`, `editNotes`, `caption`, `sceneNotes` ([{says, at, angle?, place?, graphic?, interrupt?}], matched by the line's words, so keep `says`).
- `DirectorDecisions.tsx` lists every decision in a plan. The rules are in `supabase/functions/aob-ai-director/decide.ts`, run by both the phone and the server. `GRAPHICS` and `LIMITS` there describe what the worker really draws: change them together, and never offer a setting nothing reads. `revisions[].before` is optional, newest entry only.
- Show the server's plan (`LivePlan`), not the card's `directorPlan`, which keeps the first plan.
- Health (Intelligence) only reads. "Render again" uses `aob-director-render` `owner-check` and `owner-retry`, makes no AI call, and shows only when the server answers `canRetry`. The limits in `lib/health.ts` copy the server's; change them together.
- The effects budget counts approved effects that are still waiting. A failed paid effect keeps its provider number in `provider_task` and is never retried by itself.
- `higgsfield` requests may carry `startSeconds` (optional): the second of the original footage the clip starts at.

## Project starts, review theater, campaign, growth and Design Studio (2026-12-23)
- "Start a project" never makes a separate record. An idea stays an `ideas` document until Don writes its script; everything else is one `videos` card in the upload's shape (`lib/project.ts` `newCard`, keep in step with `upload.ts`).
- New optional `videos` fields: `references` ([{link?, note?, at}], https links only), `filmedScenes` ([{says, at}], Peezy's own checklist, matched by the line's words; it never marks a script filmed), `campaignPieces` (list of piece ids; keep unknown ones), and `version` and `at` on a `notes` item.
- The review theater has no approval path of its own: it calls `Project.tsx`'s own functions. `render-status` signs new links on every call, so a player keeps its first link until it fails.
- `Campaign.tsx` and `lib/campaign.ts` only read, plus `campaignPieces` and normal notes, both on a tap. They never post, schedule, approve, render or call AI. `RULES` is the wording shown on the page: change it with the code. A campaign note's first line is how the page finds it again; keep the format.
- Follower counts have no field. A note reading exactly "Followers: 12,480 on Instagram." is a reading; the last one each Los Angeles day counts.
- `lib/growth.ts`: no projections and no outside benchmarks. A pattern needs 3 videos of one kind and 3 others from one platform and time window.
- New optional document `profile/brands`: `{ list: [{ id, name, handle, colors, fonts, tone, use, avoid, audience, cta, disclaimers, updatedAt }], updatedAt }`. Only `id` is required. Built-in ids are `aob` and `born-peezy`. Read fresh, change only your own fields, keep unknown rows and fields.
- `designDraw.drawPage` is the only thing that draws a design, for the board, the thumbnails and the saved PNG. Designs are kept in localStorage `studio.design.v1.<id>`; pictures and logos in IndexedDB `studio-media`.
- Browser width checks compare against `screen.width`, not `innerWidth`: a phone browser widens `innerWidth` to fit the overflow you are looking for.

## Projects and Assets pages, motion and accessibility (2026-12-23)
- New optional `videos` fields: `projectType` ("video" | "music" | "podcast" | "commercial"; `kind` still means the script kind) and `archivedAt` (ISO time, "" once put back or started again). Only the Studio reads them. Archiving hides a card from Projects only: it never stops an edit, decision or post, and the screen must keep saying so (`stillOn` in `lib/library.ts` builds the wording).
- Podcast and commercial answers are saved as `references` and `notes`. Until the new `aob-ai-director` is deployed the AI Director reads neither. After that its first plan gets the reference notes (never links) and the podcast or commercial notes.
- New optional `videos` field `brandId`: the id of the `profile/brands` row a commercial is for. Missing means AOB, as before. Only commercials use it, and a commercial with a client keeps that client even when it is marked personal. Starting a client's commercial on a card of another type makes it a commercial. Start a project sets it, and "Made for" in the video's settings changes it. Reference and note lines filled in from a brand carry an optional `brand` id, so changing the client removes exactly those (`forBrand` in `lib/library.ts`); typed lines stay and are named. A tagged line never goes to the AI Director with another brand (`projectNotes`). A client's brief also gets a "Client: name" line, which the Editor and `clientCard` read.
- Never let AOB's words, handle, logo or look stand in for a client's. A brand that is missing or didn't load means neutral, and the screen or the log says so.
- `studio.favorites.v1` and `studio.looks.v1` (named design looks; color looks are `studio.color.looks.v1`) are localStorage, one browser only.
- Fonts page: keep `APP_FONTS` and `VIDEO_FONTS` true. `tests/unit/library.test.ts` compares them with the real files.
- `Design` takes `start` ({open: id} or {kind}) and `Scripts` takes `focus.part`. Don't wrap `Scripts` in an element: CSS hides Ideas by its place next to it. Project's `onDesign` passes the current video as its second argument, so coming back never uses an old copy.
- Motion lives in `motion.css`: transform and opacity only, 160 to 340 ms, nothing endless except loading. Any dialog with class `make-sheet` can be pulled down to close, never with typed words in it. `access.css` holds large-text and target rules.
- No text under 12px. `--badge`, not `--crim`, behind small white text. One h1 per screen, set in `App.tsx`: shown as the page heading on the tab screens, hidden on Home and inside a project.
- Run `tests/browser/a11y.mjs [screens|dialogs|motion]` after changing a screen, and add new screens to its `SCREENS`. Don't edit app files while browser tests run: the dev server reloads the page and they fail.

## Color lab and music video tools in the editor (2026-12-23)
- A clip with `media` (an id in the `studio-media` store), `mediaLen` and `name` plays that file; without `media` it is the main file. Use `fileOf`, `fileLen` and `footLen` from `editModel.ts`. Captions, director marks and pause removal belong to the main file only.
- `layer.master` marks the one master song: it sets the edit's length and only `trimSong` in `song.ts` may change it. `locate()` returns null once the footage runs out, and the picture is black. `doc.sync[file]` is a file's time when the edit starts; "" is the main file.
- New color belongs in `ClipFx`, `COLOR_FX` (`color.ts`) and the one grader (`compose.ts`), so preview and export match. Order: sliders and look, balance, curve, LUT. LUTs sit in `studio-media` as `application/x-cube`; copied color is `studio.color.copied`.
- A save with added sound first records about a second of flashes and beeps, measures this browser's gap and holds the added sound back by it. Never hard-code that gap.
- Every video element is unlocked inside the Save tap (iPhone rule). Sheets inside `.ws` must not change size on focus.
- After editor changes run `touch.mjs`, `editor-fixes.mjs`, `color-music.mjs`, then `export.mjs` by itself.

## Dissolves, speed curves, suggestions and links between screens (2026-12-23)
- New optional clip fields: `dissolve` (wanted length in ticks, on the clip after the cut) and `ramp` ([{t: SOURCE ticks, v: speed}], used instead of `speed`). A dissolve never moves a cut and only plays footage that was cut away. Use `dissolveFor`, `dissolveAt` and `crossing`, never `clip.dissolve` directly.
- Convert time only with `clipLen`, `srcAt`, `srcFree`, `offAt` and `speedAt`; never multiply by `speed`. `steady(c)`: plays at normal speed. `joined`: nothing cut between two clips. `rampGain` mutes a clip's own sound while its speed changes.
- `lib/autoPlace.ts` suggests effects by fixed rules from captions, cuts, beats and the Director's plan. The screen must keep saying it isn't AI, and must claim nothing about faces.
- Editor props, read once on opening: `at` and `range` (seconds of the file that opens), `clip` (an approved AI clip, added as B-roll) and `original` (a link: open on the original footage). Campaign and `captionCues` times are seconds of the original footage. Never use them on a finished version.
- `ProjectClips.tsx` lists only finished, approved AI clips of that video. It is read only and checks one file at a time.
- `supabase/functions/_shared/brands.ts` turns the matching brand's words into short data, never instructions, for `aob-ai-director` (first plan only), `lab-coach` and `lab-learn`. Missing or malformed means nothing is added. Song videos get `born-peezy`, personal footage none, a commercial the brand in its `brandId`, everything else `aob`. If a client's brand is gone or can't be read, no brand words are sent and it is logged. For a client, `aob-ai-director` also adds a rule to every prompt (first plan, second look, changes), starts with white captions and no cream border, and leaves out the graphics marked `aob` in `decide.ts`, because the renderer writes AOB's name in them (`tests/unit/clientServer.test.ts`). Deploy all three with that file; `lab-coach` keeps JWT checks off.
- Home hides archived videos unless they need Peezy.
- Also run `editor-finish.mjs` after editor changes.

## Saving and loading rules from the final review (2026-12-23)
- Change a shared record only with `changeDoc`, `updateDoc` or `updateOrSet` (`lib/studioDocs.ts`): they read it again and save one change at a time per record. For a list, find the row in the fresh copy and change that row. Never save a list a screen loaded earlier.
- A screen whose record failed to load must not offer Save. Show Try again.
- An element with class `wait` hides everything after it until it goes away, so always end the wait, also when the record is missing.
- Unsent words are kept on the phone until they are sent, and a tap beside a form never throws them away.
- Edge functions that use the service role or spend credits must check `is_lab_admin`. A `lab_docs` read that row security leaves empty is not a refusal.
- In `_shared/brands.ts` a disclaimer or project note goes in whole or not at all.
- Run `tests/browser/data.mjs` after changing how anything is saved.
- The computer layout is `app/src/desktop.css` (loaded last; editor rules sit at the end of `editor.css`). `.watch-col` is `display:contents` on phones, so phone rules still see its children as the project page's own. Run `tests/browser/desktop.mjs` after changing the menu, the project page or editor keys.
- `tests/browser/export.mjs` records in real time. On a cloud machine a few timing checks miss by a small margin, a different few each run, even when it runs alone. Compare with `main` over several runs before blaming a change.

## Post kit, Sounds and Home numbers (2026-12-29)
Peezy asked to bring his "Viral Engine" dashboard into the Lab. Only what the Lab didn't have was added; ideas, to-dos, scripts, approvals, the calendar and house style stay where they were.
- Projects, Post kit (`PostKit.tsx`, `lib/postKit.ts`): three trial hooks and one caption per video. New optional `videos` field `postKit` `{hooks (3 strings), audience, keywords, caption, tags, approvedAt, updatedAt}`; keep unknown keys. Only this app reads it. It is saved with `keepDate`, so writing a caption never hides a stuck edit. A new caption or hashtags clears `approvedAt`. Approving never posts, schedules or changes `approved`, `stage` or `turn`; Prepare to post can start from it.
- Assets, Sounds (`Sounds.tsx`): new document `profile/sounds` `{off: [names], last, updatedAt}`. The AI Director and the renderer don't read it, and the page must keep saying so.
- Home, Your numbers (`Numbers.tsx`): new document `profile/numbers` `{views30, views30At, updatedAt}`, only what Peezy types. Never fill it in for him.
- "Copy a prompt" buttons only copy text. No AI call. A prompt names only tested keywords, and a client's commercial uses only the client's words.
- Run `tests/browser/postkit.mjs` after changing these.

## Dashboard look (2026-12-29)
Replaced on 2026-12-30 by "Creator Vault" at the end of this file: the fonts and colors named here are history, the token names and the dark-on-purpose list still hold.
Peezy asked for the design of his content dashboard template across the Lab, not only its features. Tokens and shared parts are in `theme.css`.
- Warm cream page, white cards with a thin line, near-black ink, champagne gold. Newsreader for headings, names and numbers, with one word in gold italics. Inter for everything read or pressed. JetBrains Mono for the small labels over headings and for timecodes. The app is always light.
- Token names stayed, their values changed: `--ivory` is the text color (ink), `--champ` is gold text that passes 4.5:1, `--cham` is the champagne fill, `--go` is the main button, `--panel` a card, `--metric` the dark number card. Use a token, never a color, in a screen's CSS.
- Dark on purpose: the picture inside the editor (`.ws-frame`; the editor's own controls are light since Creator Vault), players, the full-screen review, the teleprompter and words over a picture. The list at the top of `theme.css` gives those the dark values of the same tokens.
- Barlow Condensed and DM Sans are still loaded, because designs and videos are drawn with them. Don't remove them from `index.html`.
- Home's video cards (`vault/Shelf.tsx`, Peezy 2027-01-02: "Fix the video card screen it's blank and I don't like how it looks"): a flat row of upright cards, the one that needs him first, with a burgundy label when it waits for him. No film frame, tilt or grey figure. Without footage a card shows its name on paper. `blank()` leaves untouched "New video" drafts off Home; Create still lists them.
- Home runs: greeting, idea box, Today with to-dos beside the numbers, then the video that waits on Peezy. That video is also the first line of Today.
- A bar in a number card shows only a part of a whole the Lab knows.

## Approved: the new Lab, built beside this one (2026-12-29)
Peezy asked for a full redesign and rebuild, section by section. He picked the "Screening room" look and said to start building from the Home, Calendar and Edit designs. It started at `/new/`; since "Creator Vault" (end of this file) its screens are part of the one app at `/`, and `/new/` only forwards there. The code is in `app/src/room/`.
- It keeps its own records in one new collection, `room_posts`: `{title, mode (cinematic|yap|music), stage (idea|script|filmed|cut|approved|posted), postDate ("YYYY-MM-DD" or ""), asks [{mode, part, text, at}], createdAt, updatedAt}`. An idea is a post with no date. Keep unknown fields. No other app reads it. Since 2026-12-30 a post also has `work`: `{[mode]: {at (step id), brief, lyrics, form (script|points), made {[step]: [{name, note, colors}]}, picks {[step]: number}, lines [{part, text, point}], shots [{text, line, on (camera|broll), how, screen, spot, done}]}}`.
- **This repo is public.** His stories, voice notes and anything private live only in the database. Never put them in code, a test, a picture, a commit or a pull request. Test data is made up.
- Approved 2026-12-30: `room_brain` holds what the Lab knows, one document each: `{kind (story|voice|rule), mode ("" unless a rule), title, text, use (yes|ask|no), createdAt, updatedAt}`. `ask` means the Director asks him before using it, `no` is never sent to the AI. `room_talk` holds one talk per video (document id = post id, or `main`): `{list [{who (you|lab), text, at, script, title, learned, kept}], updatedAt}`. Nothing learned is saved until he taps Keep or Remember this, and Undo puts the old one back.
- Approved 2026-12-30: the Director writes and answers with Opus through `room-director`, on the Lab's AI account. It reads only `room_posts` and `room_brain` and saves nothing. Each step he opens for the first time, Swap, Three more, Teach it and each message is one paid call. Never call it on a timer or for a step he hasn't opened.
- 2026-12-30: scripts sounded like AI to him, so a Cinematic script starts with one question from the Director that he answers out loud (`work.cinematic.question` and `.said`). The script is built from his words; sentences the Director wrote are kept in the line's `added` and shown as new.
- Six steps per mode, in `supabase/functions/_shared/room.ts` (shared by the page and the function). Step ids are saved: never rename one. The Lab's pick is already chosen, so Next goes all the way through. The script sets the length: no target seconds anywhere. Few words, few choices, little scrolling.
- Teaching from an Instagram or TikTok link uses `lab-learn` only to open the link (it answers before reading any record). Other links can't be opened, and the page says so.
- Voice is the browser's own speech to text. The Lab saves and uploads no sound.
- Order from Peezy (2026-12-30): Cinematic is finished first, from idea to ready to post, for someone who knows nothing. Yap came next, then Music video (both 2026-12-31).
- He does not want old scripts, styles or lessons carried over: he redoes them first. The new Lab must not read or write any other collection (beyond the ones listed here) until he says so for that one.
- A mode locks the order of a video. Parts are in `modes.ts`; part ids are saved on posts, so never rename one. Changes asked for in one mode are kept, not shown, in another.
- 2026-12-30: Cinematic is cut by the Director. The raw clips (up to 30 and six minutes together, `MOST_CLIPS`/`MOST_SECONDS`) go up three at a time, straight to `reels/incoming/<id>/part-<random>.<ext>`, and `room-cut` action `clips` puts them on the video (more can join until a cut starts) under the note `LAB room <post id>`, saved on the post as `work.cinematic.clips {id, n}`, and make no card in the current Lab. `room-cut` starts the render jobs (three since 2026-12-30, index 0 to 2, `plan_snapshot.room` = the post) and tells how it's going. The worker (`scripts/director_room.py`) sends pictures, words and loudness back to `room-cut`, which asks Opus for the cut once, saves it on the job and in `content_videos.director_plan`, and reads only `room_posts` and `room_brain`. A second try of a failed render uses the cut already paid for.
- 2027-01-01, he asked for the edit to start as soon as his clips are uploaded: the FIRST cut of an upload starts by itself on the last step, with its price on screen, once the clips just sent from this page are in and what the cut needs is answered (cussing for a Yap; song, artist, title, lyrics, effects and look for a Music video). "Wait, I have more clips" holds it, "Start it by itself" puts it back. Opening an old project never starts one, and every later cut still takes a tap. The rules are in `clips.ts` (`cutNow`) and proven by `PART=auto node tests/browser/room.mjs`.
- Every other cut costs money too: only a tap on "Make my video", "Make <style>", "Cut it again" or "Make these changes" starts one. "Make it again" under the added effects uses the saved cut and is free. Looking at how it's going is free. If the Director returns no cut the job fails: never show his raw clips as a finished video.
- 2026-12-30: file pickers that upload raw clips use `VIDEOS` from `app/src/lib/upload.ts`, never `video/*`: with that an iPhone makes a smaller copy of each clip first, which takes minutes and flattens D-Log M. Clips then arrive as filmed, HDR included, so the worker makes HDR normal (`director_color.normal`, run by `director_join.normalize`), fetches clips one at a time, and reads one over 500 MB over the network. Music videos in the older upload screen keep `video/*`: that path still downloads every clip at once.
- 2026-12-30: the cut is tied to the shot plan. Cinematic's steps run story, script, mood, look, shots, watch, so the shots fit the chosen mood and look (step ids didn't change). A choice may carry `why`, a shot `shoot` and `why`; older records have neither. `room-cut` matches every clip to the planned shots, groups lines said more than once (`takesOf`), and after the cut runs a free check in code (`checkCut`: a line missing, twice, not last, or a part that moved without being asked). It saves `at`, `was` (the cut before), `unseen` and `checks` in `content_videos.director_plan`. A check never changes the cut: one tap adds it to his changes, and the paid cut still waits for its own tap.
- 2026-12-30: when he approves a Cinematic, the Watch step becomes "Get it ready": caption, cover, freebie, post it (`Ready.tsx`, rules in `ready.ts`, drawing in `draw.ts`). `room-director` action `kit` writes it once on approval, and again only from a tap; each is one paid call. Saved as `work.cinematic.kit {caption, tags [no #], cover, still (0 to 7), keyword, freebie {title, intro, items}|null, set}`. `set` is his own word that the comment keyword is set up: the Lab never sends the freebie, posts or schedules. The cover and the freebie PDF are drawn in the browser and uploaded nowhere. "Ready to post" shows only when nothing is left to do; words that may read as a promise are pointed out. It doesn't read the current Lab's `profile/keywords` or `postKit`.
- 2026-12-30: content pillars, and a pace of one video a day, filmed ahead. Each pillar is a `room_brain` record with kind `pillar` and `days` (weekdays it posts on, 0 for Monday); a post's `pillar` is that record's id, or missing. Music videos stand outside them. The rules are in `pillars.ts`: "Plan the week" gives waiting videos the open days of their own pillar in the next seven, never moves one that has a day, and Undo takes it back. Approving a video with no day gives it the next open day of its pillar. No pillars, or a failed load, hides all of it and blocks nothing. The pillars themselves are his and live only in the database. Nothing is posted: that needs his yes first.
- 2026-12-30: Film day (`#calendar/film`, `film.ts`) lists the shots of every video not filmed yet by place. It saves only the shot's tick. For a shot list, `room-director` also reads the places of his other unfilmed videos so they repeat.
- Approved 2026-12-30: his own color (Brain, Color). `room_looks` is the list: `{name, from (file|mix|copy), log, createdAt, updatedAt}`, plus one document `camera`: `{profile (dlogm|normal), lut (a room_luts id or ""), name}`. `room_luts` holds the color tables, `{data (33 per side, 16-bit, red fastest, base64), createdAt}`, under the same id as the look. A deleted look keeps its table so Undo works. A video's own look is `work.cinematic.lut`; missing means the Director picks. Reading, mixing and copying a look happen in the browser (`color.ts`) and cost nothing. DJI's own file is never put in this public repo: he adds it himself.
- He films on a DJI Osmo Pocket 3 in D-Log M. `room-cut` puts the color on the job as `plan_snapshot.clipColor {camera, look, log}` (`color` was taken: every plan has it) and as `director_plan.grade`, which makes a colored copy of joined clips. The worker (`scripts/director_color.py`) judges each clip alone and never converts one twice: flat clips get the conversion, a look made for log replaces it, any other look goes on after it, HDR and phone clips are never treated as D-Log M. If a table is missing the job fails. With his own look on, the Director's `look` is always `natural`. After changing this run `python3 scripts/test_director_color.py`; `BLACK` is the same number in `color.ts` and `director_color.py`.
- The looks `golden` and `night` are for the new Lab only. `aob-ai-director` never picks them.
- 2026-12-31: a Yap is cut here too (`_shared/yap.ts`, `app/src/room/Yap.tsx`). Two ways in: plan it (six steps), or `work.yap.way = "talk"`, only Topic and Watch (`stepsOf`). It is one paid cut, "the full yap", which he always keeps, plus up to two Reels the same answer found in it. Not three versions like a Cinematic: a third Reel would need a database change (`version_index` stops at 2).
  - Each Reel is a post of its own with `work.yap.from {post, cut}`. It uses the yap's clips and is free the first time; a change to it is a paid cut. `room-cut` checks that a post only reaches its own cut number. When the yap is cut again, a Reel already made keeps its number (`mergeReels`).
  - `work.yap.cuss` is `keep` or `mute`, asked for every video. Nothing is picked for him and `room-cut` refuses to start without it. Muted words are silent in the file and starred in the captions; if the muting fails, the render fails.
  - Pauses come out in code (`tighten`), except the ones the Director lists in `holds`. Every word has a caption, `punches` come up bigger, and `work.yap.said` keeps what is said in the finished cut for the caption and carousel.
  - A yap without clips that was already at the cut stage keeps the old screen, where he opens a cut of his own.
- 2026-12-31: a Music video is cut here (`_shared/song.ts`, `scripts/director_song.py`, `app/src/room/Song.tsx`). `work.music.song` is `{path, name, secs, artist, title, words, show (all|bars|none)}`; the song sits in `reels/incoming/<id>/song-<random>.<ext>`, and `room-cut` puts it on the video as `song_path` when the cut starts. Up to 40 clips and 40 minutes together, because every take is the whole song. Clips are never joined: `source_path` names a file that doesn't exist, so the worker is always handed the parts.
  - One paid answer makes two videos: `version_index` 0 is the full song, wide, and 1 the hardest part, tall, laid from the same answer and free. A change to either is a paid cut of that one only. A video that fails after its answer was paid for is made again from that answer, free.
  - His rules: before the drop only B-roll, the performance opens exactly on it, a story cuts back and forth with the performance, artist and title on screen at the start, lyrics on screen with the hardest bars standing out. He has the last say on every video.
  - The Director chooses parts, pace, takes, B-roll, hard lines and the tall part. Code (`lay`) puts shots on the beat. A shot of him rapping plays at its own place in the song, at normal speed: never slow, shift or stretch one. Lyrics on screen are the words he typed, never what the machine heard.
  - The worker finds the song in each clip by its sound, and a long clip may hold several takes (`takes_in`). It reads clips over the network and never saves one whole.
  - 2026-12-31: he picked 27 effects and 4 looks (Dark and moody, Clean and bright, Cold blue, Faded film) from samples on his own clips. The list is `songEffects.ts`, the drawing `scripts/director_songfx.py`, by the same ids: never rename one, and never add back one he skipped (warp hit, stutter, background slide, video inside a word, soft glow, ice sparkle, night vision, thermal, prism blur, ghost trails, outline hit, mirror).
  - 2027-01-02, "add the clone effect to the lab": `clones` is the 28th, asked for and not one of the samples. For one bar (two when a bar is under 1.7 seconds) one take is held wide and two more of the artist step out from behind them on beats 2 and 3. `lay` picks the bar, never before the drop and once at most; the worker (`Cutter.cloned`) finds the copies in other seconds of the same clip, where the artist is whole, facing the camera and as big as in the shot. Only the one filmed there raps in time. With nothing that fits, the shot plays without copies. "Clean up the cutout, some parts are left out. Also space out the clones, I want each to be doing something different" (same day): two models cut (`worker/fetch_models.sh`): `selfie_multiclass.tflite` says who is meant, `isnet.onnx` finds the edge; of eight moments the two with the cleanest cut and the most different poses win (`clean`, `unlike`); nobody stands in front of anybody (`places`: with room for one, one); each copy takes on the color of the light the artist stands in; a tall video opens up to a wide picture between black bars for it (`opened`). Sitting or leaning somewhere works only if it was filmed. Hype adds it by itself on a fast part.
  - The Lab suggests a look for the song; the one he taps wins over the Director's, and his own color over both. The Effects step offers three sets. The Director places effects and code keeps them few and on the beat (`placeFx`): about one every three bars and at most eight kinds (2027-01-02, "I also want the editor to start applying more effects"; before that five and five), Hype up to twelve kinds and the most of all, Clean & premium three and always the quietest, flashes at least two seconds apart, never two on one spot. Slow motion, speed ramps and slow shutter go on B-roll only, so a rapping shot never changes speed. The big word is always one from the song, the title or the artist.
  - 2027-01-01, "all the styles for music video look the same": Cinematic, Hype and Clean & premium shared one shot list, one framing and nearly one grade. A style is now a different cut, by the same three ids everywhere (`SONG_STYLES` in `songEffects.ts`; `DRESS`, `recut` and `moves` in `director_mv.py` for older uploads). Cinematic: shots of two bars and more, slow push, cinema bars, cold film color, small subtitles. Hype: a cut every beat or two, jumps between wide and close, hits on the drums, dark color, huge capitals. Clean & premium: one cut a bar, still camera, bright and neutral color, neat lyrics, hardly an effect. Keep them apart in all of these, never in color alone.
    - `plan_snapshot.style` (`cinematic`, `hype`, `clean`) on a job without `rows` asks for that style by name: it brings its own look and effects. Without it the Director picks the style, and the look and effects he tapped stay. `plan_snapshot.of` says which video a style belongs to (0 the full one, 1 the Reel). Another style of the same song and footage is laid from the answer already paid for, free, until he asks for a change.
  - Under a finished video he can take an effect off. That makes the same cut again, free (`fx[].off`, action `touches`). An effect that fails on the worker leaves its shot in, without it.
  - After changing any of it run `python3 scripts/test_director_song.py` (about a minute), the unit tests and `PART=music node tests/browser/room.mjs`.
- A Yap or Music video without clips that was already at the cut stage keeps the old screen: "Open a video" plays a file from the device and uploads nothing.
- After changing the cut also run `python3 scripts/test_director_room.py`. Changing the worker needs a manual redeploy.
- Its look is in `room.css`, under `.room`, with token values that match `theme.css`. Keep the two in step.
- Run `LAB_PORT=5199 sh tests/browser/room.sh` after changing it (all of `room.mjs`, parts side by side).

## Approved: 100 Reel effects (2026-12-30)
Peezy asked for 100 Reel effects made by Claude in code, in the Lab. `app/src/lib/reelfx.ts` holds exactly 100 in six groups: zooms and camera, transitions, light and color, frames, words, graphics.
- `compose.ts` draws each one, so the preview and the saved file match. Never add one that only previews. They are 2D canvas, always draw the same thing at the same time, read no pixels, load nothing and cost nothing.
- Effect ids are saved in edits (`layer.effect`) and in favorites (`reel:<id>`). Never rename one. A new id also goes in `reelfxIds.ts`, which `editModel.ts` checks against without loading the drawing code.
- `room-cut` picks from them for a Cinematic or a Yap (see "The Director places effects and sounds"). The current Lab's `aob-ai-director` doesn't, so `docs/director-4/tool-registry.json` doesn't list them.
- Library, Effects shows every effect in one list (see "One list of effects"). These 100 play on a street drawn in code or on his own clip, and "Use it on a video" opens the editor with the effect in place. On a finished Cinematic, "Add effects" opens a copy; the cut itself doesn't change.
- Flashing stays at two dips a second or slower.
- After changing one run `node tests/browser/reelfx.mjs`, then `export.mjs`.

## Approved: 50 sound effects (2026-12-30)
Peezy asked for sound effects for his videos. `app/src/lib/soundfx.ts` holds exactly 50 in eight kinds, each made with math: no recordings, files, licenses, network or cost.
- An edit saves only the id, as a layer's `media: "sfx:<id>"`, and favorites use the same id. `getAsset` in `media.ts` makes the sound again, so it can't go missing. Never rename an id or change how an existing one sounds; add a new one.
- Library, Sounds plays, finds, bookmarks and saves them as .wav, and "Use it on a video" opens the editor with the sound at the start. In the editor they are under Audio, Add a sound effect. They start quieter than his voice (`startGain`).
- In the Lab they play only on a tap, one at a time. `room-cut` picks from them for a Cinematic (see the next section).
- The 16 names of his short list (`SOUNDS` in `postKit.ts`) are all here, and `soundfx.test.ts` checks it.
- After changing one run `node tests/browser/soundfx.mjs` and `postkit.mjs`. These are not sounds the Lab itself makes when you tap things; those are asked for and not built.

## Approved: the Director places effects and sounds (2026-12-30)
Peezy: "I want the director to place them by hisself". For a Cinematic, the same paid answer that makes the cut also places the 100 effects and 50 sounds, each with a reason. A good number, never tacky.
- `supabase/functions/_shared/touches.ts` holds the lists the Director reads (`FX`, `SFX`) and the limits (`cleanTouches`). `tests/unit/touches.test.ts` fails when a list stops matching `reelfx.ts` or `soundfx.ts`: after adding one there, add it here too.
- The limits are in code, not left to the Director: one effect at a time, transitions only on a cut, camera moves end with their shot, words only if he said or planned them, loud ones rare, sounds under his voice, fewer in the slow cut.
- The worker (`scripts/director_touches.py`) draws and plays them with the editor's own files, run by `worker/fx/draw.ts` on Node, so a finished video matches the editor. Never write a second version of one in Python. One that can't be made is left out, reported to `room-cut` (`missed`) and not listed: the video still finishes.
- Saved as `touches {effects, sounds}` inside that cut's plan in `content_videos.director_plan.cuts`; `off` is his, `missed` is the worker's. No new collection.
- Watch lists each one with its time and reason. "Take off" then "Make it again" (action `touches`) renders the saved cut again: no Opus answer, no cost. A later paid cut is told what he took off.
- After changing any of this run `python3 scripts/test_director_touches.py`, `python3 scripts/test_director_room.py`, the unit tests and `PART=cut node tests/browser/room.mjs`. It needs the worker redeployed before `room-cut`.

## One list of effects, one editor, more of them (2027-01-02)
Peezy: "combine all of this with the reel effects section so it's all one category and used by the same editor with access to both all effects not one or the other. I also want the editor to start applying more effects", and "show me a preview clip" of every one.
- `EFFECTS` in `touches.ts` is the one list `room-cut` picks from: the 100 (`FX`) and the Director's 44 visuals (`SCENES`, ids `visual.<id>`, same ids as `catalog.ts`). Both live by `cleanTouches`. There is no separate `graphics` in a cut any more, so a plan's `visuals` and `moments` are empty and `director_room.with_scenes` fills them from the touches. All 12 openers are title styles, and the Director's mix styles are frames (`MIXES` in `director_recipe.py`).
- How many (`mostOf`): about one every 3 seconds, 18 at most, half of that in the slow cut. Words and cards are at most four in ten. Comment and delivery scenes only when he asks viewers to comment or message. `MOST` in `director_touches.py` and `director_reelfx.py` caps the seconds drawn.
- Older uploads (`aob-ai-director`) and Music videos keep their own lists. Never put an effect he skipped for music videos into that list.
- Library, Effects is one page: `app/src/lib/allFx.ts` lists everything, openers, looks and mix included. The 100 are drawn live. The others are clips in `app/src/fx`, made by the real renderer with `tools/effect-previews/make.py`. Change how one looks in the renderer and its clip has to be made again. A new one needs its clip and picture (`tests/unit/allFx.test.ts` checks). Only stock footage in there, never his: this repo is public. (Pexels 7262665 and 8135878.) After changing the page run `node tests/browser/effects.mjs`.

## Creator Vault: one app, one look, five places (2026-12-30)
Peezy's brief: "AOB Edit Lab, Creator Vault". Where it differs from an older section, this one wins. What each part does, what proves it and what is missing is in `docs/creator-vault/CAPABILITIES.md`: keep it true.
- Look: cream page `#F3EBDD`, ink `#191919`, burgundy `#6B2438` for the main action, champagne `#B89A55` for trim and progress (never as text on cream: use `--champ`), ivory cards. Barlow Condensed 800 for titles, DM Sans for the rest. One light theme, the editor included. Only the picture itself (`.ws-frame`), players and the teleprompter are dark. In the editor on a computer (1200px and wider) `EditorSide.tsx` shows the script and clips on the left, and the Director or the open tool on the right. One main button per screen, few words, no made-up numbers.
- Places and addresses are in `app/src/vault/place.ts`. Every older address and `/new/` still opens the right screen. Moving a screen is fine, losing one is not: `tests/browser/shell.mjs` opens every one.
- Both kinds of project show side by side and keep their own records: uploaded videos (`videos`, `#video/<id>`) and Cinematic, Yap and Music video (`room_posts`, `#edit/<id>`). Nothing was moved or copied.
- One cut (2027-01-01, replaces his 2026-12-30 "3 cuts"): one tap starts one real render, Your script, and its price is on screen first (`costOf`, an estimate). Hook first and Slow burn are under "Try another style"; each is a new paid cut, started only by its own tap. An ask carries `cut`, and `work.cinematic.cut` is the one he approved. Never show a cut as ready before its own video is.
- A shot may also carry `move, sound, props, locked, state ("again"|"skip"), take, card {kind, text}, clip {id, name}`. A locked beat is never rewritten, swapped or deleted. Changing the words on a beat changes the script line too (`respoken`). `work.<mode>` may also carry `slides [{title, text}]` and `results [{cut, trial, views, saves, shares, follows, at}]`: null means not recorded, never zero.
- More collections, one document per entry, no schema change: `room_hooks` (openings he kept), `room_refs` (videos he studied, with numbers he typed), `room_shelf` (his own folder label for a file; it moves and deletes nothing), `room_deals` (brand deals).
- A clip from his B-roll is suggested by matching words, says why, and is only a reminder on the shot: the cut uses the clips he sends. Storyboard cards and carousel slides are drawn in the browser (`cards.ts`), cost nothing and are saved as pictures. "Copy words for Higgsfield" copies text and starts nothing.
- Shoot mode never uses the camera. The prompter shows only words he says.
- A lesson from the 48-hour numbers reaches the brain only when he taps Keep it.
- Remake, Retest and Retire compare a post with his own usual, same platform and same window, and wait for 5 posts. They delete nothing.
- The deployed `aob-ai-director` still writes "under Assets, Library" in two messages. Change those words with the function's next deploy.
- After changing any of it: `sh tests/browser/room.sh`, `tests/browser/shell.mjs` and `a11y.mjs`.

## The Editor's finished video on a project page (2026-12-30)
- `finishedEdit(v)` in `lib/phases.ts` is the card's `link` when it is a video file. The project page plays it (`FinishedEdit.tsx`) when the AI Director has no video. When the Director has one, it is "An earlier edit of these clips" under "Try another style", so the page never shows two players at once. A card with one never says "Didn't render" or "Waiting for footage". Reads only.

## Approved: Ads in Brain (2026-12-31)
Peezy sent two pictures of an ads dashboard and a funnel dashboard and asked for them in his Lab. `#brain/ads` (`app/src/vault/Ads.tsx`, rules in `ads.ts`) shows today's one call, the last 3 days, every running ad with a suggestion, the funnel, what to fix and every campaign.
- New collection `ads`, one document `current`: `{at (ISO time Ads Manager was read), through ("YYYY-MM-DD", the last day read), campaigns [{name, on, kind (leads|messages), started, budget, spent, shown, taps|null, results}], ads [{id, name, set, on, spent, shown, leads}], spans [{from, to, spent, leads}], sales {count, money, allTime, allTimeMoney}, fixes [{id, title, why, by, done}]}`.
- `sales.count` and `money` are sales from the lead campaigns that are on; `allTime` covers every ad lead. Both are counted from the AOB app, never typed from memory.
- Whoever reads Ads Manager writes everything except `fixes[].done`: that is Peezy's tap. Read the document fresh, keep every `fixes` row and its `done`, and add one `spans` row per day read (`from` and `to` the same day). A day read again replaces its own row. A number that wasn't read is `null` or left out, never 0.
- This repo is public. His real spend, leads and sales live only in the database: never in code, a test, a picture, a commit or a pull request. No lead's name goes in this record.
- The call and the suggestions are fixed rules on his own numbers, not AI, and use no outside benchmark. Nothing is judged before it spent about what one lead usually costs him. Change a rule with its test in `tests/unit/ads.test.ts`.
- The page only reads, plus the tick on a fix. It never turns an ad on or off, changes a budget or calls Meta, and it says so under All campaigns. Past 36 hours it says the numbers are old.
- 2027-01-01: he approved Direction C for this page (burgundy call, charcoal numbers, then ads, funnel, fixes and All campaigns). Order of states, in `brief()`: no successful read, old numbers, no ads running, then `callNow` word for word. Old numbers never give budget advice. What nobody read, or can't be worked out, is a dash, never 0. A label such as "Turn off" is a word, not a button: never add a control that changes an ad. The numbers the older layout had on its tiles are under All campaigns. Run `node tests/browser/ads.mjs` after changing it.

## One video, one process (2027-01-01)
Peezy: "Why are there different versions and editors I want this all one process". Other styles stay, as an "option I can ask for". This wins over every older line about three versions.
- An upload gets one finished video. `aob-ai-director` still plans three treatments in its one paid answer, but queues only the recommended one. Action `make` `{contentVideoId, versionIndex}` queues another from the saved plan: free, no AI call, and it never touches a job that exists. The rules are in `aob-ai-director/one.ts`.
- `mainVersion` in `lib/phases.ts` says which video the page shows: his choice, or the recommended one. Nothing asks him to choose first.
- One way in: Create, "Upload my clips" (`vault/NewVideo.tsx`) asks what it is (Cinematic, Yap, Music video), takes the clips and makes a `room_posts` project. The old `Upload.tsx` opens only for a card that already waits for footage. Older videos stay under "Earlier uploads".
- A song keeps its two videos. "Try another style" under a finished one sends `start` with `cut: 2`, `style` and `of`; it gets its own place (`version_index` 2, one at a time) and `director_plan.another` remembers which style it is, so a change stays in it. `status` says with `spare` whether it is free. Deploy the render worker with the music styles first.
- Deploy `aob-ai-director` and `room-cut` before the page: an older function doesn't know `make`.

## Suggested clips on the AI clips page (2027-01-02)
Peezy asked for a suggested prompt, edits and effects for the video he picks, shown first so he can edit them. `app/src/lib/clipIdeas.ts` makes them in code: free, no AI call.
- Order: `clipPlan` on the `videos` document when it has one, otherwise the AI Director's own ideas and then fixed starting points. The screen must keep saying which.
- "Use this" only fills the form. "Ask for a price" saves the same `higgsfield` request as before; his edit and effects notes go in its existing `why` field. Price, then his tap, as always.
- New optional `videos` field `clipPlan`: `[{title, prompt, at, seconds, edits, effects}]`, seconds of the original footage. Only this page reads it.
- A prompt changes light, place and camera only, never the person. Run `node tests/browser/clip-ideas.mjs` after changing it.
- One AI clips section (he said "Yes make one section", 2027-01-02): the old "Cinematic effects · Paid" box and the Director's "Performer effects" form on a video's page are gone. Brain, AI clips (`#brain/spend/<video id>` opens it with that video picked) has "Make it with": his Higgsfield credits, or any tool `fx-prices` lists, paid in dollars. Never add a second place that asks for an AI clip; link here.
- The two keep their own records and approval: credits are `higgsfield` documents priced by the team, dollars are `fx-quote` then `fx-confirm` on his tap. Changing the words, the tool or the seconds drops a dollar price. Restyling always sends the source rules, on Runway too; only Gen-4.5 (new B-roll) gets his words alone.
- Finished clips still show on the video's page, where they go into the edit.

## Approved: B-roll from his camera roll (2027-01-02)
Peezy: "Give my edit lab access to my photos and camera roll so it can automatically sort find and organize broll by the type of shot and scene so they can be reused when fit for a new video". On which videos it may look through he chose "Only videos I filmed": the Camera app and his DJI camera. Never screen recordings, saved posts, sent clips, hidden or deleted videos.
- A website can't open a camera roll by itself. His iPhone syncs to his Mac, so `mac/broll` (a small Swift app, checked daily) reads Photos there and sends new clips. It only reads: never add code that changes or deletes anything in Photos. The phone's way in is the picker under Library, B-roll.
- `broll` records: the older `desc, tags, lengthSec` stay as they are. New: `shot, scene, move, fits, best, hold, use, clip, still, source, filmedAt, addedAt`. `broll_state/mac` is the last check, and `broll_gone` remembers what he deleted so it never comes back. The ids of shots and scenes are saved, so never rename one.
- `hold` keeps a clip out of every video until his own yes (`use: "yes"`): a child, medical, someone's private details, something personal, talking to the camera, or poor footage. When unsure it is held. The Mac doesn't even send a held clip's file. Always ask `allowed()`; never offer a clip another way.
- Files live in the private bucket `broll`, with no browser rules on purpose. Only `lab-broll` touches it and hands out links that end. The Mac's key can only add. Saved clips from the Mac have no sound and no location.
- Reuse (every kind of video): `pick()` takes what is on a beat of the shot list, then a strong match for each picture he hasn't ticked as filmed, six at most. He sees them first and can take any out. They are copied onto the video right before its first cut, and if that fails the cut goes on without them.
- One record for everyone (Peezy, 2027-01-02: "for all this to be shared and remembered"): the clip, its shot and scene live in `broll`, and `codeOf(id)` gives the short code (B-XXXXXX) that names it in a shot list, to the editor and to his AI team. Anything that lists clips goes through `ready()`, so a held clip and what is in it never leave the library, least of all to Slack.
- Scripts: the shots step tells the Director what `ready()` has, and `withSaved` turns its codes into real clips (`shot.clip`). For a script written earlier, `fitsNow` shows what fits now and one tap adds it. A shot with a clip isn't on the list to film.
- The editor: `work.roll.put` keeps which file each saved clip became and its shot, `inCut` finds it in the footage, and `savedText` tells the editor which words it goes over. `leftOut` says when a cut doesn't show one.
- Sorting is a paid call, about 2 cents a clip (`SORT_CENTS`, an estimate), once for each clip, `MOST_A_DAY` at most.
- This repo is public. What is in his clips never goes in code, a test, a picture, a commit or a pull request.
- Going live: the bucket migration, then `lab-broll` (JWT check off), then the page. The Mac helper last. No render worker change.
