// The AI Director catalog: hook effects, visuals and base styles. The Studio owns these lists (moved from the
// classic index.html on 2026-12-22, unchanged). Edit them here. Every screen and the upload read them from this file,
// so the Studio always sends the Director the same list it shows.

export type Entry = [string, string, string];

/** [id, name, what]. The empty id is "Editor picks". */
export const HOOKFX: Entry[] = [
  ["","Editor picks","Three different effects, one per version."],
  ["bar","Highlight bar","A small slanted line, big capitals, and a color bar that wipes in behind the key line."],
  ["behind","Behind the head","A giant word sits behind your head."],
  ["slam","Big word slam","Your hook lands one huge word at a time, then the whole line holds."],
  ["burst","Fast burst","Five quick cuts from your own video, then the title lands on you."],
  ["card","Proof card","A paper card swings in by your face, ticks itself, and a marker goes over the key line."],
  ["doodle","Handwritten arrow","A handwritten note and arrow draw on."],
  ["replay","Replay card","Opens on a later moment of this video playing on a card, then cuts to you."],
  ["zoom","Zoom through","The camera punches through a word and lands on your face."],
  ["split","Before and after","The screen splits: the wrong way and the right way. With no such pair in the plan, two color halves open on you."],
  ["count","Countdown","A big 3, 2, 1 counts down beside your title, then the title lands."],
  ["typeswap","Type swap","Your hook stays put while its lettering changes look on every beat."],
  ["stamp","Stamp slam","A big rubber stamp like DENIED slams onto the screen on your key word."],
];

/** Visuals by group: [group, [id, name, what][]]. */
export const VIS: [string, Entry[]][] = [
  ["Around you", [
    ["pinned","Pinned notes","Paper notes pin up under your face, one at a time."],
    ["window","Report window","A report window opens under your face, with a highlight moving down it."],
    ["magazine","Magazine cover","A magazine masthead across the top with up to three teaser lines, like you're on the cover."],
  ]],
  ["On top", [
    ["checklist","Checklist card","A short list that ticks off one item at a time."],
    ["step","Step label","A small numbered pill that names the step you're on."],
    ["sticky","Sticky note","One line from the video on a sticky note, taped to one side."],
  ]],
  ["Screen moments", [
    ["chat","Prompt and reply","A chat window types out a real question, then the answers appear."],
    ["click","Click-through","A small browser page loads, the cursor clicks, and it confirms."],
    ["walkthrough","Page walkthrough","A page scrolls and clicks on its own, like a screen recording."],
  ]],
  ["Comment to get it", [
    ["commentbar","Comment bar","Your keyword types into a comment box, sends and posts."],
    ["commentthread","Comment thread","Your line, a viewer's keyword comment, then your reply."],
    ["keywordpill","Keyword pill","One big pill with your keyword."],
  ]],
  ["Delivered", [
    ["email","Email arrives","An email notification lands with your freebie's name on a small cover."],
    ["dm","DM arrives","Typing dots, then your message and a link card."],
    ["inbox","Inbox fan-out","The email lands, then up to four pages of the freebie fan out."],
  ]],
  ["Full screen", [
    ["statement","Statement","One big line fills the screen with a marker highlight, for up to 4 seconds."],
    ["equation","Equation","A plus B equals C, stacked as three blocks. Needs three short parts."],
    ["beforeafter","Before and after","The old way gets crossed out over the new way. Needs both."],
    ["board","Lesson board","A full color board with a step label, a big title and a simple diagram while you keep talking."],
  ]],
  ["Effects", [
    ["papercut","Paper cut-outs","Torn paper pieces land around the edges of the frame."],
    ["phonefan","Phone fan","Three or four phone screens fan out in front of you."],
    ["scribble","Scribble marks","Your line with a hand-drawn circle, underline and arrow on the key words."],
    ["chatframe","Chat frame","Your video plays inside a chat window, like it was sent in a message."],
    ["pullback","Pullback wall","The shot pulls back to a wall of small screens: you, and eight earlier moments."],
  ]],
  ["Reel effects", [
    ["neonsign","Neon sign","A glowing handwritten word lights up on the wall behind you. Only when you pick it."],
    ["wordbehind","Text behind you","One giant word stands behind your head and shoulders."],
    ["orbit","Orbit","Your line circles your head, in front and behind."],
    ["framebreak","Frame break","You shrink into a framed window and your head comes out over its edge."],
    ["papercutout","Paper cut","You become a paper cut-out on a collage, with ransom-note letters."],
    ["doodleboil","Doodle boil","A wobbly hand-drawn line traces you, with small stars and hearts."],
    ["stickerpop","Sticker pop","You pop off the background as a sticker with a white edge, for up to 4 seconds."],
    ["vertigo","Vertigo","The room stretches away while you stay the same size, for up to 4 seconds."],
    ["spotlight","Spotlight","The room goes dark and one warm light lands on you."],
    ["colorpop","Color pop","You stay in color while the room goes black and white."],
    ["phonemockup","Phone mockup","Your video plays inside a phone over a soft blur of itself."],
    ["polaroid","Polaroid drop","The shot freezes and drops in as an instant photo with your words, for up to 4 seconds."],
    ["highlighter","Highlighter swipe","Your words land one line at a time on marker strokes."],
    ["glasstype","Glass type","One word on a frosted glass plate, with your head in front of it."],
    ["glitchcut","Glitch cut","The picture tears into slices for one second, to jump between two ideas. Only when you pick it."],
    ["vhsrewind","VHS rewind","The last seconds run backward like an old tape, for up to 2 seconds. Only when you pick it."],
    ["storydeck","Storyboard deck","Three moments of this video land on the table as numbered cards, for up to 4 seconds."],
    ["clonesplit","Clone split","Three of you side by side, each from another moment of the video."],
    ["slider","Before and after slider","A line slides across from the plain picture to the finished one. It shows the edit, never a client's result. Up to 4 seconds."],
    ["alerts","Notification stack","Phone notifications stack up with things you said. Never made-up sales or messages."],
  ]],
];

/** Visuals the renderer does not draw yet: none since 2026-12-24 (scripts/director_visuals.py draws every one above, and scripts/director_reelfx.py the Reel effects). A new one waits here until it is drawn. */
export const NOT_IN_RENDERS: Record<string, true> = {};

export const BASE_LAYOUTS: [string, string][] = [["full","Full frame"],["split","Split explainer"],["raw","Raw style"]];
export const BASE_WHAT: Record<string, string> = {
  "full": "You full frame with punch-ins, pop-up graphics beside your face and captions low.",
  "split": "Graphics or proof on top, your face on the bottom, captions on the seam.",
  "raw": "Hook banner, a clean tight cut and captions. Little or no other motion.",
};

type Item = { id: string; name: string; what: string };
/** What the upload sends the Director: effects without "Editor picks", visuals the renderer draws, and the base styles. */
export const catalog: { effects: Item[]; visuals: Item[]; base: Item[] } = {
  effects: HOOKFX.filter(x => x[0]).map(x => ({ id: x[0], name: x[1], what: x[2] })),
  visuals: VIS.flatMap(g => g[1]).filter(x => !NOT_IN_RENDERS[x[0]]).map(x => ({ id: x[0], name: x[1], what: x[2] })),
  base: BASE_LAYOUTS.map(x => ({ id: x[0], name: x[1], what: BASE_WHAT[x[0]] || "" })),
};
