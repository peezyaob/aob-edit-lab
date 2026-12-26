import { HOOKFX, VIS } from "./catalog.ts";
import { GRAPHICS, LIMITS, NAMES, TYPES, WORDS, applyDecisions, clockAt, graphicOf, stampOf, wantsNow,
  type Change, type Ctx, type Item, type Row } from "../../../supabase/functions/aob-ai-director/decide.ts";
import { CHOICES } from "../../../supabase/functions/aob-ai-director/recipe.ts";
import type { Catalog, Treatment } from "./labDocs";

// Every decision in one version's plan, as the project page lists them (2026-12-23). Only what the renderer really
// reads is here; the rules live in decide.ts beside the server action, so the phone and the server can't disagree.

export type { Change, Ctx, Row };
export type Option = { value: string; label: string };
export type Decision = {
  id: string; name: string; now: string; at?: number; until?: number; why?: string; note?: string;
  /** What "turn off" does. Missing: the renderer has no off for it. */
  off?: { change: Change; label: string };
  options?: Option[]; value?: string; field?: "value" | "type" | "visual";
  /** Timed: earliest start, and shortest and longest length. No `len`: the length is fixed. */
  time?: { from: number; len?: [number, number] }; word?: string;
  /** The "Liked" tap that remembers this kind of decision. */
  like?: string;
};
/** `sent`: what the plan's stamp becomes if the last try went through ("note" when that can't be known).
 *  `old`: changes made on an earlier plan, kept to read until they are cleared. */
export type Pending = { base: string; changes: Change[]; lines: string[]; sent?: string; old?: string[] };
export type Mode = "auto" | "assisted" | "pro";
export const NOTE_LIMIT = 600;

const OFF: Record<string, [string, string]> = { look: ["natural", "Use natural color"], frame: ["full", "No frame"], captions: ["none", "No captions"], camera: ["steady", "Hold it steady"], transition: ["cut", "Straight cuts"] };
const LIKE: Record<string, string> = { look: "color", captions: "captions", pace: "pace" };
// Zooms are the one place the renderer has two strengths (director_recipe.py: 12% and 25%).
const STRENGTH: Record<string, string> = { "punch-in": "Zoom in, gentle (12%)", "hard-punch": "Zoom in, strong (25%)" };

const nameOf = (id: string) => [...HOOKFX, ...VIS.flatMap(g => g[1])].find(x => x[0] === id)?.[1] || id;
/** What a change may use: the catalog saved with the plan, less anything the registry says doesn't render. */
export function contextOf(catalog: Catalog | null | undefined, end: number, said: string, ready: (kind: "hookfx" | "visual", id: string) => boolean, simple: (id: string) => boolean = () => false): Ctx {
  const keep = (kind: "hookfx" | "visual", list?: { id: string; name?: string }[]) => list?.length ? list.filter(x => ready(kind, x.id)) : null;
  return { effects: keep("hookfx", catalog?.effects)?.map(x => simple(x.id) ? { ...x, simple: true } : x) || null, visuals: keep("visual", catalog?.visuals), end, said };
}

/** Which of a kind's options exist here: one per picture, because several graphic names draw the same thing. */
const graphics = (ctx: Ctx, now: string, timed: boolean): Option[] => ctx.visuals ? GRAPHICS.flatMap(g => {
  if (g.ids.includes(now)) return [{ value: now, label: g.draws }];
  const id = g.ids.find(x => ctx.visuals!.some(v => v.id === x));
  return id && !(timed && g.always) ? [{ value: id, label: g.draws }] : [];
}) : [];

/** `shown` is the version with pending changes, for notes that depend on them. IDs always point into `t`. */
export function decisionsOf(t: Treatment, ctx: Ctx, music: boolean, shown: Treatment = t): Decision[] {
  const out: Decision[] = [], r = t.recipe, s = shown.recipe || r, w = wantsNow(t);
  if (ctx.wants && !music) for (const key of ["seconds", "framing", "timeline"] as const)
    out.push({ id: "want." + key, name: NAMES[key], now: WORDS[key][w[key]], value: w[key], field: "value", options: Object.keys(WORDS[key]).map(x => ({ value: x, label: WORDS[key][x] })) });
  if (r) for (const key of Object.keys(CHOICES) as (keyof typeof CHOICES)[]) {
    const value = String(r[key] || ""), off = OFF[key];
    const d: Decision = { id: "recipe." + key, name: NAMES[key], now: WORDS[key][value] || "Not set", value, field: "value", like: LIKE[key],
      options: CHOICES[key].map(x => ({ value: x, label: WORDS[key][x] })), off: off && value !== off[0] ? { change: { id: "recipe." + key, value: off[0] }, label: off[1] } : undefined };
    if (key === "captionSize" && s?.captions === "none") { d.options = undefined; d.note = "Captions are off, so size does nothing."; }
    if (key === "captionColor" && (s?.captions === "none" || s?.captions === "top-box")) { d.options = undefined; d.note = s.captions === "none" ? "Captions are off, so color does nothing." : "Boxed lines are always white on burgundy."; }
    if (key === "pace" && music) { d.options = undefined; d.now = "The song sets the pace"; d.like = undefined; }
    if (key === "pace" && !music && t.renderFamily === "raw") d.note = "This style keeps every pause at any pace. Fast still plays a little quicker.";
    if (key === "transition") d.note = music ? "On a music video, flashes land on the cuts and fades only open and close it. Slides don't show." : "Shows where your clip has a scene cut. One unbroken shot has none.";
    out.push(d);
  } else if (!music) out.push({ id: "color", name: "Color", now: WORDS.color[t.color === "grade" ? "grade" : "original"], value: t.color === "grade" ? "grade" : "original", field: "value", like: "color",
    options: ["grade", "original"].map(x => ({ value: x, label: WORDS.color[x] })), off: t.color === "grade" ? { change: { id: "color", value: "original" }, label: "Use the original color" } : undefined });

  const fx = String(t.hookFx || "");
  out.push({ id: "hook", name: "Hook effect", now: fx ? t.fxName || nameOf(fx) : "Plain title card", value: fx, field: "value", like: "hook",
    why: t.hookWord ? `Shows "${t.hookWord}"` : "No hook word is set, so it has no text",
    options: ctx.effects ? [{ value: "", label: "Plain title card" }, ...ctx.effects.map(x => ({ value: x.id, label: (x.name || x.id) + (x.simple ? " (simple drawing)" : "") }))] : undefined,
    note: ctx.effects ? "Every version opens with a title. You can change it, not remove it." : "No effect list was saved with this plan, so this can't be changed here." });

  const moments = t.moments || [], visuals = Array.isArray(t.visuals) ? t.visuals : [];
  // One row per picture; timed ones are listed by time.
  const listed = new Set<unknown>(moments.filter(m => m && visuals.includes(String(m.visual))).map(m => graphicOf(m.visual)).filter(g => g && !g.always));
  for (const id of visuals) {
    const g = graphicOf(id);
    if (listed.has(g || id)) continue;
    listed.add(g || id);
    out.push({ id: "visual." + id, name: "Graphic", now: g ? g.draws : `${nameOf(id)}: the renderer doesn't draw this`, at: g?.from || undefined, value: id, field: "visual",
      why: !g ? undefined : g.always ? "On for the whole video" : "Shows once, for a few seconds",
      options: g && ctx.visuals ? graphics(ctx, id, false) : undefined, off: { change: { id: "visual." + id, off: true }, label: "Turn off" } });
  }
  const zooms = "Automatic zooms can cover this one when they overlap.";
  const timed = (id: string, x: Item, kind: string, name: string, extra: Partial<Decision>): Decision => ({ id, name, now: "", at: Number(x.at), until: Number(x.until), why: x.why || undefined, time: LIMITS[kind],
    off: { change: { id, off: true }, label: "Turn off" }, ...extra });
  if (r) {
    (t.edits || []).forEach((e, i) => { if (!LIMITS[e?.type || ""]) return;
      out.push(timed(`edit.${i}`, e, e.type!, "Edit", { now: TYPES[e.type!], value: e.type, field: "type", options: ["punch-in", "hard-punch", "mono"].map(x => ({ value: x, label: STRENGTH[x] || TYPES[x] })),
        note: e.type === "mono" ? s?.look === "mono" ? "The whole look is black and white, so this doesn't show." : undefined : s?.camera === "punch" || t.archetype === "clean" ? zooms : undefined })); });
    (t.animations || []).forEach((a, i) => { if (!LIMITS[a?.type || ""]) return;
      out.push(timed(`anim.${i}`, a, a.type!, "Animation", { now: TYPES[a.type!] + (a.type === "word-pop" && a.text ? `: "${a.text}"` : ""), value: a.type, field: "type", word: a.text || "",
        options: ["flash", "shake", "word-pop", "gold-sweep"].map(x => ({ value: x, label: TYPES[x] })) })); });
  }
  moments.forEach((m, i) => { const g = graphicOf(m?.visual); if (!g || g.always || !visuals.includes(String(m.visual))) return;
    out.push(timed(`moment.${i}`, m, "moment", "Graphic", { now: g.draws, value: m.visual, field: "visual", options: ctx.visuals ? graphics(ctx, String(m.visual), true) : undefined })); });
  return out;
}
/** The whole-video settings first, then everything with a time, in time order. */
export function split(list: Decision[]): { whole: Decision[]; timed: Decision[] } {
  return { whole: list.filter(d => d.at === undefined), timed: list.filter(d => d.at !== undefined).sort((a, b) => a.at! - b.at!) };
}

/** The length it really shows now: a full-screen graphic ends early, whatever an older plan says. */
const shown = (d: Decision) => Math.round(Math.min(graphicOf(d.field === "visual" ? d.value : "")?.max ?? Infinity, d.until! - d.at!) * 100) / 100;
/** The length to show in its box, with the shortest and longest it may be. Nothing when the length is fixed. */
export function lengthOf(d: Decision, c?: Change): { now: number; min: number; max: number } | null {
  const len = (d.field === "type" ? LIMITS[c?.type ?? d.value ?? ""] : d.time)?.len;
  if (!len || d.until === undefined) return null;
  const min = len[0], max = Math.min(len[1], graphicOf(d.field === "visual" ? c?.visual ?? d.value : "")?.max ?? Infinity);
  return { now: c?.len ?? Math.min(max, Math.max(min, shown(d))), min, max };
}

/** Merge a tap into the waiting changes. Going back to what the plan already says takes the change out. */
export function edit(list: Change[], d: Decision, patch: Partial<Change> | null): Change[] {
  const rest = list.filter(c => c.id !== d.id);
  if (!patch) return rest;
  const { id: _id, ...now } = list.find(c => c.id === d.id) || { id: d.id }, next: Change = { ...now, ...patch, id: d.id };
  if (patch.off) return [...rest, { id: d.id, off: true }];
  delete next.off;
  const field = d.field!;
  if (next[field] === d.value) delete next[field];
  if (next.at !== undefined && next.at === d.at) delete next.at;
  if (next.len !== undefined && d.until !== undefined && next.len === shown(d)) delete next.len;
  // A length picked for another graphic doesn't follow into one that ends sooner.
  if (patch.visual && next.len !== undefined && next.len > (graphicOf(patch.visual)?.max ?? Infinity)) delete next.len;
  if (next.text !== undefined && next.text === d.word) delete next.text;
  if (d.name === "Animation" && (next.type ?? d.value) !== "word-pop") delete next.text;
  if (!LIMITS[d.field === "type" ? next.type ?? d.value! : ""]?.len && d.name !== "Graphic") delete next.len;
  return Object.keys(next).length > 1 ? [...rest, next] : rest;
}

/** The changes as an exact request in words, for a server that can only send them to the Director. */
export function noteFor(t: Treatment, after: Treatment, changes: Change[]): string {
  const say: string[] = [], n = (x: unknown) => Number(Number(x).toFixed(2));
  for (const c of changes) {
    const [kind, key] = c.id.split(".");
    if (kind === "recipe") say.push(`recipe ${key} = ${c.value}`);
    else if (kind === "color") say.push(`color = ${c.value}`);
    else if (kind === "hook") say.push(`hookFx = ${c.value ? `"${c.value}"` : "empty"}`);
    else if (kind !== "visual") {
      const old = (kind === "edit" ? t.edits : kind === "anim" ? t.animations : t.moments)?.[Number(key)] as Item, noun = kind === "edit" ? "edit" : kind === "anim" ? "animation" : "moment";
      const who = `${old.type || old.visual} ${noun} at ${n(old.at)}s`;
      if (c.off) { say.push(`remove the ${who}`); continue; }
      const kindNow = c.type ?? c.visual ?? old.type ?? old.visual, at = n(c.at ?? old.at), fixed = LIMITS[kind === "moment" ? "moment" : kindNow!].len;
      const len = c.len ?? (fixed ? Math.min(fixed[1], Math.max(fixed[0], Number(old.until) - Number(old.at))) : 0.12), text = kindNow === "word-pop" ? ` "${c.text ?? old.text}"` : "";
      say.push(`make the ${who} a ${kindNow}${text} from ${at}s to ${n(at + len)}s`);
    }
  }
  if (JSON.stringify(t.visuals || []) !== JSON.stringify(after.visuals || [])) say.push(`visuals = ${JSON.stringify(after.visuals || [])}`);
  return `Make exactly these changes and nothing else: ${say.join("; ")}.`;
}

/** What the Director's own revision did not do, by comparing it with the version that was asked for. */
export function missed(before: Treatment, wanted: Treatment, got: Treatment, rows: Row[]): string[] {
  const near = (a?: number, b?: number) => Math.abs(Number(a) - Number(b)) <= 0.3;
  const find = (list: Item[] | undefined, x: Item) => (list || []).some(y => (y.type || y.visual) === (x.type || x.visual) && near(y.at, x.at) && near(y.until, x.until) && (x.type !== "word-pop" || y.text === x.text));
  return rows.filter(r => {
    const [kind, key] = r.id.split(".");
    if (kind === "recipe") return got.recipe?.[key as "look"] !== wanted.recipe?.[key as "look"];
    if (kind === "color") return got.color !== wanted.color;
    if (kind === "hook") return String(got.hookFx || "") !== String(wanted.hookFx || "");
    if (kind === "visual") return JSON.stringify([...(got.visuals || [])].sort()) !== JSON.stringify([...(wanted.visuals || [])].sort());
    const pick = (v: Treatment) => (kind === "edit" ? v.edits : kind === "anim" ? v.animations : v.moments) as Item[] | undefined, old = pick(before)![Number(key)];
    if (find(pick(got), old)) return true;
    return r.after !== "Off" && !(pick(wanted) || []).filter(x => !find(pick(before), x)).every(x => find(pick(got), x));
  }).map(r => `${r.what}: ${r.after}`);
}

/** A plan second as a second of the finished video. The renderer plays "fast" 7% quicker; music keeps the song's time. */
export const playAt = (at: number, t: Treatment, music: boolean) => at / (!music && t.recipe?.pace === "fast" ? 1.07 : 1);

/** Automatic mode: the plan in a sentence or two, from the same list. */
export function summary(list: Decision[]): string {
  const of = (id: string) => list.find(d => d.id === "recipe." + id && d.options)?.now, n = (name: string) => list.filter(d => d.name === name).length;
  const main = ["look", "captions", "pace", "camera"].map(of).filter(Boolean) as string[], hook = list.find(d => d.id === "hook"), color = list.find(d => d.id === "color");
  const count = [[n("Edit"), "timed edit"], [n("Animation"), "animation"], [n("Graphic"), "graphic"]].filter(([k]) => k).map(([k, w]) => `${k} ${w}${k === 1 ? "" : "s"}`);
  return [...(main.length ? main : color ? [color.now] : []), hook ? "Opens with: " + hook.now : "", count.length ? count.join(", ") : "No timed edits or graphics"].filter(Boolean).join(". ") + ".";
}

export const MODES: { id: Mode; label: string }[] = [{ id: "auto", label: "Automatic" }, { id: "assisted", label: "Assisted" }, { id: "pro", label: "Professional" }];
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* private browsing: kept until the page closes */ } };
export const savedMode = (): Mode => MODES.find(m => m.id === read("studio.decideMode"))?.id || "auto";
export const keepMode = (m: Mode) => write("studio.decideMode", m);
/** Waiting changes per version, kept on this device so leaving the page doesn't lose them. */
export function savedPending(uploadId?: string): Record<number, Pending> {
  try { const x = JSON.parse(read("studio.decide.v1." + uploadId) || "{}"), out: Record<number, Pending> = {};
    const text = (l: unknown) => (Array.isArray(l) ? l : []).map(String);
    for (const i of [0, 1, 2]) { const q = x?.[i]; if (typeof q?.base !== "string") continue;
      const changes = (Array.isArray(q.changes) ? q.changes : []).filter((c: Change) => c && typeof c === "object" && typeof c.id === "string"), old = text(q.old);
      if (changes.length || old.length) out[i] = { base: q.base, changes, lines: text(q.lines), ...(typeof q.sent === "string" ? { sent: q.sent } : {}), ...(old.length ? { old } : {}) }; }
    return out; } catch { return {}; }
}
export const keepPending = (uploadId: string, p: Record<number, Pending>) => write("studio.decide.v1." + uploadId, Object.keys(p).length ? JSON.stringify(p) : null);
export { applyDecisions, clockAt, stampOf };
