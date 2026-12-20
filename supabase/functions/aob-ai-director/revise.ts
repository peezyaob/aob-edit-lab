// "Change something" quick taps (owner, 2026-12-19). Whatever the model wrote, each tap ends up as
// words the renderer actually reacts to (see the keyword lists in scripts/render_director_jobs.py).
const BIG = ["large", "bold", "impact", "kinetic"], SMALL = ["small", "minimal", "subtle"];
const FAST = ["fast", "quick", "snappy", "rapid", "high energy"], SLOW = ["slow", "deliberate", "measured", "calm", "cinematic"];

const has = (text: string, words: string[]) => words.some((w) => String(text || "").toLowerCase().includes(w));
const strip = (text: string, words: string[]) =>
  words.reduce((t, w) => t.replace(new RegExp("\\b" + w + "\\b", "gi"), ""), String(text || "")).replace(/\s{2,}/g, " ").replace(/^[\s,.;]+/, "").trim();

// deno-lint-ignore no-explicit-any
export function applyAsks(original: any, revised: any, asks: string[], effectIds: Set<string> | null): any {
  const pace = () => [revised.pacing, revised.motion, revised.transitions].join(" ");
  if (asks.includes("bigger_captions")) {
    revised.captionStyle = strip(revised.captionStyle, SMALL);
    if (!has(revised.captionStyle, BIG)) revised.captionStyle = ("Large bold captions. " + revised.captionStyle).trim();
  }
  if (asks.includes("smaller_captions")) {
    revised.captionStyle = strip(revised.captionStyle, BIG);
    if (!has(revised.captionStyle, SMALL)) revised.captionStyle = ("Small minimal captions. " + revised.captionStyle).trim();
  }
  if (asks.includes("faster")) {
    for (const k of ["pacing", "motion", "transitions"]) revised[k] = strip(revised[k], SLOW);
    if (!has(pace(), FAST)) revised.pacing = ("Fast, snappy cuts. " + revised.pacing).trim();
  }
  if (asks.includes("slower")) {
    for (const k of ["pacing", "motion", "transitions"]) revised[k] = strip(revised[k], FAST);
    if (!has(pace(), SLOW)) revised.pacing = ("Slow, calm pacing. " + revised.pacing).trim();
  }
  if (asks.includes("grade")) revised.color = "grade";
  if (asks.includes("original_color")) revised.color = "original";
  if (asks.includes("fewer_effects") && effectIds) {
    const before = Array.isArray(original.visuals) ? original.visuals.length : 0;
    if ((revised.visuals || []).length >= before && before > 0) revised.visuals = original.visuals.slice(0, before - 1);
    const keep = new Set(revised.visuals || []);
    revised.moments = (revised.moments || []).filter((m: { visual: string }) => keep.has(m.visual));
  }
  if (asks.includes("new_hook") && effectIds && revised.hookFx === original.hookFx) {
    const other = [...effectIds].find((id) => id !== original.hookFx);
    if (other) revised.hookFx = other;
  }
  return revised;
}
