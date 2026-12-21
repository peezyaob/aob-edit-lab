// Upload order rules for the Studio. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { clipOrder, uploadOrder, MAX_CLIPS } from "../../app/src/lib/clipOrder.ts";

const clip = (name: string, lastModified: number) => ({ name, lastModified });
const names = (l: { name?: string }[]) => l.map((c) => c.name);

test("filming order: oldest first", () => {
  assert.deepEqual(names(clipOrder([clip("b.mp4", 300), clip("a.mp4", 100), clip("c.mp4", 200)])), ["a.mp4", "c.mp4", "b.mp4"]);
});

test("same time: names compare numbers as numbers", () => {
  assert.deepEqual(names(clipOrder([clip("IMG_10.MOV", 5), clip("IMG_2.MOV", 5), clip("IMG_1.MOV", 5)])), ["IMG_1.MOV", "IMG_2.MOV", "IMG_10.MOV"]);
});

test("missing times sort first and do not throw", () => {
  assert.deepEqual(names(clipOrder([clip("b", 2), { name: "a" }, clip("c", 1)])), ["a", "c", "b"]);
});

test("caps at ten clips", () => {
  const many = Array.from({ length: 13 }, (_, i) => clip(`c${i}.mp4`, i));
  assert.equal(MAX_CLIPS, 10);
  assert.deepEqual(names(clipOrder(many)), names(many.slice(0, 10)));
  assert.equal(uploadOrder(many, { manualOrder: true }).length, 10);
});

test("hand-arranged order is kept for ordinary uploads", () => {
  const picked = [clip("third", 3), clip("first", 1), clip("second", 2)];
  assert.deepEqual(names(uploadOrder(picked, { manualOrder: true })), ["third", "first", "second"]);
});

test("music videos always use filming order, even when rearranged", () => {
  const picked = [clip("third", 3), clip("first", 1), clip("second", 2)];
  assert.deepEqual(names(uploadOrder(picked, { manualOrder: true, song: { name: "song.mp3" } })), ["first", "second", "third"]);
});

test("without a hand-arranged order, filming order is used", () => {
  const picked = [clip("third", 3), clip("first", 1)];
  assert.deepEqual(names(uploadOrder(picked, {})), ["first", "third"]);
});

test("does not change the list it was given", () => {
  const picked = [clip("b", 2), clip("a", 1)];
  clipOrder(picked); uploadOrder(picked, { manualOrder: true });
  assert.deepEqual(names(picked), ["b", "a"]);
});
