import test from "node:test";
import assert from "node:assert/strict";
import { build, blankGrade, manualGrade } from "../../app/src/room/color.ts";
import { gradeStyle, measureGrade, recommendGrades, readyForAdvice, type Candidate } from "../../app/src/room/gradeAdvisor.ts";

const neutral = build((r,g,b) => [r,g,b]);
const warm = manualGrade({ ...blankGrade(), warmth: .5 }).table;
const cooler = manualGrade({ ...blankGrade(), warmth: -.5 }).table;
const punch = manualGrade({ ...blankGrade(), contrast: .16, saturation: .18 }).table;
const mono = manualGrade({ ...blankGrade(), saturation: -1 }).table;
const made = (id: string, table = neutral, log = false, name = id): Candidate => ({ id, name, log, traits: measureGrade(table) });
const candidates = [made("neutral"), made("warm", warm), made("cool", cooler), made("punch", punch), made("mono", mono)];

test("chosen color direction takes precedence over mood; unknown is conservative", () => {
  assert.equal(gradeStyle("Dark and gold", "Clean talk"), "warm-dark");
  assert.equal(gradeStyle("Clean Talk", "Gritty night"), "natural");
  assert.equal(gradeStyle("", "Street night"), "moody");
  assert.equal(gradeStyle("Cool", ""), "cool");
  assert.equal(gradeStyle("Black-and-white", ""), "mono");
  assert.equal(gradeStyle("My own direction", ""), "natural");
});
test("automatic advice waits for technical conversion when D-Log M is configured", () => {
  assert.equal(readyForAdvice({profile:"dlogm",lut:""}), false);
  assert.equal(readyForAdvice({profile:"dlogm",lut:"table"}), true);
  assert.equal(readyForAdvice({profile:"normal",lut:""}), true);
});
test("test patches measure identity, warm and cool in the right direction", () => {
  const n = measureGrade(neutral)!;
  assert.ok(Math.abs(n.contrast - 1) < 1e-6 && Math.abs(n.saturation - 1) < 1e-6 && Math.abs(n.warmth) < 1e-6);
  assert.ok(measureGrade(warm)!.warmth > 0.09);
  assert.ok(measureGrade(cooler)!.warmth < -0.09);
  assert.equal(n.swatches.length, 5);
});
test("best match follows the measured table instead of its filename", () => {
  const mistaken = [made("a", cooler, false, "Golden"), made("b", warm, false, "Ice"), made("c")];
  assert.equal(recommendGrades(mistaken, "warm")[0].id, "b");
  assert.equal(recommendGrades(mistaken, "cool")[0].id, "a");
  assert.equal(recommendGrades(mistaken, "natural")[0].id, "c");
  assert.equal(recommendGrades(candidates, "vivid")[0].id, "punch");
});
test("only recommend up to three distinct compatible LUTs; never pad with log or duplicates", () => {
  const results = recommendGrades([...candidates, made("log", warm, true), made("copy", neutral), made("neutral")], "natural");
  assert.equal(results.length, 3);
  assert.ok(results.every(x => !["log","mono"].includes(x.id)));
  assert.ok(results.filter(x => ["copy","neutral"].includes(x.id)).length === 1);
  assert.ok(results.every(x => x.reason && x.swatches.length === 5));
  assert.equal(recommendGrades([made("only", neutral)], "natural").length, 1);
  assert.equal(recommendGrades([made("log", neutral, true)], "natural").length, 0);
});
test("do not recommend missing, crushed, clipping, reverse or severe cast tables", () => {
  const missing: Candidate = { id: "missing", name: "Missing", log: false, traits: null };
  const extreme = [missing, made("black", build(() => [0,0,0])), made("invert", build((r,g,b) => [1-r,1-g,1-b])),
    made("cast", build((r,g,b) => [r,0.15,b])), made("broken", new Float32Array(5))];
  assert.deepEqual(recommendGrades(extreme, "natural"), []);
});
test("black and white is only selected automatically for that direction", () => {
  assert.equal(recommendGrades(candidates, "mono")[0].id, "mono");
  assert.equal(recommendGrades(candidates, "mono").length, 1);
  assert.ok(!recommendGrades(candidates, "natural").some(x => x.id === "mono"));
});
