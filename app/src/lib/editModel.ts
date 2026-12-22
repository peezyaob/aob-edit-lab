// Studio edit model (batch 2). One versioned, validated, local edit list per draft.
// - Time is integer ticks at TB ticks per second (a rational timebase). Frames are only
//   computed when exporting (quantize once).
// - Every interval is half-open: [in, out). A clip shows source ticks in <= t < out.
// - Clips carry stable ids. Source time (in/out) is separate from sequence time, which is
//   derived from clip order.
// - Unknown fields from older or newer drafts are kept in `extra` and written back.
// Nothing here touches the network or the database.

export const TB = 120000; // divisible by 24, 25, 30, 48, 50, 60 and 120 fps
export const SCHEMA = 1;

export type Ticks = number;
export type Clip = { id: string; in: Ticks; out: Ticks };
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
  createdAt: string;
  updatedAt: string;
  extra: Record<string, unknown>;
};

const KNOWN = new Set(["schema", "id", "videoId", "versionIndex", "renderId", "base", "clips", "captions", "createdAt", "updatedAt", "extra"]);

export const sec = (t: Ticks) => t / TB;
export const ticks = (seconds: number): Ticks => Math.round(seconds * TB);
export const frameTicks = (fps: number): Ticks => Math.round(TB / fps);
export const clipLen = (c: Clip) => c.out - c.in;
export const totalLen = (d: Pick<EditDoc, "clips">) => d.clips.reduce((t, c) => t + clipLen(c), 0);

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
    else if (c.in < 0 || c.out > d.base.duration || c.out - c.in < minLen) out.push("A clip is outside the video or shorter than one frame. Undo the last change.");
  }
  return out;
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

/** Which clip plays at sequence time t (half-open). The end of the timeline maps to the last frame. */
export function locate(d: EditDoc, t: Ticks): Located | null {
  let start = 0;
  for (let i = 0; i < d.clips.length; i++) {
    const c = d.clips[i], len = clipLen(c);
    if (t >= start && t < start + len) return { index: i, clip: c, seqStart: start, offset: t - start };
    start += len;
  }
  if (d.clips.length && t === start) {
    const i = d.clips.length - 1, c = d.clips[i];
    return { index: i, clip: c, seqStart: start - clipLen(c), offset: clipLen(c) - 1 };
  }
  return null;
}
export const seqToSource = (d: EditDoc, t: Ticks): Ticks | null => { const l = locate(d, t); return l ? l.clip.in + l.offset : null; };
export function clipStart(d: EditDoc, id: string): Ticks | null {
  let s = 0;
  for (const c of d.clips) { if (c.id === id) return s; s += clipLen(c); }
  return null;
}

/** Captions mapped through trims, splits and reorders into sequence time. A cue that spans a
 *  cut is split; parts that were trimmed away are dropped. */
export function mapCues(d: EditDoc): { id: string; start: Ticks; end: Ticks; text: string }[] {
  const out: { id: string; start: Ticks; end: Ticks; text: string }[] = [];
  let seq = 0;
  for (const c of d.clips) {
    for (const q of d.captions) {
      const a = Math.max(q.start, c.in), b = Math.min(q.end, c.out);
      if (b > a) out.push({ id: q.id, start: seq + (a - c.in), end: seq + (b - c.in), text: q.text });
    }
    seq += clipLen(c);
  }
  return out.sort((x, y) => x.start - y.start);
}

// --- edits (pure; each returns a new doc or an error message) ------------------------------
type Result = { doc: EditDoc } | { error: string };
const touch = (d: EditDoc, clips: Clip[]): EditDoc => ({ ...d, clips, updatedAt: new Date().toISOString() });
const check = (d: EditDoc): Result => { const e = validate(d); return e.length ? { error: e[0] } : { doc: d }; };

export function split(d: EditDoc, t: Ticks): Result {
  const l = locate(d, t);
  const min = frameTicks(d.base.fps);
  if (!l || l.offset < min || clipLen(l.clip) - l.offset < min) return { error: "Move the playhead at least one frame inside a clip to split it." };
  const at = l.clip.in + l.offset;
  const clips = d.clips.slice();
  clips.splice(l.index, 1, { id: l.clip.id, in: l.clip.in, out: at }, { id: newId(), in: at, out: l.clip.out });
  return check(touch(d, clips));
}

export function trim(d: EditDoc, id: string, edge: "in" | "out", sourceTick: Ticks): Result {
  const i = d.clips.findIndex(c => c.id === id);
  if (i < 0) return { error: "That clip is no longer on the timeline." };
  const c = d.clips[i], min = frameTicks(d.base.fps);
  const t = Math.round(sourceTick);
  const next = edge === "in" ? { ...c, in: Math.max(0, Math.min(t, c.out - min)) } : { ...c, out: Math.min(d.base.duration, Math.max(t, c.in + min)) };
  const clips = d.clips.slice(); clips[i] = next;
  return check(touch(d, clips));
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
  const clips = d.clips.filter(c => c.id !== id);
  if (clips.length === d.clips.length) return { error: "That clip is no longer on the timeline." };
  return check(touch(d, clips));
}

// --- undo / redo ---------------------------------------------------------------------------
export type History = { past: EditDoc[]; present: EditDoc; future: EditDoc[] };
const LIMIT = 100;
export const history = (d: EditDoc): History => ({ past: [], present: d, future: [] });
export function commit(h: History, r: Result): { h: History; error?: string } {
  if ("error" in r) return { h, error: r.error };
  return { h: { past: [...h.past, h.present].slice(-LIMIT), present: r.doc, future: [] } };
}
export const undo = (h: History): History => h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h;
export const redo = (h: History): History => h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h;

// --- export (quantize once) ----------------------------------------------------------------
export type ExportClip = { id: string; startFrame: number; endFrame: number; sourceIn: number; sourceOut: number };
export function exportList(d: EditDoc, fps = d.base.fps) {
  let seq = 0;
  const clips: ExportClip[] = d.clips.map(c => {
    const startFrame = Math.round((seq * fps) / TB); seq += clipLen(c);
    return { id: c.id, startFrame, endFrame: Math.round((seq * fps) / TB), sourceIn: +(sec(c.in)).toFixed(6), sourceOut: +(sec(c.out)).toFixed(6) };
  });
  return { schema: SCHEMA, fps, base: { kind: d.base.kind, label: d.base.label, url: d.base.url }, frames: Math.round((totalLen(d) * fps) / TB), clips,
           captions: mapCues(d).map(q => ({ start: +(sec(q.start)).toFixed(3), end: +(sec(q.end)).toFixed(3), text: q.text })) };
}
