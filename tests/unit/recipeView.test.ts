import { test } from "node:test";
import assert from "node:assert/strict";
import { performerPrompt } from "../../supabase/functions/_shared/performer.ts";
import { recipeRows, timeline, clipRequest, tipOf } from "../../app/src/lib/recipeView.ts";

test("recipe rows read in plain words, unknown values left out", () => {
  const rows = recipeRows({ look: "film", frame: "letterbox", captions: "film-subtitle", captionSize: "medium", pace: "calm", camera: "zoomy" });
  assert.deepEqual(rows, [["Look", "Film look with grain"], ["Frame", "Black film bars"], ["Captions", "Film subtitles in the lower bar, medium"],
    ["Pace", "Calm, keeps every pause"]]);
  assert.deepEqual(recipeRows(undefined), []);
});

test("edits and animations merge in time order", () => {
  const t = timeline([{ at: 12.4, type: "punch-in", why: "money" }], [{ at: 3, type: "word-pop", text: "credit" }, { at: 5, type: "boom" }]);
  assert.deepEqual(t, [{ at: "0:03", what: 'Word pops up: "credit"', why: "" }, { at: "0:12", what: "Zoom in", why: "money" }]);
});

test("an AI clip idea becomes a suggested request: no price, nothing made", () => {
  const d = clipRequest({ idea: "City at dusk", prompt: performerPrompt("Slow push-in"), at: 64, seconds: 7, why: "covers the jump" }, "v1", "Cinematic", "2026-12-22T00:00:00Z");
  assert.equal(d.status, "suggested");
  assert.equal(d.duration, 8);
  assert.equal(d.kind, "restyle");
  assert.equal(d.why, "Cinematic, at 1:04: covers the jump");
  assert.equal(d.videoId, "v1");
  assert.equal(d.startSeconds, 64);
});

test("an idea that isn't about his own footage can't become a request", () => {
  assert.throws(() => clipRequest({ idea: "City at dusk", prompt: "Slow aerial over a city at dusk, 9:16", at: 64 }, "v1", "Cinematic", "2026-12-22T00:00:00Z"), /source-based/);
});

test("the tip is the lowest part's next edit, without its score, and only when it is short", () => {
  assert.equal(tipOf({ hook: { score: 70, next: "Later" }, audio: { score: 40, next: " Lower the music. " } }), "Lower the music.");
  assert.equal(tipOf({ hook: { score: 40, next: "x".repeat(141) } }), ""); assert.equal(tipOf({ hook: { next: "No score" } }), ""); assert.equal(tipOf(undefined), "");
});
