// Layer edits for the multilayer timeline. Pure: every function returns a new draft or a message.
import {
  TB, newId, validate, totalLen, clipLen, mapCues, offAt, sec, ticks, sampleKeys, keyAt, fileOf,
  type EditDoc, type Layer, type LayerKind, type Marker, type Ticks, type Key,
} from "./editModel.ts";
import type { Timed } from "./recipeView.ts";

export type Result = { doc: EditDoc } | { error: string };
export const MIN_LAYER: Ticks = TB / 10;
export const AUDIO: readonly LayerKind[] = ["voice", "music", "sfx"];
export const isAudio = (l: Pick<Layer, "kind">) => AUDIO.includes(l.kind);
export const isVisual = (l: Pick<Layer, "kind">) => l.kind === "text" || l.kind === "graphic" || l.kind === "broll";
const done = (d: EditDoc, patch: Partial<EditDoc>): Result => {
  const doc = { ...d, ...patch, updatedAt: new Date().toISOString() }, e = validate(doc);
  return e.length ? { error: e[0] } : { doc };
};
const find = (d: EditDoc, id: string) => (d.layers || []).find(l => l.id === id);
const swap = (d: EditDoc, id: string, next: Layer[]) => done(d, { layers: (d.layers || []).flatMap(l => l.id === id ? next : [l]) });
function open(d: EditDoc, id: string): Layer | string {
  const l = find(d, id);
  return !l ? "That layer is no longer on the timeline." : l.locked ? "That layer is locked. Unlock it to change it." : l;
}

export function addLayer(d: EditDoc, l: Omit<Layer, "id">): Result & { id?: string } {
  const id = newId("l");
  const layer = { ...l, id };
  const list = d.layers || [];
  return { ...done(d, { layers: [...list, layer] }), id };
}
export function patchLayer(d: EditDoc, id: string, patch: Partial<Layer>): Result {
  const l = find(d, id);
  if (!l) return { error: "That layer is no longer on the timeline." };
  if (l.master && ("start" in patch || "end" in patch || "mediaIn" in patch)) return { error: SONG };
  if (l.locked && !("locked" in patch) && !("hidden" in patch)) return { error: "That layer is locked. Unlock it to change it." };
  return swap(d, id, [{ ...l, ...patch, id }]);
}
const SONG = "That song is the master track, so its timing stays put. Change it under Music video.";
/** Move a layer in time, keeping its length. */
export function slideLayer(d: EditDoc, id: string, start: Ticks): Result {
  const l = open(d, id); if (typeof l === "string") return { error: l };
  if (l.master) return { error: SONG };
  const s = Math.max(0, Math.min(Math.round(start), totalLen(d) - MIN_LAYER));
  return swap(d, id, [{ ...l, start: s, end: s + (l.end - l.start) }]);
}
export function trimLayer(d: EditDoc, id: string, edge: "in" | "out", at: Ticks): Result {
  const l = open(d, id); if (typeof l === "string") return { error: l };
  if (l.master) return { error: SONG };
  const t = Math.round(at), timed = !!l.media && !l.still;
  if (edge === "out") {
    let end = Math.max(l.start + MIN_LAYER, t);
    if (timed && l.mediaLen) end = Math.min(end, l.start + l.mediaLen - (l.mediaIn || 0));
    return swap(d, id, [{ ...l, end }]);
  }
  let start = Math.max(0, Math.min(t, l.end - MIN_LAYER));
  if (timed) start = Math.max(start, l.start - (l.mediaIn || 0));
  const by = start - l.start;
  return swap(d, id, [{ ...l, start, ...(timed ? { mediaIn: (l.mediaIn || 0) + by } : {}), ...(l.keys ? { keys: l.keys.map(k => ({ ...k, t: k.t - by })) } : {}) }]);
}
export function splitLayer(d: EditDoc, id: string, at: Ticks): Result {
  const l = open(d, id); if (typeof l === "string") return { error: l };
  if (l.master) return { error: SONG };
  if (at - l.start < MIN_LAYER || l.end - at < MIN_LAYER) return { error: "Move the playhead inside that layer to split it." };
  const by = at - l.start;
  return swap(d, id, [{ ...l, end: at, fadeOut: undefined, animOut: "none" },
    { ...l, id: newId("l"), start: at, fadeIn: undefined, animIn: "none", ...(l.media && !l.still ? { mediaIn: (l.mediaIn || 0) + by } : {}), ...(l.keys ? { keys: l.keys.map(k => ({ ...k, t: k.t - by })) } : {}) }]);
}
export function copyLayer(d: EditDoc, id: string): Result & { id?: string } {
  const l = find(d, id); if (!l) return { error: "That layer is no longer on the timeline." };
  if (l.master) return { error: "The master song already fills the edit. A copy would only play on top of it." };
  const len = l.end - l.start, start = Math.max(0, Math.min(l.end, totalLen(d) - len));
  return addLayer(d, { ...l, start, end: start + len, locked: false });
}
export function dropLayer(d: EditDoc, id: string): Result {
  const l = open(d, id); if (typeof l === "string") return { error: l };
  return swap(d, id, []);
}
/** Bring a layer forward or back among the ones drawn over the footage. */
export function orderLayer(d: EditDoc, id: string, by: 1 | -1): Result {
  const list = (d.layers || []).slice(), i = list.findIndex(l => l.id === id);
  if (i < 0) return { error: "That layer is no longer on the timeline." };
  let j = i + by;
  while (list[j] && list[j].kind !== list[i].kind) j += by;
  if (!list[j]) return { error: by > 0 ? "Already in front." : "Already at the back." };
  [list[i], list[j]] = [list[j], list[i]];
  return done(d, { layers: list });
}
export function hideKind(d: EditDoc, kind: LayerKind, hidden: boolean): Result {
  return done(d, { layers: (d.layers || []).map(l => l.kind === kind ? { ...l, hidden } : l) });
}

// --- placement -----------------------------------------------------------------------------
type Place = { s: number; x: number; y: number; o: number };
/** Where a layer sits at sequence time t. Without keyframes it stays where it was placed. */
export function placeAt(l: Layer, t: Ticks): Place {
  return l.keys?.length ? sampleKeys({ keys: l.keys, ease: l.ease }, t - l.start) : { s: l.s ?? 1, x: l.x ?? 0.5, y: l.y ?? 0.5, o: l.o ?? 1 };
}
/** Move or resize: with keyframes this sets the one at the playhead, otherwise the whole layer. */
export function placeLayer(d: EditDoc, id: string, t: Ticks, patch: Partial<Place>): Result {
  const l = open(d, id); if (typeof l === "string") return { error: l };
  if (!l.keys?.length) return patchLayer(d, id, patch);
  return patchLayer(d, id, { keys: keyAt({ keys: l.keys, ease: l.ease }, inside(l, t), patch) });
}
const inside = (l: Layer, t: Ticks) => Math.max(0, Math.min(l.end - l.start, Math.round(t - l.start)));
export function addKey(d: EditDoc, id: string, t: Ticks): Result {
  const l = open(d, id); if (typeof l === "string") return { error: l };
  const at = inside(l, t), now = placeAt(l, t);
  const keys: Key[] = l.keys?.length ? keyAt({ keys: l.keys, ease: l.ease }, at, {}) : [{ t: at, ...now }];
  return patchLayer(d, id, { keys });
}
export function clearKeys(d: EditDoc, id: string, t: Ticks): Result {
  const l = open(d, id); if (typeof l === "string") return { error: l };
  return patchLayer(d, id, { ...placeAt(l, t), keys: undefined });
}

// --- timeline helpers ----------------------------------------------------------------------
/** Put overlapping layers on separate rows. Returns the row of each layer and how many rows. */
export function packRows(list: Layer[]): { row: Map<string, number>; rows: number } {
  const ends: Ticks[] = [], row = new Map<string, number>();
  for (const l of list.slice().sort((a, b) => a.start - b.start)) {
    let r = ends.findIndex(e => e <= l.start);
    if (r < 0) r = ends.length;
    ends[r] = l.end; row.set(l.id, r);
  }
  return { row, rows: ends.length };
}
export function snapPoints(d: EditDoc, head: Ticks, skip?: string): Ticks[] {
  const out = [0, head];
  let s = 0;
  for (const c of d.clips) { s += clipLen(c); out.push(s); }
  for (const l of d.layers || []) if (l.id !== skip) out.push(l.start, l.end);
  for (const q of mapCues(d)) out.push(q.start, q.end);
  for (const m of d.markers || []) out.push(m.t);
  return out;
}
export function snap(t: Ticks, points: Ticks[], within: Ticks): { t: Ticks; hit: boolean } {
  let best = t, gap = within + 1;
  for (const p of points) if (Math.abs(p - t) < gap) { gap = Math.abs(p - t); best = p; }
  return gap <= within ? { t: best, hit: true } : { t, hit: false };
}
export function toggleMarker(d: EditDoc, t: Ticks): Result {
  const near = (d.markers || []).find(m => !m.beat && Math.abs(m.t - t) < TB / 10);
  const markers: Marker[] = near ? d.markers!.filter(m => m !== near) : [...(d.markers || []), { id: newId("m"), t: Math.round(t) }];
  return done(d, { markers: markers.sort((a, b) => a.t - b.t) });
}
export function setBeats(d: EditDoc, beats: Ticks[]): Result {
  const total = totalLen(d);
  return done(d, { markers: [...(d.markers || []).filter(m => !m.beat), ...beats.filter(t => t >= 0 && t < total).map(t => ({ id: newId("m"), t: Math.round(t), beat: true }))].sort((a, b) => a.t - b.t) });
}

// --- sound ---------------------------------------------------------------------------------
/** Beat times in seconds from raw samples: jumps in loudness that stand out from their neighbours. */
export function detectBeats(samples: Float32Array, rate: number): number[] {
  const hop = Math.round(rate / 100), n = Math.floor(samples.length / hop);
  const level = new Float32Array(n), rise = new Float32Array(n);
  for (let i = 0; i < n; i++) { let e = 0; for (let j = i * hop; j < (i + 1) * hop; j++) e += samples[j] * samples[j]; level[i] = Math.sqrt(e / hop); }
  for (let i = 1; i < n; i++) rise[i] = Math.max(0, level[i] - level[i - 1]);
  let top = 0; for (const r of rise) top = Math.max(top, r);
  const out: number[] = [];
  if (top < 0.005) return out;
  for (let i = 1; i < n - 1; i++) {
    if (rise[i] < rise[i - 1] || rise[i] < rise[i + 1]) continue;
    let sum = 0, k = 0;
    for (let j = Math.max(0, i - 50); j < Math.min(n, i + 50); j++) { sum += rise[j]; k++; }
    if (rise[i] > (sum / k) * 3 && rise[i] > top * 0.12 && (!out.length || i / 100 - out[out.length - 1] >= 0.24)) out.push(i / 100);
  }
  return out;
}
/** Stretches where someone is talking: captions and voiceovers. Music with "duck" dips under them. */
export function speech(d: EditDoc): [Ticks, Ticks][] {
  const all: [Ticks, Ticks][] = [...mapCues(d).map(q => [q.start, q.end] as [Ticks, Ticks]),
    ...(d.layers || []).filter(l => l.kind === "voice" && !l.hidden).map(l => [l.start, l.end] as [Ticks, Ticks])].sort((a, b) => a[0] - b[0]);
  const out: [Ticks, Ticks][] = [];
  for (const [a, b] of all) {
    const last = out[out.length - 1];
    if (last && a - last[1] < TB * 0.4) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}
/** The edit with every layer ending by the last frame, so fades, exits and progress bars finish on screen
 *  even when the footage was cut shorter after they were added. */
export function fitLayers(d: EditDoc): EditDoc {
  const total = totalLen(d);
  return d.layers?.some(l => l.end > total && l.start < total) ? { ...d, layers: d.layers.map(l => l.end > total && l.start < total ? { ...l, end: total } : l) } : d;
}
const RAMP = TB * 0.15;
/** Volume of a sound layer at sequence time t: level, fades and ducking. */
export function layerGain(l: Layer, t: Ticks, talk: [Ticks, Ticks][]): number {
  if (l.hidden || t < l.start || t >= l.end) return 0;
  let g = l.gain ?? 1;
  if (l.fadeIn) g *= Math.min(1, (t - l.start) / l.fadeIn);
  if (l.fadeOut) g *= Math.min(1, (l.end - t) / l.fadeOut);
  if (l.kind === "music" && l.duck) {
    let near = 0;
    for (const [a, b] of talk) near = Math.max(near, t >= a && t <= b ? 1 : t < a ? 1 - (a - t) / RAMP : 1 - (t - b) / RAMP);
    g *= 1 - l.duck * Math.max(0, near);
  }
  return Math.max(0, g);
}

// --- the Director's plan as editable layers --------------------------------------------------
const PLAN: Record<string, { effect: Layer["effect"]; amount: number; len: number }> = {
  "punch-in": { effect: "zoom", amount: 0.4, len: 1.5 }, "hard-punch": { effect: "zoom", amount: 0.8, len: 1.2 }, mono: { effect: "mono", amount: 1, len: 2 },
  flash: { effect: "flash", amount: 0.75, len: 0.12 }, shake: { effect: "shake", amount: 0.5, len: 0.5 },
};
/** Where a stretch of footage shows in the edit: once per clip that holds its first moment, running on
 *  through splits and stopping where the footage was cut. */
function landings(d: EditDoc, from: Ticks, len: Ticks): [Ticks, Ticks][] {
  const out: [Ticks, Ticks][] = [], to = from + len;
  let seq = 0;
  d.clips.forEach((c, i) => {
    if (!c.media && from >= c.in && from < c.out) {
      const start = seq + offAt(c, from);
      let k = i, end = seq + offAt(c, Math.min(to, c.out)), at = seq + clipLen(c);
      while (d.clips[k].out < to && d.clips[k + 1]?.in === d.clips[k].out && fileOf(d.clips[k + 1]) === "") { const n = d.clips[++k]; end = at + offAt(n, Math.min(to, n.out)); at += clipLen(n); }
      out.push([start, end]);
    }
    seq += clipLen(c);
  });
  return out;
}
/** Only for drafts cut from the original footage: a finished render already has these in the picture.
 *  Plan times are footage times, so each one is mapped through the clips. `cut` counts the ones whose moment is gone. */
export function planLayers(d: EditDoc, edits: Timed[] = [], animations: Timed[] = []): { layers: Omit<Layer, "id">[]; skipped: string[]; cut: number } {
  const layers: Omit<Layer, "id">[] = [], skipped = new Set<string>(), total = totalLen(d);
  let cut = 0;
  for (const x of [...edits, ...animations]) {
    const type = String(x?.type || ""), at = Number(x?.at), until = Number(x?.until);
    if (!Number.isFinite(at) || at < 0) continue;
    const p = PLAN[type], pop = type === "word-pop" && !!x.text;
    if (!p && !pop) { if (type) skipped.add(type); continue; }
    const spots = landings(d, ticks(at), ticks(Number.isFinite(until) && until > at ? until - at : p ? p.len : 1.2)).filter(([a]) => a < total - MIN_LAYER);
    if (!spots.length) cut++;
    for (const [start, b] of spots) {
      const end = Math.max(start + MIN_LAYER, b);
      if (p) layers.push({ kind: "effect", effect: p.effect, amount: p.amount, start, end, name: "Director" });
      else layers.push({ kind: "text", text: String(x.text).toUpperCase().slice(0, 300), font: "display", size: 0.15, color: "#E8C581", bg: "outline",
        animIn: "pop", animOut: "fade", x: 0.5, y: 0.4, start, end, name: "Director" });
    }
  }
  return { layers, skipped: [...skipped], cut };
}
export const seconds = (l: Layer) => sec(l.end - l.start);
