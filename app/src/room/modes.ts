// A mode locks the order of a video. The parts below are the starting structure Peezy saw in the designs (2026-12-29).
// `at` is where a part starts, in seconds, in a video of the usual length. Part ids are saved on posts: never rename one.
export type ModeId = "cinematic" | "yap" | "music";
export type Part = { id: string; name: string; at: number; what: string };
export type Mode = { id: ModeId; name: string; note: string; length: number; parts: Part[] };

export const MODES: Mode[] = [
  { id: "cinematic", name: "Cinematic", note: "Slow, wide, story first", length: 58, parts: [
    { id: "object", name: "The object", at: 0, what: "Open on a detail, no greeting" },
    { id: "problem", name: "The problem", at: 7, what: "Voice over the scene" },
    { id: "turn", name: "The turn", at: 22, what: "Hold one shot, drop the music" },
    { id: "camera", name: "To camera", at: 33, what: "Look up and say the point" },
    { id: "ask", name: "The ask", at: 49, what: "One line, then cut" }] },
  { id: "yap", name: "Yap", note: "Tight cuts, words lead", length: 42, parts: [
    { id: "hook", name: "The hook", at: 0, what: "Say the payoff first" },
    { id: "point", name: "The point", at: 4, what: "One idea, no warm-up" },
    { id: "proof", name: "The proof", at: 16, what: "Show it on screen" },
    { id: "payoff", name: "The payoff", at: 28, what: "Punch in on the key line" },
    { id: "ask", name: "The ask", at: 37, what: "One keyword" }] },
  { id: "music", name: "Music video", note: "Song leads every cut", length: 167, parts: [
    { id: "title", name: "Title card", at: 0, what: "Name on the first shot" },
    { id: "verse1", name: "Verse one", at: 12, what: "Performance, wide" },
    { id: "hook", name: "The hook", at: 48, what: "Fastest cuts of the edit" },
    { id: "verse2", name: "Verse two", at: 74, what: "New place, new light" },
    { id: "outro", name: "Outro", at: 140, what: "Best line, slow fade" }] },
];
export const modeOf = (id: unknown): Mode => MODES.find(m => m.id === id) || MODES[0];
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** Where a part starts in a video of another length. */
export const startIn = (mode: Mode, part: Part, seconds: number) => part.at / mode.length * seconds;
export const QUICK = ["Make it shorter", "Let it breathe", "Try another shot", "Fewer effects", "Change the music", "Fix the captions"];
