// Local, opt-in recommendations for the browser-rendered Reel effects. No worker calls,
// invented words, face tracking, or changes to the draft until the preview is accepted.
import { clipLen, joined, phrases, ticks, totalLen, type EditDoc, type Ticks } from "./editModel.ts";
import { MIN_LAYER, isAudio } from "./layers.ts";
import { newFx, reelFx } from "./reelfx.ts";
import type { Idea, Known } from "./autoPlace.ts";

export const REEL_MOST = 6;

// Compatible alternatives keep the same moment, duration and strength. Keep each
// family limited to picture-only effects: no generated text, added flashes or
// worker-only tools. These are choices made by the editor, never by the worker.
const FAMILIES = [
  ["slow-push", "slow-pull", "side-drift"],
  ["snap-in", "double-punch", "tilt"],
  ["blur-through", "whip-left", "whip-right"],
  ["beat-pulse", "heartbeat"],
] as const;
export function reelAlternatives(i: Idea) {
  const family = FAMILIES.find(ids => ids.some(id => id === i.layer.effect));
  return (family || []).flatMap(id => { const f = reelFx(id); return f ? [{ id: f.id, name: f.name }] : []; });
}
export function chooseReelAlternative(i: Idea, id: string): Idea {
  const f = reelAlternatives(i).find(x => x.id === id);
  if (!f || i.layer.effect === id) return i;
  return { ...i, what: f.name, layer: { ...i.layer, effect: f.id } };
}
export function suggestReel(d: EditDoc, known: Known = {}): Idea[] {
  if (known.burned || d.base.kind !== "source") return []; // leave burned captions untouched
  const total = totalLen(d), out: Idea[] = [];
  let t = 0;
  const clips = d.clips.map(c => { const start = t; t += clipLen(c); return { c, start, end: t }; });
  const existing = (d.layers || []).filter(l => !l.hidden && !isAudio(l));
  // Avoid stacking picture effects, covering graphics, or crowding the same moment.
  const clear = (a: Ticks, b: Ticks) => !existing.some(l => l.start < b && l.end > a) &&
    !out.some(i => i.start < b + ticks(2) && i.start + i.len > a - ticks(2));
  const add = (effect: string, start: Ticks, len: Ticks, amount: number, why: string, cut?: Ticks) => {
    const f = reelFx(effect);
    if (!f || out.length >= REEL_MOST || len < MIN_LAYER || start < 0 || start + len > total || !clear(start, start + len)) return;
    const n = newFx(f, cut === undefined ? [] : [cut], cut ?? start, total);
    if (n.at !== start || (cut !== undefined && !n.onCut)) return;
    out.push({ id: "reel-" + out.length, start, len, what: f.name, why, layer: { ...n.layer, amount, name: "Suggested" }, on: true });
  };
  const first = phrases(d)[0];
  const opening = first && clips.find(x => first.start >= x.start && first.start < x.end);
  if (first && first.start < ticks(3) && opening && !opening.c.fx?.keys?.length)
    add("slow-push", first.start, Math.min(first.end - first.start, opening.end - first.start, ticks(2.5)), 0.3, "Your opening line starts here.");

  for (let i = 1; i < clips.length; i++) {
    const prev = clips[i - 1], next = clips[i], at = next.start;
    if (joined(prev.c, next.c) || next.c.dissolve || (next.c.into && next.c.into !== "cut") || prev.c.fx?.keys?.length || next.c.fx?.keys?.length) continue;
    if ((prev.c.media || "") === (next.c.media || "")) {
      add("snap-in", at, Math.min(ticks(0.8), next.end - at), 0.18, "Two pieces of the same take meet here.");
    } else {
      const f = reelFx("blur-through")!, len = ticks(f.secs), start = at - Math.round(len / 2);
      if (start >= prev.start && start + len <= next.end)
        add(f.id, start, len, 0.35, "The picture changes to another clip here.", at);
    }
  }
  for (const [i, beat] of (d.markers || []).filter(m => m.beat).sort((a, b) => a.t - b.t).entries()) {
    if (i % 4 !== 0) continue;
    const clip = clips.find(x => beat.t >= x.start && beat.t < x.end);
    if (!clip || clip.c.fx?.keys?.length || beat.t - clip.start < ticks(0.2) || clip.end - beat.t < ticks(0.4)) continue;
    add("beat-pulse", beat.t, ticks(0.4), 0.3, "There is a marked beat here.");
  }
  return out.sort((a, b) => a.start - b.start);
}
