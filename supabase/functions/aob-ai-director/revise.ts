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
  // Exact recipe (2026-12-22): the same taps set the values the renderer follows, so they always show.
  if (revised.recipe && typeof revised.recipe === "object") {
    const r = { ...revised.recipe };
    if (asks.includes("bigger_captions")) r.captionSize = "large";
    if (asks.includes("smaller_captions")) r.captionSize = "small";
    if (asks.includes("faster")) r.pace = "fast";
    if (asks.includes("slower")) r.pace = "calm";
    if (asks.includes("grade") && r.look === "natural") r.look = "warm";
    if (asks.includes("original_color")) r.look = "natural";
    if ((asks.includes("bigger_captions") || asks.includes("smaller_captions")) && r.captions === "none") r.captions = "lower-clean";
    revised.recipe = r;
    if (asks.includes("fewer_effects")) {
      const half = (list: unknown) => Array.isArray(list) ? list.filter((_: unknown, i: number) => i % 2 === 0) : [];
      const beforeA = Array.isArray(original.animations) ? original.animations.length : 0;
      const beforeE = Array.isArray(original.edits) ? original.edits.length : 0;
      if ((revised.animations || []).length >= beforeA) revised.animations = half(original.animations);
      if ((revised.edits || []).length >= beforeE) revised.edits = half(original.edits);
    }
  }
  return revised;
}
