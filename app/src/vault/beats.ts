import type { Card, Line, Shot, Slide, Result } from "../room/modes.ts";

// The plan of one video, beat by beat (Creator Vault, 9A). A beat is a shot of the saved plan, so nothing is kept twice.
// Pure rules, no AI and no network. Tested in tests/unit/beats.test.ts.
/** About how long the words take to say. An estimate from the words only: the script sets the length. Null: nothing is said. */
export const seconds = (words: string): number | null => { const n = words.split(/\s+/).filter(Boolean).length; return n ? Math.max(1, Math.round(n / 2.5)) : null; };
export const about = (n: number) => n < 60 ? `about ${n} sec` : `about ${Math.floor(n / 60)} min${n % 60 ? ` ${n % 60} sec` : ""}`;
export const whole = (lines: Line[]) => seconds(lines.map(l => l.text).join(" "));
/** The parts of a beat that are instructions, never spoken. */
export const MARKS = [["text", "Camera", "What to film"], ["shoot", "Angle", "Angle, light, phone movement"], ["how", "Say it like", "How to say it"], ["move", "Move", "Your movement or gesture"], ["screen", "On screen", "Words on screen"], ["sound", "Sound", "Sound or transition"], ["spot", "Place", "Where"], ["props", "Bring", "Props"]] as const;
export type Mark = typeof MARKS[number][0];

/** A new list from the Director, with every kept beat still where it was. */
export function keepLocked(now: Shot[], fresh: Shot[]): Shot[] {
  const words = new Set(now.filter(s => s.locked).map(s => s.line.toLowerCase()).filter(Boolean)), out = fresh.filter(s => !s.line || !words.has(s.line.toLowerCase()));
  now.forEach((s, i) => { if (s.locked) out.splice(Math.min(i, out.length), 0, s); }); return out.slice(0, 40);
}
export function moved<T>(l: T[], i: number, by: -1 | 1): T[] { const to = i + by; if (i < 0 || i >= l.length || to < 0 || to >= l.length) return l; const out = [...l]; [out[i], out[to]] = [out[to], out[i]]; return out; }
/** Finds a beat again after another device changed the list. */
export const find = (l: Shot[], i: number, was: Shot) => l[i]?.text === was.text && l[i]?.line === was.line ? i : l.findIndex(s => s.text === was.text && s.line === was.line);
/** Changing the words of a beat changes the same words in the script, so what he reads and what is planned stay one thing. */
export function respoken(lines: Line[], was: string, now: string): Line[] {
  if (!was.trim() || !now.trim()) return lines; let done = false;
  return lines.map(l => { if (done || !l.text.includes(was)) return l; done = true; return { ...l, text: l.text.replace(was, () => now), ...(l.added ? { added: l.added.filter(a => !a.includes(was)) } : {}) }; });
}
export const left = (shots: Shot[]) => shots.filter(s => !s.done && s.state !== "skip" && (!s.clip || s.state === "again"));
export function mark(s: Shot, to: "done" | "again" | "skip" | "open"): Shot { const { done: _, state: __, ...rest } = s; return to === "done" ? { ...rest, done: true } : to === "open" ? rest : { ...rest, state: to }; }

const DULL = new Set("a an and are as at be but by for from has have he her his i if in into is it its me my no not of on one or our out over she so than that the their them then there they this to too up us was we were what when with you your shot close wide film video clip camera hand hands".split(" "));
const words = (s: string) => [...new Set(s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter(w => w.length > 2 && !DULL.has(w)).map(w => w.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1")))];
export type Clip = { id: string; name: string; words: string; seconds: number; /** Its file is in the Lab, so it can go into a video by itself. */ ready?: boolean };
export type Match = { clip: Clip; on: string[]; sure: "Strong match" | "Might fit" };
/** His own clips whose words fit what the beat shows. The reason is the words they share: nothing looked inside the video. */
export function matches(s: Shot, clips: Clip[]): Match[] {
  const want = words([s.text, s.line, s.spot].join(" "));
  return clips.map(clip => { const has = new Set(words(clip.name + " " + clip.words)); return { clip, on: want.filter(w => has.has(w)) }; }).filter(m => m.on.length).sort((a, b) => b.on.length - a.on.length || a.clip.name.localeCompare(b.clip.name)).slice(0, 3)
    .map(m => ({ ...m, sure: m.on.length > 1 ? "Strong match" as const : "Might fit" as const }));
}
/** Words to paste into a picture maker. Never a person, never sent anywhere from here. */
export const picturePrompt = (s: Shot, look = "") => [`Vertical 9:16 still for a short video. ${s.card ? s.card.text.replace(/\n+/g, ", ") : s.text}.`, s.spot ? `Place: ${s.spot}.` : "", s.shoot ? `${s.shoot}.` : "", look ? `Look: ${look}.` : "", "No people, no faces, no logos, no writing in the picture. Leave the top seventh and the bottom fifth empty."].filter(Boolean).join(" ");
export const CARD_NAMES: Record<Card["kind"], [string, string]> = { title: ["Title", "The big words"], number: ["Number", "30%\nof your limit"], checklist: ["Checklist", "One thing a line"], steps: ["Steps", "One step a line"], compare: ["Compare", "Before\nAfter"], quote: ["Quote", "The line to remember"] };

/** Ready-made looks. Tapping one fills the Look step, and the Director cuts to it. */
export const HOUSE: { name: string; for: string; note: string; colors: string[] }[] = [
  { name: "Clean Talk", for: "One person, one point", note: "Natural color, soft contrast. Small captions low on the frame, one short title. Straight cuts and slow push-ins only.", colors: ["#2B2622", "#8C6E57", "#E8CDB3", "#FFFFFF"] },
  { name: "Cinematic Story", for: "Something that happened", note: "Deep shadows, warm skin, gentle grain. Few words on screen, set small. Held shots, real sound, no pop-ups.", colors: ["#15110F", "#5C4433", "#D9A877", "#E9D7B0"] },
  { name: "Punchy Education", for: "Teaching one thing fast", note: "Bright, clear color. Captions on every word with the key word bigger. Quick punch-ins, numbers fill the screen when he says them.", colors: ["#191919", "#6B2438", "#F3EBDD", "#E0B84E"] },
  { name: "Documentary Cutaway", for: "Proof and places", note: "Muted, true color. Plain labels for places and dates. His voice runs over real pictures, with a breath of room sound between parts.", colors: ["#23282A", "#6B7270", "#C9BBA5", "#F1EDE4"] },
  { name: "Text-led Explainer", for: "Works with the sound off", note: "Calm background, large words carry every point in order. One idea a screen, simple wipes, nothing else moving.", colors: ["#F3EBDD", "#191919", "#6B2438", "#B89A55"] },
];
/** A first carousel from the script: a cover, a slide for each part, and the ask last. 4 to 10 slides. */
export function slidesFrom(title: string, lines: Line[], ask: string): Slide[] {
  const parts = lines.flatMap(l => l.text.match(/[^.!?]+[.!?]*/g)?.map(x => x.trim()).filter(Boolean) || []), room = 8, per = Math.max(1, Math.ceil(parts.length / room)), mid: Slide[] = [];
  for (let i = 0; i < parts.length; i += per) mid.push({ title: "", text: parts.slice(i, i + per).join(" ").slice(0, 400) });
  const out = [{ title: title.slice(0, 120), text: "" }, ...mid.slice(0, room), ...(ask ? [{ title: ask.slice(0, 120), text: "" }] : [])]; while (out.length < 4) out.push({ title: "", text: "" }); return out.slice(0, 10);
}
/** What the numbers say next to each other. Only facts he typed, and only when there is enough to compare. */
export function reading(r: Result[], names: string[]): string {
  const l = r.filter(x => (x.views || 0) > 0), rate = (x: Result) => x.saves === null ? null : x.saves / x.views!; if (l.length < 2) return "";
  const best = [...l].sort((a, b) => b.views! - a.views!), [a, b] = best; if (a.views! < 200 || a.views! < b.views! * 1.3) return "Too close to call. Neither opening clearly won.";
  const kept = l.filter(x => rate(x) !== null).sort((x, y) => rate(y)! - rate(x)!)[0];
  return `${names[a.cut]} got ${(a.views! / b.views!).toFixed(1)} times the views of ${names[b.cut]}.${kept && kept.cut !== a.cut ? ` ${names[kept.cut]} was saved more often.` : ""}`;
}
export const due = (postDate: string, stage: string, results: Result[] | undefined, now = Date.now()) => stage === "posted" && !!postDate && !(results || []).some(r => !r.trial) && now - Date.parse(postDate + "T12:00:00") > 48 * 3600000;
