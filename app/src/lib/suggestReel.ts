// Local, opt-in recommendations for the browser-rendered Reel effects. No worker calls,
// invented words, face tracking, or changes to the draft until the preview is accepted.
import { clipLen, joined, phrases, ticks, totalLen, type EditDoc, type Ticks } from "./editModel.ts";
import { MIN_LAYER, isAudio, planLayers } from "./layers.ts";
import { newFx, reelFx, type ReelFx } from "./reelfx.ts";
import type { Idea, Known } from "./autoPlace.ts";
import { rankReel, rankSpeech, type Moment, type ReelMood } from "./reelAdvisor.ts";
import { effectBudget, speechSignal, type SpeechKind } from "./reelSpeech.ts";
export { REEL_MOST } from "./reelSpeech.ts";

// A plan item keeps its ranked options so a manual swap never drifts into an
// unrelated group. The option list is preview-only, not part of the saved layer.
type ReelIdea = Idea & { choices?: string[] };
type Candidate = { priority: number; idea: ReelIdea };
export function reelAlternatives(i: Idea) {
  return ((i as ReelIdea).choices || []).flatMap(id => { const f = reelFx(id); return f ? [{ id: f.id, name: f.name }] : []; });
}
export function chooseReelAlternative(i: Idea, id: string): Idea {
  const f = reelAlternatives(i).find(x => x.id === id);
  if (!f || i.layer.effect === id) return i;
  // Copy the actual effect's default ink rather than retaining the old effect's
  // color when the creator swaps between compatible transition styles.
  const fx = reelFx(id)!;
  const { color: _color, ...layer } = i.layer;
  return { ...i, what: f.name, layer: { ...layer, effect: f.id, ...(fx.ink ? { color: fx.ink } : {}) } };
}
export function suggestReel(d: EditDoc, known: Known = {}, mood: ReelMood = "clean"): Idea[] {
  if (known.burned || d.base.kind !== "source") return [];
  const total = totalLen(d), budget = effectBudget(d, mood), out: ReelIdea[] = [], candidates: Candidate[] = [];
  if (!budget.remaining) return [];
  let t = 0;
  const clips = d.clips.map(c => { const start = t; t += clipLen(c); return { c, start, end: t }; });
  const existing = (d.layers || []).filter(l => !l.hidden && !isAudio(l));
  const clear = (a: Ticks, b: Ticks) => !existing.some(l => {
    const gap = l.kind === "effect" ? ticks(2) : 0;
    return l.start < b + gap && l.end > a - gap;
  });
  const add = (moment: Moment, start: Ticks, len: Ticks, amount: number, why: string, priority: number, cut?: Ticks, ranked?: ReelFx[]) => {
    const options = (ranked || rankReel(moment, mood)).slice(0, 3), f = options[0];
    if (!f || len < MIN_LAYER || start < 0 || start + len > total || !clear(start, start + len)) return;
    const n = newFx(f, cut === undefined ? [] : [cut], cut ?? start, total);
    if (n.at !== start || (cut !== undefined && !n.onCut)) return;
    candidates.push({ priority, idea: { id: "reel-" + candidates.length, start, len, what: f.name, why, layer: { ...n.layer, amount, name: "Suggested" }, on: true, choices: options.map(o => o.id) } });
  };
  // Explicit Director timing is first. It uses the existing source-time mapping.
  // Never reinterpret flashes, word pops or unrelated requests as camera motion.
  for (const l of planLayers(d, known.edits, known.animations).layers) {
    if (l.kind !== "effect" || (l.effect !== "zoom" && l.effect !== "shake")) continue;
    const shot = clips.find(x => l.start >= x.start && l.start < x.end);
    if (!shot || shot.c.fx?.keys?.length) continue;
    add("jump", l.start, Math.min(l.end - l.start, shot.end - l.start, ticks(1.5)), 0.25, "The Director marked this stretch for movement.", 100);
  }
  const cues = phrases(d), first = cues[0];
  const opening = first && clips.find(x => first.start >= x.start && first.start < x.end);
  if (first && first.start < ticks(3) && opening && !opening.c.fx?.keys?.length) {
    const signal = speechSignal(first);
    add("opening", first.start, Math.min(first.end - first.start, opening.end - first.start, ticks(2.5)),
      signal ? .22 : .3, signal ? "Opening line. " + signal.why : "Your opening line starts here.", 95, undefined,
      signal ? rankSpeech(signal.kind, mood) : undefined);
  }
  for (let i = 1; i < clips.length; i++) {
    const prev = clips[i - 1], next = clips[i], at = next.start;
    if (joined(prev.c, next.c) || next.c.dissolve || (next.c.into && next.c.into !== "cut") || prev.c.fx?.keys?.length || next.c.fx?.keys?.length) continue;
    if ((prev.c.media || "") === (next.c.media || "")) {
      add("jump", at, Math.min(ticks(0.8), next.end - at), 0.18, "Two pieces of the same take meet here.", 55);
    } else {
      const f = rankReel("cut", mood)[0], len = ticks(f.secs), start = at - Math.round(len / 2);
      if (start >= prev.start && start + len <= next.end)
        add("cut", start, len, 0.35, "The picture changes to another clip here.", 80, at);
    }
  }
  // These are caption-level signals, not claimed exact word onset or emotion.
  // Quick/measured lines influence ranking and the budget, not an effect on every sentence.
  const priority: Partial<Record<SpeechKind, number>> = { call: 85, contrast: 75, question: 70, emphasis: 65 };
  for (const q of cues) {
    if (q === first && q.start < ticks(3)) continue;
    const signal = speechSignal(q), weight = signal && priority[signal.kind];
    if (!signal || !weight) continue;
    const shot = clips.find(x => q.start >= x.start && q.start < x.end);
    if (!shot || shot.c.fx?.keys?.length) continue;
    const len = Math.min(q.end - q.start, shot.end - q.start, ticks(signal.kind === "call" || signal.kind === "question" ? 2 : 1.1));
    if (len < ticks(.6)) continue;
    add("camera", q.start, len, .22, signal.why, weight, undefined, rankSpeech(signal.kind, mood));
  }
  for (const [i, beat] of (d.markers || []).filter(m => m.beat).sort((a, b) => a.t - b.t).entries()) {
    if (i % 4 !== 0) continue;
    const clip = clips.find(x => beat.t >= x.start && beat.t < x.end);
    if (!clip || clip.c.fx?.keys?.length || beat.t - clip.start < ticks(0.2) || clip.end - beat.t < ticks(0.4)) continue;
    add("beat", beat.t, ticks(0.4), 0.3, "There is a marked beat here.", 40);
  }
  // Rank moments before allocating the budget. A later meaningful turn or CTA
  // can win over an earlier routine jump. No filling a quota with random effects.
  for (const { idea } of candidates.sort((a, b) => b.priority - a.priority || a.idea.start - b.idea.start)) {
    if (out.length >= budget.remaining) break;
    if (out.some(i => i.start < idea.start + idea.len + ticks(2) && i.start + i.len > idea.start - ticks(2))) continue;
    out.push(idea);
  }
  return out.sort((a, b) => a.start - b.start);
}
