// A finished copy has pixels, not editable captions or known face positions.
// Restrict recommendations to the three gentle, non-reframing color washes.
// The actual renderer scales all their blend strengths with amount. No crop,
// blur, overlays with text, flashes, timing edits, or new generated footage.
import { ticks, totalLen, type EditDoc, type Ticks } from "./editModel.ts";
import { newFx, reelFx } from "./reelfx.ts";
import { clipSpans, clearVisuals, type ReelMood } from "./reelAdvisor.ts";
import { isAudio } from "./layers.ts";
import type { Idea, Known } from "./autoPlace.ts";

export const FINISH_FX = ["golden-hour", "burgundy-tint", "night-blue"] as const;
const ORDER: Record<ReelMood, readonly (typeof FINISH_FX[number])[]> = {
  clean: ["golden-hour", "night-blue", "burgundy-tint"],
  cinematic: ["night-blue", "golden-hour", "burgundy-tint"],
  punchy: ["burgundy-tint", "golden-hour", "night-blue"],
};
const WHY: Record<typeof FINISH_FX[number], string> = {
  "golden-hour": "A little warmth without changing the framing.",
  "burgundy-tint": "A subtle AOB brand tint without adding graphics.",
  "night-blue": "A restrained cool tone without changing the framing.",
};
const MIN = ticks(1), MAX = ticks(4);
// 0.10 × the existing strength slider's maximum 1.6 = 0.16.
const AMOUNT = .10;
type FinishIdea = Idea & { choices?: string[] };
export const visibleFinishCount = (d: EditDoc) => (d.layers || []).filter(l => !l.hidden && l.kind === "effect" && FINISH_FX.some(id => id === l.effect)).length;
export const isFinishCopy = (d: EditDoc, known: Known) => !!known.burned || d.base.kind === "render";

/** Start at the chosen moment, stopping at the next clip or occupied visual layer. */
export function bestFinishAt(d: EditDoc, known: Known, at: Ticks, mood: ReelMood = "clean"): Idea[] {
  if (!isFinishCopy(d, known) || !Number.isFinite(at)) return [];
  const total = totalLen(d), start = Math.round(at);
  if (start < 0 || start >= total) return [];
  const clip = clipSpans(d).find(c => c.start <= start && start < c.end);
  if (!clip) return [];
  let end = Math.min(start + MAX, clip.end, total);
  for (const l of d.layers || []) {
    if (l.hidden || isAudio(l) || l.end <= start) continue;
    if (l.start <= start) return [];
    end = Math.min(end, l.start);
  }
  if (end - start < MIN || !clearVisuals(d, start, end)) return [];
  const results: Idea[] = [];
  for (const id of ORDER[mood]) {
    const f = reelFx(id);
    if (!f) continue;
    const n = newFx(f, [], start, total);
    results.push({ id: "finish-" + id, start, len: end - start, what: f.name,
      why: WHY[id], layer: { ...n.layer, amount: AMOUNT, name: "Suggested finish" }, on: results.length === 0 });
  }
  return results;
}

/** One understated finishing accent, not a patchwork of different color grades. */
export function suggestFinish(d: EditDoc, known: Known, mood: ReelMood = "clean"): Idea[] {
  if (!isFinishCopy(d, known) || visibleFinishCount(d)) return [];
  const starts = [...new Set([...clipSpans(d).map(c => c.start),
    ...(d.layers || []).filter(l => !l.hidden && !isAudio(l)).map(l => l.end)])].sort((a, b) => a - b);
  for (const start of starts) {
    const options = bestFinishAt(d, known, start, mood);
    if (!options.length) continue;
    const item: FinishIdea = { ...options[0], choices: options.map(i => i.layer.effect!) };
    return [item];
  }
  return [];
}

/** A swap updates the real effect, its default ink and the explanation together. */
export function chooseFinishAlternative(i: Idea, id: string): Idea {
  if (!(i as FinishIdea).choices?.includes(id)) return i;
  const key = FINISH_FX.find(f => f === id), f = reelFx(id);
  if (!key || !f || i.layer.effect === id) return i;
  const n = newFx(f, [], i.start, i.start + i.len);
  return { ...i, what: f.name, why: WHY[key],
    layer: { ...n.layer, amount: AMOUNT, name: "Suggested finish" } };
}
