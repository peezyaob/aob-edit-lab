import { closerLines, hookList, type Script, type SceneNote } from "./scriptModel.ts";

// A script as scenes: hook, each part, call to action. Nothing here is stored except `sceneNotes`,
// a list of {says, at, angle, place, graphic, interrupt}. `says` is the spoken line the note belongs to,
// so the note is found again by its words, not by its position.

export type Line = { kind: "hook" | "part" | "cta" | "closer"; text: string; body?: number };
export type Scene = Line & { li: number; label: string; line: string; secs: number };
export type NoteKey = "angle" | "place" | "graphic" | "interrupt";
export const NOTE_KEYS: NoteKey[] = ["angle", "place", "graphic", "interrupt"];
export type Shot = { what?: string; where?: string; [k: string]: unknown };

/** The same speaking pace the script builder uses. An estimate, never a measured time. */
export const WORDS_PER_SEC = 2.6;
export const countWords = (t: string) => { const s = String(t || "").replace(/^\[[^\]]*\]\s*/, "").trim(); return s ? s.split(/\s+/).length : 0; };
export const estimate = (t: string) => { const n = countWords(t); return n ? Math.max(1, Math.round(n / WORDS_PER_SEC)) : 0; };

/** Does this line tell the viewer what to do next? Only used to label the last part once the ask lives in `body`. */
export const asks = (t: string) => /\b(comment|dm|message me|text me|link in|save this|share this|send this|book a|sign up|follow (me|for|us|along|the page|aob))\b/i.test(t);
/** The body and the ask, shown apart. The Lab's own edit keeps the ask as the last body part (`cta: ""`). */
export function splitCta(s: Script): { body: string[]; cta: string } {
  const body = (Array.isArray(s.body) ? s.body : []).map(String);
  if (s.cta) return { body, cta: String(s.cta) };
  return body.length > 1 && asks(body[body.length - 1]) ? { body: body.slice(0, -1), cta: body[body.length - 1] } : { body, cta: "" };
}

export const norm = (t: unknown) => String(t ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Every spoken line, all hooks included, so a note on hook 2 waits while hook 1 is picked. */
export function allLines(s: Script): Line[] {
  const hs = hookList(s).map(h => String(h.text)), { body, cta } = splitCta(s), n = body.length;
  const out: Line[] = hs.map(text => ({ kind: "hook", text }));
  if (s.hook && !hs.some(h => norm(h) === norm(s.hook))) out.unshift({ kind: "hook", text: String(s.hook) });
  body.forEach((text, i) => out.push({ kind: "part", text, body: i }));
  if (cta) out.push({ kind: "cta", text: cta, ...(s.cta ? {} : { body: n }) });
  closerLines(s).forEach(text => out.push({ kind: "closer", text }));
  return out;
}

/** The scenes in spoken order, one per teleprompter paragraph (the same lines as scriptText). */
export function scenesOf(s: Script): Scene[] {
  const lines = allLines(s), hs = hookList(s), hooks = lines.map((l, li) => ({ l, li })).filter(x => x.l.kind === "hook");
  const offset = hooks.length - hs.length, all = hs.length > 0 && s.hookPick === "all";
  const one = hs.length && hs[Number(s.hookPick)] ? Number(s.hookPick) + offset : s.hook ? hooks.findIndex(x => norm(x.l.text) === norm(s.hook)) : -1;
  const out: Scene[] = [];
  const add = (li: number, label: string, line = lines[li].text) => out.push({ ...lines[li], li, label, line, secs: estimate(lines[li].text) });
  if (all) hs.forEach((h, i) => add(i + offset, "Hook " + (i + 1), "Hook " + (i + 1) + ": " + String(h.text)));
  else if (one >= 0) add(one, "Hook", hs[Number(s.hookPick)] ? undefined : String(s.hook));
  let n = 0;
  lines.forEach((l, li) => { if (l.kind !== "hook") add(li, l.kind === "part" ? "Part " + ++n : l.kind === "cta" ? "Call to action" : "Closer"); });
  return out;
}
/** Seconds for one finished video: when every hook is filmed, each version still opens with one of them. */
export function totalSecs(scenes: Scene[]) {
  let hook = false, words = 0;
  for (const x of scenes) { if (x.kind === "hook") { if (hook) continue; hook = true; } words += countWords(x.text); }
  return words ? Math.max(1, Math.round(words / WORDS_PER_SEC)) : 0;
}

/** How alike two lines are, 0 to 1, by the words they share. */
export function alike(a: string, b: string) {
  const A = norm(a).split(" ").filter(Boolean), B = norm(b).split(" ").filter(Boolean);
  if (!A.length || !B.length) return 0;
  const left = new Map<string, number>(); A.forEach(w => left.set(w, (left.get(w) || 0) + 1));
  let same = 0; B.forEach(w => { const n = left.get(w) || 0; if (n) { same++; left.set(w, n - 1); } });
  return 2 * same / (A.length + B.length);
}
const CLOSE = 0.5;

/** For each item in `from`, the line in `to` it is now: same words first (nearest one when a line repeats), then the closest wording. -1 when it is gone. */
export function follow(from: { text: string; at: number }[], to: string[]): number[] {
  const got = from.map(() => -1), used = new Set<number>(), T = to.map(norm);
  const take = (i: number, j: number) => { got[i] = j; used.add(j); };
  from.forEach((f, i) => {
    const w = norm(f.text); let best = -1;
    if (w) T.forEach((t, j) => { if (t === w && !used.has(j) && (best < 0 || Math.abs(j - f.at) < Math.abs(best - f.at))) best = j; });
    if (best >= 0) take(i, best);
  });
  const pairs: [number, number, number][] = [];
  from.forEach((f, i) => { if (got[i] < 0) to.forEach((t, j) => { if (!used.has(j)) { const k = alike(f.text, t); if (k >= CLOSE) pairs.push([k, i, j]); } }); });
  pairs.sort((a, b) => b[0] - a[0] || Math.abs(a[2] - from[a[1]].at) - Math.abs(b[2] - from[b[1]].at));
  for (const [, i, j] of pairs) if (got[i] < 0 && !used.has(j)) take(i, j);
  return got;
}

const clean = (notes: unknown): SceneNote[] => (Array.isArray(notes) ? notes : []).filter(n => n && typeof n === "object" && typeof n.says === "string");
const filled = (n: SceneNote) => NOTE_KEYS.some(k => String(n[k] || "").trim());

/** Which note belongs to which line, plus the notes whose line is gone. Those are shown, never dropped. */
export function attach(notes: unknown, lines: Line[]): { by: Map<number, SceneNote>; loose: SceneNote[] } {
  const list = clean(notes), to = follow(list.map(n => ({ text: n.says, at: Number(n.at) || 0 })), lines.map(l => l.text));
  const by = new Map<number, SceneNote>(), loose: SceneNote[] = [];
  list.forEach((n, i) => { if (to[i] >= 0) by.set(to[i], n); else loose.push(n); });
  return { by, loose };
}

/** After the words change: point every note at its line's new words. A line rewritten in place keeps its note
 *  when the lines around it show which one it was. */
export function settle(notes: unknown, before: Line[], after: Line[]): SceneNote[] {
  const list = clean(notes); if (!list.length) return list;
  const map = follow(before.map((l, at) => ({ text: l.text, at })), after.map(l => l.text));
  // Runs of rewritten lines between two lines that stayed: the same count on both sides pairs up in order.
  let i = 0;
  while (i < before.length) {
    if (map[i] >= 0) { i++; continue; }
    let end = i; while (end < before.length && map[end] < 0) end++;
    const lo = i ? map[i - 1] + 1 : 0, hi = end < before.length ? map[end] : after.length;
    const free: number[] = []; for (let j = lo; j < hi; j++) if (!map.includes(j)) free.push(j);
    if (free.length === end - i && hi - lo === free.length) for (let k = 0; k < free.length; k++) if (before[i + k].kind === after[free[k]].kind) map[i + k] = free[k];
    i = end;
  }
  const was = attach(list, before), now = attach(list, after), out: SceneNote[] = [], taken = new Set<number>();
  const home = new Map<SceneNote, number>();
  now.by.forEach((n, j) => { if (norm(n.says) === norm(after[j].text)) { home.set(n, j); taken.add(j); } });
  was.by.forEach((n, j) => { if (!home.has(n) && map[j] >= 0 && !taken.has(map[j])) { home.set(n, map[j]); taken.add(map[j]); } });
  now.by.forEach((n, j) => { if (!home.has(n) && !taken.has(j)) { home.set(n, j); taken.add(j); } });
  for (const n of list) { const j = home.get(n); out.push(j == null || (n.says === after[j].text && n.at === j) ? n : { ...n, says: after[j].text, at: j }); }
  return out;
}

/** Change one line's note. A note with nothing left in it is removed. */
export function setNote(notes: unknown, lines: Line[], li: number, patch: Partial<Record<NoteKey, string>>): SceneNote[] {
  const list = clean(notes), had = attach(list, lines).by.get(li);
  const next: SceneNote = { ...(had || {}), ...patch, says: lines[li].text, at: li };
  return (had ? list.map(n => n === had ? next : n) : [...list, next]).filter(n => n !== next || filled(n));
}
/** Move a note whose line is gone onto another line. What that line already has stays first. */
export function moveNote(notes: unknown, lines: Line[], note: SceneNote, li: number): SceneNote[] {
  const rest = clean(notes).filter(n => n !== note), had = attach(rest, lines).by.get(li), patch: Partial<Record<NoteKey, string>> = {};
  for (const k of NOTE_KEYS) { const v = [had?.[k], note[k]].map(x => String(x || "").trim()).filter(Boolean).join(". "); if (v) patch[k] = v; }
  return setNote(rest, lines, li, patch);
}

/** The shot list placed on the scenes it names. A shot that names no scene goes in `loose`; it is never guessed at. */
export function placeShots(s: Script, scenes: Scene[]): { by: Map<number, Shot[]>; loose: Shot[] } {
  const by = new Map<number, Shot[]>(), loose: Shot[] = [];
  const beats = (s.plan && typeof s.plan === "object" ? (s.plan as { beats?: { text?: string; visual?: string }[] }).beats : null) || [];
  for (const shot of (Array.isArray(s.shots) ? s.shots : []) as Shot[]) {
    if (!shot || !(shot.what || shot.where)) continue;
    const what = String(shot.what || "").split(" | Text: ")[0], roll = /^B-roll: /.test(what), core = what.replace(/^(B-roll|Say): /, "").replace(/ \([^()]*\)$/, "");
    const said = (roll && Array.isArray(beats) && beats.find(b => b && b.visual && b.visual === core)?.text) || core, w = norm(said);
    let at = w.split(" ").length > 2 ? scenes.findIndex(x => (" " + norm(x.text) + " ").includes(" " + w + " ")) : -1;
    if (at < 0) { let best = CLOSE; scenes.forEach((x, i) => { const k = alike(said, x.text); if (k >= best) { best = k + 1e-9; at = i; } }); }
    if (at < 0 && /\bhook\b/i.test(what)) at = scenes.findIndex(x => x.kind === "hook");
    if (at < 0 && /\b(cta|call to action)\b/i.test(what)) at = scenes.findIndex(x => x.kind === "cta");
    if (at < 0) loose.push(shot); else by.set(at, [...(by.get(at) || []), shot]);
  }
  return { by, loose };
}

/** Cuts a line into plain and stressed pieces. Whole words only, any case, either kind of apostrophe. */
export function stressParts(text: string, words: unknown): { t: string; on: boolean }[] {
  const flat = (x: string) => x.replace(/[A-Z]/g, c => c.toLowerCase()).replace(/’/g, "'"), hay = flat(text);
  const list = (Array.isArray(words) ? words : []).map(w => flat(String(w).trim())).filter(Boolean).sort((a, b) => b.length - a.length);
  const letter = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c), out: { t: string; on: boolean }[] = [];
  let from = 0, i = 0;
  while (i < hay.length) {
    const hit = list.find(w => hay.startsWith(w, i) && !(letter(hay[i - 1]) && letter(w[0])) && !(letter(hay[i + w.length]) && letter(w[w.length - 1])));
    if (!hit) { i++; continue; }
    if (i > from) out.push({ t: text.slice(from, i), on: false });
    out.push({ t: text.slice(i, i + hit.length), on: true }); from = i += hit.length;
  }
  if (from < text.length) out.push({ t: text.slice(from), on: false });
  return out;
}
