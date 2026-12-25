import assert from "node:assert/strict";
import test from "node:test";
import { downloadLink, getFile, storyName, typeOf, videoName } from "../../app/src/lib/saveFile.ts";

test("a saved video has a name he can find and keeps its real type", () => {
  assert.equal(videoName("Free Business Help!", "Signature Cut", "https://x.test/r/abc.mp4?token=1"), "free-business-help-signature-cut.mp4");
  assert.equal(videoName("", "", "https://x.test/file"), "video.mp4"); assert.equal(typeOf("a.mp4"), "video/mp4");
});
test("a Story is saved as the picture or video it is", () => {
  assert.equal(storyName("Read Your Report", 2, "https://x.test/s/a.PNG?token=1"), "read-your-report-story-2.png"); assert.equal(typeOf("a.png"), "image/png");
  assert.equal(storyName("", 1, "", "video"), "story-1.mp4"); assert.equal(storyName("", 1, "https://x.test/blob"), "story-1.jpg"); assert.equal(typeOf("a.jpg"), "image/jpeg");
});
test("the download link keeps its signature and asks for a file", () => {
  const u = new URL(downloadLink("https://x.test/r/a.mp4?token=ab.c-d_e", "my-cut.mp4"));
  assert.equal(u.searchParams.get("token"), "ab.c-d_e"); assert.equal(u.searchParams.get("download"), "my-cut.mp4"); assert.equal(downloadLink("nope", "a"), "nope");
});
test("a whole file is kept, and a short or refused one never is", async t => {
  const get = (r: Response) => { t.mock.method(globalThis, "fetch", async () => r); return getFile("u", "a.mp4", () => {}, new AbortController().signal); };
  const f = await get(new Response("12345", { headers: { "content-length": "5" } })); assert.deepEqual([f.size, f.type, f.name], [5, "video/mp4", "a.mp4"]);
  await assert.rejects(get(new Response("123", { headers: { "content-length": "5" } })), /short/); await assert.rejects(get(new Response("no", { status: 400 })), /400/);
});
