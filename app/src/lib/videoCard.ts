// Per-video settings from the classic card (index.html card(), colorSection … activitySection).
// Pure logic, so Node tests can run it. The effect, visual and style lists come from ./catalog.ts.

import { BASE_LAYOUTS, BASE_WHAT, HOOKFX, NOT_IN_RENDERS, VIS } from "./catalog.ts";
export { BASE_LAYOUTS, BASE_WHAT, HOOKFX, NOT_IN_RENDERS, VIS };

export type Card = Record<string, any> & { id: string };
export type Style = { id: string; name?: string; what?: string };

export const COLORS: [string, string][] = [["original", "Original phone color"], ["grade", "Light grade"]];
export const ASK: Record<string, string> = { cut: "Approve the cut", storyboard: "Approve the storyboard", review: "Looks good" };

export const CTEXT: [string, string, string][] = [["cream", "#F3EBDD", "Cream"], ["yellow", "#FFD23F", "Yellow"], ["white", "#FFFFFF", "White"], ["burgundy", "#6B2438", "Burgundy"], ["black", "#191919", "Black"]];
export const CBG: [string, string, string][] = [["burgundy", "#6B2438", "Burgundy"], ["charcoal", "#191919", "Charcoal"], ["cream", "#F3EBDD", "Cream"], ["gold", "#B89A55", "Gold"]];
export const hexOf = (list: [string, string, string][], k: string) => (list.find(x => x[0] === k) || list[0])[1];

const SECS: Record<string, string> = { cut: "The cut", color: "Color", style: "Style", hook: "Hook effect", word: "Big word", visuals: "Visuals", cover: "Cover", stories: "Stories", caption: "Caption" };
export const secName = (s: string) => SECS[s] || s;

export const okId = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{6,200}$/.test(x);
export const isHttps = (x: unknown): x is string => typeof x === "string" && x.startsWith("https://");
export const okDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
export const blobUrl = (id: string) => isHttps(id) ? id : "/_blob/" + id;
export function mmss(t: unknown) { const n = Math.max(0, Math.round(Number(t) || 0)); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); }
/** "0:07" or "7" -> seconds; "" -> 0; bad -> null. Capped at 90 minutes, as classic. */
export function parseTime(s: string): number | null {
  s = String(s || "").trim(); if (!s) return 0;
  const p = s.split(":"); const n = p.length > 1 ? Number(p[0]) * 60 + Number(p[1]) : Number(p[0]);
  return isFinite(n) && n >= 0 ? Math.min(n, 5400) : null;
}

export const layouts = (styles: Style[]): [string, string][] => BASE_LAYOUTS.concat(styles.map(x => [x.id, String(x.name || "Saved style")] as [string, string]));
export const layName = (id: string, styles: Style[]) => layouts(styles).find(l => l[0] === id)?.[1] || id;
export const layWhat = (id: string, styles: Style[]) => BASE_WHAT[id] || String(styles.find(x => x.id === id)?.what || "");
/** One style for every video. An empty or "full" layout is the automatic one, and a style the Director set itself only says what it leaned on. */
export const MIX = "Director's mix";
const firstPlan = (v: Card) => (Array.isArray(v.directorPlan?.versions) ? v.directorPlan.versions[0] : null) || {};
const sameList = (a: unknown, b: unknown) => JSON.stringify((Array.isArray(a) ? a : []).slice().sort()) === JSON.stringify((Array.isArray(b) ? b : []).slice().sort());
export function styleLabel(v: Card, styles: Style[]): string {
  const l = String(v.layout || "full");
  return l === "full" ? MIX : l === firstPlan(v).styleId ? `${MIX}, mostly ${layName(l, styles)}` : layName(l, styles);
}
/** The AI Director made this video's versions. They follow its plan, never the picks on the card. */
export const directed = (v: Card) => !!v.upload?.id && Array.isArray(v.directorPlan?.versions) && v.directorPlan.versions.length > 0;
const PICKS = ["color", "style", "hook", "word", "visuals"];
/** The parts picked by hand, and what to save to hand them back to the Director. */
export function byHand(v: Card): { parts: string[]; back: Record<string, unknown> } {
  const p = firstPlan(v), l = String(v.layout || "full"), parts: string[] = [];
  if (l !== "full" && l !== p.styleId) parts.push("style");
  if (v.hookFx && v.hookFx !== p.hookFx) parts.push("hook effect");
  if (Array.isArray(v.visuals) && v.visuals.length && !sameList(v.visuals, p.visuals)) parts.push("visuals");
  return { parts, back: { layout: p.styleId || "full", hookFx: p.hookFx || "", visuals: Array.isArray(p.visuals) ? p.visuals : [] } };
}
export const fxName = (id: string) => HOOKFX.find(f => f[0] === id)?.[1] || id;
export const colName = (id: string) => COLORS.find(c => c[0] === id)?.[1] || "";
export function visName(id: string) { for (const g of VIS) for (const x of g[1]) if (x[0] === id) return x[1]; return id; }
export function visInfo(id: string) { for (const g of VIS) for (const x of g[1]) if (x[0] === id) return x; return null; }

/** Previous values of the patched keys, for Undo (classic snapPrev). */
export function snapPrev(v: Card, patch: Record<string, unknown>) {
  const p: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) if (k !== "updatedAt") p[k] = v[k] === undefined ? null : v[k];
  return p;
}

// ---- The Editor's suggestions (classic sugOf … sugState) ----
export const sugOf = (v: Card) => v.suggest && typeof v.suggest === "object" ? v.suggest : null;
export const sugLive = (v: Card) => !!sugOf(v) && v.stage !== "posted" && v.stage !== "variants" && v.source !== "personal";
export function sugTop(v: Card) { const g = sugOf(v); return g && Array.isArray(g.picks) && g.picks[0] && typeof g.picks[0] === "object" ? g.picks[0] : null; }
export function sugEdits(v: Card, sec: string): string[] {
  const g = sugOf(v); if (!g || !Array.isArray(g.edits)) return [];
  return g.edits.filter((e: any) => e && typeof e === "object" && e.section === sec && e.text).map((e: any) => String(e.text));
}
export function sugLoose(v: Card): string[] {
  const g = sugOf(v); if (!g || !Array.isArray(g.edits)) return [];
  return g.edits.filter((e: any) => typeof e === "string" || (e && typeof e === "object" && e.text && !SECS[e.section]))
    .map((e: any) => typeof e === "string" ? e : String(e.text));
}
export type SugRow = { sec: string; name: string; why: string; same: boolean; kept: boolean };
export function sugState(v: Card, styles: Style[]): SugRow[] {
  const out: SugRow[] = [], g = sugOf(v), t = sugTop(v);
  if (!sugLive(v) || !g) return out;
  const kept = v.sugKept && typeof v.sugKept === "object" ? v.sugKept : {};
  const add = (sec: string, name: string, why: string, same: boolean) => out.push({ sec, name, why, same, kept: !!kept[sec] });
  if (g.color && colName(String(g.color))) add("color", colName(String(g.color)), String(g.colorWhy || ""), String(v.color || "") === String(g.color));
  if (t?.layout) add("style", String(t.styleName || layName(String(t.layout), styles)), String(t.why || ""), String(v.layout || "full") === String(t.layout));
  if (t?.hookFx) add("hook", String(t.fxName || fxName(String(t.hookFx))), "", String(v.hookFx || "") === String(t.hookFx));
  if (g.hookWord) add("word", String(g.hookWord).slice(0, 24), String(g.wordWhy || ""), String(v.hookWord || "").toLowerCase() === String(g.hookWord).slice(0, 24).toLowerCase());
  const tv: string[] = t && Array.isArray(t.visuals) ? t.visuals.filter((x: unknown) => typeof x === "string").slice(0, VISUALS_MAX) : [];
  const cv: string[] = Array.isArray(v.visuals) ? v.visuals : [];
  if (tv.length) add("visuals", tv.map(visName).join(", "), "", tv.every(x => cv.includes(x)));
  return out;
}

/** The checklist rows (classic checkSection). [section, label, current value, status, open] */
export function checklist(v: Card, styles: Style[]) {
  const own = !directed(v), st = own ? sugState(v, styles) : [];
  const stat = (sec: string): [string, boolean] => {
    const x = st.find(q => q.sec === sec);
    if (!x) return ["", false];
    if (x.same) return ["Matches the Editor's pick", false];
    if (x.kept) return ["You kept yours", false];
    return ["The Editor suggests " + x.name, true];
  };
  const cv: string[] = Array.isArray(v.visuals) ? v.visuals : [];
  const rows: [string, string, string][] = [
    ["color", "Color", colName(String(v.color || "")) || "The Editor decides"],
    ["style", "Style", styleLabel(v, styles)],
    ["hook", "Hook effect", v.hookFx ? fxName(String(v.hookFx)) : MIX],
    ["word", "Big word", v.hookWord ? String(v.hookWord) : "Taken from your hook"],
    ["visuals", "Visuals", cv.length ? cv.length + " picked" : MIX],
    ["date", "Post date", okDate(v.postDate) ? String(v.postDate) : "Not set"],
  ];
  if (!own) rows.splice(0, rows.length, ...rows.filter(r => !PICKS.includes(r[0])));
  for (const sec of ["cut", "cover", "stories", "caption"]) {
    const n = sugOf(v) ? sugEdits(v, sec).length : 0;
    if (n) rows.push([sec, SECS[sec], n + (n === 1 ? " idea" : " ideas") + " from the Editor"]);
  }
  const open = st.filter(x => !x.same && !x.kept).length;
  return { open, loose: sugOf(v) ? sugLoose(v).length : 0, rows: rows.map(([sec, label, value]) => { const [status, isOpen] = stat(sec); return { sec, label, value, status, isOpen }; }) };
}

/** The most visuals one version can use, the same as the Director's own limit. */
export const VISUALS_MAX = 8;
/** Adds or removes one visual. Returns null when adding would go over the limit; taking one off always works. */
export function toggleVisual(cur: string[], id: string): string[] | null {
  const c = cur.slice(), i = c.indexOf(id);
  if (i >= 0) { c.splice(i, 1); return c; }
  c.push(id); return c.length > VISUALS_MAX ? null : c;
}

/** Did the Editor use the picks on this card? (classic followSection) With a Director plan the picks play no part, so only what was left out counts. */
export function followCheck(v: Card) {
  const u = v.stage === "review" && v.draft && typeof v.draft === "object" ? v.draft : v.used && typeof v.used === "object" ? v.used : null;
  if (!u) return null;
  const isDraft = u === v.draft, diff: string[] = [];
  if (u.layout != null && String(u.layout) !== String(v.layout || "full")) diff.push("Style");
  if (u.color != null && v.color && String(u.color) !== String(v.color)) diff.push("Color");
  if (u.hookFx != null && v.hookFx && String(u.hookFx) !== String(v.hookFx)) diff.push("Hook effect");
  if (u.hookWord != null && v.hookWord && String(u.hookWord).toLowerCase() !== String(v.hookWord).toLowerCase()) diff.push("Big word");
  if (Array.isArray(u.visuals) && Array.isArray(v.visuals) && v.visuals.some((x: string) => !u.visuals.includes(x))) diff.push("Visuals");
  const skipped = (Array.isArray(u.skipped) ? u.skipped : []).filter((x: any) => x && x.what) as { what: string; why?: string }[];
  if (directed(v)) return skipped.length ? { isDraft, diff: [], skipped } : null;
  if (!diff.length && !skipped.length && u.layout == null) return null;
  return { isDraft, diff, skipped };
}

/** Recent milestones from dates already saved on the clip (classic activitySection). */
export function activity(v: Card) {
  const events: { t: number; label: string }[] = [], seen = new Set<string>();
  const add = (when: unknown, label: string) => {
    const t = new Date(String(when || "")).getTime(); if (!isFinite(t)) return;
    const key = t + "/" + label; if (seen.has(key)) return; seen.add(key); events.push({ t, label });
  };
  add(v.createdAt, "Clip added");
  if (v.upload?.done) add(v.upload.at || v.sentAt, "Upload completed");
  if (v.directorPlan) add(v.directorPlan.at, "Director plan saved");
  add(v.sentAt, "Sent to the Editor");
  const a = v.approved && typeof v.approved === "object" ? v.approved : {};
  for (const [k, l] of [["cut", "Cut approved"], ["storyboard", "Storyboard approved"], ["review", "Draft approved"], ["variants", "Version approved"]]) add(a[k], l);
  add(v.fixRequested, "Review notes sent"); add(v.redraft, "Revision requested");
  if (v.updatedAt) add(v.updatedAt, "Last updated");
  return events.sort((x, y) => y.t - x.t).slice(0, 10);
}

/** Cut list totals: seconds kept and in all (classic cutSection). */
export function cutTotals(lines: { start?: number; end?: number; keep?: boolean }[]) {
  let kept = 0, total = 0;
  for (const l of lines) { const d = Math.max(0, (Number(l.end) || 0) - (Number(l.start) || 0)); total += d; if (l.keep) kept += d; }
  return { kept, total };
}
export function flipLine<T extends { keep?: boolean; byYou?: boolean }>(lines: T[], i: number): T[] {
  return lines.map((l, k) => k === i ? { ...l, keep: !l.keep, byYou: !l.byYou } : { ...l });
}

/** Caption word fix list for profile/words (classic wordSection): one entry per wrong word. */
export function addWord(list: { wrong: string; right: string; at?: string }[], wrong: string, right: string, at: string) {
  return list.filter(x => String(x.wrong).toLowerCase() !== wrong.toLowerCase()).concat([{ wrong, right, at }]);
}

/** Cover studio: what goes into variants[].coverEdit (classic studioSection send()). */
export type CoverEdit = { headline: string; color: string; size: number; y: number; cutout: boolean; bg: string };
export function coverStart(x: Card | Record<string, any>): CoverEdit {
  const ce = x.coverEdit && typeof x.coverEdit === "object" ? x.coverEdit : {};
  return { headline: String(ce.headline || x.coverHeadlineRequest || x.hook || ""), color: String(ce.color || "cream"), size: Number(ce.size) || 100,
    y: ce.y == null ? 12 : Number(ce.y), cutout: !!ce.cutout, bg: String(ce.bg || "burgundy") };
}
export function coverPatch(variants: Record<string, any>[], i: number, cur: CoverEdit, own: Record<number, CoverEdit>, all: boolean) {
  const c = variants.map(q => ({ ...q }));
  const one = { headline: cur.headline.trim(), color: cur.color, size: cur.size, y: cur.y, cutout: cur.cutout, bg: cur.bg };
  if (all) c.forEach((q, k) => {
    const old = q.coverEdit && typeof q.coverEdit === "object" ? q.coverEdit : {};
    q.coverEdit = { ...one, headline: k === i ? one.headline : String(own[k]?.headline || old.headline || q.hook || "").trim() };
  });
  else c[i].coverEdit = one;
  return c;
}

/** Stored media id -> URL, the way the classic page's labBlob maps them (index.html mapBlobs), for one video. */
export function mediaMap(v: Card, pub: string): Record<string, string> {
  const m: Record<string, string> = {};
  const put = (id: unknown, url: unknown) => { if (typeof id === "string" && id && isHttps(url)) m[id] = url; };
  for (const x of Array.isArray(v.variants) ? v.variants : []) { if (!x) continue; put(x.id, x.url); if (typeof x.coverPath === "string" && x.coverPath) put(x.cover, pub + x.coverPath); }
  for (const x of Array.isArray(v.stories) ? v.stories : []) if (x) put(x.id, x.url);
  for (const x of Array.isArray(v.previews) ? v.previews : []) if (x) put(x.id, x.url);
  if (/\.(mp4|mov)(\?|$)/i.test(String(v.link || ""))) put(v.preview, v.link);
  if (v.retest) put(v.retest.id, v.retest.url);
  return m;
}
