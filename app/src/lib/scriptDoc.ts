import { allLines, attach, scenesOf, type Line } from "./scenes.ts";
import { editHookIndex, hookList, type Script, type SceneNote } from "./scriptModel.ts";

// A script written in sections, like a page of notes: a section name, [where he moves], [do: what he does while saying it],
// then the words. The words stay in `hook`, `hooks`, `body` and `cta` as always, so the teleprompter, captions and Don never see a cue.
// Only the cues are new: `beats`, a list of {says, at, cues, end}. `says` is the line they belong to, so they follow it like scene notes do.

export type Cue = { k: "section" | "move" | "do"; t: string };
/** `end` holds cues written after the last line. */
export type Beat = { says: string; at: number; cues?: Cue[]; end?: Cue[]; [k: string]: unknown };
export const SECTIONS = ["Make the claim", "Explain", "Pattern interrupt", "Proof", "Land the point", "Call to action"];
export const STARTER = "MAKE THE CLAIM\n\n\nEXPLAIN\n\n\nPATTERN INTERRUPT\n\n\nLAND THE POINT\n\n";

const known = new Map(SECTIONS.map(x => [x.toUpperCase(), x]));
/** The cue a typed line is, or null when the line is spoken. */
export function cueOf(line: string): Cue | null {
  const t = line.trim(), name = /^#+\s*(\S.*)$/.exec(t); if (known.has(t)) return { k: "section", t: known.get(t)! };
  if (name) return { k: "section", t: known.get(name[1].toUpperCase()) || name[1].trim() };
  const m = /^\[([^\[\]]*)\]$/.exec(t); if (!m) return null;
  const act = /^do\s*:\s*(.*)$/i.exec(m[1].trim()); return act ? { k: "do", t: act[1].trim() } : { k: "move", t: m[1].trim() };
}
export const cueText = (c: Cue) => c.k === "section" ? known.has(c.t.toUpperCase()) ? c.t.toUpperCase() : "# " + c.t : c.k === "do" ? `[do: ${c.t}]` : `[${c.t}]`;

/** Which hook the page shows: the picked one, or the first. */
export const hookAt = (s: Script) => { const at = editHookIndex(s); return hookList(s)[at] ? at : 0; };
const hookText = (s: Script) => String(hookList(s)[hookAt(s)]?.text || s.hook || "");
const hookLine = (s: Script, lines: Line[]) => { const t = hookText(s), i = lines.findIndex(l => l.kind === "hook" && l.text === t); return i < 0 ? lines.findIndex(l => l.kind === "hook") : i; };
const isTail = (l: Line) => l.kind === "part" || l.kind === "cta";
const good = (c: unknown): Cue[] => (Array.isArray(c) ? c : []).filter(x => x && typeof x.t === "string" && x.t.trim() && ["section", "move", "do"].includes(x.k));

/** Section names for a script nobody has put in sections yet. Shown, and only saved once he writes on the page. */
function starters(s: Script, lines = allLines(s)): Beat[] {
  const at = (li: number, t: string): Beat => ({ says: lines[li].text, at: li, cues: [{ k: "section", t }] }), out: Beat[] = [], hook = hookLine(s, lines), parts = lines.map((l, i) => l.kind === "part" ? i : -1).filter(i => i >= 0), cta = lines.findIndex(l => l.kind === "cta");
  if (hook >= 0) out.push(at(hook, SECTIONS[0]));
  if (parts.length) out.push(at(parts[0], "Explain"));
  if (parts.length > 2) out.push(at(parts[parts.length - 1], "Land the point"));
  if (cta >= 0) out.push(at(cta, "Call to action"));
  return out;
}
/** The cues of every line, by its place in allLines(). A cue whose line is gone moves to the line that is there now. */
export function beatsOf(s: Script): Map<number, { cues: Cue[]; end: Cue[] }> {
  const lines = allLines(s), out = new Map<number, { cues: Cue[]; end: Cue[] }>(); if (!lines.length) return out;
  const { by, loose } = attach(Array.isArray(s.beats) ? s.beats : starters(s, lines), lines);
  const add = (li: number, n: SceneNote) => { const b = n as unknown as Beat, had = out.get(li) || { cues: [], end: [] }; out.set(li, { cues: [...had.cues, ...good(b.cues)], end: [...had.end, ...good(b.end)] }); };
  by.forEach((n, li) => add(li, n)); loose.forEach(n => add(Math.min(Math.max(0, Number(n.at) || 0), lines.length - 1), n));
  return out;
}
/** Another hook opens the video the same way, so it takes the cues of the hook they were written on. */
export function cuesFor(s: Script, beats = beatsOf(s)) {
  const lines = allLines(s);
  return (li: number) => beats.get(li) || (lines[li]?.kind === "hook" ? beats.get(lines.findIndex((l, i) => l.kind === "hook" && beats.has(i))) : undefined) || { cues: [], end: [] };
}
/** Every line he films, with its cues, in order. */
export const pageOf = (s: Script) => { const get = cuesFor(s); return scenesOf(s).map(x => ({ ...x, ...get(x.li) })); };
export const hasBeats = (s: Script) => Array.isArray(s.beats) && s.beats.length > 0;

const block = (cues: Cue[], text: string, end: Cue[] = []) => [...cues.map(cueText), text.replace(/\n\s*\n/g, "\n").trim(), ...end.map(cueText)].filter(Boolean).join("\n");
/** The script as one page of text. */
export function docOf(s: Script): string {
  const lines = allLines(s), get = cuesFor(s), text = hookText(s), out: string[] = [];
  const first = get(Math.max(0, hookLine(s, lines)));
  if (text) out.push(block(first.cues, text, first.end));
  lines.forEach((l, li) => { if (isTail(l)) { const b = get(li); out.push(block(b.cues, l.text, b.end)); } });
  return out.join("\n\n") || STARTER;
}

export type Page = { hook: string; rest: string[]; cues: Cue[][]; end: Cue[] };
/** What the page says: the first spoken paragraph is the hook. A blank line or a cue starts a new paragraph. */
export function readPage(doc: string): Page {
  const says: string[] = [], cues: Cue[][] = []; let wait: Cue[] = [], open = false;
  for (const line of doc.replace(/\r/g, "").split("\n")) {
    const c = cueOf(line), t = line.trim();
    if (c) { if (c.t) wait.push(c); open = false; } else if (!t) open = false;
    else if (open) says[says.length - 1] += "\n" + t;
    else { says.push(t); cues.push(wait); wait = []; open = true; }
  }
  return { hook: says[0] || "", rest: says.slice(1), cues, end: wait };
}
/** `beats` for the page, against the script with the page's words already in it. Undefined when nothing about them changed. */
export function beatsFrom(page: Page, was: Script, next: Script): Beat[] | undefined {
  const lines = allLines(next), hook = lines.findIndex(l => l.kind === "hook" && l.text === page.hook), at = [Math.max(0, hook), ...lines.map((l, i) => isTail(l) ? i : -1).filter(i => i >= 0)];
  const out: Beat[] = page.cues.flatMap((cues, i) => { const end = i === page.cues.length - 1 ? page.end : [], li = at[i]; return li == null || !(cues.length || end.length) ? [] : [{ says: lines[li].text, at: li, ...(cues.length ? { cues } : {}), ...(end.length ? { end } : {}) }]; });
  const flat = (l: unknown) => JSON.stringify(l), before = Array.isArray(was.beats) ? was.beats : starters(was);
  return flat(out) === flat(before) ? undefined : out;
}

/** One cue the AI wrote, as plain text that can't turn into something else on the page. */
const clean = (v: unknown, n = 160) => typeof v === "string" ? v.replace(/[\[\]\s#]+/g, " ").replace(/^\s*do\s*:/i, "").trim().slice(0, n) : "";
export type DraftBeat = { section?: string; move?: string; do?: string; says?: string };
/** An AI draft as a page he can change. */
export function draftDoc(beats: DraftBeat[]): string {
  return (Array.isArray(beats) ? beats : []).flatMap(b => {
    const says = clean(b?.says, 700), name = clean(b?.section, 40), move = clean(b?.move), act = clean(b?.do); if (!says) return [];
    return [block([...(name ? [{ k: "section", t: known.get(name.toUpperCase()) || name } as Cue] : []), ...(move ? [{ k: "move", t: move } as Cue] : []), ...(act ? [{ k: "do", t: act } as Cue] : [])], says)];
  }).join("\n\n");
}

/** The AI's cues put on the page. Lines he already gave a cue keep theirs, and no word changes. */
export function withCues(s: Script, doc: string, got: { n?: unknown; section?: unknown; move?: unknown; do?: unknown }[]): string {
  const page = readPage(doc), own = Array.isArray(s.beats) || doc !== docOf(s), says = [page.hook, ...page.rest];
  return says.map((text, i) => {
    const g = got.find(x => x && Number(x.n) === i + 1), mine = page.cues[i] || [], cues: Cue[] = [];
    if (own && mine.some(c => c.k !== "section") || !g) cues.push(...mine);
    else {
      const name = clean(g.section, 40), section: Cue | undefined = own && mine.length ? mine[0] : name ? { k: "section", t: known.get(name.toUpperCase()) || name } : undefined, move = clean(g.move), act = clean(g.do);
      if (section) cues.push(section); if (move) cues.push({ k: "move", t: move }); if (act) cues.push({ k: "do", t: act });
    }
    return block(cues, text, i === says.length - 1 ? page.end : []);
  }).filter(Boolean).join("\n\n");
}
