// The AI Director catalog: hook effects, visuals and base styles. The Studio owns these lists (moved from the
// classic index.html on 2026-12-22, unchanged). Edit them here. Every screen and the upload read them from this file,
// so the Studio always sends the Director the same list it shows.

export type Entry = [string, string, string];

/** [id, name, what]. The empty id is "Editor picks". */
export const HOOKFX: Entry[] = [
  ["","Editor picks","Three different effects, one per version."],
  ["bar","Highlight bar","Small italic line, big caps, and a color bar wipes in behind the key line."],
  ["behind","Behind the head","A giant word sits behind your head."],
  ["slam","Big word slam","The hook lands one huge word at a time."],
  ["burst","Fast burst","Five flash cuts, then the title lands on you."],
  ["card","Proof card","A card pops in beside your head."],
  ["doodle","Handwritten arrow","A handwritten note and arrow draw on."],
  ["replay","Replay card","Opens on a card of the payoff moment, then cuts to you."],
  ["zoom","Zoom through","The camera punches through a word and lands on your face."],
  ["split","Before and after","The screen splits: the wrong way and the right way."],
  ["count","Countdown","A big number counts beside you as you say the hook."],
  ["typeswap","Type swap","Your hook stays put but its lettering changes look on every beat."],
  ["stamp","Stamp slam","A big rubber stamp like DENIED slams onto the screen on your key word."],
];

/** Visuals by group: [group, [id, name, what][]]. */
export const VIS: [string, Entry[]][] = [
  ["Behind you", [
    ["pinned","Pinned notes","Paper notes pin up on the wall around you, one at a time."],
    ["window","Report window","A mock app or report window opens behind your head, with a highlight moving across it."],
    ["magazine","Magazine cover","A magazine masthead behind you with three teaser lines, like you're on the cover."],
  ]],
  ["On top", [
    ["checklist","Checklist card","A short list beside you that ticks off one item at a time."],
    ["step","Step label","A small numbered pill that names the step you're on."],
    ["sticky","Sticky note","One line from the video on a sticky note in the corner."],
  ]],
  ["Screen moments", [
    ["chat","Prompt and reply","A chat window types out a real question, then the answers appear."],
    ["click","Click-through","A small browser page loads, the cursor clicks, and it confirms."],
    ["walkthrough","Page walkthrough","A page scrolls and clicks on its own, like a screen recording."],
  ]],
  ["Comment to get it", [
    ["commentbar","Comment bar","Your keyword types into a comment box, sends and posts."],
    ["commentthread","Comment thread","Your caption, a viewer's keyword comment, then your reply."],
    ["keywordpill","Keyword pill","One big pill with your keyword."],
  ]],
  ["Delivered", [
    ["email","Email arrives","An email notification lands with your freebie's name and cover."],
    ["dm","DM arrives","Typing dots, then your message with the freebie and a link."],
    ["inbox","Inbox fan-out","The email lands, then every page of the freebie fans out."],
  ]],
  ["Full screen", [
    ["statement","Statement","One big line fills the screen with a marker highlight."],
    ["equation","Equation","A plus B equals C, stacked as three blocks."],
    ["beforeafter","Before and after","The old way gets crossed out over the new way."],
    ["board","Lesson board","A full color board with a step label, a big title and a simple diagram while you keep talking."],
  ]],
  ["Effects", [
    ["papercut","Paper cut-outs","You get a white cut-out edge and torn paper pieces land around you."],
    ["phonefan","Phone fan","Three or four phone screens fan out beside you."],
    ["scribble","Scribble marks","Hand-drawn circles, underlines and arrows mark what you point at."],
    ["chatframe","Chat frame","Your video plays inside a chat window, like it was sent in a message."],
    ["pullback","Pullback wall","The shot pulls back to show every earlier moment as a wall of small screens."],
  ]],
];

/** Visuals the renderer does not draw yet. Still pickable so saved choices keep working; never sent to the Director. */
export const NOT_IN_RENDERS: Record<string, true> = { "commentthread": true, "email": true, "dm": true, "inbox": true, "beforeafter": true };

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
