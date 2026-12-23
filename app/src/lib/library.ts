import { clientOf } from "../../../supabase/functions/_shared/brands.ts";
import { cleanHex, COLORS, FONTS, lineList, PLAIN, type Brand, type FontId, type Palette } from "./brands.ts";
import type { Look } from "./design.ts";
import { NOTE_MAX, type CutNote, type Reference } from "./project.ts";

// Project types, archiving, project briefs, favorites and saved looks. No network here, so `npm test` can load it.
// Two optional fields on a `videos` card, read only by this app: `projectType` (one of TYPES) and `archivedAt`
// (a time, or "" once it is put back). Nothing else in the Lab looks at them, so neither one changes an edit or a post.

type Any = { id: string; [k: string]: unknown };
export type ProjectType = "video" | "music" | "podcast" | "commercial";
export const TYPES: [ProjectType, string][] = [["video", "Video"], ["music", "Music video"], ["podcast", "Podcast"], ["commercial", "Commercial"]];
export const typeName = (t: ProjectType) => TYPES.find(x => x[0] === t)![1];
/** What Peezy picked, else what the card already says: a song makes it a music video. */
export const typeOf = (v: Any): ProjectType => TYPES.find(t => t[0] === v.projectType)?.[0] || (v.songTitle || v.lyrics ? "music" : "video");
export const isArchived = (v: Any) => typeof v.archivedAt === "string" && !!v.archivedAt;
export const isCompleted = (v: Any) => v.stage === "posted" || (v.stage === "variants" && !!v.pickedVariant);

const plain = (t: unknown) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
type Seen = { label: string; group: string };
/** What still goes on when a card is archived. Empty when nothing is waiting. */
export function stillOn(v: Any, status: Seen, decisions: { what: string }[], upcoming: unknown, now = Date.now()): string[] {
  const out: string[] = [], t = plain(v.title);
  if (v.stage !== "posted" && v.pickedVariant) out.push("You picked a version, so it still posts at the next slot.");
  const at = (Array.isArray(upcoming) ? upcoming as Record<string, unknown>[] : []).filter(x => x && t && plain(x.title) === t).map(x => Date.parse(String(x.at))).filter(x => x > now).sort((a, b) => a - b)[0];
  if (at) out.push(`The calendar has a post with this title on ${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}. It still goes out.`);
  const [y, m, d] = /^\d{4}-\d{2}-\d{2}$/.test(String(v.postDate)) ? String(v.postDate).split("-").map(Number) : [0, 0, 0], plan = y ? new Date(y, m - 1, d) : null;
  if (v.stage !== "posted" && plan && plan.getTime() + 864e5 > now) out.push(`It has a planned post date, ${plan.toLocaleDateString("en-US", { month: "short", day: "numeric" })}. That is only a plan, and nothing posts from it.`);
  for (const d of decisions) out.push(`It still waits for you: ${d.what.charAt(0).toLowerCase() + d.what.slice(1)}.`);
  if (!decisions.length && status.group === "needs") out.push(`It still waits for you: ${status.label.charAt(0).toLowerCase() + status.label.slice(1)}.`);
  if (status.group === "working") out.push("It is being edited, and that work goes on.");
  return out;
}

// ---- Briefs ----
export type Answers = Partial<Record<"client" | "offer" | "audience" | "cta" | "disclaimers" | "guests" | "topics" | "clips", string>>;
/** The answers as short lines. A disclaimer is one per line, the way a brand keeps them. */
export function briefLines(type: "podcast" | "commercial", a: Answers): string[] {
  const one = (label: string, x?: string) => { const t = (x || "").replace(/\s+/g, " ").trim(); return t ? [`${label}: ${t}`] : []; };
  return type === "commercial" ? [...one("Client", a.client), ...one("Offer", a.offer), ...one("Who it's for", a.audience), ...one("Call to action", a.cta), ...lineList(a.disclaimers || "").flatMap(x => one("Disclaimer", x))]
    : [...one("Guests", a.guests), ...one("Topics", a.topics), ...one("Clips wanted", a.clips)];
}
const cut = (text: string, max: number) => { const out: string[] = []; let rest = text; while (rest.length > max) { const i = rest.lastIndexOf(" ", max), n = i > max / 2 ? i : max; out.push(rest.slice(0, n).trim()); rest = rest.slice(n).trim(); } return rest ? [...out, rest] : out; };
const has = (list: unknown, key: "note" | "text", x: string) => Array.isArray(list) && list.some(y => y && typeof y === "object" && (y as Record<string, unknown>)[key] === x);
/** The same lines twice on the card: references are what Peezy sees under Plan, and notes are what the Editor reads. Saving again adds nothing twice.
 *  A line that came from a brand carries its id in `brand`, so it goes when the commercial becomes another client's. */
export function withBrief(card: { references?: unknown; notes?: unknown; [k: string]: unknown }, type: "podcast" | "commercial", lines: string[], now = new Date().toISOString(), from?: Brand): { references?: unknown[]; notes?: unknown[] } {
  if (!lines.length) return {};
  const own = new Set(from ? brandLines(from) : []), tag = (x: string) => own.has(x) ? { brand: from!.id } : {};
  const refs = lines.filter(x => !has(card.references, "note", x)).map((note): Reference & { brand?: string } => ({ note, at: now, ...tag(note) }));
  const notes = lines.flatMap(x => noteLines(type, x).map(text => ({ t: 0, text, at: now, ...tag(x) }) as CutNote)).filter(x => !has(card.notes, "text", x.text));
  const old = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
  return { references: [...old(card.references), ...refs], notes: [...notes, ...old(card.notes)] };
}
const noteLines = (type: "podcast" | "commercial", line: string) => { const head = typeName(type) + " brief. "; return cut(line, NOTE_MAX - head.length).map(x => head + x); };

// ---- Who a commercial is for (`brandId`, the id of a row in profile/brands; none means AOB, as before) ----
type Fill = Pick<Answers, "audience" | "cta" | "disclaimers">;
/** What a brand puts in the commercial form. */
export const fillFrom = (b: Brand): Required<Fill> => ({ audience: b.audience, cta: b.cta, disclaimers: lineList(b.disclaimers).join("\n") });
/** The name goes in the brief too, because the Editor reads the notes and not `brandId`. */
export const clientName = (b: Brand) => b.id === "aob" ? "" : b.name;
export const brandLines = (b: Brand) => briefLines("commercial", { client: clientName(b), ...fillFrom(b) });
/** The typed answers after picking another client. A box left empty, or holding just what the last brand put there, follows the new one.
 *  In a disclaimers box Peezy added to, the last brand's own lines are swapped and the added ones stay. */
export function retype(typed: Answers, was: Brand, now: Brand): Answers {
  const out = { ...typed }, a = fillFrom(was), b = fillFrom(now);
  for (const k of ["audience", "cta", "disclaimers"] as const) if (out[k] !== undefined && (!out[k]!.trim() || out[k]!.trim() === a[k].trim())) delete out[k];
  if (out.disclaimers !== undefined) { const old = lineList(was.disclaimers), add = lineList(now.disclaimers); out.disclaimers = [...add, ...lineList(out.disclaimers).filter(x => !old.includes(x) && !add.includes(x))].join("\n"); }
  return out;
}
type Lists = { references?: unknown; notes?: unknown; [k: string]: unknown };
const HEAD = "Commercial brief. ", wordsOf = (x: unknown) => { const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>; return typeof o.note === "string" ? o.note : typeof o.text === "string" && o.text.startsWith(HEAD) ? o.text.slice(HEAD.length) : ""; };
const BRIEF = /^(Client|Offer|Who it's for|Call to action|Disclaimer): /;
const sift = (card: Lists, keep: (x: unknown) => boolean) => ({ references: (Array.isArray(card.references) ? card.references : []).filter(keep), notes: (Array.isArray(card.notes) ? card.notes : []).filter(keep) });
/** A commercial's lists without its brief: for a new brief written for another client. Long lines are cut into several notes, so those go by their brief too. */
export const withoutBrief = (card: Lists) => sift(card, x => { const o = x as { note?: unknown; text?: unknown } | null; return typeof o?.note === "string" ? !!(o as { link?: unknown }).link || !BRIEF.test(o.note) : !(typeof o?.text === "string" && o.text.startsWith(HEAD)); });
/** The same lists without the lines a brand filled in: for a new brief for the same client, whose saved words may have changed since. */
export const withoutFilled = (card: Lists) => sift(card, x => typeof (x as { brand?: unknown } | null)?.brand !== "string");
/** The brand a card's brief was written for. A brief with no brand picked is AOB's, as before. Null when the card has no brief for a client. */
export const madeFor = (v: Lists): string | null => typeof v.brandId === "string" && v.brandId ? v.brandId : v.projectType === "commercial" || (Array.isArray(v.notes) && v.notes.some(n => String((n as { text?: unknown } | null)?.text ?? "").startsWith(HEAD))) ? "aob" : null;
/** The commercial for another client: what a brand filled in is swapped for the new brand's, and what Peezy typed stays. `kept` names the typed lines to look at. */
export function forBrand(card: Lists, to: Brand, brands: Brand[], now = new Date().toISOString()): { patch: Record<string, unknown>; kept: string[] } {
  // Lines saved before they carried a brand are known by their words. The new brand's own come back with its tag.
  const loose = new Set(card.brandId ? [] : brands.flatMap(brandLines).flatMap(x => [x, ...noteLines("commercial", x).map(y => y.slice(HEAD.length))]));
  const left = sift(card, x => { const b = (x as { brand?: unknown } | null)?.brand; return typeof b === "string" ? b === to.id : !loose.has(wordsOf(x)); });
  const typed = [...new Set([...left.references, ...left.notes].filter(x => typeof (x as { brand?: unknown } | null)?.brand !== "string").map(x => /^(Offer|Who it's for|Call to action|Disclaimer): /.exec(wordsOf(x))?.[1] || "").filter(Boolean))];
  const add = brandLines(to).filter(x => { const k = x.slice(0, x.indexOf(": ")); return k === "Client" || k === "Disclaimer" || !typed.includes(k); });
  return { patch: { brandId: to.id, ...left, ...withBrief(left, "commercial", add, now, to) }, kept: typed };
}
/** The client a commercial is for, from its card alone, or null for AOB's own work. The name is the one its brief was written with. */
export function clientCard(v: { [k: string]: unknown }): { id: string; name: string } | null {
  const c = clientOf(v); if (!c) return null;
  const line = (Array.isArray(v.references) ? v.references : []).map(wordsOf).find(x => x.startsWith("Client: ")); return { id: c.id, name: line?.slice(8) || c.name };
}
/** Undo for one list: takes out what a change added and puts back what it took, on top of whatever is saved by then. */
export function putListBack(now: unknown, was: unknown, after: unknown): unknown[] {
  const l = (x: unknown): unknown[] => Array.isArray(x) ? x : [], key = (x: unknown) => { const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>; return [o.at, o.t, o.note, o.text, o.link].join("|"); }, old = new Set(l(was).map(key)), next = new Set(l(after).map(key)), here = l(now), had = new Set(here.map(key));
  return [...l(was).filter(x => !next.has(key(x)) && !had.has(key(x))), ...here.filter(x => old.has(key(x)) || !next.has(key(x)))];
}

// ---- Favorites (this browser only: designs and phone files live nowhere else) ----
export const FAV_KINDS = ["broll", "effect", "brand", "file", "design"] as const;
export type FavKind = typeof FAV_KINDS[number];
export type Favorite = { kind: FavKind; id: string; name: string; at: number };
const FAV = "studio.favorites.v1", LOOKS = "studio.looks.v1";
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const list = (raw: string | null): Record<string, unknown>[] => { try { const l = JSON.parse(raw || "[]"); return Array.isArray(l) ? l.filter(x => x && typeof x === "object") : []; } catch { return []; } };
export const readFavorites = (raw: string | null): Favorite[] => list(raw).filter(x => FAV_KINDS.includes(x.kind as FavKind) && typeof x.id === "string" && x.id)
  .map(x => ({ kind: x.kind as FavKind, id: x.id as string, name: typeof x.name === "string" && x.name ? x.name : "Untitled", at: Number(x.at) || 0 }));
export const favorites = () => readFavorites(get(FAV));
export const isFavorite = (l: Favorite[], kind: FavKind, id: string) => l.some(f => f.kind === kind && f.id === id);
export const flipFavorite = (l: Favorite[], f: Omit<Favorite, "at">, now = Date.now()): Favorite[] => isFavorite(l, f.kind, f.id) ? l.filter(x => x.kind !== f.kind || x.id !== f.id) : [{ ...f, name: f.name.slice(0, 120), at: now }, ...l];
/** Reads again first, so two open screens don't undo each other. False when this browser would not keep it. */
export const toggleFavorite = (f: Omit<Favorite, "at">) => put(FAV, flipFavorite(favorites(), f));

// ---- Saved looks: the `look` every design already carries, with a name ----
export type SavedLook = { id: string; name: string; look: Look; at: number };
const FONT_IDS = FONTS.map(f => f.id) as string[];
export function readLooks(raw: string | null): SavedLook[] {
  return list(raw).flatMap(x => {
    const l = x.look as Look | undefined; if (typeof x.id !== "string" || !x.id || !l || typeof l !== "object" || !l.palette) return [];
    const palette = Object.fromEntries(COLORS.map(([k]) => [k, cleanHex(l.palette[k]) || PLAIN[k]])) as Palette, font = (f: unknown, or: FontId) => FONT_IDS.includes(f as string) ? f as FontId : or;
    return [{ id: x.id, name: String(x.name || "Look"), at: Number(x.at) || 0, look: { brand: String(l.brand || ""), name: String(l.name || ""), handle: String(l.handle || ""), palette, title: font(l.title, "display"), body: font(l.body, "body"), ...(l.logo ? { logo: String(l.logo) } : {}) } }];
  });
}
export const savedLooks = () => readLooks(get(LOOKS));
export const keepLook = (l: SavedLook) => put(LOOKS, [l, ...savedLooks().filter(x => x.id !== l.id)].sort((a, b) => b.at - a.at));
export const dropLook = (id: string) => put(LOOKS, savedLooks().filter(x => x.id !== id));

// ---- Fonts, by where each one really draws ----
/** What the finished-video renderer has installed (worker/Dockerfile). The app can't show it, because it doesn't load it. */
export const VIDEO_FONTS = [
  { name: "DejaVu Sans", where: "Captions, titles and the big word behind your head in videos the AI Director makes" },
  { name: "DejaVu Serif", where: "The film subtitle caption style in videos the AI Director makes" },
];
const EDITOR: Partial<Record<FontId, string>> = { display: "Text layers in the editor", body: "Text layers and captions in the editor", mono: "Text layers in the editor" };
export const APP_FONTS = FONTS.map(f => ({ ...f, where: ["Designs", "Brand fonts", ...(EDITOR[f.id] ? [EDITOR[f.id]!] : [])] }));
