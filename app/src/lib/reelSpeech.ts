// Local caption/timing evidence, not audio emotion recognition or pixel analysis.
// Only complete timed phrases are read; cut-out words never become evidence.
import { phrases, sec, totalLen, type EditDoc, type SeqCue } from "./editModel.ts";
import type { ReelMood } from "./reelAdvisor.ts";

export type SpeechKind = "question" | "contrast" | "emphasis" | "call" | "quick" | "measured";
export type SpeechSignal = { kind: SpeechKind; why: string };
const words = (s: string) => s.trim().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) || [];
export const completeCue = (q: SeqCue) => q.p0 === 0 && q.p1 === 1 && q.end > q.start && words(q.text).length > 0;
export function speechSignal(q: SeqCue | undefined): SpeechSignal | undefined {
  if (!q || !completeCue(q)) return;
  const text = q.text.trim(), n = words(text).length, duration = sec(q.end - q.start);
  if (/^(?:please\s+)?(?:comment\b|save this\b|share this\b|follow (?:me|for)\b|tap (?:the|below)\b)/i.test(text))
    return { kind: "call", why: "The timed line invites the viewer to act. Keep the movement restrained." };
  if (/\?\s*["'”’)]*$/.test(text))
    return { kind: "question", why: "The timed line asks a question. Give it room to land." };
  if (/\b(?:but|instead|however|rather than|on the other hand)\b/i.test(text))
    return { kind: "contrast", why: "The timed line contains a contrast. A small visual change can mark the turn." };
  if (/\d|\b(?:stop|never|warning|mistake|important|remember|truth|wrong)\b/i.test(text))
    return { kind: "emphasis", why: "The timed line contains a number or emphasis word. A restrained accent can support it." };
  // Very short fragments and isolated words are not reliable pace samples.
  if (duration >= .6 && n >= 4 && n / duration >= 3.4)
    return { kind: "quick", why: "This caption has more words per second. Keep the accent short and avoid extra text." };
  if (duration >= 2 && n >= 4 && n / duration <= 1.8)
    return { kind: "measured", why: "This caption spans a longer stretch per word. Use gentle movement." };
}

export const REEL_MOST = 10;
export type EffectBudget = { limit: number; existing: number; remaining: number; pace: "quick" | "measured" | "typical" | "unknown" };
export function visibleEffectCount(d: EditDoc) {
  return (d.layers || []).filter(l => !l.hidden && l.kind === "effect").length;
}
/** A ceiling for the automatic plan, not a quota. Already visible effect layers
 * count against it. The creator can still manually place any effect. */
export function effectBudget(d: EditDoc, mood: ReelMood = "clean"): EffectBudget {
  const duration = sec(totalLen(d)), complete = phrases(d).filter(completeCue);
  // Overlapping/duplicate caption timing does not reliably represent speaking pace.
  let priorEnd = 0;
  const cues = complete.filter((q, i) => {
    const overlaps = q.start < priorEnd || (complete[i + 1]?.start ?? Infinity) < q.end;
    priorEnd = Math.max(priorEnd, q.end);
    return !overlaps;
  });
  const n = cues.reduce((sum, q) => sum + words(q.text).length, 0);
  const timed = cues.reduce((sum, q) => sum + sec(q.end - q.start), 0);
  const rate = n / timed;
  const pace = cues.length < 2 || n < 12 || timed < 4 ? "unknown" : rate >= 3.4 ? "quick" : rate <= 1.8 ? "measured" : "typical";
  const base = duration <= 0 ? 0 : duration <= 4 ? 1 : duration <= 10 ? 3 : Math.ceil(duration / 10) + 1;
  const limit = base ? Math.max(1, Math.min(REEL_MOST, base + (mood === "punchy" ? 1 : 0) + (pace === "quick" ? 1 : pace === "measured" ? -1 : 0))) : 0;
  const existing = visibleEffectCount(d);
  return { limit, existing, remaining: Math.max(0, limit - existing), pace };
}
