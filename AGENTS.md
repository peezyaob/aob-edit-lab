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
- Don't add GitHub Actions workflows. Netlify makes a preview link for every pull request, and that is the only check needed.
- Test the preview link on a phone-sized screen before asking for a merge.
