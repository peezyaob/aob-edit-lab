import { follow, norm, type Line } from "./scenes.ts";

// Starting a project, the filmed checklist and review notes. No network here, so `npm test` can load it.
// A project is the `videos` card the Lab already has. Optional fields added on it:
// `references` [{link?, note?, at}], `filmedScenes` [{says, at}], and `version`, `at` on a `notes` item.

type Any = { id: string; [k: string]: unknown };
export type Reference = { link?: string; note?: string; at: string };
export type Tick = { says: string; at: number };
export type Toggle = Tick & { on: boolean };
export type CutNote = { t: number; text: string; done?: boolean; version?: number; at?: string; [k: string]: unknown };
export type Row = { id: string; version_index: number; status: string; output_url?: string | null; error?: string | null; completed_at?: string | null };

const plain = (t: unknown) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? v : []).filter(x => x && typeof x === "object") as T[];
/** Saving keeps every item that was there, even one these screens can't read. */
const raw = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";
const byId = (a: Any, b: Any) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** The video a script already has: one still in the works first, then a posted one, then a personal one. */
export function videoFor<T extends Any>(videos: T[], scriptId: string): T | null {
  if (!scriptId) return null;
  const rank = (v: T) => (v.source === "personal" ? 2 : 0) + (v.stage === "posted" ? 1 : 0);
  return videos.filter(v => String(v.scriptId || "") === scriptId).sort((a, b) => rank(a) - rank(b) || byId(a, b))[0] || null;
}
/** A card still waiting for footage under the same title. The upload reuses the same one (lib/upload.ts). A card made for another script is left alone. */
export function waitingCard<T extends Any>(videos: T[], title: string, scriptId = ""): T | null {
  const t = plain(title); if (!t) return null;
  return videos.find(v => v.stage === "dropped" && !v.engineId && !(v.upload as { done?: boolean } | undefined)?.done && v.source !== "personal" && plain(v.title) === t
    && (!scriptId || !v.scriptId || v.scriptId === scriptId)) || null;
}
/** Would an upload land on this card? It matches the script first, then a dropped card with the same title (lib/upload.ts). */
export const uploadLands = (v: Any) => v.source !== "personal" && v.stage !== "posted" && !v.engineId && (v.scriptId ? true : !!waitingCard([v], String(v.title || "")));
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const newCode = (pick = () => Math.random()) => Array.from({ length: 4 }, () => LETTERS.charAt(Math.floor(pick() * LETTERS.length))).join("");
/** The same card the upload makes for a script, before there is any footage. */
export function newCard(o: { title: string; script?: Any | null; more?: Record<string, unknown> }, now = new Date().toISOString(), code = newCode()): Record<string, unknown> {
  const s = o.script;
  return { title: o.title.trim().slice(0, 90), kind: s?.kind || "straight", source: "aob", stage: "dropped", turn: "editor", color: "", layout: "full", code, draftFirst: true, notes: [],
    scriptId: s?.id || "", job: s?.job || "", topic: s?.topic || "", createdAt: now, updatedAt: now, ...o.more };
}

/** A link, a note, or both. A string back is what to tell Peezy. */
export function makeReference(link: string, note: string, now = new Date().toISOString()): Reference | string {
  const l = link.trim(), n = note.trim();
  if (!l && !n) return "Add a link or a note.";
  if (l) { let ok = /^https:\/\//i.test(l); try { new URL(l); } catch { ok = false; } if (!ok) return "The link has to start with https://"; }
  return { ...(l ? { link: l.slice(0, 300) } : {}), ...(n ? { note: n.slice(0, 600) } : {}), at: now };
}
/** The references to show, with their words made safe. `saved` is the item as it is on the card, for removing it. */
export const referencesOf = (v: unknown) => list<Reference>(v).map(saved => ({ saved, link: typeof saved.link === "string" && /^https:\/\//i.test(saved.link) ? saved.link : "", note: typeof saved.note === "string" ? saved.note : "" })).filter(r => r.link || r.note);
export const addReference = (v: unknown, r: Reference): unknown[] => [...raw(v), r];
export const dropReference = (v: unknown, r: Reference): unknown[] => raw(v).filter(x => !(isObj(x) && x.at === r.at && x.link === r.link && x.note === r.note));

// ---- Filmed checklist ----
const ticksOf = (v: unknown) => list<Tick>(v).filter(t => typeof t.says === "string");
/** Which lines are ticked, by their words. A line rewritten since is "changed", never filmed. */
export function filmedLines(ticks: unknown, lines: Line[]): Map<number, { state: "filmed" | "changed"; tick: Tick }> {
  const all = ticksOf(ticks), to = follow(all.map(t => ({ text: t.says, at: Number(t.at) || 0 })), lines.map(l => l.text)), out = new Map<number, { state: "filmed" | "changed"; tick: Tick }>();
  all.forEach((tick, i) => { if (to[i] >= 0) out.set(to[i], { tick, state: norm(tick.says) === norm(lines[to[i]].text) ? "filmed" : "changed" }); });
  return out;
}
/** One tap, as the changes to make on whatever is saved by then. */
export function tap(ticks: unknown, lines: Line[], li: number, on: boolean): Toggle[] {
  const had = filmedLines(ticks, lines).get(li)?.tick;
  return [...(had ? [{ says: had.says, at: had.at, on: false }] : []), ...(on ? [{ says: lines[li].text, at: li, on: true }] : [])];
}
const same = (a: Tick, b: Tick) => a.says === b.says && Number(a.at) === Number(b.at);
export const applyTaps = (saved: unknown, taps: Toggle[]): Tick[] => taps.reduce((l, t) => {
  const rest = l.filter(x => !same(x, t)); return t.on ? [...rest, { says: t.says, at: t.at }] : rest; }, ticksOf(saved));

// ---- Review ----
export const finished = (r?: Row | null): r is Row & { output_url: string } => !!r && r.status === "completed" && !!r.output_url;
/** The plain word for a version that can't be watched. Empty when it can. */
export const notReady = (r?: Row | null) => finished(r) ? "" : !r ? "Not rendered" : r.status === "failed" ? "Failed" : r.status === "rendering" ? "Rendering" : r.status === "queued" ? "In line" : "Not ready";
/** The next finished version in that direction, or -1. Unfinished ones are passed over. */
export function nextFinished(rows: (Row | undefined)[], from: number, step: 1 | -1) {
  for (let i = from + step; i >= 0 && i < rows.length; i += step) if (finished(rows[i])) return i;
  return -1;
}
/** Where to land in another version: the same second, or its last frame when it is shorter. */
export const sameMoment = (t: number, duration: number) => Math.max(0.001, Number.isFinite(duration) && duration > 0 ? Math.min(t, duration - 0.05) : t);
export const NOTE_MAX = 200; // the same limit as the notes box under Settings
/** What a note's words start with. */
export const tag = (name: string) => name.slice(0, 40) + ": ";
const when = (n: unknown) => (isObj(n) && Number(n.t)) || 0;
/** The version's name goes in the words too, because the team reads only `t` and `text`. */
export function makeNote(t: number, text: string, version: number, name: string, now = new Date().toISOString()): CutNote {
  return { t: Math.max(0, Math.round(t * 10) / 10), text: (tag(name) + text.trim()).slice(0, NOTE_MAX), version, at: now };
}
export const addNote = (notes: unknown, n: CutNote): unknown[] => [...raw(notes), n].sort((a, b) => when(a) - when(b));
export const sameNote = (x: unknown, n: CutNote) => isObj(x) && x.at === n.at && x.t === n.t && x.text === n.text;
export const dropNote = (notes: unknown, n: CutNote): unknown[] => raw(notes).filter(x => !sameNote(x, n));
export type ShownNote = { note: CutNote; text: string; moved: boolean };
/** This version's notes, and the ones that name no version. A note older than the current render may sit at a different moment now. */
export function notesFor(notes: unknown, version: number, name: string, renderedAt?: string | null): { mine: ShownNote[]; general: ShownNote[] } {
  const all = list<CutNote>(notes).filter(n => typeof n.text === "string" && n.text), cut = Date.parse(renderedAt || "");
  const show = (note: CutNote): ShownNote => ({ note, text: note.text.startsWith(tag(name)) ? note.text.slice(tag(name).length) : note.text, moved: Number.isInteger(note.version) && Date.parse(note.at || "") < cut });
  return { mine: all.filter(n => n.version === version).map(show), general: all.filter(n => !Number.isInteger(n.version)).map(show) };
}
export const stamp = (s: number) => { const n = Math.max(0, Math.floor(s)); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); };
