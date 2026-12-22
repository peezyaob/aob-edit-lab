// "Learn from this": the pure part, ported line by line from the classic page (index.html lrSave / lrUndo /
// renderLearnResult). No imports, so Node tests can run it. Same documents, keys and row shapes as classic.

export type LearnItem = { target: string; who?: string; data?: Record<string, any> };
export type LearnResult = {
  ok?: boolean; kind?: string; summary?: string; source?: string; link?: string; items: LearnItem[]; skipped?: string[];
  readFrom?: { platform?: string; transcript?: boolean; images?: number; note?: string; blocked?: boolean };
  needFrames?: boolean; videoUrl?: string; prep?: unknown; qid?: string; at?: string;
};
export type LogItem = { target: string; path: string; key?: string; title: string; text?: string };
export type Learned = { id: string; at?: string; link?: string; source?: string; kind?: string; summary?: string; items?: LogItem[] };

export const LR_NAMES: Record<string, string> = {
  hook: "Hook templates", script: "Script and story rules", growth: "Marketing and growth", edit: "Editing rules", film: "Filming tips",
  style: "New edit style", hookfx: "Hook effects", visual: "Visuals", format: "Formats to film", carousel: "Carousel rules", rule: "Locked rules",
};
/** Where each kind of lesson goes: [collection, document id, array key]. */
export const DOCS: Record<string, [string, string, string]> = {
  hook: ["profile", "hooks2027", "list"], script: ["profile", "playbook", "don"], edit: ["profile", "playbook", "editor"], film: ["profile", "playbook", "film"],
  growth: ["profile", "growth", "list"], hookfx: ["profile", "hookfx", "more"], visual: ["profile", "visuals", "more"], format: ["profile", "formats", "list"],
  carousel: ["profile", "carousel", "design"], rule: ["profile", "style", "rules"],
};
export const PLATFORM: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" };

export const lrSlug = (t: unknown) => String(t || "item").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 18) || "item";
export function lrTitle(it: LearnItem) { const d = it.data || {}; return String(d.name || d.label || d.template || d.rule || ""); }
export function lrBody(it: LearnItem): string[] {
  const d = it.data || {}; let o: string[] = [];
  if (d.template && d.name) o.push(d.template);
  if (d.example) o.push("Example: " + d.example);
  if (d.what) o.push(d.what);
  if (d.value) o.push(d.value);
  if (d.why) o.push("Why: " + d.why);
  if (d.area) o.push("Area: " + d.area);
  if (Array.isArray(d.rules)) o = o.concat(d.rules); else if (typeof d.rules === "string") o.push(d.rules);
  if (Array.isArray(d.film) && d.film.length) o.push("How to film it: " + d.film.join(" "));
  return o.map(String);
}

/** What one Add writes: rows appended per document key, new style documents, and the log for "learned". */
export function planSave(r: LearnResult, picked: LearnItem[], lid: string, at: string) {
  const day = at.slice(0, 10), src = String(r.source || r.link || "a post you sent").slice(0, 120), log: LogItem[] = [];
  const byDoc = new Map<string, { collection: string; id: string; key: string; rows: unknown[] }>();
  const styles: [string, Record<string, unknown>][] = [];
  picked.forEach((it, k) => {
    const d = it.data || {}, t = it.target;
    if (t === "style") {
      const sid = "learn-" + lrSlug(d.name) + "-" + lid.slice(-4) + k;
      styles.push([sid, { name: d.name, what: d.what, film: d.film || [], rules: d.rules || [], from: "learn", source: src, learnedId: lid }]);
      log.push({ target: t, path: "styles/" + sid, title: String(d.name || "") });
      return;
    }
    const dk = DOCS[t]; if (!dk) return;
    let row: unknown;
    if (t === "hook") row = { name: d.name, type: d.type, template: d.template, example: d.example, source: src, learnedId: lid };
    else if (t === "script" || t === "edit" || t === "film") row = { rule: d.rule, why: d.why, level: "testing", since: day, evidence: "Learned from " + src, learnedId: lid };
    else if (t === "growth") row = { area: d.area, rule: d.rule, why: d.why, source: src, at, learnedId: lid };
    else if (t === "hookfx") row = { id: "l" + lrSlug(d.name) + k, name: d.name, what: d.what, rules: d.rules, learnedId: lid };
    else if (t === "visual") row = { id: "l" + lrSlug(d.name) + k, name: d.name, what: d.what, group: d.group, rules: d.rules, learnedId: lid };
    else if (t === "format") row = { id: "l" + lrSlug(d.name) + k, name: d.name, what: d.what, rules: d.rules || [], learnedId: lid };
    else if (t === "carousel") row = String(d.rule || "");
    else row = { label: d.label, value: d.value, learnedId: lid };
    const key = dk[0] + "/" + dk[1] + "|" + dk[2];
    if (!byDoc.has(key)) byDoc.set(key, { collection: dk[0], id: dk[1], key: dk[2], rows: [] });
    byDoc.get(key)!.rows.push(row);
    log.push({ target: t, path: dk[0] + "/" + dk[1], key: dk[2], title: lrTitle(it), text: t === "carousel" ? row as string : undefined });
  });
  const learned = { at, link: r.link || "", source: src, kind: r.kind || "", summary: r.summary || "", items: log };
  return { docs: [...byDoc.values()], styles, learned, day };
}

/** The patch for one profile document: existing array plus the new rows; profile/style keeps a date-only updatedAt. */
export function appendPatch(cur: Record<string, any> | null, collection: string, id: string, key: string, rows: unknown[], at: string) {
  const arr = cur && Array.isArray(cur[key]) ? cur[key] : [];
  return { [key]: arr.concat(rows), updatedAt: collection === "profile" && id === "style" ? at.slice(0, 10) : at };
}

/** "Remove what this added": which documents to touch, and how to filter each one. */
export function planUndo(e: Learned) {
  const styleDocs: string[] = [], byDoc = new Map<string, { path: string; key: string; texts: string[] }>();
  for (const x of e.items || []) {
    if (x.target === "style") { styleDocs.push(x.path); continue; }
    const k = x.path + "|" + x.key;
    if (!byDoc.has(k)) byDoc.set(k, { path: x.path, key: String(x.key), texts: [] });
    if (x.text) byDoc.get(k)!.texts.push(x.text);
  }
  return { styleDocs, docs: [...byDoc.values()] };
}
export function filterOut(list: unknown[], lid: string, texts: string[]) {
  return list.filter(it => typeof it === "string" ? !texts.includes(it) : !(it && (it as any).learnedId === lid));
}

/** Short summary line for a past save: "2 hook templates, 1 new edit style". */
export function countLine(e: Learned) {
  const c: Record<string, number> = {};
  for (const x of e.items || []) c[x.target] = (c[x.target] || 0) + 1;
  return Object.keys(c).map(t => c[t] + " " + (LR_NAMES[t] || t).toLowerCase()).join(", ");
}

/** The newest waiting reading in the learnq tray that hasn't been answered here. */
export function fromTray(tray: (LearnResult & { id: string })[], gone: Record<string, true>) {
  return tray.filter(x => !gone[x.id] && Array.isArray(x.items) && x.items.length)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
}

/** How many stills to take from a screen recording, as the classic form does. */
export const framesFor = (images: number) => 12 - images > 8 ? 8 : Math.max(2, 12 - images);
