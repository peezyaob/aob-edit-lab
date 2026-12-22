// Per-video settings from the classic card (index.html card(), colorSection … activitySection).
// Pure logic only, so Node tests can run it. Same field names and the same rules as classic.

export type Card = Record<string, any> & { id: string };
export type Style = { id: string; name?: string; what?: string };

export const COLORS: [string, string][] = [["original", "Original phone color"], ["grade", "Light grade"]];
export const BASE_LAYOUTS: [string, string][] = [["full", "Full frame"], ["split", "Split explainer"], ["raw", "Raw style"]];
export const BASE_WHAT: Record<string, string> = {
  full: "You full frame with punch-ins, pop-up graphics beside your face and captions low.",
  split: "Graphics or proof on top, your face on the bottom, captions on the seam.",
  raw: "Hook banner, a clean tight cut and captions. Little or no other motion.",
};
export const ASK: Record<string, string> = { cut: "Approve the cut", storyboard: "Approve the storyboard", review: "Looks good" };

export const HOOKFX: [string, string, string][] = [
  ["", "Editor picks", "Three different effects, one per version."],
  ["bar", "Highlight bar", "Small italic line, big caps, and a color bar wipes in behind the key line."],
  ["behind", "Behind the head", "A giant word sits behind your head."],
  ["slam", "Big word slam", "The hook lands one huge word at a time."],
  ["burst", "Fast burst", "Five flash cuts, then the title lands on you."],
  ["card", "Proof card", "A card pops in beside your head."],
  ["doodle", "Handwritten arrow", "A handwritten note and arrow draw on."],
  ["replay", "Replay card", "Opens on a card of the payoff moment, then cuts to you."],
  ["zoom", "Zoom through", "The camera punches through a word and lands on your face."],
  ["split", "Before and after", "The screen splits: the wrong way and the right way."],
  ["count", "Countdown", "A big number counts beside you as you say the hook."],
  ["typeswap", "Type swap", "Your hook stays put but its lettering changes."],
  ["stamp", "Stamp slam", "A stamp slams the key word onto the screen."],
];

export const VIS: [string, [string, string, string][]][] = [
  ["Behind you", [["pinned", "Pinned notes", "Paper notes pin up on the wall around you, one at a time."], ["window", "Report window", "A mock app or report window opens behind your head, with a highlight moving across it."], ["magazine", "Magazine cover", "A magazine masthead behind you with three teaser lines, like you're on the cover."]]],
  ["On top", [["checklist", "Checklist card", "A short list beside you that ticks off one item at a time."], ["step", "Step label", "A small numbered pill that names the step you're on."], ["sticky", "Sticky note", "One line from the video on a sticky note in the corner."]]],
  ["Screen moments", [["chat", "Prompt and reply", "A chat window types out a real question, then the answers appear."], ["click", "Click-through", "A small browser page loads, the cursor clicks, and it confirms."], ["walkthrough", "Page walkthrough", "A page scrolls and clicks on its own, like a screen recording."]]],
  ["Comment to get it", [["commentbar", "Comment bar", "Your keyword types into a comment box, sends and posts."], ["commentthread", "Comment thread", "Your caption, a viewer's keyword comment, then your reply."], ["keywordpill", "Keyword pill", "One big pill with your keyword."]]],
  ["Delivered", [["email", "Email arrives", "An email notification lands with your freebie's name and cover."], ["dm", "DM arrives", "Typing dots, then your message with the freebie and a link."], ["inbox", "Inbox fan-out", "The email lands, then every page of the freebie fans out."]]],
  ["Full screen", [["statement", "Statement", "One big line fills the screen with a marker highlight."], ["equation", "Equation", "A plus B equals C, stacked as three blocks."], ["beforeafter", "Before and after", "The old way gets crossed out over the new way."], ["board", "Lesson board", "A full color board with a step label, a big title and a simple diagram while you keep talking."]]],
  ["Effects", [["papercut", "Paper cut-outs", "You get a white cut-out edge and torn paper pieces land around you."], ["phonefan", "Phone fan", "Three or four phone screens fan out beside you."], ["scribble", "Scribble marks", "Hand-drawn circles, underlines and arrows mark what you point at."], ["chatframe", "Chat frame", "Your video plays inside a chat window, like it was sent in a message."], ["pullback", "Pullback wall", "The shot pulls back to show every earlier moment as a wall of small screens."]]],
];
/** Visuals the renderer does not draw yet. Still pickable so saved choices keep working. */
export const NOT_IN_RENDERS: Record<string, true> = { commentthread: true, email: true, dm: true, inbox: true, beforeafter: true };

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
  const tv: string[] = t && Array.isArray(t.visuals) ? t.visuals.filter((x: unknown) => typeof x === "string").slice(0, 6) : [];
  const cv: string[] = Array.isArray(v.visuals) ? v.visuals : [];
  if (tv.length) add("visuals", tv.map(visName).join(", "), "", tv.every(x => cv.includes(x)));
  return out;
}

/** The checklist rows (classic checkSection). [section, label, current value, status, open] */
export function checklist(v: Card, styles: Style[]) {
  const st = sugState(v, styles);
  const stat = (sec: string): [string, boolean] => {
    const x = st.find(q => q.sec === sec);
    if (!x) return ["", false];
    if (x.same) return ["Matches the Editor's pick", false];
    if (x.kept) return ["You kept yours", false];
    return ["The Editor suggests " + x.name, true];
  };
  const cv: string[] = Array.isArray(v.visuals) ? v.visuals : [];
  const rows: [string, string, string][] = [
    ["color", "Color", colName(String(v.color || "")) || "Not chosen. The Editor decides."],
    ["style", "Style", layName(String(v.layout || "full"), styles)],
    ["hook", "Hook effect", v.hookFx ? fxName(String(v.hookFx)) : "Not chosen. The Editor picks."],
    ["word", "Big word", v.hookWord ? String(v.hookWord) : "None. The Editor takes it from your hook."],
    ["visuals", "Visuals", cv.length ? cv.length + " picked" : "None picked. The Editor chooses up to four."],
    ["date", "Post date", okDate(v.postDate) ? String(v.postDate) : "Not set"],
  ];
  for (const sec of ["cut", "cover", "stories", "caption"]) {
    const n = sugOf(v) ? sugEdits(v, sec).length : 0;
    if (n) rows.push([sec, SECS[sec], n + (n === 1 ? " idea" : " ideas") + " from the Editor"]);
  }
  const open = st.filter(x => !x.same && !x.kept).length;
  return { open, loose: sugOf(v) ? sugLoose(v).length : 0, rows: rows.map(([sec, label, value]) => { const [status, isOpen] = stat(sec); return { sec, label, value, status, isOpen }; }) };
}

/** Adds or removes one visual. Returns null when it would go over six (classic limit). */
export function toggleVisual(cur: string[], id: string): string[] | null {
  const c = cur.slice(), i = c.indexOf(id);
  if (i >= 0) c.splice(i, 1); else c.push(id);
  return c.length > 6 ? null : c;
}

/** Did the Editor use the picks on this card? (classic followSection) */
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
