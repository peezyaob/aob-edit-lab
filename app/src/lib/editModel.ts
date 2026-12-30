// Studio edit model (batch 2). One versioned, validated, local edit list per draft.
// - Time is integer ticks at TB ticks per second (a rational timebase). Frames are only
//   computed when exporting (quantize once).
// - Every interval is half-open: [in, out). A clip shows source ticks in <= t < out.
// - Clips carry stable ids. Source time (in/out) is separate from sequence time, which is
//   derived from clip order.
// - Unknown fields from older or newer drafts are kept in `extra` and written back.
// Nothing here touches the network or the database.

import { REEL_FX_IDS } from "./reelfxIds.ts";

export const TB = 120000; // divisible by 24, 25, 30, 48, 50, 60 and 120 fps
export const SCHEMA = 1;

export type Ticks = number;
export const TRANSITIONS = ["cut", "dip", "flash", "zoom"] as const;
export type Into = typeof TRANSITIONS[number];
export type Clip = { id: string; in: Ticks; out: Ticks; fx?: ClipFx; locked?: boolean; into?: Into; speed?: number;
  ramp?: Pace[]; // a speed that changes. Set: used instead of speed
  dissolve?: Ticks; // the wanted length of a dissolve from the clip before. `dissolveAt` says how much of it there is footage for
  media?: string; mediaLen?: Ticks; name?: string }; // not set: cut from the main file. Set: its own file, kept on this device (see media.ts)

/** One point of a speed curve: at SOURCE time t the clip plays at v. Between points the speed changes evenly along the
 *  footage; before the first and after the last it holds. Source time means a trim or split never moves the curve. */
export type Pace = { t: Ticks; v: number };
export const RAMP_MOST = 8; // how many the screen lets him add. A clip made longer gains one at each end, so a draft may hold more

// Batch 3 creative settings. All optional: a clip without fx plays exactly as the render.
// Keyframes are stored in SOURCE time, so trims and splits never move them on the picture.
export type Key = { t: Ticks; s: number; x: number; y: number; o: number }; // scale, offset x/y (fraction of frame), opacity
export type ClipFx = {
  fit?: "fit" | "fill"; focalX?: number; focalY?: number;
  keys?: Key[]; ease?: "linear" | "ease";
  gain?: number; mute?: boolean; fadeIn?: Ticks; fadeOut?: Ticks;
  look?: "original" | "mono" | "grade"; amount?: number; color?: ColorSet;
  curve?: Curves; tone?: { s?: Tone; m?: Tone; h?: Tone }; lut?: { id: string; name: string }; lutAmount?: number;
};
/** Tone curves: the height (0..1) of five evenly spaced points, dark to light. m is every color at once. */
export type Curves = { m?: number[]; r?: number[]; g?: number[]; b?: number[] };
/** Color balance of one zone: a spot on a color wheel, and its brightness. Each -1 to 1. */
export type Tone = { x?: number; y?: number; l?: number };
/** Hand color settings, each -1 to 1 with 0 meaning untouched. */
export const COLOR_KEYS = ["exposure", "contrast", "saturation", "temp", "tint", "highlights", "shadows"] as const;
export type ColorSet = Partial<Record<typeof COLOR_KEYS[number], number>>;

// Layers sit on top of the main footage. Their times are SEQUENCE time (where they show in the
// edit). When the footage under them is cut or moved, `reanchor` keeps them on the same moment.
export const LAYER_KINDS = ["text", "graphic", "broll", "effect", "voice", "music", "sfx"] as const;
export type LayerKind = typeof LAYER_KINDS[number];
export const EFFECTS = ["zoom", "shake", "flash", "mono", "vignette", "grain", "glitch", "leak", "bars"] as const;
export type Effect = typeof EFFECTS[number];
export const SHAPES = ["image", "box", "ring", "arrow", "bar", "progress"] as const;
export type Shape = typeof SHAPES[number];
export const ANIMS = ["none", "fade", "pop", "slide", "type"] as const;
export type Anim = typeof ANIMS[number];
export type Layer = {
  id: string; kind: LayerKind; start: Ticks; end: Ticks; name?: string; hidden?: boolean; locked?: boolean;
  x?: number; y?: number; s?: number; o?: number; rot?: number; keys?: Key[]; ease?: "linear" | "ease"; // keys count from the layer's start
  text?: string; font?: "display" | "body" | "mono"; size?: number; color?: string; bg?: "none" | "box" | "outline"; animIn?: Anim; animOut?: Anim;
  shape?: Shape;
  media?: string; mediaIn?: Ticks; mediaLen?: Ticks; still?: boolean; // a file kept on this device (see media.ts)
  effect?: string; amount?: number; // one of EFFECTS, or an id from reelfx.ts (those may also use text, color, x and y)
  gain?: number; fadeIn?: Ticks; fadeOut?: Ticks; duck?: number;
  master?: boolean; // music only: the song the edit runs on. It starts at 0, and the edit is as long as it is.
};
export type Marker = { id: string; t: Ticks; label?: string; beat?: boolean };
export const CANVASES = { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080], "16:9": [1920, 1080] } as const;
export type CanvasShape = keyof typeof CANVASES;
export type CapStyle = { size: number; anchor: number; bg: boolean; emphasis: string; lines: 1 | 2; words?: boolean };
export const CAP_DEFAULT: CapStyle = { size: 1, anchor: 0.72, bg: true, emphasis: "#C9AA62", lines: 2 };
export const LOOKS = ["original", "mono", "grade"] as const;
export const DIP: Ticks = 30000; // a dip to black lasts 0.25 s and never changes the total length
export type Cue = { id: string; start: Ticks; end: Ticks; text: string };
export type Base = { kind: "render" | "source"; url: string; duration: Ticks; fps: number; label: string };
export type EditDoc = {
  schema: number;
  id: string;
  videoId: string;
  versionIndex: number;
  renderId: string;
  base: Base;
  clips: Clip[];
  captions: Cue[]; // in base (source) time; mapped through the edit for display/export
  capStyle?: CapStyle;
  layers?: Layer[]; // drawn in order: later ones are on top
  markers?: Marker[];
  canvas?: CanvasShape; // not set: follows the footage
  sync?: Record<string, Ticks>; // takes lined up with the song: file ("" is the main one) to its time when the edit starts
  createdAt: string;
  updatedAt: string;
  extra: Record<string, unknown>;
};

const KNOWN = new Set(["schema", "id", "videoId", "versionIndex", "renderId", "base", "clips", "captions", "capStyle", "layers", "markers", "canvas", "sync", "createdAt", "updatedAt", "extra"]);

export const sec = (t: Ticks) => t / TB;
export const ticks = (seconds: number): Ticks => Math.round(seconds * TB);
export const frameTicks = (fps: number): Ticks => Math.round(TB / fps);
export const speedOf = (c: Clip) => c.speed || 1;
// Playing time along a speed curve, counted from its first point. Speed runs evenly along the footage between two
// points, so both directions have an exact answer and picture, captions, layers and marks can never disagree.
const legTime = (a: Pace, b: Pace, s: number) => { const m = (b.v - a.v) / (b.t - a.t); return Math.abs(b.v - a.v) < 1e-6 ? (s - a.t) / a.v : Math.log(1 + (m * (s - a.t)) / a.v) / m; };
function curveTime(r: Pace[], s: number): number {
  if (s <= r[0].t) return (s - r[0].t) / r[0].v;
  let sum = 0;
  for (let i = 1; i < r.length; i++) { if (s <= r[i].t) return sum + legTime(r[i - 1], r[i], s); sum += legTime(r[i - 1], r[i], r[i].t); }
  const z = r[r.length - 1]; return sum + (s - z.t) / z.v;
}
function curveSrc(r: Pace[], time: number): number {
  if (time <= 0) return r[0].t + time * r[0].v;
  let sum = 0;
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1], b = r[i], len = legTime(a, b, b.t), x = time - sum;
    if (x <= len) { const m = (b.v - a.v) / (b.t - a.t); return Math.abs(b.v - a.v) < 1e-6 ? a.t + x * a.v : a.t + (a.v * (Math.exp(m * x) - 1)) / m; }
    sum += len;
  }
  const z = r[r.length - 1]; return z.t + (time - sum) * z.v;
}
/** How long a clip lasts in the edit (its source length divided by its speed). */
export const clipLen = (c: Clip) => Math.max(1, Math.round(c.ramp ? curveTime(c.ramp, c.out) - curveTime(c.ramp, c.in) : (c.out - c.in) / speedOf(c)));
/** Source time at an offset into the clip, also before its start and past its end, where a dissolve plays spare footage. */
export const srcFree = (c: Clip, off: Ticks): Ticks => c.ramp ? Math.round(curveSrc(c.ramp, curveTime(c.ramp, c.in) + off)) : c.in + Math.round(off * speedOf(c));
/** Source time shown at an offset into the clip, and the reverse. */
export const srcAt = (c: Clip, off: Ticks): Ticks => Math.min(c.out - 1, srcFree(c, off));
export const offAt = (c: Clip, src: Ticks): Ticks => Math.round(c.ramp ? curveTime(c.ramp, src) - curveTime(c.ramp, c.in) : (src - c.in) / speedOf(c));
/** The speed at one source time. */
export function speedAt(c: Clip, src: Ticks): number {
  const r = c.ramp; if (!r) return speedOf(c);
  const i = r.findIndex(p => src <= p.t); if (i < 0) return r[r.length - 1].v; if (i === 0) return r[0].v;
  return r[i - 1].v + ((r[i].v - r[i - 1].v) * (src - r[i - 1].t)) / (r[i].t - r[i - 1].t);
}
/** Plays at normal speed from end to end. */
export const steady = (c: Clip) => !c.ramp && speedOf(c) === 1;
export const samePace = (a: Clip, b: Clip) => a.ramp || b.ramp ? JSON.stringify(a.ramp) === JSON.stringify(b.ramp) : speedOf(a) === speedOf(b);
/** Nothing was cut out between these two, whatever speed each plays at. */
export const joined = (a: Clip, b: Clip) => fileOf(a) === fileOf(b) && a.out === b.in;
/** The same, at the same speed: the second simply carries on where the first stopped. */
export const adjoins = (a: Clip, b: Clip) => joined(a, b) && samePace(a, b);
/** The song this edit runs on, when there is one. */
export const masterOf = (d: Pick<EditDoc, "layers">) => d.layers?.find(l => l.master && l.kind === "music");
/** How long the footage runs, and how long the edit is: with a master song, exactly as long as the song. */
export const footLen = (d: Pick<EditDoc, "clips">) => d.clips.reduce((t, c) => t + clipLen(c), 0);
export const totalLen = (d: Pick<EditDoc, "clips" | "layers">) => masterOf(d)?.end ?? footLen(d);
/** Which file a clip is cut from, and how long that file is. */
export const fileOf = (c: Pick<Clip, "media">) => c.media || "";
export const fileLen = (d: Pick<EditDoc, "base">, c: Clip): Ticks => c.media ? c.mediaLen || 0 : d.base.duration;

let counter = 0;
export function newId(prefix = "c"): string {
  counter = (counter + 1) % 1e6;
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${rnd}`;
}

export function createDoc(opts: { videoId: string; versionIndex: number; renderId: string; base: Base; captions?: { start: number; end: number; text: string }[] }): EditDoc {
  const now = new Date().toISOString();
  const doc: EditDoc = {
    schema: SCHEMA, id: newId("d"), videoId: opts.videoId, versionIndex: opts.versionIndex, renderId: opts.renderId,
    base: opts.base, clips: [{ id: newId(), in: 0, out: opts.base.duration }],
    captions: (opts.captions || []).filter(c => c && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start)
      .map(c => ({ id: newId("w"), start: ticks(c.start), end: ticks(c.end), text: String(c.text || "") })),
    createdAt: now, updatedAt: now, extra: {},
  };
  const errs = validate(doc);
  if (errs.length) throw new Error(errs[0]);
  return doc;
}

// --- validation ---------------------------------------------------------------------------
export function safeUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "blob:" || (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1"));
  } catch { return false; }
}

export function validate(d: EditDoc): string[] {
  const out: string[] = [];
  if (d.schema !== SCHEMA) out.push(`This draft was made by a different Studio version (${d.schema}). Open it in the newer Studio or start a new draft.`);
  if (!d.base || !safeUrl(d.base.url)) out.push("The video file link is missing or not a secure link. Start a new draft from the finished version.");
  if (!d.base || !(d.base.duration > 0)) out.push("The video's length is unknown. Wait for the video to load and try again.");
  if (!d.base || !(d.base.fps > 0 && d.base.fps <= 120)) out.push("The video's frame rate is not supported.");
  if (!Array.isArray(d.clips) || !d.clips.length) out.push("The timeline is empty. Undo, or start a new draft.");
  const seen = new Set<string>();
  const minLen = d.base?.fps ? frameTicks(d.base.fps) : 1;
  for (const c of d.clips || []) {
    if (!c || typeof c.id !== "string" || !c.id) { out.push("A clip has no id. Start a new draft."); continue; }
    if (seen.has(c.id)) out.push("Two clips share an id. Start a new draft."); seen.add(c.id);
    if (!Number.isInteger(c.in) || !Number.isInteger(c.out)) out.push("A clip has broken timing. Undo the last change.");
    else if (c.in < 0 || c.out > fileLen(d, c) || c.out - c.in < minLen) out.push("A clip is outside the video or shorter than one frame. Undo the last change.");
    if (c.fx) out.push(...fxProblems(c.fx));
    if (c.media !== undefined && (typeof c.media !== "string" || !c.media || !Number.isInteger(c.mediaLen))) out.push("An added clip can't be read. Undo the last change.");
    if (c.into && !(TRANSITIONS as readonly string[]).includes(c.into)) out.push("A transition isn't supported. Use a cut, dip, flash or zoom.");
    if (!inRange(c.speed, 0.25, 4) || c.speed === 0) out.push("Speed must be between 0.25x and 4x.");
    if (c.ramp !== undefined) { const e = rampProblem(c.ramp); if (e) out.push(e); }
    if (c.dissolve !== undefined && (!Number.isInteger(c.dissolve) || !inRange(c.dissolve, 0, TB * 5))) out.push("A dissolve can be up to 5 seconds.");
  }
  if (d.canvas && !(d.canvas in CANVASES)) out.push("That canvas shape isn't supported.");
  if (d.layers !== undefined) {
    if (!Array.isArray(d.layers)) out.push("The layers in this draft can't be read.");
    else for (const l of d.layers) {
      const e = layerProblem(l);
      if (e) { out.push(e); continue; }
      if (seen.has(l.id)) out.push("Two items share an id. Undo the last change."); seen.add(l.id);
    }
  }
  if (Array.isArray(d.layers) && d.layers.filter(l => l?.master).length > 1) out.push("Only one song can be the master track.");
  if (d.sync !== undefined && (!d.sync || typeof d.sync !== "object" || Object.values(d.sync).some(v => !Number.isInteger(v)))) out.push("A lined-up clip has broken timing. Undo the last change.");
  if (d.markers !== undefined && (!Array.isArray(d.markers) || d.markers.some(m => !m || !Number.isInteger(m.t) || m.t < 0))) out.push("A marker has broken timing.");
  return out;
}

const inRange = (v: unknown, lo: number, hi: number) => v === undefined || (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi);
export function rampProblem(r: unknown): string {
  if (!Array.isArray(r) || r.length < 2 || r.length > 64 || r.some((p, i) => !p || !Number.isInteger(p.t) || typeof p.v !== "number" || (i > 0 && p.t <= r[i - 1].t))) return "A speed curve can't be read. Set that clip back to one speed.";
  return r.every(p => inRange(p.v, 0.25, 4)) ? "" : "Speed must be between 0.25x and 4x.";
}
export function layerProblem(l: Layer): string {
  if (!l || typeof l.id !== "string" || !l.id || !(LAYER_KINDS as readonly string[]).includes(l.kind)) return "A layer in this draft can't be read.";
  if (!Number.isInteger(l.start) || !Number.isInteger(l.end) || l.start < 0 || l.end <= l.start) return "A layer has broken timing. Undo the last change.";
  if (l.kind === "effect" && !(EFFECTS as readonly string[]).includes(l.effect || "") && !REEL_FX_IDS.has(l.effect || "")) return "That effect isn't available.";
  if (l.kind === "graphic" && !(SHAPES as readonly string[]).includes(l.shape || "")) return "That graphic isn't available.";
  if ((["broll", "voice", "music", "sfx"].includes(l.kind) || l.shape === "image") && !l.media) return "A layer is missing its file.";
  if (l.text !== undefined && (typeof l.text !== "string" || l.text.length > 300)) return "Text can be up to 300 characters.";
  if (!inRange(l.x, -0.5, 1.5) || !inRange(l.y, -0.5, 1.5) || !inRange(l.s, 0.05, 6) || !inRange(l.o, 0, 1) || !inRange(l.rot, -360, 360) || !inRange(l.size, 0.02, 0.4))
    return "A layer's position or size is out of range.";
  if (!inRange(l.gain, 0, 2) || !inRange(l.duck, 0, 1) || !inRange(l.amount, 0, 1) || !inRange(l.fadeIn, 0, TB * 30) || !inRange(l.fadeOut, 0, TB * 30)) return "A layer setting is out of range.";
  if (l.master && (l.kind !== "music" || l.start !== 0)) return "The master song has to start with the edit. Undo the last change.";
  if (l.mediaIn !== undefined && (!Number.isInteger(l.mediaIn) || l.mediaIn < 0)) return "A layer has broken timing. Undo the last change.";
  return "";
}
export function fxProblems(f: ClipFx): string[] {
  const out: string[] = [];
  if (f.fit && f.fit !== "fit" && f.fit !== "fill") out.push("Frame must be Fit or Fill.");
  if (!inRange(f.focalX, 0, 1) || !inRange(f.focalY, 0, 1)) out.push("The focal point is outside the frame.");
  if (!inRange(f.gain, 0, 2)) out.push("Clip volume must be between 0 and 2.");
  if (!inRange(f.amount, 0, 1)) out.push("Look strength must be between 0 and 100%.");
  if (f.look && !(LOOKS as readonly string[]).includes(f.look)) out.push(`The look "${f.look}" isn't available.`);
  if (!inRange(f.fadeIn, 0, TB * 10) || !inRange(f.fadeOut, 0, TB * 10)) out.push("Fades must be 0 to 10 seconds.");
  for (const k of COLOR_KEYS) if (!inRange(f.color?.[k], -1, 1)) { out.push("A color setting is out of range."); break; }
  for (const k of ["m", "r", "g", "b"] as const) { const p = f.curve?.[k]; if (p !== undefined && (!Array.isArray(p) || p.length !== 5 || p.some(v => typeof v !== "number" || !inRange(v, 0, 1)))) { out.push("A tone curve can't be read. Reset the color on that clip."); break; } }
  for (const k of ["s", "m", "h"] as const) { const z = f.tone?.[k]; if (z && (!inRange(z.x, -1, 1) || !inRange(z.y, -1, 1) || !inRange(z.l, -1, 1))) { out.push("A color balance setting is out of range."); break; } }
  if (!inRange(f.lutAmount, 0, 1) || (f.lut && (typeof f.lut.id !== "string" || !f.lut.id))) out.push("The LUT on a clip can't be read. Remove it.");
  for (const k of f.keys || []) if (!inRange(k.s, 0.5, 4) || !inRange(k.x, -1, 1) || !inRange(k.y, -1, 1) || !inRange(k.o, 0, 1) || !Number.isInteger(k.t))
    { out.push("A motion keyframe is out of range. Reset Motion on that clip."); break; }
  return out;
}

// --- keyframes -----------------------------------------------------------------------------
export const BASE_KEY = { s: 1, x: 0, y: 0, o: 1 };
const easeFn = (e: ClipFx["ease"], p: number) => e === "ease" ? p * p * (3 - 2 * p) : p;
/** Value of the motion at source time t (holds the first/last key outside the keyed range). */
export function sampleKeys(fx: ClipFx | undefined, t: Ticks): { s: number; x: number; y: number; o: number } {
  const k = (fx?.keys || []).slice().sort((a, b) => a.t - b.t);
  if (!k.length) return { ...BASE_KEY };
  if (t <= k[0].t) return { s: k[0].s, x: k[0].x, y: k[0].y, o: k[0].o };
  for (let i = 1; i < k.length; i++) if (t <= k[i].t) {
    const a = k[i - 1], b = k[i], p = easeFn(fx?.ease, (t - a.t) / Math.max(1, b.t - a.t));
    return { s: a.s + (b.s - a.s) * p, x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, o: a.o + (b.o - a.o) * p };
  }
  const z = k[k.length - 1]; return { s: z.s, x: z.x, y: z.y, o: z.o };
}
/** A split keeps the whole key list on both halves. Keys are in source time, so each half
 *  samples the same curve: the picture at the cut and everywhere else is unchanged. */
function cutKeys(fx: ClipFx | undefined): ClipFx | undefined {
  return fx ? { ...fx, keys: fx.keys?.map(k => ({ ...k })) } : undefined;
}
/** Set the motion value at one source time (adds a key there if needed, keeping the curve elsewhere). */
export function keyAt(fx: ClipFx | undefined, t: Ticks, patch: Partial<Omit<Key, "t">>): Key[] {
  const keys = (fx?.keys || []).map(k => ({ ...k })).sort((a, b) => a.t - b.t);
  let k = keys.find(x => x.t === t);
  if (!k) { k = { t, ...sampleKeys(fx, t) }; keys.push(k); keys.sort((a, b) => a.t - b.t); }
  Object.assign(k, patch);
  return keys;
}

// --- parse / serialize (unknown fields kept) -----------------------------------------------
export function parseDoc(json: unknown): { doc?: EditDoc; error?: string } {
  if (!json || typeof json !== "object") return { error: "This draft can't be read." };
  const raw = json as Record<string, unknown>;
  const extra: Record<string, unknown> = { ...(raw.extra && typeof raw.extra === "object" ? raw.extra as Record<string, unknown> : {}) };
  for (const k of Object.keys(raw)) if (!KNOWN.has(k)) extra[k] = raw[k];
  const doc = { ...(raw as unknown as EditDoc), extra };
  for (const k of Object.keys(extra)) delete (doc as unknown as Record<string, unknown>)[k];
  const errs = validate(doc);
  return errs.length ? { error: errs[0] } : { doc };
}

export function serialize(d: EditDoc): string {
  const { extra, ...known } = d;
  return JSON.stringify({ ...extra, ...known, extra: {} }, null, 1);
}

// --- sequence <-> source mapping -----------------------------------------------------------
export type Located = { index: number; clip: Clip; seqStart: Ticks; offset: Ticks };

/** Which clip plays at sequence time t (half-open). Nothing plays where a song runs on past the footage. The end of the timeline maps to the last frame. */
export function locate(d: EditDoc, t: Ticks): Located | null {
  let start = 0;
  for (let i = 0; i < d.clips.length; i++) {
    const c = d.clips[i], len = clipLen(c);
    if (t >= start && t < start + len) return { index: i, clip: c, seqStart: start, offset: t - start };
    start += len;
  }
  if (d.clips.length && t === start && totalLen(d) <= start) {
    const i = d.clips.length - 1, c = d.clips[i];
    return { index: i, clip: c, seqStart: start - clipLen(c), offset: clipLen(c) - 1 };
  }
  return null;
}
export const seqToSource = (d: EditDoc, t: Ticks): Ticks | null => { const l = locate(d, t); return l ? srcAt(l.clip, l.offset) : null; };
export function clipStart(d: EditDoc, id: string): Ticks | null {
  let s = 0;
  for (const c of d.clips) { if (c.id === id) return s; s += clipLen(c); }
  return null;
}

/** Puts a file back that went missing: everything that used `old` uses `to`, in one step. */
export function relink(d: EditDoc, old: string, to: string): EditDoc {
  const { [old]: at, ...sync } = d.sync || {};
  return { ...d, clips: d.clips.map(c => { const n = c.media === old ? { ...c, media: to } : c; return n.fx?.lut?.id === old ? { ...n, fx: { ...n.fx, lut: { ...n.fx.lut, id: to } } } : n; }),
    ...(d.layers ? { layers: d.layers.map(l => l.media === old ? { ...l, media: to } : l) } : {}), ...(at !== undefined ? { sync: { ...sync, [to]: at } } : {}), updatedAt: new Date().toISOString() };
}
/** How long the edit says an added file is, in seconds. 0 for a photo, null when nothing says. */
export function lengthOf(d: EditDoc, media: string): number | null {
  const c = d.clips.find(x => x.media === media), l = d.layers?.find(x => x.media === media), len = c?.mediaLen || l?.mediaLen;
  return len ? sec(len) : l?.still ? 0 : null;
}

// --- dissolves -----------------------------------------------------------------------------
// The cut stays exactly where it is. Around it both clips play at once: the one before runs on past its end and the
// one after starts early, each on footage that was trimmed off. So nothing in the edit moves and it stays as long as
// it was. It sits half on each side of the cut, and leans to one side when the other has no footage to spare. A clip
// gives at most half of itself, and a little less when it has one on each side, so the phone can get the next clip ready in between. When both come from one file with a piece cut out
// between them, each plays only that piece: running on into the other clip would show, and say, the same thing twice.
export const DISSOLVE = { least: TB / 10, usual: TB / 2, most: TB * 2 } as const;
const APART = TB / 4; // the least time between two dissolves in one clip
const SPARE = TB / 15; // the last two frames of a file are left alone: some phones never show them
export type Dissolve = { before: Ticks; after: Ticks; want: Ticks; why?: "first" | "same" | "none" | "short"; short?: boolean }; // short: it is a short clip that holds it back, not the footage
/** What a dissolve of `want` into clip i would really get: its time before and after the cut. */
export function dissolveFor(d: Pick<EditDoc, "clips" | "base">, i: number, want: Ticks): Dissolve {
  const b = d.clips[i], a = d.clips[i - 1], none = (why: Dissolve["why"]) => ({ before: 0, after: 0, want, why });
  if (!a || !b) return none("first");
  if (joined(a, b)) return none("same");
  const hole = fileOf(a) === fileOf(b) && a.out < b.in ? b.in - a.out : Infinity;
  const early = Math.max(0, -offAt(b, Math.max(0, b.in - hole))); // spare footage before the second clip
  const late = Math.max(0, offAt(a, Math.min(fileLen(d, a) - SPARE, a.out + hole)) - clipLen(a)); // and after the first
  const share = (e: Ticks, l: Ticks): [Ticks, Ticks] => { const half = Math.min(e, Math.floor(want / 2)), after = Math.min(l, want - half); return [Math.min(e, want - after), after]; };
  const most = (c: Clip, other: unknown) => Math.max(0, Math.floor((clipLen(c) - (other ? APART : 0)) / 2));
  const [before, after] = share(Math.min(early, most(a, i > 1 && a.dissolve)), Math.min(late, most(b, d.clips[i + 1]?.dissolve))), [x, y] = share(early, late);
  if (before + after < DISSOLVE.least) return none(x + y < DISSOLVE.least ? "none" : "short");
  return { before, after, want, ...(x + y > before + after ? { short: true } : {}) };
}
export const dissolveAt = (d: Pick<EditDoc, "clips" | "base">, i: number): Dissolve | null => { const w = d.clips[i]?.dissolve; return w ? dissolveFor(d, i, w) : null; };
/** The second clip on screen at t, if a dissolve is running: which one, how far into it (below 0: before its start,
 *  past its length: after its end), whether it is the one leaving, and how far the dissolve has got (0 to 1). */
export type Crossing = { index: number; clip: Clip; off: Ticks; leaving: boolean; p: number };
export function crossing(d: Pick<EditDoc, "clips" | "base">, l: Located | null): Crossing | null {
  if (!l) return null;
  const into = dissolveAt(d, l.index);
  if (into && l.offset < into.after) { const a = d.clips[l.index - 1]; return { index: l.index - 1, clip: a, off: clipLen(a) + l.offset, leaving: true, p: (into.before + l.offset) / (into.before + into.after) }; }
  const out = dissolveAt(d, l.index + 1), left = clipLen(l.clip) - l.offset;
  return out && left <= out.before ? { index: l.index + 1, clip: d.clips[l.index + 1], off: -left, leaving: false, p: (out.before - left) / (out.before + out.after) } : null;
}

/** A caption where it shows in the edit. p0 to p1 is the part of the phrase (0..1) said in that stretch. */
export type SeqCue = { id: string; start: Ticks; end: Ticks; text: string; p0: number; p1: number };
/** Captions mapped through trims, splits and reorders into sequence time. A cue that spans a
 *  cut is split; parts that were trimmed away are dropped. */
export function mapCues(d: EditDoc): SeqCue[] {
  const out: SeqCue[] = [];
  let seq = 0;
  for (const c of d.clips) {
    if (!c.media) for (const q of d.captions) { // captions are timed to the main file
      const a = Math.max(q.start, c.in), b = Math.min(q.end, c.out);
      if (b > a) out.push({ id: q.id, start: seq + offAt(c, a), end: seq + offAt(c, b), text: q.text, p0: (a - q.start) / (q.end - q.start), p1: (b - q.start) / (q.end - q.start) });
    }
    seq += clipLen(c);
  }
  return out.sort((x, y) => x.start - y.start);
}
/** The same captions with the pieces of a phrase joined again where nothing was cut between them. */
export function phrases(d: EditDoc): SeqCue[] {
  const out: SeqCue[] = [], last = new Map<string, SeqCue>();
  for (const q of mapCues(d)) {
    const p = last.get(q.id);
    if (p && p.end === q.start && p.p1 === q.p0) { p.end = q.end; p.p1 = q.p1; } else { out.push(q); last.set(q.id, q); }
  }
  return out;
}

// --- edits (pure; each returns a new doc or an error message) ------------------------------
type Result = { doc: EditDoc } | { error: string };
/** Replace the main clips, keeping every layer and marker on the footage it was placed over. */
export function withClips(d: EditDoc, clips: Clip[]): EditDoc {
  const next: EditDoc = { ...d, clips, updatedAt: new Date().toISOString() };
  const map = anchor(d, next);
  if (d.layers?.length) next.layers = d.layers.map(l => {
    if (l.kind === "music") return l; // music runs on the edit's own clock
    const start = map(l.start);
    return start === l.start ? l : { ...l, start, end: start + (l.end - l.start) };
  });
  if (d.markers?.length) next.markers = d.markers.map(m => m.beat ? m : { ...m, t: map(m.t) });
  return next;
}
function anchor(before: EditDoc, after: EditDoc) {
  const known = new Set(before.clips.map(c => c.id)), total = totalLen(after);
  return (t: Ticks): Ticks => {
    const l = locate(before, t);
    if (!l) return t;
    const src = srcAt(l.clip, l.offset);
    const holds = (c: Clip) => fileOf(c) === fileOf(l.clip) && src >= c.in && src < c.out;
    const same = after.clips.find(c => c.id === l.clip.id);
    const hit = same && holds(same) ? same : after.clips.find(c => !known.has(c.id) && holds(c));
    if (hit) return clipStart(after, hit.id)! + (hit.id === l.clip.id && hit.in === l.clip.in && samePace(hit, l.clip) ? l.offset : offAt(hit, src));
    if (same) return clipStart(after, same.id)! + (src < same.in ? 0 : clipLen(same) - 1); // that moment was trimmed off
    return Math.max(0, Math.min(t, total - 1)); // its clip was deleted
  };
}
const touch = withClips;
const check = (d: EditDoc): Result => { const e = validate(d); return e.length ? { error: e[0] } : { doc: d }; };

export function split(d: EditDoc, t: Ticks): Result {
  const l = locate(d, t);
  const min = frameTicks(d.base.fps);
  if (!l || l.offset < min || clipLen(l.clip) - l.offset < min) return { error: "Move the playhead at least one frame inside a clip to split it." };
  const at = srcAt(l.clip, l.offset);
  const clips = d.clips.slice();
  if (l.clip.locked) return { error: "That clip is locked. Unlock it to split it." };
  const { fx, dissolve, ...rest } = l.clip;
  const left: Clip = { ...rest, ...(dissolve ? { dissolve } : {}), out: at }, right: Clip = { ...rest, id: newId(), in: at, into: "cut" };
  if (fx) { left.fx = cutKeys({ ...fx, fadeOut: 0 }); right.fx = cutKeys({ ...fx, fadeIn: 0 }); }
  clips.splice(l.index, 1, left, right);
  return check(touch(d, clips));
}

export function trim(d: EditDoc, id: string, edge: "in" | "out", sourceTick: Ticks): Result {
  const i = d.clips.findIndex(c => c.id === id);
  if (i < 0) return { error: "That clip is no longer on the timeline." };
  const c = d.clips[i], min = frameTicks(d.base.fps);
  if (c.locked) return { error: "That clip is locked. Unlock it to trim it." };
  const t = Math.round(sourceTick);
  const next = edge === "in" ? { ...c, in: Math.max(0, Math.min(t, c.out - min)) } : { ...c, out: Math.min(fileLen(d, c), Math.max(t, c.in + min)) };
  const clips = d.clips.slice(); clips[i] = next;
  return check(touch(d, clips));
}

/** A second copy of a clip, right after the first. */
export function duplicate(d: EditDoc, id: string): Result {
  const i = d.clips.findIndex(c => c.id === id);
  if (i < 0) return { error: "That clip is no longer on the timeline." };
  const { dissolve: _d, ...copy } = d.clips[i], clips = d.clips.slice(); clips.splice(i + 1, 0, { ...copy, id: newId(), into: "cut", locked: false });
  return check(touch(d, clips));
}
export function setSpeed(d: EditDoc, ids: string[] | "all", speed: number): Result {
  const hit = (c: Clip) => (ids === "all" || ids.includes(c.id)) && !c.locked;
  if (!d.clips.some(hit)) return { error: "Those clips are locked. Unlock them first." };
  return check(touch(d, d.clips.map(c => { if (!hit(c)) return c; const { speed: _s, ramp: _r, ...rest } = c; return speed === 1 ? rest : { ...rest, speed }; })));
}
/** Ready-made speed curves: how far through the clip's footage (0 to 1), and the speed there. */
export const RAMPS = { up: [[0, 1], [0.35, 1], [0.65, 2], [1, 2]], down: [[0, 1], [0.35, 1], [0.65, 0.5], [1, 0.5]], middle: [[0, 1], [0.25, 1], [0.4, 0.5], [0.6, 0.5], [0.75, 1], [1, 1]] } as const;
export type RampKind = keyof typeof RAMPS;
export const rampPreset = (c: Clip, kind: RampKind): Pace[] => RAMPS[kind].map(([p, v]) => ({ t: c.in + Math.round((c.out - c.in) * p), v }));
/** The curve as this clip plays it: a point at each end, and the ones between. */
export function rampPoints(c: Clip): Pace[] {
  const inside = (c.ramp || []).filter(p => p.t > c.in && p.t < c.out);
  return [{ t: c.in, v: speedAt(c, c.in) }, ...inside, { t: c.out, v: speedAt(c, c.out) }];
}
/** Give clips a speed curve: a ready-made one, or points for one clip. */
export function setRamp(d: EditDoc, ids: string[] | "all", to: RampKind | Pace[]): Result {
  const hit = (c: Clip) => (ids === "all" || ids.includes(c.id)) && !c.locked;
  if (!d.clips.some(hit)) return { error: "Those clips are locked. Unlock them first." };
  return check(touch(d, d.clips.map(c => { if (!hit(c)) return c; const { speed: _s, ...rest } = c; return { ...rest, ramp: typeof to === "string" ? rampPreset(c, to) : to }; })));
}
/** Dissolve into a clip from the one before it, or null for a plain cut. */
export function setDissolve(d: EditDoc, id: string, len: Ticks | null): Result {
  const i = d.clips.findIndex(c => c.id === id), c = d.clips[i];
  if (!c) return { error: "That clip is no longer on the timeline." };
  if (c.locked) return { error: "That clip is locked. Unlock it to change it." };
  const { dissolve: _d, ...rest } = c, want = len === null ? 0 : Math.max(DISSOLVE.least, Math.min(DISSOLVE.most, Math.round(len)));
  if (want) { const why = dissolveFor(d, i, want).why; if (why) return { error: NO_DISSOLVE[why] }; }
  return check(touch(d, d.clips.map(x => x === c ? want ? { ...rest, into: "cut" as const, dissolve: want } : rest : x)));
}
export const NO_DISSOLVE = {
  first: "A dissolve needs a clip before this one.",
  same: "Nothing was cut out between these two clips, so a dissolve would show the same picture twice. Trim one of them first.",
  short: "One of these two clips is too short for a dissolve. Make it longer first.",
  none: "There's no spare footage on either side of this cut. Trim about half a second off one of the clips first, then add the dissolve.",
};
/** Take a stretch of the edit out. */
export function cutOut(d: EditDoc, from: Ticks, to: Ticks): Result {
  const min = frameTicks(d.base.fps), clips: Clip[] = []; let s = 0, gone = false;
  for (const c of d.clips) {
    const len = clipLen(c), a = Math.max(0, from - s), b = Math.min(len, to - s); s += len;
    if (b <= a) { clips.push(c); continue; }
    if (c.locked) return { error: "Part of that stretch is locked. Unlock it to cut it out." };
    gone = true; const { fx, dissolve: _d, ...rest } = c, head = a >= min, tail = len - b >= min;
    if (head) clips.push({ ...c, out: srcAt(c, a), ...(fx ? { fx: { ...fx, fadeOut: 0 } } : {}) });
    if (tail) clips.push({ ...rest, in: srcAt(c, b), into: "cut", ...(head ? { id: newId() } : {}), ...(fx ? { fx: { ...fx, fadeIn: 0 } } : {}) });
  }
  if (!gone) return { error: "That stretch is no longer in the edit." };
  if (!clips.length) return { error: "That is the whole edit. Pick a shorter stretch." };
  return check(touch(d, clips));
}
/** Cuts out everything but the stretch. One result, so one undo. */
export function keepOnly(d: EditDoc, from: Ticks, to: Ticks): Result {
  if (masterOf(d)) return { error: "The song sets this edit's length, so the rest can't be cut away. Tap Stop using as master first." };
  let e = d; const end = footLen(d);
  for (const [a, b] of [[to, end], [0, from]]) if (b - a >= frameTicks(d.base.fps)) { const r = cutOut(e, a, b); if ("error" in r) return r; e = r.doc; }
  return e === d ? { error: "That is already the whole edit." } : { doc: e };
}
/** Where a stretch of the main file shows in the edit. When cuts split it up, the longest unbroken part. */
export function stretchIn(d: EditDoc, from: Ticks, to: Ticks): [Ticks, Ticks] | null {
  let s = 0; const runs: [Ticks, Ticks][] = [];
  for (const c of d.clips) {
    const a = Math.max(from, c.in), b = Math.min(to, c.out), last = runs[runs.length - 1];
    if (!c.media && b > a) { const x = s + offAt(c, a), y = s + offAt(c, b); if (last && last[1] === x) last[1] = y; else runs.push([x, y]); }
    s += clipLen(c);
  }
  return runs.reduce<[Ticks, Ticks] | null>((m, r) => !m || r[1] - r[0] > m[1] - m[0] ? r : m, null);
}
/** Where a moment of the main file shows in the edit. If it was cut out, the first moment kept after it, or else the last one before it. */
export function momentIn(d: EditDoc, src: Ticks): Ticks {
  let s = 0, next = -1, near = Infinity, last = 0, end = -1;
  for (const c of d.clips) { if (!c.media) { if (src >= c.in && src < c.out) return s + offAt(c, src); if (c.in > src && c.in < near) { near = c.in; next = s; } if (c.out <= src && c.out > end) { end = c.out; last = s + clipLen(c) - 1; } } s += clipLen(c); }
  return next < 0 ? last : next;
}
/** Change the words of one caption. Timing stays put. */
export function setCue(d: EditDoc, id: string, text: string | null): Result {
  if (!d.captions.some(q => q.id === id)) return { error: "That caption is no longer in this draft." };
  return check({ ...d, captions: text === null ? d.captions.filter(q => q.id !== id) : d.captions.map(q => q.id === id ? { ...q, text } : q), updatedAt: new Date().toISOString() });
}

export function move(d: EditDoc, id: string, to: number): Result {
  const i = d.clips.findIndex(c => c.id === id);
  if (i < 0) return { error: "That clip is no longer on the timeline." };
  const clips = d.clips.slice(); const [c] = clips.splice(i, 1);
  clips.splice(Math.max(0, Math.min(to, clips.length)), 0, c);
  return check(touch(d, clips));
}

export function remove(d: EditDoc, id: string): Result {
  if (d.clips.length <= 1) return { error: "This is the only clip. Trim it instead of deleting it." };
  if (d.clips.find(c => c.id === id)?.locked) return { error: "That clip is locked. Unlock it to delete it." };
  const clips = d.clips.filter(c => c.id !== id);
  if (clips.length === d.clips.length) return { error: "That clip is no longer on the timeline." };
  return check(touch(d, clips));
}

/** Change creative settings on some clips (or all). Locked clips are skipped, never changed. */
export function setFx(d: EditDoc, ids: string[] | "all", patch: Partial<ClipFx> | null, extra?: Partial<Pick<Clip, "into" | "locked" | "dissolve">>): Result {
  let touched = 0;
  const clips = d.clips.map(c => {
    if (ids !== "all" && !ids.includes(c.id)) return c;
    if (c.locked && !(extra && "locked" in extra)) return c;
    touched++;
    const next: Clip = { ...c, ...(extra || {}) };
    if (patch === null) delete next.fx; else next.fx = { ...(c.fx || {}), ...patch };
    return next;
  });
  if (!touched) return { error: "Those clips are locked. Unlock them first." };
  return check(touch(d, clips));
}
export function setCapStyle(d: EditDoc, patch: Partial<CapStyle> | null): Result {
  const capStyle = patch === null ? undefined : { ...(d.capStyle || CAP_DEFAULT), ...patch };
  if (capStyle && (!inRange(capStyle.size, 0.6, 1.8) || !inRange(capStyle.anchor, 0.1, 0.9))) return { error: "Caption size or position is out of range." };
  return check({ ...d, capStyle, updatedAt: new Date().toISOString() });
}
/** Motion presets from the brief: push in, pull out, pan. Keys at the clip's in and out. */
export function motionPreset(c: Clip, kind: "none" | "push" | "pull" | "pan-left" | "pan-right"): Key[] | undefined {
  const a = { t: c.in, ...BASE_KEY }, b = { t: c.out, ...BASE_KEY };
  if (kind === "push") return [a, { ...b, s: 1.15 }];
  if (kind === "pull") return [{ ...a, s: 1.15 }, b];
  if (kind === "pan-left") return [{ ...a, s: 1.15, x: 0.06 }, { ...b, s: 1.15, x: -0.06 }];
  if (kind === "pan-right") return [{ ...a, s: 1.15, x: -0.06 }, { ...b, s: 1.15, x: 0.06 }];
  return undefined;
}

// --- undo / redo ---------------------------------------------------------------------------
export type History = { past: EditDoc[]; present: EditDoc; future: EditDoc[] };
const LIMIT = 100;
export const history = (d: EditDoc): History => ({ past: [], present: d, future: [] });
export function commit(h: History, r: Result): { h: History; error?: string } {
  if ("error" in r) return { h, error: r.error };
  return { h: { past: [...h.past, h.present].slice(-LIMIT), present: r.doc, future: [] } };
}
/** Close a live change (a drag, a slider, typing) that began at `base`, as one undo step. */
export const settle = (h: History, base: EditDoc | null): History => base && base !== h.present ? { past: [...h.past, base].slice(-LIMIT), present: h.present, future: [] } : h;
export const undo = (h: History): History => h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;
export const redo = (h: History): History => h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;

// --- export (quantize once) ----------------------------------------------------------------
export type ExportClip = { id: string; startFrame: number; endFrame: number; sourceIn: number; sourceOut: number; file?: string; into?: Into; dissolve?: { before: number; after: number }; speed?: number; ramp?: { at: number; speed: number }[]; fx?: Record<string, unknown> };
export function exportList(d: EditDoc, fps = d.base.fps) {
  let seq = 0;
  const clips: ExportClip[] = d.clips.map((c, i) => {
    const x = dissolveAt(d, i);
    const startFrame = Math.round((seq * fps) / TB); seq += clipLen(c);
    return { id: c.id, startFrame, endFrame: Math.round((seq * fps) / TB), sourceIn: +(sec(c.in)).toFixed(6), sourceOut: +(sec(c.out)).toFixed(6),
      ...(c.media ? { file: c.name || c.media } : {}), ...(c.into && c.into !== "cut" ? { into: c.into } : {}), ...(c.speed && !c.ramp ? { speed: c.speed } : {}),
      ...(c.ramp ? { ramp: rampPoints(c).map(p => ({ at: +sec(p.t).toFixed(6), speed: p.v })) } : {}), ...(x && !x.why ? { dissolve: { before: +sec(x.before).toFixed(6), after: +sec(x.after).toFixed(6) } } : {}),
      ...(c.fx ? { fx: { ...c.fx, keys: c.fx.keys?.map(k => ({ ...k, t: +(sec(k.t)).toFixed(6) })), fadeIn: c.fx.fadeIn ? sec(c.fx.fadeIn) : undefined, fadeOut: c.fx.fadeOut ? sec(c.fx.fadeOut) : undefined } } : {}) };
  });
  return { schema: SCHEMA, fps, base: { kind: d.base.kind, label: d.base.label, url: d.base.url }, frames: Math.round((totalLen(d) * fps) / TB), clips,
           capStyle: d.capStyle || CAP_DEFAULT, ...(d.canvas ? { canvas: d.canvas } : {}),
           ...(d.layers?.length ? { layers: d.layers.map(l => ({ ...l, start: +sec(l.start).toFixed(3), end: +sec(l.end).toFixed(3), mediaIn: l.mediaIn ? +sec(l.mediaIn).toFixed(3) : undefined,
             keys: l.keys?.map(k => ({ ...k, t: +sec(k.t).toFixed(3) })) })) } : {}),
           captions: phrases(d).map(q => ({ start: +(sec(q.start)).toFixed(3), end: +(sec(q.end)).toFixed(3), text: q.text })) };
}
