// Batch 5 publishing preparation rules. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { textChecks, readiness, fullCaption, tagList, type PostDraft, type Check } from "../../app/src/lib/qc.ts";

const draft = (p: Partial<PostDraft> = {}): PostDraft => ({ renderId: "r1", title: "T", caption: "Fix your credit", cta: "Comment GUIDE", hashtags: "#credit #money",
  alt: "Peezy talking", firstComment: "", coverAt: 0, when: "", tz: "America/Los_Angeles", ...p });
const pass = (id: string): Check => ({ id, label: id, status: "pass", detail: "" });

test("caption length counts the call to action and hashtags", () => {
  assert.equal(fullCaption(draft()), "Fix your credit\n\nComment GUIDE\n\n#credit #money");
  const long = textChecks(draft({ caption: "x".repeat(2190) }), "instagram").find(c => c.id === "caption")!;
  assert.equal(long.status, "fail");
  assert.equal(textChecks(draft({ caption: "" }), "instagram").find(c => c.id === "caption")!.status, "fail");
});

test("hashtag limits per destination, YouTube needs a title under 100", () => {
  const many = Array.from({ length: 31 }, (_, i) => "#t" + i).join(" ");
  assert.equal(tagList(many).length, 31);
  assert.equal(textChecks(draft({ hashtags: many }), "instagram").find(c => c.id === "tags")!.status, "fail");
  assert.equal(textChecks(draft({ title: "" }), "youtube").find(c => c.id === "title")!.status, "fail");
  assert.equal(textChecks(draft({ title: "x".repeat(101) }), "youtube").find(c => c.id === "title")!.status, "fail");
  assert.equal(textChecks(draft(), "instagram").find(c => c.id === "title"), undefined);
});

test("readiness: Posted only from the server record; blocking failures never read as ready; stale checks reset to Draft", () => {
  const ok = [pass("media"), pass("caption")];
  assert.equal(readiness(ok, false, false), "Ready for review");
  assert.equal(readiness([...ok, { id: "sound", label: "Sound", status: "fail", detail: "" }], false, false), "Needs fixes");
  assert.equal(readiness([...ok, { id: "sync", label: "Sync", status: "unchecked", detail: "" }], false, false), "Ready for review");
  assert.equal(readiness(ok, false, true), "Draft");
  assert.equal(readiness(null, false, false), "Draft");
  assert.equal(readiness([pass("caption")], false, false), "Draft"); // the file itself was never checked
  assert.equal(readiness(null, true, false), "Posted");
});
