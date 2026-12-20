import { applyAsks } from "./revise.ts";

function eq(a: unknown, b: unknown, msg: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg + ": " + JSON.stringify(a) + " !== " + JSON.stringify(b));
}
const base = { captionStyle: "Small minimal captions at the bottom", pacing: "Slow, deliberate holds", motion: "", transitions: "soft fades",
  color: "original", hookFx: "slam", visuals: ["pill", "note", "scribble"], moments: [{ visual: "pill" }, { visual: "scribble" }] };
const fx = new Set(["slam", "bar", "behind"]);

Deno.test("bigger captions always ends up large and bold, small words removed", () => {
  const r = applyAsks(base, { ...base }, ["bigger_captions"], fx);
  eq(/large/i.test(r.captionStyle) && !/small|minimal/i.test(r.captionStyle), true, r.captionStyle);
  eq(/bottom/.test(r.captionStyle), true, "position kept");
});
Deno.test("faster removes slow words everywhere and adds fast words", () => {
  const r = applyAsks(base, { ...base }, ["faster"], fx);
  eq(/slow|deliberate|cinematic|calm|measured/i.test([r.pacing, r.motion, r.transitions].join(" ")), false, r.pacing);
  eq(/fast|snappy/i.test(r.pacing), true, r.pacing);
});
Deno.test("a model answer that already says large is left alone", () => {
  const r = applyAsks(base, { ...base, captionStyle: "Huge kinetic words, center" }, ["bigger_captions"], fx);
  eq(r.captionStyle, "Huge kinetic words, center", "unchanged");
});
Deno.test("fewer effects drops one visual and its moments when the model kept them all", () => {
  const r = applyAsks(base, { ...base }, ["fewer_effects"], fx);
  eq(r.visuals, ["pill", "note"], "one fewer");
  eq(r.moments, [{ visual: "pill" }], "moments follow");
});
Deno.test("new hook switches the effect when the model kept the old one", () => {
  const r = applyAsks(base, { ...base }, ["new_hook"], fx);
  eq(r.hookFx !== "slam" && fx.has(r.hookFx), true, r.hookFx);
});
Deno.test("color taps set the exact renderer values", () => {
  eq(applyAsks(base, { ...base }, ["grade"], fx).color, "grade", "grade");
  eq(applyAsks(base, { ...base, color: "grade" }, ["original_color"], fx).color, "original", "original");
});
Deno.test("no catalog: effect taps change nothing", () => {
  const r = applyAsks(base, { ...base }, ["fewer_effects", "new_hook"], null);
  eq([r.visuals, r.hookFx], [base.visuals, "slam"], "unchanged");
});
