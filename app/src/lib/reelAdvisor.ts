// Creative advisor for the editor's own 100 Canvas effects. Pure, local and
// deterministic. No worker claims, image classification, or paid AI calls.
import { clipLen, joined, phrases, ticks, totalLen, type EditDoc, type Ticks } from "./editModel.ts";
import { isAudio, MIN_LAYER, planLayers } from "./layers.ts";
import { REEL_FX, newFx, reelFx, type FxGroup, type ReelFx } from "./reelfx.ts";
import { captionBand, type Idea, type Known } from "./autoPlace.ts";
import { speechSignal, type SpeechKind } from "./reelSpeech.ts";

export const REEL_MOODS = [["clean", "Clean"], ["cinematic", "Cinematic"], ["punchy", "High energy"]] as const;
export type ReelMood = typeof REEL_MOODS[number][0];
export const REEL_FOCUS = [["auto", "Auto"], ["camera", "Camera"], ["cut", "Transition"], ["light", "Light & color"], ["frame", "Frames"], ["words", "Words"], ["graphic", "Graphics"]] as const;
export type ReelFocus = typeof REEL_FOCUS[number][0];
export type Moment = "opening" | "jump" | "beat" | "cut" | "camera" | "light" | "frame" | "words" | "graphic";

// All 100 are known by id. Some effects need deliberate framing, a person's
// permission, exact copy or flashing consent. They stay in the manual picker,
// rather than being inferred from captions or a cut. They aren't unsupported.
const MANUAL = new Set([
  "spin-settle", "quake", "spin-through", "camera-flash", "film-burn", "static-cut", "glitch-cut",
  "old-film", "old-tv", "slow-strobe", "negative", "spotlight", "magnifier", "neon", "glitch-words",
  "count-up", "cross-out", "name-tag", "text-message", "checklist", "countdown",
  "draw-arrow", "scribble-circle", "burst", "confetti", "blur-box",
]);
export const ADVISOR_CATALOG = REEL_FX.map(f => ({ id: f.id, group: f.group, manual: MANUAL.has(f.id) }));
const GROUP: Record<Moment, FxGroup> = {
  opening: "camera", jump: "camera", beat: "camera", camera: "camera",
  cut: "cut", light: "light", frame: "frame", words: "words", graphic: "graphic",
};
const PRESETS: Record<Moment, Record<ReelMood, string[]>> = {
  opening: { clean: ["slow-push", "slow-pull", "side-drift"], cinematic: ["rise", "side-drift", "slow-push"], punchy: ["snap-in", "double-punch", "step-zoom"] },
  jump: { clean: ["snap-in", "double-punch", "tilt"], cinematic: ["side-drift", "rise", "slow-pull"], punchy: ["crash-zoom", "step-zoom", "double-punch"] },
  beat: { clean: ["beat-pulse", "heartbeat", "step-zoom"], cinematic: ["heartbeat", "beat-pulse", "breathe"], punchy: ["step-zoom", "snap-in", "beat-pulse"] },
  cut: { clean: ["blur-through", "whip-left", "whip-right"], cinematic: ["paper-rip", "burgundy-wipe", "blur-through"], punchy: ["whip-left", "whip-up", "slant-wipe"] },
  camera: { clean: ["breathe", "slow-push", "slow-pull"], cinematic: ["side-drift", "rise", "slow-pull"], punchy: ["snap-in", "step-zoom", "double-punch"] },
  light: { clean: ["soft-edges", "golden-hour", "dust"], cinematic: ["golden-hour", "lens-streak", "dream-glow"], punchy: ["burgundy-tint", "color-split", "color-arrives"] },
  frame: { clean: ["gold-frame", "viewfinder", "floating-card"], cinematic: ["film-strip", "snapshot", "gold-frame"], punchy: ["slices", "double-stack", "triple-stack"] },
  words: { clean: ["marker", "underline", "line-reveal"], cinematic: ["gold-shine", "typewriter", "line-reveal"], punchy: ["word-slam", "letter-drop", "fill-up"] },
  graphic: { clean: ["sticky-note", "stamp", "chapter-card"], cinematic: ["chapter-card", "stamp", "sticky-note"], punchy: ["stamp", "sticky-note", "chapter-card"] },
};

/** Rank the real registry. Manual-only effects and other groups never leak into an automatic choice. */
export function rankReel(moment: Moment, mood: ReelMood = "clean"): ReelFx[] {
  const priority = PRESETS[moment][mood];
  return REEL_FX.filter(f => f.group === GROUP[moment] && !MANUAL.has(f.id) && (moment !== "graphic" || !!f.text))
    .sort((a, b) => (priority.includes(a.id) ? priority.indexOf(a.id) : 100) - (priority.includes(b.id) ? priority.indexOf(b.id) : 100));
}
// A caption signal only reorders actual camera effects; it never implies
// that a face, expression, word-level timestamp or sound was recognized.
const SPEECH_RANK: Record<SpeechKind, Record<ReelMood, string[]>> = {
  question: { clean: ["slow-push", "breathe", "slow-pull"], cinematic: ["breathe", "slow-push", "side-drift"], punchy: ["slow-push", "snap-in", "breathe"] },
  contrast: { clean: ["snap-in", "slow-push", "slow-pull"], cinematic: ["slow-push", "side-drift", "snap-in"], punchy: ["snap-in", "step-zoom", "slow-push"] },
  emphasis: { clean: ["snap-in", "slow-push", "breathe"], cinematic: ["slow-push", "snap-in", "side-drift"], punchy: ["snap-in", "double-punch", "step-zoom"] },
  call: { clean: ["slow-push", "breathe", "slow-pull"], cinematic: ["slow-push", "breathe", "side-drift"], punchy: ["slow-push", "snap-in", "breathe"] },
  quick: { clean: ["snap-in", "slow-push", "breathe"], cinematic: ["slow-push", "side-drift", "snap-in"], punchy: ["snap-in", "step-zoom", "double-punch"] },
  measured: { clean: ["breathe", "slow-push", "slow-pull"], cinematic: ["breathe", "side-drift", "slow-push"], punchy: ["slow-push", "breathe", "slow-pull"] },
};
export function rankSpeech(kind: SpeechKind, mood: ReelMood): ReelFx[] {
  return SPEECH_RANK[kind][mood].flatMap(id => {
    const f = reelFx(id);
    return f?.group === "camera" && !MANUAL.has(id) ? [f] : [];
  });
}
export function clipSpans(d: EditDoc) {
  let t = 0;
  return d.clips.map(c => { const start = t; t += clipLen(c); return { c, start, end: t }; });
}
export const clearVisuals = (d: EditDoc, a: Ticks, b: Ticks) =>
  !(d.layers || []).some(l => !l.hidden && !isAudio(l) && l.start < b && l.end > a);

/** The playhead is explicitly chosen by the creator. Find real cut/beat evidence
 * and never guess what's visible. An explicit color, frame or words request is
 * the creative intent; text and privacy controls still go through review. */
export function bestReelAt(d: EditDoc, known: Known, at: Ticks, focus: ReelFocus = "auto", mood: ReelMood = "clean"): Idea[] {
  if (known.burned || d.base.kind !== "source" || !Number.isFinite(at)) return [];
  const total = totalLen(d), spans = clipSpans(d), t = Math.max(0, Math.min(Math.round(at), total - 1));
  const clip = spans.find(s => s.start <= t && t < s.end);
  if (!clip) return [];
  const cut = spans.slice(1).map((s, i) => ({ next: s, prev: spans[i] }))
    .filter(({ next, prev }) => !joined(prev.c, next.c) && !next.c.dissolve && (!next.c.into || next.c.into === "cut") && !prev.c.fx?.keys?.length && !next.c.fx?.keys?.length)
    .sort((a, b) => Math.abs(a.next.start - t) - Math.abs(b.next.start - t))[0];
  const atCut = cut && Math.abs(cut.next.start - t) <= ticks(0.6) ? cut : undefined;
  const beat = (d.markers || []).filter(m => m.beat && Math.abs(m.t - t) <= ticks(0.2)).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
  const cue = phrases(d).find(q => q.start <= t && t < q.end);
  const planned = planLayers(d, known.edits, known.animations).layers.find(l => l.kind === "effect" && (l.effect === "zoom" || l.effect === "shake") && l.start <= t && t < l.end);
  // Only a complete short caption. Don't invent, truncate a qualifier, or use
  // words from a cut-out part of the phrase as if they were said here.
  const phrase = cue?.text.trim() || "";
  const spoken = cue && cue.p0 === 0 && cue.p1 === 1 && phrase.length <= 60 && phrase.split(/\s+/).length <= 8 ? phrase : "";
  const moment: Moment = focus === "auto" ? (atCut ? ((atCut.next.c.media || "") === (atCut.prev.c.media || "") ? "jump" : "cut") : beat ? "beat" : planned ? "jump" : cue && t < ticks(3) ? "opening" : "camera") : focus;
  if (moment === "cut" && !atCut) return [];
  if ((moment === "words" || moment === "graphic") && !spoken) return [];
  if (clip.c.fx?.keys?.length && GROUP[moment] === "camera") return [];
  const speech = focus === "auto" && (moment === "opening" || moment === "camera") ? speechSignal(cue) : undefined;
  const reason = speech?.why || (moment === "cut" ? "A real cut is here." : moment === "jump" ? atCut ? "Two pieces of the same take meet here." : "The Director marked this stretch for movement." :
    moment === "beat" ? "A marked beat is here." : moment === "opening" ? "Your opening line is here." :
    moment === "words" || moment === "graphic" ? "Uses words from the timed caption here." :
    moment === "light" || moment === "frame" ? "Matches the selected look; check the picture." : "Fits the selected camera style at this moment.");
  const ratio = known.ratio && known.ratio > 0 ? known.ratio : 9 / 16;
  const [capTop, capBottom] = captionBand(d, ratio), half = Math.max(.16, Math.min(.35, .34 * ratio));
  const textY = [.25, .75, .5].find(y => y - half >= .05 && y + half <= .95 && (y + half < capTop - .01 || y - half > capBottom + .01));
  const result: Idea[] = [];
  for (const f of speech ? rankSpeech(speech.kind, mood) : rankReel(moment, mood)) {
    const isCut = f.group === "cut", cutAt = isCut ? atCut!.next.start : undefined;
    const startAt = moment === "jump" && atCut ? atCut.next.start : moment === "beat" && beat ? beat.t : t;
    const shot = spans.find(s => s.start <= startAt && startAt < s.end);
    if (!isCut && (!shot || (f.group === "camera" && shot.c.fx?.keys?.length))) continue;
    const n = newFx(f, cutAt === undefined ? [] : [cutAt], cutAt ?? startAt, total);
    const start = n.at, end = isCut ? start + ticks(f.secs) : Math.min(start + ticks(f.secs), shot!.end, total, speech && cue ? cue.end : total, (f.group === "words" || f.group === "graphic") && cue ? cue.end : total);
    if (isCut && (!n.onCut || start + Math.round(ticks(f.secs) / 2) !== cutAt || start < atCut!.prev.start || end > atCut!.next.end)) continue;
    if (end > total || end - start < MIN_LAYER || !clearVisuals(d, start, end)) continue;
    if ((f.group === "words" || f.group === "graphic") && (end - start < ticks(0.35) || (f.id !== "chapter-card" && textY === undefined))) continue;
    // Explicit text requests still need the creator to check position. Never use
    // stock text; don't add a privacy mask or suggest a fake identity.
    const layer = { ...n.layer, name: "Suggested", amount: Math.min(f.amount, speech ? 0.22 : isCut ? 0.35 : 0.3), ...(f.text ? { text: spoken, x: .5, y: textY ?? .5 } : {}) };
    result.push({ id: "best-" + f.id, start, len: end - start, what: f.name, why: reason + " " + f.what, layer, on: result.length === 0 });
    if (result.length === 3) break;
  }
  return result;
}

