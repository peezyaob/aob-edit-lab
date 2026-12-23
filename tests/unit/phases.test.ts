// The six project phases and the pipeline. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { PHASES, phaseOf, phaseMarks, pipeline } from "../../app/src/lib/phases.ts";
const v = (x: object) => ({ id: "v", ...x }) as never;

test("a video's phase comes from its real status", () => {
  assert.equal(PHASES.length, 6);
  assert.equal(phaseOf(v({})), "capture");
  assert.equal(phaseOf(v({ upload: { done: true } })), "create");
  assert.equal(phaseOf(v({ upload: { done: true }, directorStatus: "analyzing" })), "create");
  assert.equal(phaseOf(v({ upload: { done: true }, directorStatus: "needs_retry" })), "create");
  assert.equal(phaseOf(v({ upload: { done: true }, directorStatus: "ready" })), "review");
  assert.equal(phaseOf(v({ stage: "review", turn: "you", engineId: "e1" })), "review");
  assert.equal(phaseOf(v({ stage: "dropped", engineId: "e1" })), "create");
  assert.equal(phaseMarks(v({ stage: "review", turn: "you", engineId: "e1" })).capture, "done");
  assert.equal(phaseOf(v({ stage: "variants" })), "publish");
  assert.equal(phaseOf(v({ stage: "variants", source: "personal", upload: { done: true }, directorStatus: "ready" })), "review");
  assert.equal(phaseOf(v({ stage: "posted" })), "grow");
});

test("work that never happened is skipped, not done", () => {
  const free = phaseMarks(v({ upload: { done: true }, directorStatus: "ready" }));
  assert.deepEqual([free.plan, free.capture, free.create, free.review, free.publish], ["skipped", "done", "done", "now", "next"]);
  assert.equal(phaseMarks(v({ scriptId: "s1", upload: { done: true } })).plan, "done");
  assert.equal(phaseMarks(v({ stage: "posted", upload: { done: true } })).review, "skipped");
  assert.equal(phaseMarks(v({ stage: "posted", upload: { done: true }, pickedVariant: "A" })).review, "done");
});

test("an idea, its script and its video are one project", () => {
  const cards = pipeline([v({ id: "v1", scriptId: "s1", title: "One" })],
    [{ id: "s1", title: "One" }, { id: "s2", title: "Two", approved: true }, { id: "s3" }, { id: "s4", status: "filmed" }, { id: "s5", status: "skipped" }],
    [{ id: "i1", scriptId: "s1", text: "One" }, { id: "i2", text: "New", status: "new" }, { id: "i3", status: "done" }]);
  assert.deepEqual(cards.map(c => [c.key, c.phase]), [["vv1", "capture"], ["ss2", "capture"], ["ss3", "plan"], ["ii2", "plan"]]);
});
