// Decide lists every decision waiting on Peezy. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { decisionsOf, visible, endOfDay } from "../../app/src/lib/decide.ts";

test("videos waiting on you, retries and retests become decisions; posted and dropped don't", () => {
  const d = decisionsOf([
    { id: "a", title: "A", turn: "you", stage: "variants" },
    { id: "b", title: "B", turn: "you", stage: "review" },
    { id: "c", turn: "you", stage: "posted" },
    { id: "d", turn: "you", stage: "dropped" },
    { id: "e", title: "E", turn: "editor", stage: "review", directorStatus: "needs_retry" },
    { id: "f", title: "F", turn: "editor", stage: "cut", retest: { approved: false, approveUrl: "https://x.test/a" } },
    { id: "g", turn: "editor", stage: "cut", retest: { approved: false, approveUrl: "http://x.test/a" } },
  ], [], []);
  assert.deepEqual(d.map(x => [x.videoId, x.what, x.blocks]), [
    ["a", "Pick the version to post", "Blocks posting"],
    ["b", "Watch the edit and approve it", "Blocks the final versions"],
    ["e", "Try the AI Director again", "Blocks the edit"],
    ["f", "Approve the tighter cut", "Blocks the retest"],
  ]);
  assert.equal(d[0].title, "A");
});

test("carousels and scripts", () => {
  const d = decisionsOf([], [{ id: "1", title: "C1" }, { id: "2", pickedVersion: "Bold" }, { id: "3", status: "posted" }],
    [{ id: "s1", status: "new", gate: { verdict: "FIX" } }, { id: "s2", status: "new", approved: true }, { id: "s3", status: "filmed" }]);
  assert.deepEqual(d.map(x => [x.kind, x.title, x.what]), [
    ["carousel", "C1", "Pick a carousel version"],
    ["scripts", "1 script", "Read the suggested fixes"],
    ["scripts", "1 script", "Approve to film"],
  ]);
});

test("Later hides a card until the end of that day only", () => {
  const list = decisionsOf([{ id: "a", turn: "you", stage: "cut" }], [], []);
  const now = new Date(2026, 11, 22, 10).getTime();
  const later = { [list[0].key]: endOfDay(new Date(now)) };
  assert.equal(visible(list, later, now).length, 0);
  assert.equal(visible(list, later, new Date(2026, 11, 23, 0, 1).getTime()).length, 1);
});
