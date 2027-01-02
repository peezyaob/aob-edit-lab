// The Director's own sounds and effects (Peezy, 2026-12-30: "I want the director to place them by hisself").
// The same 100 Reel effects and 50 sounds as the editor (app/src/lib/reelfx.ts and soundfx.ts). These two lists are what the Director
// picks from; tests/unit/touches.test.ts fails when they stop matching the editor's. Pure: no reading, no saving.
// 2027-01-02, "I also want to combine all of this with the reel effects section so it's all one category and used by the same editor with access to
// both": SCENES are the Director's own 44 visuals, in the same list, under the same limits. The worker draws those (director_visuals.py, director_reelfx.py).
import type { Row, Span, Word } from "./cut.ts";

export type FxRow = [id: string, name: string, group: "camera" | "cut" | "light" | "frame" | "words" | "graphic", secs: number, what: string];
export type SfxRow = [id: string, name: string, group: string, secs: number, use: string];
/** One thing the Director placed. `start` and `end` are seconds of the finished video. `off`: he took it off. `missed`: the video maker couldn't make it. */
export type Touch = Span & { key: string; id: string; why: string; off?: boolean; missed?: boolean };
export type Effect = Touch & { text?: string; x?: number; y?: number };
export type Sound = Touch & { gain: number };
export type Touches = { effects: Effect[]; sounds: Sound[] };

export const FX: FxRow[] = [
  ["slow-push", "Slow push in", "camera", 4, "Creeps closer the whole time."],
  ["slow-pull", "Slow pull out", "camera", 4, "Starts close and eases back."],
  ["snap-in", "Snap in", "camera", 1.5, "Jumps close and stays there."],
  ["double-punch", "Double punch", "camera", 1.6, "Two hits, closer each time."],
  ["beat-pulse", "Beat pulse", "camera", 4, "Bumps on your beat marks, or twice a second."],
  ["heartbeat", "Heartbeat", "camera", 4, "Two soft thumps, then a rest."],
  ["breathe", "Breathe", "camera", 5, "Drifts in and out, slow and calm."],
  ["handheld", "Handheld", "camera", 4, "Makes a tripod shot feel held."],
  ["side-drift", "Side drift", "camera", 4, "Slides across like a dolly."],
  ["rise", "Rise", "camera", 4, "Lifts slowly, like a crane."],
  ["tilt", "Tilt", "camera", 2.5, "Leans the frame to one side."],
  ["sway", "Sway", "camera", 3, "Rocks side to side, off balance."],
  ["spin-settle", "Spin and settle", "camera", 0.9, "Arrives turning, lands straight."],
  ["drop-bounce", "Drop and bounce", "camera", 0.9, "Falls in and bounces twice."],
  ["crash-zoom", "Crash zoom", "camera", 0.6, "Rushes in with streaks."],
  ["step-zoom", "Step zoom", "camera", 1.6, "Closer in four hard steps."],
  ["quake", "Big shake", "camera", 0.8, "A heavy hit that rattles and dies down."],
  ["whip-left", "Whip left", "cut", 0.5, "Swings the camera left into the next clip."],
  ["whip-right", "Whip right", "cut", 0.5, "Swings the camera right into the next clip."],
  ["whip-up", "Whip up", "cut", 0.5, "Throws the camera up into the next clip."],
  ["zoom-through", "Zoom through", "cut", 0.6, "Dives in, comes out in the next clip."],
  ["spin-through", "Spin through", "cut", 0.6, "Rolls over into the next clip."],
  ["blur-through", "Blur through", "cut", 0.6, "Goes soft, comes back sharp."],
  ["film-burn", "Film burn", "cut", 0.8, "Orange light eats the frame, then clears."],
  ["camera-flash", "Camera flash", "cut", 0.4, "Pops white like a photo being taken."],
  ["burgundy-wipe", "Color wipe", "cut", 0.7, "A solid panel sweeps across the cut."],
  ["stripe-wipe", "Stripe wipe", "cut", 0.8, "Five bars close and open one after another."],
  ["slant-wipe", "Slant wipe", "cut", 0.7, "A slanted edge cuts across."],
  ["shutter", "Shutter", "cut", 0.6, "Black closes from top and bottom, then opens."],
  ["curtains", "Curtain change", "cut", 1.4, "Theater curtains close and open again."],
  ["iris", "Iris", "cut", 0.9, "Closes to a circle, like an old film."],
  ["blinds", "Blinds", "cut", 0.7, "Flips shut in strips."],
  ["glitch-cut", "Glitch cut", "cut", 0.45, "The signal breaks right on the cut."],
  ["static-cut", "TV static", "cut", 0.45, "A burst of static between two clips."],
  ["paper-rip", "Paper rip", "cut", 0.8, "A torn sheet slides past the cut."],
  ["golden-hour", "Golden hour", "light", 4, "Warm late sun over everything."],
  ["night-blue", "Night blue", "light", 4, "Cool, dark, after-hours light."],
  ["burgundy-tint", "Burgundy tint", "light", 4, "Your burgundy, washed through the shot."],
  ["two-tone", "Two tone", "light", 3, "Only burgundy and cream, like a poster."],
  ["old-film", "Old film", "light", 4, "Faded, flickering, with scratches."],
  ["home-video", "Home video", "light", 4, "A taped-over camcorder look."],
  ["old-tv", "Old TV", "light", 4, "A curved screen with lines and glow."],
  ["dream-glow", "Dream glow", "light", 3, "Bright parts bloom and go soft."],
  ["soft-edges", "Soft edges", "light", 4, "Sharp in the middle, soft top and bottom."],
  ["spotlight", "Spotlight", "light", 3, "Everything goes dark but one spot."],
  ["slow-strobe", "Slow strobe", "light", 2, "Dips to dark twice a second. Kept slow so it's safe to watch."],
  ["sun-rays", "Sun rays", "light", 4, "Beams of light from the corner."],
  ["street-lights", "Street lights", "light", 4, "Big soft circles float by, like a city at night."],
  ["dust", "Dust in the light", "light", 4, "Tiny specks drift through the air."],
  ["lens-streak", "Lens streak", "light", 2.5, "A thin line of light slides across, movie style."],
  ["color-arrives", "Color arrives", "light", 3, "Starts gray and the color comes in."],
  ["color-drains", "Color drains", "light", 3, "The color slowly leaves the shot."],
  ["color-split", "Color split", "light", 1.2, "Red and blue slip apart."],
  ["negative", "Negative", "light", 0.4, "Flips to a photo negative for a moment."],
  ["double-stack", "Double stack", "frame", 3, "The same shot twice, top and bottom."],
  ["triple-stack", "Triple stack", "frame", 3, "Three strips that slide in."],
  ["four-up", "Four up", "frame", 3, "Four of you, popping in one by one."],
  ["mirror", "Mirror", "frame", 3, "One side reflected on the other."],
  ["kaleidoscope", "Kaleidoscope", "frame", 3, "Mirrored four ways and slowly turning."],
  ["film-strip", "Film strip", "frame", 4, "Your shot as a frame of film."],
  ["snapshot", "Snapshot", "frame", 3, "Drops onto the page like a printed photo."],
  ["floating-card", "Floating card", "frame", 4, "Your shot on a rounded card, over a soft copy of itself."],
  ["square-crop", "Square on soft", "frame", 4, "A square crop with soft bars above and below."],
  ["viewfinder", "Viewfinder", "frame", 4, "Corner marks and a red dot, like you're looking through the camera."],
  ["tunnel", "Tunnel", "frame", 2.5, "The shot inside the shot inside the shot."],
  ["slices", "Slices", "frame", 1.4, "Cut in strips that slide into place."],
  ["curtain-open", "Curtains open", "frame", 1.6, "Burgundy curtains part on your shot."],
  ["magnifier", "Magnifier", "frame", 3, "A glass circle that zooms on one spot."],
  ["gold-frame", "Gold frame", "frame", 4, "A thin gold line draws itself around the shot."],
  ["torn-edge", "Torn paper edge", "frame", 4, "Your shot under ripped cream paper."],
  ["word-slam", "Word slam", "words", 2.5, "Each word lands hard, one after another."],
  ["one-word", "One word at a time", "words", 2.5, "A single big word on screen, swapping fast."],
  ["typewriter", "Typewriter", "words", 3, "Types itself with a blinking line."],
  ["marker", "Marker highlight", "words", 2.5, "A marker swipes behind the words."],
  ["underline", "Hand underline", "words", 2.5, "A quick hand-drawn line under your words."],
  ["circle-it", "Circle it", "words", 2.5, "Someone circles the words with a pen."],
  ["letter-drop", "Letter drop", "words", 2.5, "Letters fall in and settle."],
  ["wave", "Wave", "words", 3, "The words roll like a wave."],
  ["decode", "Decode", "words", 2.2, "Scrambled letters crack into your words."],
  ["gold-shine", "Gold shine", "words", 2.5, "Gold letters with light sliding over them."],
  ["fill-up", "Fill up", "words", 2.5, "Outlined words fill with color from the bottom."],
  ["line-reveal", "Line reveal", "words", 3, "Each line rises from behind an edge."],
  ["neon", "Neon sign", "words", 3, "Flickers on like a sign in a window."],
  ["glitch-words", "Glitch words", "words", 2, "The words break up and snap back."],
  ["ticker", "Ticker", "words", 5, "Words run across a band, like the news."],
  ["count-up", "Count up", "words", 2, "Rolls up to the number you type."],
  ["cross-out", "Cross it out", "words", 2.2, "Your words get struck through in red."],
  ["cut-paper", "Cut-out letters", "words", 3, "Every letter on its own scrap of paper."],
  ["name-tag", "Name tag", "graphic", 4, "Your name slides in with a gold line. Second line is what you do."],
  ["chapter-card", "Chapter card", "graphic", 1.8, "A full title card between two parts."],
  ["text-message", "Text message", "graphic", 3.5, "A message bubble pops up. A second line is the reply."],
  ["sticky-note", "Sticky note", "graphic", 3, "A note gets slapped on the screen."],
  ["checklist", "Checklist", "graphic", 5, "One line per point. Each gets its check."],
  ["countdown", "Three, two, one", "graphic", 3, "Counts down with a ring closing."],
  ["draw-arrow", "Drawn arrow", "graphic", 2.5, "A hand-drawn arrow points at something."],
  ["scribble-circle", "Scribble circle", "graphic", 2.5, "Circles something in your shot."],
  ["burst", "Burst lines", "graphic", 0.8, "Lines shoot out around a spot."],
  ["confetti", "Confetti", "graphic", 3, "Burgundy, gold and cream falling."],
  ["stamp", "Stamp", "graphic", 2, "Your word gets stamped on, hard."],
  ["blur-box", "Hide a spot", "graphic", 4, "Blocks out a number, a face or a name."],
];
/** The Director's own visuals. The part after the dot is the id in app/src/lib/catalog.ts. */
export const SCENES: FxRow[] = [
  ["visual.vertigo", "Vertigo", "camera", 2.5, "The room stretches away while you stay the same size."],
  ["visual.glitchcut", "Glitch cut", "cut", 1, "The picture tears into slices for one second, to jump between two ideas."],
  ["visual.vhsrewind", "VHS rewind", "cut", 2, "The last seconds run backward like an old tape."],
  ["visual.slider", "Before and after slider", "cut", 3.5, "A line slides across from the plain picture to the finished one. It shows the edit, never a client's result."],
  ["visual.spotlight", "Spotlight", "light", 3, "The room goes dark and one warm light lands on you."],
  ["visual.colorpop", "Color pop", "light", 3, "You stay in color while the room goes black and white."],
  ["visual.magazine", "Magazine cover", "frame", 3.5, "A magazine masthead across the top with up to three teaser lines, like you're on the cover."],
  ["visual.papercut", "Paper cut-outs", "frame", 3, "Torn paper pieces land around the edges of the frame."],
  ["visual.chatframe", "Chat frame", "frame", 3.5, "Your video plays inside a chat window, like it was sent in a message."],
  ["visual.pullback", "Pullback wall", "frame", 3.5, "The shot pulls back to a wall of small screens: you, and eight earlier moments."],
  ["visual.framebreak", "Frame break", "frame", 3.5, "You shrink into a framed window and your head comes out over its edge."],
  ["visual.papercutout", "Paper cut", "frame", 3.5, "You become a paper cut-out on a collage, with ransom-note letters."],
  ["visual.doodleboil", "Doodle boil", "frame", 3, "A wobbly hand-drawn line traces you, with small stars and hearts."],
  ["visual.stickerpop", "Sticker pop", "frame", 2.5, "You pop off the background as a sticker with a white edge."],
  ["visual.phonemockup", "Phone mockup", "frame", 3.5, "Your video plays inside a phone over a soft blur of itself."],
  ["visual.polaroid", "Polaroid drop", "frame", 3.5, "The shot freezes and drops in as an instant photo with your words."],
  ["visual.storydeck", "Storyboard deck", "frame", 3.5, "Three moments of this video land on the table as numbered cards."],
  ["visual.clonesplit", "Clone split", "frame", 3.5, "Three of you side by side, each from another moment of the video."],
  ["visual.statement", "Statement", "words", 2.5, "One big line fills the screen with a marker highlight."],
  ["visual.equation", "Equation", "words", 3.5, "A plus B equals C, stacked as three blocks. Needs three short parts."],
  ["visual.beforeafter", "Before and after", "words", 3.5, "The old way gets crossed out over the new way. Needs both."],
  ["visual.scribble", "Scribble marks", "words", 2.5, "Your line with a hand-drawn circle, underline and arrow on the key words."],
  ["visual.neonsign", "Neon sign", "words", 3, "A glowing handwritten word lights up on the wall behind you."],
  ["visual.wordbehind", "Text behind you", "words", 2.5, "One giant word stands behind your head and shoulders."],
  ["visual.orbit", "Orbit", "words", 3.5, "Your line circles your head, in front and behind."],
  ["visual.highlighter", "Highlighter swipe", "words", 3.5, "Your words land one line at a time on marker strokes."],
  ["visual.glasstype", "Glass type", "words", 2.5, "One word on a frosted glass plate, with your head in front of it."],
  ["visual.pinned", "Pinned notes", "graphic", 3.5, "Paper notes pin up under your face, one at a time."],
  ["visual.window", "Report window", "graphic", 3.5, "A report window opens under your face, with a highlight moving down it."],
  ["visual.checklist", "Checklist card", "graphic", 3.5, "A short list that ticks off one item at a time."],
  ["visual.step", "Step label", "graphic", 2.5, "A small numbered pill that names the step you're on."],
  ["visual.sticky", "Sticky note", "graphic", 3, "One line from the video on a sticky note, taped to one side."],
  ["visual.chat", "Prompt and reply", "graphic", 3.5, "A chat window types out a real question, then the answers appear."],
  ["visual.click", "Click-through", "graphic", 3.5, "A small browser page loads, the cursor clicks, and it confirms."],
  ["visual.walkthrough", "Page walkthrough", "graphic", 3.5, "A page scrolls and clicks on its own, like a screen recording."],
  ["visual.commentbar", "Comment bar", "graphic", 3.5, "Your keyword types into a comment box, sends and posts."],
  ["visual.commentthread", "Comment thread", "graphic", 3.5, "Your line, a viewer's keyword comment, then your reply."],
  ["visual.keywordpill", "Keyword pill", "graphic", 2.5, "One big pill with your keyword."],
  ["visual.email", "Email arrives", "graphic", 3.5, "An email notification lands with your freebie's name on a small cover."],
  ["visual.dm", "DM arrives", "graphic", 3.5, "Typing dots, then your message and a link card."],
  ["visual.inbox", "Inbox fan-out", "graphic", 3.5, "The email lands, then up to four pages of the freebie fan out."],
  ["visual.board", "Lesson board", "graphic", 3.5, "A full color board with a step label, a big title and a simple diagram while you keep talking."],
  ["visual.phonefan", "Phone fan", "graphic", 3.5, "Three or four phone screens fan out in front of you."],
  ["visual.alerts", "Notification stack", "graphic", 3.5, "Phone notifications stack up with things you said. Never made-up sales or messages."],
];
/** Everything the editor may use, one list. */
export const EFFECTS: FxRow[] = [...FX, ...SCENES];
export const SFX: SfxRow[] = [
  ["fast-whoosh", "Fast whoosh", "whoosh", 0.45, "punch-in zooms and quick slides"],
  ["soft-whoosh", "Soft whoosh", "whoosh", 0.9, "slower slides and B-roll cuts"],
  ["deep-whoosh", "Deep whoosh", "whoosh", 1.2, "a new section"],
  ["light-swish", "Light swish", "whoosh", 0.28, "a caption that needs a push"],
  ["whip-pan", "Whip pan", "whoosh", 0.38, "a whip cut to another place"],
  ["double-swish", "Double swish", "whoosh", 0.55, "two fast cuts in a row"],
  ["air-rush", "Air rush", "whoosh", 1.6, "a drone shot or a long slide"],
  ["sub-boom", "Sub boom", "hit", 1.6, "the hook title hitting"],
  ["cinematic-hit", "Cinematic hit", "hit", 2.6, "the first frame or a big reveal"],
  ["knock", "Knock", "hit", 0.28, "a number landing"],
  ["heavy-punch", "Heavy punch", "hit", 0.5, "one hard word"],
  ["stomp-clap", "Stomp and clap", "hit", 0.95, "a beat under two words"],
  ["vault-door", "Vault door", "hit", 1.9, "locking in a point"],
  ["glass-tap", "Glass tap", "hit", 0.6, "a clean cut to something nice"],
  ["short-riser", "Short riser", "build", 1, "one second before a moment"],
  ["long-riser", "Long riser", "build", 2.2, "two seconds of build in the hook"],
  ["reverse-swell", "Reverse swell", "build", 1.3, "right before a cut"],
  ["heartbeat", "Heartbeat", "build", 1.8, "tension before the answer"],
  ["drum-roll", "Drum roll", "build", 1.8, "right before a number"],
  ["power-down", "Power down", "build", 1.3, "a plan falling apart"],
  ["bright-pop", "Bright pop", "click", 0.16, "a key word or icon"],
  ["soft-pop", "Soft pop", "click", 0.18, "labels and bubbles"],
  ["click", "Click", "click", 0.09, "check marks, buttons and lists"],
  ["key-tap", "Key tap", "click", 0.12, "typing on screen"],
  ["typing", "Typing", "click", 1.5, "a line being typed out"],
  ["switch", "Light switch", "click", 0.22, "before and after"],
  ["clock-ticks", "Clock ticking", "click", 2, "time running out"],
  ["ding", "Ding", "win", 1.3, "a win"],
  ["cha-ching", "Cha-ching", "win", 1.3, "money saved or money in"],
  ["coin-drop", "Coin drop", "win", 1, "a small amount of money"],
  ["cash-count", "Counting cash", "win", 1.2, "stacks and savings"],
  ["level-up", "Level up", "win", 1.2, "a step done or a goal hit"],
  ["sparkle", "Sparkle", "win", 1.5, "something clean, new or shiny"],
  ["message-in", "Message in", "alert", 0.6, "a text popping up"],
  ["message-sent", "Message sent", "alert", 0.42, "a text going out"],
  ["phone-buzz", "Phone buzz", "alert", 1, "a call or alert on the desk"],
  ["deny-buzz", "Deny buzz", "alert", 0.62, "a denial or a mistake"],
  ["countdown", "Three beeps", "alert", 2, "three, two, one"],
  ["two-down", "Wrong answer", "alert", 0.7, "a myth or a bad move"],
  ["shutter", "Camera shutter", "film", 0.32, "a freeze frame or a photo"],
  ["record-scratch", "Record scratch", "film", 0.55, "stop, that's wrong"],
  ["projector", "Film projector", "film", 3, "an old memory"],
  ["tape-rewind", "Tape rewind", "film", 1.2, "let's go back"],
  ["static-burst", "Static burst", "film", 0.4, "a glitch or a bad signal"],
  ["page-turn", "Page turn", "film", 0.6, "the next point or a letter"],
  ["vinyl", "Vinyl crackle", "room", 8, "a quiet story"],
  ["rain", "Rain", "room", 8, "a heavy moment"],
  ["night-city", "City at night", "room", 8, "a street or a rooftop"],
  ["wind", "Wind", "room", 8, "an empty place"],
  ["warm-room", "Quiet room", "room", 8, "under your voice so cuts don't go dead"],
];
const FXS = new Map(EFFECTS.map(f => [f[0], f])), SFXS = new Map(SFX.map(f => [f[0], f]));
/** Effects that show words: without words that were said or planned they are left out. */
const isScene = (id: string) => id.startsWith("visual.");
const TALKS = new Set([...FX.filter(f => f[2] === "words").map(f => f[0]), "name-tag", "chapter-card", "text-message", "sticky-note", "checklist", "stamp"]);
/** Effects that point at one spot, so they need the spot. */
const SPOTS = new Set(["spotlight", "magnifier", "draw-arrow", "scribble-circle", "burst", "blur-box"]);
/** Scenes with parts: without this many lines they would fall back to something else. */
const PARTS: Record<string, number> = { "visual.equation": 3, "visual.beforeafter": 2 };
/** Scenes that hide or break the picture, and the longest each may last. */
const SHORT: Record<string, number> = { "visual.glitchcut": 1, "visual.vhsrewind": 2, "visual.statement": 4, "visual.equation": 4, "visual.beforeafter": 4, "visual.stickerpop": 4, "visual.vertigo": 4, "visual.polaroid": 4, "visual.storydeck": 4, "visual.slider": 4 };
/** They show a comment or a delivery, so only in a video that asks for one. */
const ASKS = new Set(["commentbar", "commentthread", "keywordpill", "email", "dm", "inbox"].map(x => "visual." + x));
/** They put words or a card on the screen, so they share one limit. */
const WRITES = new Set([...TALKS, ...SCENES.filter(f => f[2] === "words" || f[2] === "graphic").map(f => f[0])]);
/** Hard on the eyes: two at most in one video. */
const LOUD = new Set(["camera-flash", "slow-strobe", "static-cut", "glitch-cut", "glitch-words", "negative", "color-split", "visual.glitchcut", "visual.vhsrewind"]);
/** A build ends on its moment. Everything else starts there, and a whoosh starts a little before the cut it carries. */
const ENDS = new Set(["short-riser", "long-riser", "reverse-swell", "drum-roll"]);

const num = (v: unknown) => typeof v === "number" && isFinite(v) ? v : NaN, r2 = (n: number) => Math.round(n * 100) / 100;
const line = (v: unknown, n: number) => typeof v === "string" ? v.split("\n").map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").slice(0, n) : "";
/** Second of the finished video for a second of the footage, or -1 when that moment isn't in the cut. */
export function placeIn(rows: Row[], t: number): number { let at = 0; for (const r of rows) { if (t >= r.start - 0.05 && t < r.end) return Math.max(at, at + t - r.start); at += r.end - r.start; } return -1; }
/** How many the Director may place. The slow cut gets about half. Raised 2027-01-02: "I also want the editor to start applying more effects". */
export function mostOf(seconds: number, way = 0): { effects: number; sounds: number } {
  const slow = way === 2;
  return { effects: Math.min(slow ? 9 : 18, Math.max(2, Math.round(seconds / (slow ? 6 : 2.8)))), sounds: Math.min(slow ? 6 : 16, Math.max(2, Math.round(seconds / (slow ? 7 : 3)))) };
}

/** What goes in the question, after the rules for the cut. `last`: what the cut before had, so nothing he took off comes back. */
export function touchPrompt(way: number, last?: Touches): string {
  const list = <T extends FxRow | SfxRow>(rows: T[]) => [...new Set(rows.map(r => r[2]))].map(g => `${g}: ${rows.filter(r => r[2] === g).map(r => `${r[0]} (${r[4].replace(/\.$/, "")}, ${r[3]}s)`).join("; ")}`).join("\n");
  const had = (l: Touch[]) => l.map(t => `${t.id} at ${t.start.toFixed(1)}s of the finished video${t.off ? " (he took this off: never put it back)" : ""}`).join("; ");
  return `
EFFECTS AND SOUNDS. You place these yourself, like a good editor. It is one list and all of it is yours: camera moves, transitions, light, frames, words, graphics and whole scenes. He asked for MORE effects than you used before, and never tacky. ${way === 2 ? "This cut is the quiet one, so use soft ones, about one every 7 seconds." : "Aim for one effect about every 3 seconds, so about 10 in a 30 second video, and never fewer than one every 5. About one sound every 4."} Mix it up: use at least four of the groups, and reach for ones that fit this video instead of the same safe few. Every one must have a reason in the words or the picture right then. If a moment is strong alone, leave it alone. Match the mood: a serious story gets no cha-ching, confetti or record scratch. Where the shot plan names a sound or a transition, start from that. List the strongest first, because extra ones are dropped from the end.
- \`effects\`: \`id\` from the list. \`at\` is the second of the footage where it starts, inside a row. A transition (group cut) goes on a cut: its \`at\` is the \`start\` of the row it opens, on about a third of the cuts at most. \`secs\` is how long, or 0 for its usual length. Never two at once. Camera moves don't go on top of \`zooms\`.
- \`text\` is only for the words group and name-tag, chapter-card, text-message, sticky-note, checklist and stamp, and for any visual. that shows words: words said right then or text from the shot plan, exactly. Put a line break between list points. Empty for all others. Don't repeat what \`title\` already shows. At most four in ten of your effects put words or a card on screen.
- \`x\` and \`y\` say where, from 0 to 1 across and down the picture, only for spotlight, magnifier, draw-arrow, scribble-circle, burst and blur-box. Use those only when you can see the thing clearly and it holds still. 0 for all others.
- Ids that start with visual. are whole scenes, and most cut the person out of the picture: use those that need "you" only when he is on camera, alone and clear. Left empty, \`text\` becomes what he says right then. visual.equation needs three lines, visual.beforeafter two (old, then new), and lists up to three. Use commentbar, commentthread, keywordpill, email, dm and inbox only when he tells people to comment or message him. Never fake a message, a sale or a result.
- \`sounds\`: \`id\` from the list. \`at\` is the second of the footage where it should land. Builds end there. \`secs\` is only for a background, how long it plays; 0 for the rest. A transition or a hard word usually takes one sound with it. Keep them off the quiet around the biggest line, and use one background at most.
- \`why\`: one plain reason, under 12 words.
<effects>
${list(EFFECTS)}
</effects>
<sounds>
${list(SFX)}
</sounds>${last && (last.effects.length || last.sounds.length) ? `
What your last cut had: ${had([...last.effects, ...last.sounds])}. Keep the ones that still fit, unless a change he asked for says otherwise.` : ""}`;
}

/** The Director's answer, held to the rules: real ids, moments that are in the cut, room between them, a sensible number, no made-up words.
 * `busy`: seconds of the finished video that already have a graphic. `zooms`: the same for slow moves in. `may`: words that were said or planned. */
export function cleanTouches(a: any, rows: Row[], words: Word[], o: { way?: number; title?: boolean; busy?: Span[]; zooms?: Span[]; /** Where each shot starts, when small pauses inside it were cut out. */ shots?: number[]; most?: { effects: number; sounds: number }; may: (text: string) => boolean }): Touches {
  const total = rows.reduce((n, r) => n + r.end - r.start, 0), most = o.most || mostOf(total, o.way), hits = (l: Span[], s: number, e: number, gap = 0) => l.some(x => s < x.end + gap && e > x.start - gap);
  let at = 0; const cuts = o.shots || rows.map(r => { const s = at; at += r.end - r.start; return s; });
  const asks = words.some(w => /^(comment|dm|message|type|text)/i.test(w.text.replace(/[^a-z]/gi, "")) && placeIn(rows, (w.start + w.end) / 2) >= 0);
  const count = (l: { id: string }[], is: (id: string) => boolean) => l.filter(x => is(x.id)).length, group = (id: string) => FXS.get(id)?.[2];
  const effects: Effect[] = [];
  for (const x of (Array.isArray(a?.effects) ? a.effects : []).slice(0, 60)) {
    const f = FXS.get(String(x?.id)), when = placeIn(rows, num(x?.at)); if (!f || when < 0 || effects.length >= most.effects) continue;
    const [id, , g, usual] = f, scene = isScene(id), row = cuts.filter(c => c <= when + 0.001).length - 1, ends = cuts[row + 1] ?? total;
    let secs = num(x.secs) > 0 ? Math.min(Math.max(num(x.secs), usual * 0.6), Math.max(usual * 1.5, 1), 6) : usual, start = when;
    if (scene) { secs = Math.min(secs, SHORT[id] ?? 6); if (id === "visual.vertigo") secs = Math.min(secs, ends - start); }
    else if (g === "cut") {
      // On the nearest cut. The opening has none, and a transition longer than a piece beside it would swallow that piece.
      const near = cuts.slice(1).sort((p, q) => Math.abs(p - when) - Math.abs(q - when))[0]; if (near === undefined || Math.abs(near - when) > 1.5) continue;
      secs = usual; start = near - secs / 2;
      const n = cuts.indexOf(near); if (near - cuts[n - 1] < secs || (cuts[n + 1] ?? total) - near < secs) continue;
    } else if (g === "camera" || SPOTS.has(id)) secs = Math.min(secs, ends - start); // it belongs to one shot
    const end = Math.min(total, start + secs), said = TALKS.has(id) || scene ? line(x.text, 90) : "", text = scene && !o.may(said) ? "" : said;
    if (start < 0 || end - start < Math.min(0.35, usual) || end - start < usual * 0.5) continue;
    if (TALKS.has(id) && (!text || !o.may(text) || (o.title && start < 3.2))) continue;
    // A scene waits for the title, and one with parts needs them all. Words nobody said are dropped: it shows what he says then.
    if (scene && (start < (o.title ? 3.3 : 1.2) || (PARTS[id] && text.split("\n").length !== PARTS[id]) || (ASKS.has(id) && !asks))) continue;
    if (WRITES.has(id) && count(effects, i => WRITES.has(i)) >= Math.max(2, Math.round(most.effects * 0.4))) continue;
    if (id === "count-up" && !/\d/.test(text)) continue;
    const [px, py] = [num(x.x), num(x.y)]; if (SPOTS.has(id) && !(px > 0.03 && px < 0.97 && py > 0.03 && py < 0.97)) continue;
    if (hits(effects, start, end, 0.4) || hits(o.busy || [], start, end, 0.1) || (g === "camera" && hits(o.zooms || [], start, end))) continue;
    if (g === "cut" && count(effects, i => group(i) === "cut") >= Math.max(3, Math.round((cuts.length - 1) / 3))) continue;
    if (LOUD.has(id) && count(effects, i => LOUD.has(i)) >= 2) continue;
    if (count(effects, i => i === id) >= (!scene && (g === "camera" || g === "cut") ? 3 : 1)) continue;
    effects.push({ key: "", id, start: r2(start), end: r2(end), why: line(x.why, 120).replace(/\n/g, " "), ...(text ? { text } : {}), ...(SPOTS.has(id) ? { x: r2(px), y: r2(py) } : {}) });
  }
  const spoken = words.flatMap(w => { const s = placeIn(rows, (w.start + w.end) / 2); return s < 0 ? [] : [{ start: s - (w.end - w.start) / 2, end: s + (w.end - w.start) / 2 }]; });
  const sounds: Sound[] = [];
  for (const x of (Array.isArray(a?.sounds) ? a.sounds : []).slice(0, 60)) {
    const f = SFXS.get(String(x?.id)), when = placeIn(rows, num(x?.at)); if (!f || when < 0 || sounds.length >= most.sounds) continue;
    const [id, , g, usual] = f, back = g === "room", lead = ENDS.has(id) ? usual : g === "whoosh" ? usual * 0.4 : 0;
    const start = Math.max(0, when - lead), end = Math.min(total, start + (back ? Math.max(3, num(x.secs) > 0 ? num(x.secs) : usual) : usual));
    if (end - start < Math.min(0.08, usual) || (ENDS.has(id) && when < usual * 0.6)) continue;
    if (back ? sounds.some(s => SFXS.get(s.id)![2] === "room") : sounds.some(s => SFXS.get(s.id)![2] !== "room" && Math.abs(s.start - start) < 0.7)) continue;
    if (count(sounds, i => i === id) >= 2) continue;
    // Under his voice, never over it: softer when he is talking then.
    sounds.push({ key: "", id, start: r2(start), end: r2(end), gain: back ? 0.35 : hits(spoken, start, Math.min(end, start + 0.8)) ? 0.45 : 0.7, why: line(x.why, 120).replace(/\n/g, " ") });
  }
  const done = <T extends Touch>(l: T[], k: string) => l.sort((p, q) => p.start - q.start).map((t, i) => ({ ...t, key: k + i }));
  return { effects: done(effects, "e"), sounds: done(sounds, "s") };
}
/** What he sees: everything that is really in the video, and what he took off, in playing order. */
export type Placed = { key: string; kind: "effect" | "sound"; name: string; at: number; why: string; off: boolean };
export function placedOf(t: any): Placed[] {
  const say = (l: any, kind: Placed["kind"], names: Map<string, FxRow | SfxRow>) => (Array.isArray(l) ? l : []).filter(x => names.has(x?.id) && !x.missed).map(x => ({ key: String(x.key), kind, name: names.get(x.id)![1], at: num(x.start) || 0, why: String(x.why || ""), off: x.off === true }));
  return [...say(t?.effects, "effect", FXS), ...say(t?.sounds, "sound", SFXS)].sort((a, b) => a.at - b.at);
}
/** The same list with `field` set on exactly these keys. */
export function mark(t: Touches, keys: string[], field: "off" | "missed"): Touches {
  const on = new Set(keys), set = <T extends Touch>(l: T[]) => (l || []).map(({ [field]: _, ...x }) => ({ ...x, ...(on.has(x.key) ? { [field]: true } : {}) }) as unknown as T);
  return { effects: set(t.effects), sounds: set(t.sounds) };
}
