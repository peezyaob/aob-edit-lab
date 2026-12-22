// Picking up a plan the phone missed. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardPatch, needsPlan } from "../../app/src/lib/recoverModel.ts";

test("only a finished upload without a plan asks the server", () => {
  assert.equal(needsPlan({ upload: { id: "u", done: true } }), true);
  assert.equal(needsPlan({ upload: { id: "u", done: true }, directorStatus: "analyzing" }), true);
  assert.equal(needsPlan({ upload: { id: "u", done: true }, directorPlan: { versions: [] } }), true);
  assert.equal(needsPlan({ upload: { id: "u", done: true }, directorPlan: { versions: [{}, {}, {}] } }), false);
  assert.equal(needsPlan({ upload: { id: "u", done: false } }), false);
  assert.equal(needsPlan({}), false);
});

test("the card gets the same fields the upload flow saves", () => {
  const plan = { versions: [{ styleId: "noir", color: "grade", hookFx: "", visuals: ["map"] }, {}, {}] };
  assert.deepEqual(cardPatch(plan, { by: "ai-director" }, "T"), {
    directorPlan: plan, suggest: { by: "ai-director" }, directorStatus: "ready", directorError: "",
    layout: "noir", color: "grade", hookFx: "", visuals: ["map"], updatedAt: "T",
  });
  assert.deepEqual(cardPatch({ versions: [{ styleId: "raw" }] }, null, "T").visuals, []);
});
