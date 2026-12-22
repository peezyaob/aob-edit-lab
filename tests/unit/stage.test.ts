// Stage colors map every existing status to one look. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { stageOf, scriptStage, type PlainStatus } from "../../app/src/lib/stage.ts";

const s = (label: string, tone: PlainStatus["tone"], group: PlainStatus["group"]): PlainStatus => ({ label, tone, group });

test("every status from statusOf gets the right stage look", () => {
  assert.equal(stageOf(s("Posted", "idle", "done")), "posted");
  assert.equal(stageOf(s("Picked · posts at the next slot", "ok", "done")), "ready");
  assert.equal(stageOf(s("Needs attention", "warn", "needs")), "stuck");
  assert.equal(stageOf(s("Ready to post", "ok", "needs")), "review");
  assert.equal(stageOf(s("Review the cuts", "ok", "needs")), "review");
  assert.equal(stageOf(s("AI Director planning", "busy", "working")), "edit");
  assert.equal(stageOf(s("Waiting for footage", "idle", "footage")), "script");
  assert.equal(stageOf(s("Cut", "busy", "working")), "edit");
});

test("scripts: waiting on you is gold, approved is script, filmed is film", () => {
  assert.equal(scriptStage(false, false), "review");
  assert.equal(scriptStage(false, true), "script");
  assert.equal(scriptStage(true, false), "film");
  assert.equal(scriptStage(true, true), "film");
});
