import { test } from "node:test";
import assert from "node:assert/strict";
import { unfinishedOrder, uploadKey } from "../../app/src/lib/uploadResume.ts";

const f = (name: string, size = 10) => ({ name, size }), PARTS = "lab_finish_upload_parts", now = 1e12;
const saved = (files: { name: string; size: number }[], ago = 1, finish = PARTS) => ({ key: uploadKey(finish, "LAB AB12", files), at: now - ago * 3600000 });
const names = (l: { name: string }[] | null) => l && l.map((x) => x.name).join();

test("the same clips in another order come back in the first order", () =>
  assert.equal(names(unfinishedOrder([f("b"), f("c"), f("a")], PARTS, [saved([f("a"), f("b"), f("c")])], now)), "a,b,c"));
test("another clip, another size or one clip more is another upload", () => {
  const was = [saved([f("a"), f("b")])];
  assert.equal(unfinishedOrder([f("a"), f("c")], PARTS, was, now), null);
  assert.equal(unfinishedOrder([f("a"), f("b", 11)], PARTS, was, now), null);
  assert.equal(unfinishedOrder([f("a"), f("b"), f("c")], PARTS, was, now), null);
});
test("an old upload or another kind is left alone, and the newest wins", () => {
  const l = [f("a"), f("b")];
  assert.equal(unfinishedOrder(l, PARTS, [saved(l, 24)], now), null);
  assert.equal(unfinishedOrder(l, PARTS, [saved(l, 1, "lab_finish_music_upload")], now), null);
  assert.equal(names(unfinishedOrder(l, PARTS, [saved([f("a"), f("b")], 5), saved([f("b"), f("a")], 2)], now)), "b,a");
});
test("two clips with the same name and size are both kept", () => {
  const x = { ...f("a"), n: 1 }, y = { ...f("a"), n: 2 };
  assert.deepEqual(unfinishedOrder([x, y], PARTS, [saved([f("a"), f("a")])], now), [x, y]);
});
test("a damaged saved record is skipped", () => assert.equal(unfinishedOrder([f("a")], PARTS, [{ key: "labup::nope", at: now }], now), null));
