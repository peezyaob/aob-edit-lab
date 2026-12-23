// Suggested effects: zooms, big words and flashes proposed from what the edit really holds. That is the caption
// words, the cuts, the marked beats and the Director's plan, and nothing else. Fixed rules, not AI, and the screen
// says so. It can't see the picture, so it makes no claim about faces or anything else in it. Pure: nothing is added until asked.
import { CAP_DEFAULT, joined, clipLen, offAt, phrases, sec, ticks, totalLen, type EditDoc, type Layer, type Ticks } from "./editModel.ts";
import { MIN_LAYER, addLayer, placeAt, planLayers, type Result } from "./layers.ts";
import type { Timed } from "./recipeView.ts";

export type Idea = { id: string; start: Ticks; len: Ticks; what: string; why: string; layer: Omit<Layer, "id" | "start" | "end">; on: boolean };
export type Known = { edits?: Timed[]; animations?: Timed[]; burned?: boolean; ratio?: number }; // burned: captions are already in the picture. ratio: width over height
/** Words that get emphasis. Numbers, money and percentages do too. */
export const STRONG = ["never", "stop", "wrong", "mistake", "mistakes", "secret", "truth", "free", "nobody", "worst", "best", "money", "debt", "warning", "denied", "approved"];
const GAP = { text: 3, zoom: 1.5, beat: 1.5 };
/** The most shown at once, so the list stays readable. The screen says when there are more. */
export const MOST = 24;
/** On a finished version a zoom also enlarges the captions in the picture, so it stays small enough not to push them off it: 8 percent at most. */
const BURNED_ZOOM = 0.16, FULL = 1.6;

/** The part of the height captions use, as [top, bottom] from 0 to 1. Captions too long for their lines run wider, not taller. */
export function captionBand(d: EditDoc, ratio: number): [number, number] {
  const st = { ...CAP_DEFAULT, ...d.capStyle }, size = 0.058 * st.size * ratio, half = (st.lines * 1.2 * size) / 2 + 0.3 * size;
  return [st.anchor - half, st.anchor + half];
}
/** Half the height a line of big text uses, with room for its outline and its pop. */
const textHalf = (size: number, ratio: number) => size * ratio * 0.72;
/** A height for big text that is clear of the captions and of other text showing then. Null when there is none. */
function clearSpot(d: EditDoc, a: Ticks, b: Ticks, size: number, ratio: number): number | null {
  const half = textHalf(size, ratio), taken: [number, number][] = [captionBand(d, ratio), ...(d.layers || []).filter(l => l.kind === "text" && !l.hidden && l.start < b && l.end > a).map((l): [number, number] => { const p = placeAt(l, Math.max(a, l.start)), h = textHalf((l.size || 0.1) * p.s, ratio) * Math.max(1, (l.text || "").split("\n").length); return [p.y - h, p.y + h]; })];
  return [0.3, 0.2, 0.45, 0.8].find(y => y - half > 0.06 && y + half < 0.92 && taken.every(([t, u]) => y + half < t - 0.01 || y - half > u + 0.01)) ?? null;
}
/** The largest size a word can be and still fit the frame on one line. */
const fit = (word: string, ratio: number) => Math.min(0.2, 0.12 / ratio, 0.86 / (0.55 * Math.max(3, word.length) + 0.6));
const plain = (w: string) => w.replace(/^[^\p{L}\p{N}$€£]+|[^\p{L}\p{N}%]+$/gu, "");
/** The word of a phrase worth showing big: a number first, then a strong word. `from` and `to` say where in the phrase it is, by word length. */
export function strongWord(text: string): { word: string; number: boolean; from: number; to: number } | null {
  const words = text.split(/\s+/).filter(Boolean), sum = words.reduce((n, w) => n + w.length + 2, 0); let k = 0;
  const all = words.map(w => { const from = k; k += (w.length + 2) / sum; const word = plain(w); return { word, number: /\d/.test(word), from, to: k }; });
  return all.find(w => w.number) || all.find(w => STRONG.includes(w.word.toLowerCase())) || null;
}

export function suggest(d: EditDoc, known: Known = {}, most = MOST): Idea[] {
  const total = totalLen(d), burned = !!known.burned, ratio = known.ratio && known.ratio > 0 ? known.ratio : 9 / 16, out: Idea[] = [], cues = phrases(d);
  const live = (d.layers || []).filter(l => !l.hidden), zoomed = d.clips.map(c => !!c.fx?.keys?.length);
  const near = (kind: string, a: Ticks, b: Ticks, gap: number) => [...out.map(i => ({ ...i.layer, start: i.start, end: i.start + i.len })), ...live].some(l => (l.kind === "text" ? "text" : l.effect) === kind && l.start < b + ticks(gap) && l.end > a - ticks(gap));
  const push = (start: Ticks, len: Ticks, what: string, why: string, layer: Idea["layer"]) => {
    const a = Math.max(0, Math.round(start)), b = Math.min(total, a + Math.round(len)); if (b - a < MIN_LAYER) return;
    out.push({ id: "i" + out.length, start: a, len: b - a, what, why, layer, on: true });
  };
  const zoom = (a: Ticks, len: Ticks, amount: number, why: string, gap = GAP.zoom) => {
    let s = 0; const i = d.clips.findIndex(c => { const x = s; s += clipLen(c); return a >= x && a < s; });
    if (i < 0 || zoomed[i] || near("zoom", a, a + len, gap)) return; // that clip already moves, or a zoom is close by
    push(a, len, "Zoom", why, { kind: "effect", effect: "zoom", amount: burned ? BURNED_ZOOM / FULL : amount, name: "Suggested" });
  };
  // 1. The Director's plan, for the original footage only: a finished version already has it in the picture.
  if (!burned) for (const x of [...(known.edits || []), ...(known.animations || [])]) for (const { start, end, ...layer } of planLayers(d, [x], []).layers) {
    if (near(layer.kind === "text" ? "text" : layer.effect!, start, end, 0)) continue;
    if (layer.kind === "text") { layer.size = fit(layer.text!, ratio); const y = clearSpot(d, start, end, layer.size!, ratio); if (y === null) continue; layer.y = y; }
    push(start, end - start, layer.kind === "text" ? `Big word: ${layer.text}` : NAMES[layer.effect!] || "Effect", x.why ? `The Director's plan: ${x.why}` : "It's in the Director's plan.", { ...layer, name: "Suggested" });
  }
  // 2. The opening line.
  const first = cues[0]; if (first && first.start < ticks(3)) zoom(first.start, Math.min(first.end - first.start, ticks(2.5)), 0.24, "The opening line starts here.");
  // 3. Numbers and strong words in the captions.
  for (const q of cues) {
    const w = strongWord(q.text); if (!w || w.from < q.p0 - 0.001 || w.from >= q.p1) continue;
    const at = wordTime(d, q.id, w.from) ?? q.start, why = w.number ? `A number is said here: "${w.word}".` : `A strong word is said here: "${w.word}".`, len = ticks(1.2);
    const word = w.word.toUpperCase(), size = fit(word, ratio), y = burned || near("text", at, at + len, GAP.text) ? null : clearSpot(d, at, at + len, size, ratio);
    if (y !== null) push(at, len, `Big word: ${word}`, why, { kind: "text", text: word, font: "display", size, color: "#E8C581", bg: "outline", animIn: "pop", animOut: "fade", x: 0.5, y, name: "Suggested" });
    else zoom(at, len, 0.3, why);
  }
  // 4. Cuts. A jump inside one take gets a small zoom; another file gets a short flash.
  let s = 0;
  d.clips.forEach((c, i) => {
    const at = s, prev = d.clips[i - 1]; s += clipLen(c); if (!prev || at >= total || joined(prev, c) || c.dissolve || (c.into && c.into !== "cut")) return;
    if ((prev.media || "") === (c.media || "")) zoom(at, Math.min(clipLen(c), ticks(1)), 0.3, c.in > prev.out ? "Footage was cut out here, so the picture jumps. A small zoom softens it." : "The picture jumps to another part of the footage here. A small zoom softens it.");
    else if (!burned && !near("flash", at, at + ticks(0.15), 1)) push(at, ticks(0.15), "Flash", "The picture changes to another clip here.", { kind: "effect", effect: "flash", amount: 0.5, name: "Suggested" });
  });
  // 5. Beats, only when they were marked: every fourth one.
  (d.markers || []).filter(m => m.beat).forEach((m, i) => { if (i % 4 === 0) zoom(m.t, ticks(0.3), 0.3, "On a marked beat.", GAP.beat); });
  return out.sort((a, b) => a.start - b.start).slice(0, most);
}
const NAMES: Record<string, string> = { zoom: "Zoom", shake: "Shake", flash: "Flash", mono: "Black and white" };
/** Where a point of a phrase (0 to 1) is said in the edit, or null when it was cut out. */
function wordTime(d: EditDoc, id: string, p: number): Ticks | null {
  const q = d.captions.find(c => c.id === id); if (!q) return null; const src = q.start + (q.end - q.start) * p; let s = 0;
  for (const c of d.clips) { if (!c.media && src >= c.in && src < c.out) return s + offAt(c, src); s += clipLen(c); }
  return null;
}
/** Move one suggestion in time. It always stays inside the edit. */
export const retime = (d: EditDoc, i: Idea, start: Ticks): Idea => ({ ...i, start: Math.max(0, Math.min(Math.round(start), totalLen(d) - i.len)) });
/** The layer a suggestion makes at a strength from 0.4 to 1.6. Strength changes how far an effect goes, or how big a word is, but never past the frame. */
export function layerFor(i: Idea, strength: number, burned = false): Omit<Layer, "id"> {
  const k = Math.max(0.4, Math.min(FULL, strength)), l: Omit<Layer, "id"> = { ...i.layer, start: i.start, end: i.start + i.len };
  if (l.kind === "text") l.size = +(l.size! * (0.6 + 0.25 * k)).toFixed(4); // full size only at the top, which is what the clear spot was measured for
  else l.amount = +Math.max(0.02, Math.min(burned && l.effect === "zoom" ? BURNED_ZOOM : 1, (l.amount ?? 0.5) * k)).toFixed(4);
  return l;
}
/** Add the suggestions that are on, as ordinary layers, in one new draft. */
export function addIdeas(d: EditDoc, list: Idea[], strength: number, burned = false): Result {
  let doc = d; const on = list.filter(i => i.on); if (!on.length) return { error: "Turn on at least one suggestion first." };
  for (const i of on) { const r = addLayer(doc, layerFor(i, strength, burned)); if ("error" in r) return r; doc = r.doc; }
  return { doc };
}
export const stamp = (t: Ticks) => { const n = Math.round(sec(t) * 10) / 10; return `${Math.floor(n / 60)}:${(n % 60).toFixed(1).padStart(4, "0")}`; };
