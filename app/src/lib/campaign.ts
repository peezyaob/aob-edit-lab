// One video to a campaign: what each piece looks like today, from existing documents, and lines and time
// ranges picked from the saved transcript by the plain rules below. No AI call, no network.
import { dayOf, showDay } from "./growth.ts";
import { clientCard } from "./library.ts";
import { scriptFormats, type Script } from "./scriptModel.ts";

type Any = Record<string, any>;
export type Cue = { start: number; end: number; text: string };
export type PieceId = "reel" | "cover" | "carousel" | "quote" | "story" | "caption" | "cutdown" | "followup";
export type Piece = { id: PieceId; name: string; icon: string; to: string; ask: string };
/** `to` is who on the team makes it (lib/notes.ts WHO). */
export const PIECES: Piece[] = [
  { id: "reel", name: "Reel", icon: "video", to: "editor", ask: "Please finish the Reel." },
  { id: "cover", name: "Cover", icon: "image", to: "editor", ask: "Please make a cover." },
  { id: "carousel", name: "Carousel", icon: "carousel", to: "stan", ask: "Please make a carousel from this Reel." },
  { id: "quote", name: "Quote posts", icon: "text", to: "stan", ask: "Please make quote posts from these lines:" },
  { id: "story", name: "Stories", icon: "canvas", to: "editor", ask: "Please make story frames." },
  { id: "caption", name: "Captions", icon: "captions", to: "editor", ask: "Please write a post caption." },
  { id: "cutdown", name: "Short cutdowns", icon: "split", to: "editor", ask: "Please cut shorter versions from these parts of the original footage:" },
  { id: "followup", name: "Follow-up script", icon: "script", to: "don", ask: "Please write a follow-up script." },
];
const s = (x: unknown) => x == null ? "" : String(x).trim();
const norm = (x: unknown) => s(x).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const https = (x: unknown) => typeof x === "string" && x.startsWith("https://");
const okId = (x: unknown) => typeof x === "string" && /^[A-Za-z0-9_-]{6,200}$/.test(x);
const arr = (x: unknown): Any[] => Array.isArray(x) ? x.filter(y => y && typeof y === "object") : [];
export const clock = (t: number) => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
/** End times round up, so a copied range never stops before the last word. */
export const span = (a: number, b: number) => clock(a) + " to " + clock(Math.ceil(b));

/** The choice kept on the video: field `campaignPieces`, a list of piece ids. Unknown ids are kept out of view, not deleted. */
export const chosen = (v: Any): string[] => Array.isArray(v.campaignPieces) ? v.campaignPieces.filter((x: unknown): x is string => typeof x === "string") : [];
/** The list with each tap applied: true adds, false takes out. Everything else stays. */
export const withTaps = (list: string[], taps: Map<string, boolean>) => [...taps].reduce((l, [id, on]) => on ? l.includes(id) ? l : [...l, id] : l.filter(x => x !== id), list);

// ---- What exists ----
/** Same match as "Everything about this video": the same script, or the Reel's title in the carousel's `from`. */
export function carouselsFor(v: Any, script: Script | null, cars: Any[]): Any[] {
  const names = [norm(v.title), norm(script?.title)].filter(Boolean);
  return cars.filter(c => (v.scriptId && s(c.scriptId) === s(v.scriptId)) || (norm(c.from) && names.includes(norm(c.from))))
    .sort((a, b) => s(b.createdAt).localeCompare(s(a.createdAt)));
}
export function captionsFor(v: Any, script: Script | null): { from: string; text: string }[] {
  const out: { from: string; text: string }[] = [], add = (from: string, text: unknown) => { const t = s(text); if (t && !out.some(x => x.text === t)) out.push({ from, text: t }); };
  for (const x of arr(v.variants)) add(s(x.label || x.name) || "Finished version", x.caption);
  if (script) add("Your script", script.caption);
  return out;
}
export type Status = { state: "have" | "wait" | "none" | "unknown"; text: string };
export type Data = { video: Any; script: Script | null; cars: Any[] | null; renders: Any[] | null; lines: Line[]; cuts: Cut[]; footage: "none" | "short" | "long" };
export function statusOf(id: PieceId, d: Data): Status {
  const v = d.video, vs = arr(v.variants), none = (text: string): Status => ({ state: "none", text }), have = (text: string): Status => ({ state: "have", text }), wait = (text: string): Status => ({ state: "wait", text });
  // Nothing to check against, or it couldn't be checked: never called "not made".
  const unknown = (text: string): Status => ({ state: "unknown", text });
  const n = (k: number, one: string, many = one + "s") => `${k} ${k === 1 ? one : many}`;
  switch (id) {
    case "reel": {
      if (v.stage === "posted") return have("Posted.");
      if (v.stage === "variants" && v.pickedVariant) return have(`Picked: ${s(v.pickedVariant)}. It posts at the next slot.`);
      if (v.stage === "variants") return wait("Finished versions are waiting for your pick.");
      const done = (d.renders || []).filter(r => r.status === "completed" && r.output_url).length;
      if (done) return have(`${n(done, "version")} rendered. Not approved to post.`);
      if (https(v.link)) return have("A finished file is saved. Not posted.");
      return d.renders === null ? unknown("No finished file on the card, and the renders couldn't be checked.") : none("Not finished yet.");
    }
    case "cover": {
      const k = vs.filter(x => okId(x.cover) || https(x.cover) || s(x.coverPath)).length;
      if (k) return have(`${n(k, "cover")} made.` + (v.coverRequested ? " A new one was asked for on " + showDay(dayOf(v.coverRequested)) + "." : ""));
      if (v.coverRequested) return wait("Asked for on " + showDay(dayOf(v.coverRequested)) + ". Not here yet.");
      return none("None sent to the Lab yet.");
    }
    case "carousel": {
      if (!d.cars) return unknown("Couldn't check your carousels.");
      if (!d.cars.length) return none("None made from this Reel yet.");
      const posted = d.cars.filter(c => c.status === "posted").length, picked = d.cars.filter(c => c.status !== "posted" && c.pickedVersion).length, left = d.cars.length - posted - picked;
      const t = [posted && posted + " posted", picked && picked + " picked", left && left + " waiting for your pick"].filter(Boolean).join(", ");
      return left ? wait(`${n(d.cars.length, "carousel")}: ${t}.`) : have(`${n(d.cars.length, "carousel")}: ${t}.`);
    }
    case "quote": return unknown((d.lines.length ? n(d.lines.length, "line") + " to choose from." : "No lines found in the saved transcript.") + " The Lab keeps no record of finished quote posts.");
    case "story": { const k = arr(v.stories).filter(x => okId(x.id) || https(x.url)).length; return k ? have(`${n(k, "frame")} made. You post Stories yourself.`) : none("None sent to the Lab yet."); }
    case "caption": { const k = captionsFor(v, d.script).length; return k ? have(`${n(k, "caption")} written.`) : none("None written yet."); }
    case "cutdown": {
      const r = v.retest && typeof v.retest === "object" ? v.retest : null;
      if (r) return r.approved ? have("A tighter cut is made and approved.") : wait("A tighter cut is made and waits for your approval.");
      return none(d.cuts.length ? `None made yet. ${n(d.cuts.length, "part")} could stand alone.` : "None made yet. " + (d.footage === "short" ? "The words already fit in 30 seconds." : d.footage === "long" ? "No part of 12 to 30 seconds stood out." : "There is no timed transcript to pick from."));
    }
    case "followup": { const p = part2(d.script); return unknown((p ? "Your script names a part 2. " : "") + "Scripts don't record which video they follow, so check your Scripts."); }
  }
}
export const part2 = (script: Script | null) => script?.closer && typeof script.closer === "object" ? s(script.closer.part2) : "";

// ---- Lines and time ranges, by plain rules ----
export type Said = { text: string; start: number | null; end: number | null };
export type Line = Said & { why: string; check: boolean };
export type Cut = { start: number; end: number; text: string; why: string };
export const RULES = {
  line: "Whole sentences of 5 to 24 words that start cleanly. First come the ones with a number, a do or don't, or “you”. Asks to comment or follow are left out, and wording that could read as a promise goes last.",
  cut: "Whole sentences in a row, 12 to 30 seconds, that start cleanly, have no gap over 1.5 seconds, and leave out wording that could read as a promise.",
};
/** Split after . ! or ?. No lookbehind: iPhones before iOS 16.4 can't load a page that has one. */
const parts = (text: unknown) => (s(text).match(/[^]*?[.!?]["”’]?(?=\s|$)|[^]+$/g) || []).map(t => t.trim()).filter(Boolean);
/** Caption cues joined back into sentences. Times are the cues' own: the first cue's start and the last cue's end. */
export function sentences(cues: Cue[]): (Said & { start: number; end: number })[] {
  const out: { text: string; start: number; end: number }[] = []; let cur: { text: string; start: number; end: number } | null = null;
  const close = () => { if (cur && cur.text.trim()) out.push({ ...cur, text: cur.text.trim() }); cur = null; };
  for (const c of cues.filter(c => c && typeof c.text === "string" && Number.isFinite(c.start) && c.end > c.start).slice().sort((a, b) => a.start - b.start)) {
    if (cur && (c.start - (cur as { end: number }).end > 0.8 || (cur as { text: string }).text.length > 240)) close();
    for (const part of parts(c.text)) {
      cur = cur ? { ...cur as { text: string; start: number; end: number }, text: (cur as { text: string }).text + " " + part, end: c.end } : { text: part, start: c.start, end: c.end };
      if (/[.!?]["”’]?$/.test(part)) close();
    }
  }
  close(); return out;
}
const plain = (text: string): Said[] => parts(text).map(t => ({ text: t, start: null, end: null }));
const DANGLES = /^(and|but|so|because|or|then|also|it|it's|its|this|that|that's|they|they're|he|she|which|these|those|them|like|um|uh)\b/i;
const ASKS = /\b(comment|follow|link in (my |the )?bio|dm me|send me|share this|save this|subscribe|tap)\b/i;
/** Wording that can read as a promise of a result. */
export const PROMISE = /guarant|promise|\bdelet|\berase|\bremov(e|al|ing)|\bwip(e|ing)\b|\b(\d+\+?|hundred|fifty) points?\b|\b(raise|boost|increase|improve|fix)\b.*\b(score|credit)\b|\bin \d+ (days|weeks)\b|\bovernight\b|\bapproved for\b|\$\s?\d/i;
const DO = /\b(never|not|don't|dont|stop|instead|before|only|first|always|won't|can't|isn't|doesn't)\b/i;
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
/** Ends like a sentence. A long pause can cut one short, and that piece is not a whole sentence. */
const ended = (t: string) => /[.!?]["”’]?$/.test(t);
const clean = (t: string) => !DANGLES.test(t) && /[A-Za-z]/.test(t) && /^["“‘']?[A-Z0-9$]/.test(t);
function weigh(t: string): { score: number; why: string } {
  const why: string[] = []; let score = 0;
  if (/\d/.test(t)) { score += 2; why.push("has a number"); }
  if (DO.test(t)) { score += 2; why.push("a do or don't"); }
  if (/\byou(r|'re)?\b/i.test(t)) { score += 1; why.push("speaks to “you”"); }
  if (words(t) <= 14) { score += 1; why.push("short"); }
  return { score, why: why.join(", ") };
}
/** Best first, up to `max`. Repeated takes count once. `check` marks wording that can read as a promise; those go last. */
export function quoteLines(cues: Cue[], text = "", max = 6): Line[] {
  const seen = new Set<string>(), timed = sentences(cues), all: Said[] = timed.length ? timed : plain(text);
  return all.filter(x => { const n = words(x.text), k = norm(x.text); if (n < 5 || n > 24 || !clean(x.text) || !ended(x.text) || ASKS.test(x.text) || seen.has(k)) return false; seen.add(k); return true; })
    .map((x, i) => ({ x, i, w: weigh(x.text), check: PROMISE.test(x.text) }))
    .sort((a, b) => Number(a.check) - Number(b.check) || b.w.score - a.w.score || a.i - b.i).slice(0, max)
    .map(({ x, w, check }) => ({ ...x, why: w.why || "a full sentence", check }));
}
export function cutdowns(cues: Cue[], max = 3): Cut[] {
  const list = sentences(cues), all: (Cut & { score: number })[] = [];
  if (!list.length || list[list.length - 1].end - list[0].start <= 30) return []; // already that short
  list.forEach((a, i) => {
    if (!clean(a.text) || words(a.text) < 4) return;
    let score = 0, text = "", best: (Cut & { score: number }) | null = null;
    for (let k = i; k < list.length; k++) {
      const x = list[k]; if (!ended(x.text) || PROMISE.test(x.text) || (k > i && x.start - list[k - 1].end > 1.5)) break;
      const len = x.end - a.start; if (len > 30) break;
      score += weigh(x.text).score; text += (text ? " " : "") + x.text;
      if (len >= 12 && (!best || score / Math.sqrt(k - i + 1) > best.score)) best = { start: a.start, end: x.end, text, score: score / Math.sqrt(k - i + 1), why: `${Math.round(len)} seconds, ${k - i + 1} full sentence${k > i ? "s" : ""}` };
    }
    if (best) all.push(best);
  });
  const out: typeof all = [];
  for (const c of all.sort((a, b) => b.score - a.score || a.start - b.start)) if (out.length < max && out.every(o => c.end <= o.start || c.start >= o.end)) out.push(c);
  return out.sort((a, b) => a.start - b.start).map(({ score: _s, ...c }) => c);
}
export const outline = (script: Script | null) => script ? scriptFormats(script).filter(f => f[0].startsWith("Carousel outline")).map(f => f[1]).join("\n\n") : "";

// ---- The note to the team ----
/** The first line names the video and stays as is, so this page can find the note again. */
export const noteHead = (v: Any, p: Piece) => `Campaign, ${p.name}. From “${[...(s(v.title).replace(/\s+/g, " ") || "Untitled video")].slice(0, 90).join("")}” (video ${s(v.id)}).`;
/** What Tell your team allows in one note, less that first line. */
export const noteRoom = (v: Any, p: Piece) => 800 - noteHead(v, p).length - 1;
/** Whole lines only: whatever doesn't fit is left out, never cut in half. */
export function draftNote(v: Any, p: Piece, d: Pick<Data, "lines" | "cuts" | "script">): string {
  const p2 = part2(d.script), extra = p.id === "quote" ? d.lines.filter(x => !x.check).slice(0, 4).map(x => `- ${x.text}${x.start === null || x.end === null ? "" : ` (${span(x.start, x.end)})`}`)
    : p.id === "cutdown" ? d.cuts.map(c => `- ${span(c.start, c.end)}`) : p.id === "followup" && p2 ? ["Part 2 idea from the script: " + p2] : [];
  let out = extra.length ? p.ask : p.ask.replace(/ from these .*:$/, ".").replace(/:$/, "."), room = noteRoom(v, p);
  const client = clientCard(v); if (client) out += `\nThis commercial is for ${client.name ? `a client, ${client.name}` : "a client"}. Use the client's words and look, not AOB's name, handle, logo or call to action.`;
  for (const x of extra) if (out.length + x.length + 1 <= room) out += "\n" + x;
  return out;
}
/** The newest note sent from this page for this piece, found by its first words and the video's id. */
export function askedFor(v: Any, p: Piece, notes: Any[]): Any | null {
  return notes.filter(n => { const top = s(n.text).split("\n")[0]; return top.startsWith(`Campaign, ${p.name}. From “`) && top.endsWith(`(video ${s(v.id)}).`); })
    .sort((a, b) => s(b.at).localeCompare(s(a.at)))[0] || null;
}
