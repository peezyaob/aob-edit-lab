import test from "node:test";
import assert from "node:assert/strict";
import { effectClips, requestClips } from "../../app/src/lib/projectClips.ts";

const ok = { id: "1", status: "done", approvedCredits: 12, videoId: "v", uploadId: "u", title: "Night city", startSeconds: 4, duration: 5, result: { url: "https://x.test/a.mp4" } };
const of = (x: object) => requestClips([{ ...ok, ...x }], { id: "v", uploadId: "u" });
test("only finished, approved requests of this video and this upload are listed", () => {
  assert.deepEqual(of({}), [{ key: "h1", name: "Night city", url: "https://x.test/a.mp4", start: 4, seconds: 5 }]);
  for (const x of [{ status: "suggested" }, { status: "quoted" }, { status: "approved" }, { status: "making" }, { status: "failed" }, { approvedCredits: null }, { videoId: "other" }, { videoId: undefined }, { uploadId: "old" }]) assert.deepEqual(of(x), [], JSON.stringify(x));
  assert.equal(of({ approvedCredits: null, approvedAt: "2026-12-20T00:00:00Z" }).length, 1); assert.equal(of({ uploadId: undefined }).length, 1);
});
test("no usable link is said, not hidden", () => { for (const result of [null, {}, { url: "http://x.test/a.mp4" }, { url: 3 }]) assert.equal(of({ result })[0].url, ""); });
test("a missing start second stays missing", () => assert.deepEqual([of({ startSeconds: undefined })[0].start, of({ duration: "x" })[0].seconds], [null, null]));
test("paid effects count when completed", () => {
  assert.deepEqual(effectClips([{ id: "a", status: "completed", prompt: "Gold light", url: "https://x.test/b.mp4", start_seconds: 0, seconds: 5 }, { id: "b", status: "running" }, null]), [{ key: "ea", name: "Gold light", url: "https://x.test/b.mp4", start: 0, seconds: 5 }]);
  assert.deepEqual(effectClips(undefined), []);
});
