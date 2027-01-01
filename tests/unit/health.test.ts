// What the Health screen says about a render, a plan, a check-in and an AI clip. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { candidates, checkIns, plainWhy, readClip, readPlan, readRender, span, type Row } from "../../app/src/lib/health.ts";
import { quietAgain, STOPPED_TWICE, wentQuiet } from "../../supabase/functions/aob-director-render/retry.ts";

const now = Date.parse("2026-12-23T12:00:00Z"), ago = (min: number) => new Date(now - min * 60000).toISOString();
const row = (x: Partial<Row>): Row => ({ id: "r", version_index: 0, status: "rendering", stage: "rendering", stage_at: ago(5), attempts: 1, ...x });
const state = (x: Partial<Row>) => readRender(row(x), now).state;

test("a render is stuck only when the server's own limits say so", () => {
  assert.equal(state({}), "rendering");
  assert.equal(state({ stage_at: ago(74) }), "rendering");
  assert.equal(state({ stage_at: ago(75) }), "stuck", "past the encoder and file check limits");
  assert.equal(state({ stage: "cutting", stage_at: ago(110) }), "rendering", "other steps have no limit before two hours");
  assert.equal(state({ stage: "waiting", stage_at: ago(119) }), "waiting", "a normal wait behind the other versions");
  assert.equal(state({ stage: "waiting", stage_at: ago(120) }), "stuck");
  assert.match(readRender(row({ stage_at: ago(130) }), now).next!, /After 3 hours .* back in line/);
  assert.match(readRender(row({ stage_at: ago(200), attempts: 3 }), now).next!, /past the 3 hour limit.*marks it failed/);
  assert.equal(state({ stage: "waiting", stage_at: ago(1), error: "Could not open the saved clip for rendering." }), "stuck");
});
test("missing facts are said to be missing", () => {
  for (const stage_at of [null, undefined, "soon"]) assert.equal(state({ stage_at }), "unsure");
  assert.equal(state({ status: "paused" }), "unsure");
  assert.match(readRender(row({ status: "queued", attempts: 0 }), now).detail!, /isn't told how long/);
  assert.match(readRender(row({ status: "queued", attempts: 0 }), now, "", { id: "r", updated_at: ago(12) }).detail!, /In line for 12 min/);
  assert.equal(state({ stage_at: ago(-10) }), "rendering", "a clock that runs ahead isn't a problem");
});
test("only a finished render with a file counts as finished", () => {
  assert.equal(state({ status: "completed", output_url: "https://x" }), "done");
  assert.equal(state({ status: "completed", output_url: null }), "unsure");
  assert.equal(state({ status: "failed", output_url: "https://x", error: "x" }), "failed");
  assert.equal(state({ status: "failed", error: "Removed by owner." }), "removed");
});
test("a retry in line says what went wrong last time", () => {
  const r = readRender(row({ status: "queued", attempts: 2, error: "ffmpeg timed out after 900s" }), now);
  assert.equal(r.state, "waiting"); assert.match(r.detail!, /15 minute limit.*2 of 3 tries used/); assert.equal(r.raw, "ffmpeg timed out after 900s");
});
test("worker errors read in plain words", () => {
  for (const [e, want] of [["ffmpeg was stopped by SIGKILL (usually out of memory)", /memory/], ["Worker lease expired after the retry limit.", /stopped answering/], ["Output QC failed: The source has audio but the render has no audio track.", /sound/],
    ["Output QC failed: the render is 1.0s long but its footage is 4.0s.", /cut short/], ["curl exited with status 22: 413", /storage/], ["ffmpeg exited with status 1: bad", /couldn't process/], ["HTTP Error 401: Unauthorized", /lost its connection/], ["", /No reason/], ["zork", /doesn't recognise/]] as [string, RegExp][]) assert.match(plainWhy(e), want);
});
test("plans use the app's three minute rule", () => {
  assert.equal(readPlan({ directorStatus: "ready", directorPlan: {} }, now), null);
  assert.equal(readPlan({ directorStatus: "analyzing", updatedAt: ago(2) }, now)!.state, "rendering");
  assert.equal(readPlan({ directorStatus: "analyzing", updatedAt: ago(3) }, now)!.state, "stuck");
  assert.equal(readPlan({ directorStatus: "needs_retry", directorError: "Too long" }, now)!.raw, "Too long");
});
test("a clip nobody planned is reported, a finished older one is not", () => {
  assert.equal(readPlan({ updatedAt: ago(10) }, now)!.state, "unsure");
  assert.equal(readPlan({ directorStatus: "ready", updatedAt: ago(10) }, now)!.state, "unsure");
  assert.equal(readPlan({ updatedAt: ago(1) }, now), null, "just uploaded");
  assert.equal(readPlan({ updatedAt: ago(10), link: "https://x" }, now), null);
});
test("only uploaded, unposted videos are checked", () => {
  const up = { id: "u", done: true };
  assert.deepEqual(candidates([{ upload: up }, { upload: up, stage: "posted" }, { upload: { id: "u", done: false } }, {}]).length, 1);
});
test("a teammate is only shown as fine with a recent, good check-in", () => {
  const w = Object.fromEntries(checkIns([{ id: "don", ok: true, at: ago(60) }, { id: "editor", ok: true, at: ago(17 * 60) }, { id: "stan", ok: false, at: ago(5), note: "No key" }, { id: "joan", ok: true }], now).map(x => [x.id, x.tone]));
  assert.deepEqual(w, { don: "ok", editor: "bad", stan: "bad", joan: "idle", coach: "idle" });
});
test("clip costs are the recorded numbers or none", () => {
  assert.equal(readClip({ id: "c", status: "done", credits: 12, approvedCredits: 12, result: { url: "https://x" } }, now).cost, "Price on record: 12 credits, you approved 12 credits");
  assert.equal(readClip({ id: "c", status: "suggested", credits: null, approvedCredits: 9 }, now).cost, "No price recorded", "an old approval isn't a price");
  assert.equal(readClip({ id: "c", status: "done" }, now).tone, "bad", "ready without a file isn't ready");
  assert.match(readClip({ id: "c", status: "making", updatedAt: ago(90) }, now).detail!, /1 hr 30 min ago.*can't tell/);
  assert.equal(readClip({ id: "c", status: "quoted", credits: 0 }, now).cost, "Price on record: 0 credits");
});
test("spans", () => assert.deepEqual([0, 5, 60, 130, 3000].map(m => span(m * 60000)), ["less than a minute", "5 min", "1 hr", "2 hr 10 min", "2 days"]));

test("a killed worker's render is taken back once its check-ins stop, and never while they continue", () => {
  const r = (heard: number, step: number, status = "rendering") => wentQuiet({ status, stage_at: ago(step), updated_at: ago(heard) }, now);
  assert.equal(r(6, 40), true);
  assert.equal(r(4, 40), false);
  assert.equal(r(1, 100), false); // a long export that still reports in
  assert.equal(r(60, 60), false); // an older worker never reports in: the three-hour rule stands
  assert.equal(r(16, 40, "completed"), false);
  assert.equal(wentQuiet({ status: "rendering", stage_at: null, updated_at: ago(60) }, now), false);
});

test("a video that stops the worker twice is not tried a third time, and says why", () => {
  assert.deepEqual([0, 1, 2, 3].map(quietAgain), [true, true, false, false]);
  assert.match(plainWhy(STOPPED_TWICE), /ran out of memory/);
});
