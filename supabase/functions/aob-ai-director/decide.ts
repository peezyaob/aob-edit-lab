// Exact changes to one version's plan, with no AI call (2026-12-23). The Studio sends a list of changes to the
// decisions it showed; this file checks each one against what the renderer really does and either applies them all
// or refuses with a plain reason. It never drops or adjusts a change quietly. No network here, so it is tested in
// node (tests/unit/decisions.test.ts), and the Studio runs the same code to show before and after.
import { changeWants, cleanWants } from "./story.ts";
import { CHOICES, LONGEST, VISUALS_MAX, anyRecipe, cleanAnimations, cleanEdits, type Recipe } from "./recipe.ts";

/** What each recipe value looks like, in plain words. The Studio reads these too (app/src/lib/recipeView.ts). */
export const WORDS: Record<string, Record<string, string>> = {
  look: { natural: "Natural color", warm: "Warm grade", punchy: "Punchy, bright color", cool: "Cool grade", film: "Film look with grain", mono: "Black and white" },
  frame: { full: "Full frame", border: "Thin border", letterbox: "Black film bars" },
  captions: { "lower-clean": "Clean lines at the bottom", "word-pop": "One big word at a time", "top-box": "Boxed lines at the top", "film-subtitle": "Film subtitles in the lower bar", none: "No captions" },
  captionSize: { small: "Small", medium: "Medium", large: "Large" },
  captionColor: { white: "White", cream: "Cream", gold: "Gold" },
  pace: { calm: "Calm, keeps every pause", steady: "Steady, long pauses cut", fast: "Fast, pauses cut and a little quicker" },
  camera: { steady: "Steady", drift: "Slow drift", punch: "Zooms in on every other line", handheld: "Handheld sway" },
  transition: { cut: "Straight cuts", fade: "Soft fades", flash: "White flashes", whip: "Slides", black: "Fades through black" },
  color: { grade: "Color grade", original: "Original phone color" },
  seconds: { "0": "Full length", "30": "30 seconds", "60": "60 seconds", "90": "90 seconds" },
  framing: { whole: "Your framing, no zoom", fill: "Fills the screen" },
  timeline: { on: "On", off: "Off" },
};
export const TYPES: Record<string, string> = {
  "punch-in": "Zoom in", "hard-punch": "Big zoom in", mono: "Black and white", flash: "Flash", shake: "Shake", "word-pop": "Word pops up", "gold-sweep": "Line sweeps across",
};
export const NAMES: Record<string, string> = { look: "Look", frame: "Frame", captions: "Captions", captionSize: "Caption size", captionColor: "Caption color",
  pace: "Pace", camera: "Camera", transition: "Transitions", color: "Color", seconds: "Length", framing: "Framing", timeline: "Story timeline" };
/** Length, framing and timeline as they are now, in the values a change uses. */
export function wantsNow(v: { wants?: unknown }): { seconds: string; framing: string; timeline: string } {
  const w = cleanWants(v?.wants);
  return { seconds: String(w?.seconds || 0), framing: w?.framing || "fill", timeline: w?.timeline ? "on" : "off" };
}

/** What scripts/director_visuals.py draws for each graphic. Since 2026-12-24 every ID is its own picture. `from` 0: no fixed
 *  time, because with no moment the renderer finds a free place and shows it once, for about 3.5 seconds. `max`: it hides the picture or wears out fast, so the renderer ends it there.
 *  `always` and `aob` have no graphic now: nothing stays on for the whole video and nothing prints AOB's name. */
export const GRAPHICS: { ids: string[]; draws: string; from: number; max?: number; always?: true; aob?: true }[] = ([
  ["pinned", "Paper notes that pin up"], ["window", "Report window with a moving highlight"], ["magazine", "Magazine cover title and teasers"],
  ["checklist", "Checklist that ticks off"], ["step", "Numbered step label"], ["sticky", "Sticky note"],
  ["chat", "Chat with a question and answers"], ["click", "Web page with a click"], ["walkthrough", "Scrolling page"],
  ["commentbar", "Comment box that types your word"], ["commentthread", "Comment thread with a reply"], ["keywordpill", "Big keyword pill"],
  ["email", "Email notification"], ["dm", "Message with a link card"], ["inbox", "Email with pages that fan out"],
  ["statement", "Full-screen line with a highlight"], ["equation", "A plus B equals C, full screen"], ["beforeafter", "Old way crossed out, new way below"],
  ["board", "Lesson board with you in a small frame"], ["papercut", "Torn paper around the frame"], ["phonefan", "Phones that fan out"],
  ["scribble", "Hand-drawn circle, underline and arrow"], ["chatframe", "Your video inside a chat window"], ["pullback", "Wall of small screens"],
  // The reel effects (scripts/director_reelfx.py)
  ["neonsign", "Neon word lit behind you"], ["wordbehind", "Giant word behind you"], ["orbit", "Line that circles your head"],
  ["framebreak", "Your head breaks out of a frame"], ["papercutout", "You as a paper collage"], ["doodleboil", "Wobbly drawing around you"],
  ["stickerpop", "You as a sticker"], ["vertigo", "Room that stretches behind you"], ["spotlight", "One light on you"],
  ["colorpop", "You in color, room in gray"], ["phonemockup", "Your video inside a phone"], ["polaroid", "Instant photo that drops in"],
  ["highlighter", "Words on marker strokes"], ["glasstype", "Word on frosted glass"], ["glitchcut", "One-second glitch"],
  ["vhsrewind", "Old tape rewinding"], ["storydeck", "Three numbered cards from the video"], ["clonesplit", "Three of you side by side"],
  ["slider", "Slider from plain to finished picture"], ["alerts", "Notifications that stack up"],
] as [string, string][]).map(([id, draws]) => ({ ids: [id], draws, from: 0, ...(LONGEST[id] ? { max: LONGEST[id] } : {}) }));
export const graphicOf = (id: unknown) => GRAPHICS.find((g) => g.ids.includes(String(id)));
/** A graphic with AOB's own fixed words, which a client's commercial never gets. None has them now; the check stays for the next one. */
export const saysAob = (id: unknown) => !!graphicOf(id)?.aob;
/** Graphics that show a comment being answered or a freebie arriving. They are picked only once he has tested a keyword himself. */
export const needsKeyword = (id: unknown) => ["commentthread", "email", "dm", "inbox"].includes(String(id));
/** Effects his style rules keep out (no neon, no glitch slices). He can pick one or ask for it by name; the AI never chooses one by itself. */
const PICK_ONLY: Record<string, RegExp> = { neonsign: /\bneon/i, glitchcut: /\bglitch/i, vhsrewind: /\bvhs\b|\brewind/i };
export const pickOnly = (id: unknown) => String(id) in PICK_ONLY;
/** What the AI may choose from: everything else, what the version already has, and what his note names. */
export const aiMay = <T extends { id?: unknown }>(list: T[], has: unknown[] = [], note = ""): T[] =>
  list.filter((x) => !pickOnly(x?.id) || has.map(String).includes(String(x?.id)) || PICK_ONLY[String(x?.id)].test(note));
/** The saved keywords (profile/keywords) hold one marked Tested, read the way the Plan screen reads it. */
// deno-lint-ignore no-explicit-any
export const hasTested = (keywords: any): boolean => (Array.isArray(keywords?.list) ? keywords.list : []).some((k: any) => !!k?.verified);

/** The shortest and longest the renderer (and the plan's cleaners) allow, and the earliest start. No `len`: the length is fixed. */
export const LIMITS: Record<string, { from: number; len?: [number, number] }> = {
  "punch-in": { from: 1, len: [0.4, 8] }, "hard-punch": { from: 1, len: [0.4, 8] }, mono: { from: 1, len: [0.4, 8] },
  flash: { from: 0.3 }, shake: { from: 0.3, len: [0.2, 1.2] }, "word-pop": { from: 0.3, len: [0.2, 3] }, "gold-sweep": { from: 0.3, len: [0.3, 3] },
  moment: { from: 1.5, len: [1, 8] },
};

export type Item = { at?: number; until?: number; type?: string; text?: string; why?: string; visual?: string };
export type Change = { id: string; off?: boolean; value?: string; at?: number; len?: number; type?: string; text?: string; visual?: string };
export type Row = { id: string; what: string; before: string; after: string };
/** `simple`: the renderer draws a simpler version of it (the Studio says so). */
export type Named = { id: string; name?: string; simple?: boolean };
export type Ctx = { effects: Named[] | null; visuals: Named[] | null; end: number; said: string; /** Length, framing and timeline can change here. Never on a music video: its song sets them. */ wants?: boolean };
export type Plan = {
  recipe?: Partial<Record<keyof Recipe, string>>; hookFx?: string; fxName?: string; hookWord?: string; color?: string; visuals?: string[];
  moments?: Item[]; edits?: Item[]; animations?: Item[]; captionStyle?: string; pacing?: string; transitions?: string; motion?: string; sound?: string;
  revisions?: { at: string; note?: string; asks?: string[]; summary?: string; before?: unknown }[];
  wants?: unknown; story?: unknown;
};
/** A version for a client's commercial: the same, without any graphic that writes AOB's own words, and without changing one that has none. */
export const forClient = <T extends Plan>(v: T): T => without(v, saysAob);
/** A version without the graphics `drop` names, or the same version when it has none of them. */
export function without<T extends Plan>(v: T, drop: (id: unknown) => boolean): T {
  const visuals = (v.visuals || []).filter((x) => !drop(x)), moments = (v.moments || []).filter((m) => !drop(m?.visual));
  return visuals.length === (v.visuals || []).length && moments.length === (v.moments || []).length ? v : { ...v, visuals, moments };
}
export class DecideError extends Error {}
const stop = (message: string): never => { throw new DecideError(message); };

const round = (n: number) => Math.round(n * 100) / 100;
/** 64.25 reads "1:04.25"; whole seconds read "1:04". */
export const clockAt = (s: number) => { const n = round(s), rest = n % 60; return `${Math.floor(n / 60)}:${rest < 10 ? "0" : ""}${Number(rest.toFixed(2))}`; };
/** How long it really shows: the renderer ends a full-screen graphic early, whatever an older plan says. */
const lengthOf = (x: Item) => { const len = Number(x.until) - Number(x.at), max = x.visual ? graphicOf(x.visual)?.max : undefined; return round(max ? Math.min(max, len) : len); };

// ---- Settings, and a stamp of them ----
const SETTINGS = ["recipe", "hookFx", "fxName", "hookWord", "color", "visuals", "moments", "edits", "animations", "captionStyle", "pacing", "transitions", "motion", "sound"] as const;
/** The part of a version a change can touch: what "put back" restores. */
export function settingsOf(v: Plan): Partial<Plan> {
  const out: Record<string, unknown> = {};
  for (const k of SETTINGS) if (v?.[k] !== undefined && v[k] !== null) out[k] = v[k];
  return structuredClone(out) as Partial<Plan>;
}
const sorted = (x: unknown): unknown => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object"
  ? Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, sorted(v)])) : x;
/** Same settings, same stamp, whatever order the database keeps the keys in. A save made from an older plan is refused by it. */
export function stampOf(v: Plan): string {
  const text = JSON.stringify(sorted({ ...settingsOf(v), wants: v?.wants })); // a plan without `wants` keeps the stamp it had
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The last second a decision may sit at: the last thing said, or later if the plan already has something there. 0 = not known. */
// deno-lint-ignore no-explicit-any
export function endOf(v: any, signals?: any): number {
  const last = (list: unknown, key: string) => (Array.isArray(list) ? list : []).map((x) => Number(x?.[key]) || 0);
  const said = Math.max(0, ...last(v?.captionCues, "end"), Number(signals?.speechDurationSeconds) || 0);
  return said ? round(Math.max(said, ...last(v?.moments, "until"), ...last(v?.edits, "until"), ...last(v?.animations, "until"))) : 0;
}

// ---- Words for one item ----
export function itemWords(x: Item): string {
  const at = clockAt(Number(x.at));
  if (x.visual) return `${graphicOf(x.visual)?.draws || "Graphic"} at ${at} for ${lengthOf(x)} s`;
  const what = TYPES[x.type || ""] || "Effect";
  return `${what}${x.type === "word-pop" && x.text ? ` "${x.text}"` : ""} at ${at}${LIMITS[x.type || ""]?.len ? ` for ${lengthOf(x)} s` : ""}`;
}
const hookWords = (id: string, name?: string) => id ? name || id : "Plain title card";

const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** Where and how long after a change. A new kind keeps the old length when it fits. Refuses anything the renderer would drop. */
function timed(old: Item, c: Change, kind: string, end: number): { at: number; until: number } {
  const limit = LIMITS[kind], at = round(c.at === undefined ? Number(old.at) : Number(c.at));
  if (!Number.isFinite(at) || at < limit.from) stop(`${kind === "moment" ? "A graphic" : TYPES[kind]} can't start before ${clockAt(limit.from)}.`);
  let len = 0.12;
  if (limit.len) {
    const [min, max] = limit.len;
    len = c.len === undefined ? Math.min(max, Math.max(min, lengthOf(old))) : round(Number(c.len));
    if (!Number.isFinite(len) || len < min || len > max) stop(`${kind === "moment" ? "A graphic" : TYPES[kind]} can last ${min} to ${max} seconds.`);
  }
  const until = round(at + len);
  if (end > 0 && until > end + 0.5) stop(`That runs past the end. The last time that works is ${clockAt(end)}.`);
  return { at, until };
}

function oneItem(old: Item, c: Change, kind: "edit" | "anim" | "moment", ctx: Ctx): Item {
  if (kind === "moment") {
    const visual = String(c.visual ?? old.visual ?? "");
    if (visual !== old.visual) {
      if (!ctx.visuals?.some((x) => x.id === visual) || !graphicOf(visual)) stop("That graphic isn't available for this video.");
    }
    const when = timed(old, c, "moment", ctx.end), max = graphicOf(visual)?.max;
    if (max && when.until - when.at > max) {
      if (c.len !== undefined) stop(`That graphic hides the picture, so it can last ${max} seconds at most.`);
      when.until = round(when.at + max);
    }
    return { ...old, visual, ...when };
  }
  const type = String(c.type ?? old.type ?? "");
  if (!(kind === "edit" ? ["punch-in", "hard-punch", "mono"] : ["flash", "shake", "word-pop", "gold-sweep"]).includes(type)) stop("That effect isn't one the renderer makes.");
  const when = timed(old, c, type, ctx.end);
  if (kind === "edit") {
    const next = { ...old, type, ...when };
    return cleanEdits([next], ctx.end).length ? next : stop("The renderer can't place that edit there.");
  }
  const text = type === "word-pop" ? String(c.text ?? old.text ?? "").replace(/\s+/g, " ").trim() : "";
  if (type === "word-pop" && !text) stop("Type the word that pops up. It has to be one you say in the video.");
  if (text.length > 24) stop("Keep the word to 24 letters.");
  if (type === "word-pop" && !ctx.said.toLowerCase().includes(text.toLowerCase())) stop(`"${text}" isn't in what you say in this video, so it can't pop up.`);
  const next = { ...old, type, text, ...when };
  return cleanAnimations([next], ctx.end, ctx.said).length ? next : stop("The renderer can't place that animation there.");
}

function readChanges(raw: unknown): Change[] {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) stop("There are no changes to apply.");
  if (list.length > 40) stop("That's too many changes at once. Apply up to 40.");
  const ids = new Set<string>();
  return list.map((c) => {
    const id = String(c?.id || "");
    if (!/^(recipe\.[a-zA-Z]+|want\.(seconds|framing|timeline)|hook|color|(edit|anim|moment)\.\d{1,2}|visual\.[a-z-]+)$/.test(id)) stop("One of the changes isn't something the renderer can do.");
    if (ids.has(id)) stop("The same decision was changed twice.");
    ids.add(id);
    return c as Change;
  });
}

/** Apply every change, or throw a DecideError and apply none. `original` is not touched. */
export function applyDecisions<T extends Plan>(original: T, raw: unknown, ctx: Ctx): { version: T; rows: Row[]; summary: string } {
  const changes = readChanges(raw), v = structuredClone(original) as T, rows: Row[] = [];
  const lists: Record<string, (Item | null)[]> = { edit: [...(v.edits || [])], anim: [...(v.animations || [])], moment: [...(v.moments || [])] };
  let visuals = [...(v.visuals || [])];
  // The renderer skips a moment whose graphic isn't in `visuals`, so those stay unseen and don't count here.
  const seen = (m: Item | null) => !!m && visuals.includes(String(m.visual)), timedBefore = new Set((v.moments || []).filter(seen).map((m) => graphicOf(m.visual))), added = new Set<string>(), moved = new Set<Item>();
  const once = (x: string) => `${graphicOf(x)?.draws || "Graphic"}, once for a few seconds`;
  const row = (id: string, what: string, before: string, after: string) => { rows.push({ id, what, before, after }); };
  for (const c of changes) {
    const dot = c.id.indexOf("."), kind = dot < 0 ? c.id : c.id.slice(0, dot), key = c.id.slice(dot + 1);
    if (kind === "recipe") {
      const allowed = Object.keys(CHOICES).includes(key) ? CHOICES[key as keyof Recipe] as readonly string[] : undefined, old = String(v.recipe?.[key as keyof Recipe] || "");
      if (!v.recipe) stop("This plan was made before exact settings, so that can't be set exactly.");
      if (!allowed?.includes(String(c.value))) stop("That setting isn't one the renderer has.");
      if (old === c.value) stop(`${NAMES[key]} is already set to that.`);
      v.recipe = anyRecipe(v.recipe as Recipe, { [key]: c.value });
      row(c.id, NAMES[key], WORDS[key][old] || "Not set", WORDS[key][String(c.value)]);
    } else if (kind === "want") {
      if (!ctx.wants) stop("The song sets the length and framing of a music video.");
      const old = wantsNow(v)[key as "seconds"], value = String(c.value ?? ""), next = changeWants(v, key, value);
      if (!next) stop("That setting isn't one the renderer has.");
      if (old === value) stop(`${NAMES[key]} is already set to that.`);
      if (next!.wants) v.wants = next!.wants; else delete v.wants;
      if (next!.story) v.story = next!.story; else delete v.story;
      row(c.id, NAMES[key], WORDS[key][old], WORDS[key][value]);
    } else if (kind === "color") {
      if (v.recipe) stop("The look decides the color in this version.");
      if (c.value !== "grade" && c.value !== "original") stop("That color setting isn't one the renderer has.");
      const old = v.color === "grade" ? "grade" : "original";
      if (old === c.value) stop("Color is already set to that.");
      v.color = c.value; row(c.id, NAMES.color, WORDS.color[old], WORDS.color[c.value!]);
    } else if (kind === "hook") {
      const id = String(c.value ?? ""), fx = ctx.effects?.find((x) => x.id === id);
      if (!ctx.effects || (id && !fx)) stop("That hook effect isn't available for this video.");
      if (id === String(v.hookFx || "")) stop("The hook effect is already set to that.");
      row(c.id, "Hook effect", hookWords(String(v.hookFx || ""), v.fxName), hookWords(id, fx?.name));
      v.hookFx = id; v.fxName = id ? String(fx!.name || "") : "";
    } else if (kind === "visual") {
      if (!visuals.includes(key)) stop("That graphic isn't in this version any more.");
      const before = once(key);
      if (c.off) {
        visuals = visuals.filter((x) => x !== key); lists.moment = lists.moment.map((m) => m?.visual === key ? null : m);
        row(c.id, "Graphic", before, "Off");
      } else {
        const id = String(c.visual || "");
        if (!ctx.visuals?.some((x) => x.id === id) || !graphicOf(id)) stop("That graphic isn't available for this video.");
        if (id === key) stop("The graphic is already set to that.");
        if (visuals.includes(id)) stop("That graphic is already in this version.");
        visuals = visuals.map((x) => x === key ? id : x); lists.moment = lists.moment.map((m) => m?.visual === key ? null : m);
        row(c.id, "Graphic", before, once(id));
      }
    } else {
      const list = lists[kind], old = list[Number(key)], what = kind === "edit" ? "Edit" : kind === "anim" ? "Animation" : "Graphic";
      if (kind !== "moment" && !v.recipe) stop("This plan was made before timed edits, so there's nothing to change there.");
      if (!old) stop("That decision isn't in this version any more.");
      if (c.off) { list[Number(key)] = null; row(c.id, what, itemWords(old!), "Off"); continue; }
      const next = oneItem(old!, c, kind as "edit" | "anim" | "moment", ctx);
      if (same(next, old)) stop(`${itemWords(old!)} is already set like that.`);
      if (kind === "moment" && next.visual !== old!.visual && !timedBefore.has(graphicOf(next.visual)) && visuals.some((x) => graphicOf(x) === graphicOf(next.visual)))
        stop("That graphic is already in this version.");
      if (kind === "moment") { moved.add(next); if (next.visual !== old!.visual) added.add(String(next.visual)); }
      list[Number(key)] = next; row(c.id, what, itemWords(old!), itemWords(next));
    }
  }
  const has = (id: string) => changes.some((c) => c.id === id), any = (kind: string) => changes.some((c) => c.id.startsWith(kind + "."));
  const inOrder = (list: (Item | null)[]) => list.filter((x): x is Item => !!x).sort((a, b) => Number(a.at) - Number(b.at));
  if (any("edit")) {
    v.edits = inOrder(lists.edit);
    v.edits.forEach((e, i) => { const p = v.edits![i - 1]; if (p && Number(p.until) > Number(e.at)) stop(`Two edits overlap: ${itemWords(p)}, and ${itemWords(e)}. Move or shorten one.`); });
  }
  if (any("anim")) v.animations = inOrder(lists.anim);
  if (any("moment") || any("visual")) {
    v.moments = inOrder(lists.moment);
    // Only one graphic shows at a time. Older plans may overlap already; just the ones changed here are held to it.
    const shown = v.moments.filter((m) => visuals.includes(String(m.visual)) || added.has(String(m.visual)));
    for (const m of lists.moment) {
      const ends = (x: Item) => round(Number(x.at) + lengthOf(x));
      const hit = m && moved.has(m) && shown.find((x) => x !== m && Number(x.at) < ends(m) && ends(x) > Number(m.at));
      if (hit) stop(`Two graphics overlap: ${itemWords(hit)}, and ${itemWords(m!)}. Move or shorten one.`);
    }
    for (const x of added) if (!visuals.includes(x)) visuals.push(x);
    // A graphic with no timed moment left would show once at a time nobody chose, so it leaves with its last moment.
    const now = new Set(v.moments.filter(seen).map((m) => graphicOf(m.visual)));
    visuals = visuals.filter((x) => now.has(graphicOf(x)) || !timedBefore.has(graphicOf(x)) || has("visual." + x));
    if (visuals.length > VISUALS_MAX) stop(`A version can have ${VISUALS_MAX} different graphics at most. Turn one off first.`);
    v.visuals = visuals;
  }
  // The sentences are read by people and the scheduled Editor, so they follow the exact values.
  const r = v.recipe;
  if (r) {
    if (has("recipe.look")) v.color = r.look === "natural" ? "original" : "grade";
    if (has("recipe.captions") || has("recipe.captionSize") || has("recipe.captionColor"))
      v.captionStyle = r.captions === "none" ? "No captions" : `${WORDS.captions[r.captions!]}, ${r.captionSize}, ${r.captions === "top-box" ? "on a box" : r.captionColor}.`;
    if (has("recipe.pace")) v.pacing = WORDS.pace[r.pace!] + ".";
    if (has("recipe.transition")) v.transitions = WORDS.transition[r.transition!] + ".";
    if (has("recipe.camera")) v.motion = `Camera: ${WORDS.camera[r.camera!]}. ${String(v.motion || "").replace(/^Camera: [^.]*\. ?/, "")}`.trim().slice(0, 280);
  }
  return { version: v, rows, summary: summaryOf(rows) };
}

/** One line for "Last change". When it won't fit it says how many changes there were, never half a list. */
export function summaryOf(rows: Row[]): string {
  const full = rows.map((r) => `${r.what}: ${r.before} to ${r.after}`).join(". ") + ".";
  if (full.length <= 200) return full;
  const kinds = [...new Set(rows.map((r) => r.what.toLowerCase()))].join(", ");
  const short = `${rows.length} exact changes: ${kinds}.`;
  return short.length <= 200 ? short : `${rows.length} exact changes.`;
}

/** Add this change to the version's history (last 5, as before). Only the newest entry carries the settings it replaced. */
export function withRevision<T extends Plan>(original: Plan, next: T, entry: { at: string; note: string; asks: string[]; summary: string }): T {
  const older = (Array.isArray(original.revisions) ? original.revisions : []).map(({ before: _b, ...x }) => x);
  return { ...next, revisions: [...older, { ...entry, before: { ...settingsOf(original), wants: original.wants ?? null, story: original.story ?? null } }].slice(-5) };
}
const lastBefore = (v: Plan) => { const b = v.revisions?.[v.revisions.length - 1]?.before; return b && typeof b === "object" && !Array.isArray(b) ? b as Partial<Plan> : null; };
export const canPutBack = (v: Plan) => !!lastBefore(v);
/** The version with the settings it had before its last change. Putting back is itself a change, so it can be undone too. */
export function putBack<T extends Plan>(v: T): { version: T; summary: string } {
  const before = lastBefore(v);
  if (!before) stop("There are no earlier settings saved for this version.");
  const next = structuredClone(v) as Record<string, unknown>;
  for (const k of SETTINGS) delete next[k];
  // Settings saved before these two could change say nothing about them, so they stay.
  for (const k of ["wants", "story"] as const) if (k in before!) { if (before![k]) next[k] = structuredClone(before![k]); else delete next[k]; }
  return { version: { ...next, ...settingsOf(before as Plan) } as T, summary: "Put back the settings from before the last change." };
}
const PARTS: [string, (keyof Plan)[]][] = [["opening", ["hookFx", "hookWord"]], ["color", ["color"]], ["captions", ["captionStyle"]], ["pace", ["pacing"]], ["transitions", ["transitions"]],
  ["movement", ["motion"]], ["sound", ["sound"]], ["graphics", ["visuals", "moments"]], ["timed edits", ["edits"]], ["animations", ["animations"]]];
/** What differs between two versions, in plain words. A reworded reason on a timed item is no difference: it never shows in the video. */
export function changedParts(a: Plan, b: Plan): string[] {
  const bare = (x: unknown) => Array.isArray(x) ? x.map((e) => e && typeof e === "object" ? { ...e, why: undefined } : e) : x;
  const recipe = Object.keys(NAMES).filter((k) => !same(a.recipe?.[k as keyof Recipe], b.recipe?.[k as keyof Recipe])).map((k) => NAMES[k].toLowerCase());
  return [...new Set([...recipe, ...PARTS.filter(([, keys]) => keys.some((k) => !same(bare(a[k]), bare(b[k])))).map(([name]) => name)])];
}
/** For prompts: the history without the saved settings, so it can't crowd out the plan itself. */
export const slim = <T extends Plan>(v: T): T => Array.isArray(v.revisions) ? { ...v, revisions: v.revisions.map(({ before: _b, ...x }) => x) } : v;
