import test from "node:test";
import assert from "node:assert/strict";
import { cleanStory, cleanWants, stillBlocks, storyRules, wantsNote } from "../../supabase/functions/aob-ai-director/story.ts";

test("only known choices are kept, and nothing picked means nothing changes", () => {
  assert.deepEqual(cleanWants({ seconds: 60, framing: "whole", timeline: true, other: 1 }), { seconds: 60, framing: "whole", timeline: true });
  for (const x of [null, "60", {}, { seconds: 45, framing: "tight", timeline: "yes" }]) assert.equal(cleanWants(x), null);
  assert.equal(wantsNote(null), ""); assert.equal(storyRules(null, 270, true), ""); assert.equal(storyRules({ framing: "whole" }, 270, true), "");
});

test("the second look is asked for the length and the chapters, but only for a cut when the footage is longer", () => {
  const long = storyRules({ seconds: 60, timeline: true }, 272, true);
  assert.match(long, /60-second/); assert.match(long, /55 to 60 seconds/); assert.match(long, /story\.chapters: 3 to 7/); assert.match(long, /fall inside a kept part/);
  assert.match(storyRules({ seconds: 60 }, 58, false), /nothing is cut/);
});

test("an answer is tidied: in order, no overlaps, inside the footage", () => {
  const s = cleanStory({ keep: [{ start: 20, end: 24, score: 9 }, { start: 5, end: 9 }, { start: 8, end: 11, score: 30 }, { start: 90, end: 120 }, { start: "x", end: 3 }, { start: 50, end: 50.2 }],
    chapters: [{ at: 20, name: "  The   food " }, { at: 5, name: "Pull up" }, { at: 20.5, name: "Too close" }, { at: 30 }] }, { seconds: 60, timeline: true }, 100)!;
  assert.deepEqual(s.keep.map((k) => [k.start, k.end, k.score]), [[5, 11, 10], [20, 24, 9], [90, 100, 5]]);
  assert.deepEqual(s.chapters, [{ at: 5, name: "Pull up" }, { at: 20, name: "The food" }]);
});

test("no usable answer is null, so the worker picks", () => {
  for (const x of [undefined, {}, { keep: "all" }, { keep: [], chapters: [{ at: 1, name: "One" }] }]) assert.equal(cleanStory(x, { seconds: 30, timeline: true }, 100), null);
  assert.equal(cleanStory({ keep: [{ start: 1, end: 9 }] }, null, 100), null);
});

test("pictures: only real ones, labeled with their second", () => {
  const b = stillBlocks([{ at: 3.8, image: "AAAA" }, { at: 5, image: "data:image/png,x" }, { at: "x", image: "AAAA" }, null]);
  assert.equal(b.length, 2); assert.equal(b[0].text, "3.8s"); assert.equal(b[1].source.media_type, "image/jpeg");
  assert.equal(stillBlocks(Array.from({ length: 90 }, (_, i) => ({ at: i, image: "AAAA" }))).length, 80);
});
