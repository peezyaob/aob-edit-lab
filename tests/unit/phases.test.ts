// The six project phases and the pipeline. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { PHASES, choosingNext, finishedEdit, mainVersion, nextActions, noneRendered, notInVideo, phaseOf, phaseMarks, pipeline, versionState, whyFailed } from "../../app/src/lib/phases.ts";
const v = (x: object) => ({ id: "v", ...x }) as never;

test("a video's phase comes from its real status", () => {
  assert.equal(PHASES.length, 6);
  assert.equal(phaseOf(v({})), "capture");
  assert.equal(phaseOf(v({ upload: { done: true } })), "create");
  assert.equal(phaseOf(v({ upload: { done: true }, directorStatus: "analyzing" })), "create");
  assert.equal(phaseOf(v({ upload: { done: true }, directorStatus: "needs_retry" })), "create");
  assert.equal(phaseOf(v({ upload: { done: true }, directorStatus: "ready" })), "review");
  assert.equal(phaseOf(v({ stage: "review", turn: "you", engineId: "e1" })), "review");
  assert.equal(phaseOf(v({ stage: "dropped", engineId: "e1" })), "create");
  assert.equal(phaseMarks(v({ stage: "review", turn: "you", engineId: "e1" })).capture, "done");
  assert.equal(phaseOf(v({ stage: "variants" })), "publish");
  assert.equal(phaseOf(v({ stage: "variants", source: "personal", upload: { done: true }, directorStatus: "ready" })), "review");
  assert.equal(phaseOf(v({ stage: "posted" })), "grow");
});

test("work that never happened is skipped, not done", () => {
  const free = phaseMarks(v({ upload: { done: true }, directorStatus: "ready" }));
  assert.deepEqual([free.plan, free.capture, free.create, free.review, free.publish], ["skipped", "done", "done", "now", "next"]);
  assert.equal(phaseMarks(v({ scriptId: "s1", upload: { done: true } })).plan, "done");
  assert.equal(phaseMarks(v({ stage: "posted", upload: { done: true } })).review, "skipped");
  assert.equal(phaseMarks(v({ stage: "posted", upload: { done: true }, pickedVariant: "A" })).review, "done");
});

test("an idea, its script and its video are one project", () => {
  const cards = pipeline([v({ id: "v1", scriptId: "s1", title: "One" })],
    [{ id: "s1", title: "One" }, { id: "s2", title: "Two", approved: true }, { id: "s3" }, { id: "s4", status: "filmed" }, { id: "s5", status: "skipped" }],
    [{ id: "i1", scriptId: "s1", text: "One" }, { id: "i2", text: "New", status: "new" }, { id: "i3", status: "done" }]);
  assert.deepEqual(cards.map(c => [c.key, c.phase]), [["vv1", "capture"], ["ss2", "capture"], ["ss3", "plan"], ["ii2", "plan"]]);
});

const row = (version_index: number, status: string) => ({ version_index, status, output_url: status === "completed" ? "https://x.test/a" : null });
test("each version says what it is in plain words", () => {
  const list = [row(0, "completed"), row(1, "rendering"), row(2, "failed"), row(3, "queued")], say = (i: number, pick: number | null = null) => versionState(i, list, pick).label;
  assert.deepEqual([0, 1, 2, 3, 4].map(i => say(i)), ["Ready to watch", "Rendering, 25–40 min", "Failed", "In line to render", "Not made yet"]);
  assert.equal(say(0, 0), "Your choice"); assert.equal(say(1, 1), "Your choice, rendering, 25–40 min"); assert.equal(say(2, 2), "Your choice, failed");
  assert.equal(versionState(0, null, null).label, "");
});

test("the next step follows the versions, and a pick never promises a new video", () => {
  const n = ["A", "B", "C"], done = [row(0, "completed"), row(1, "completed"), row(2, "rendering")];
  assert.equal(choosingNext(n, null, null), "");
  assert.match(choosingNext(n, [row(0, "queued")], null), /^Nothing to do: your video is being made/);
  assert.equal(choosingNext(n, done, null), "Watch your finished video, then post it, edit it or change something.");
  assert.doesNotMatch(choosingNext(n, [row(0, "completed"), row(1, "queued")], null, true), /choose|wait|post/);
  assert.equal(choosingNext(n, done, 0), "A is chosen and finished. Post it, edit it or change something."); assert.doesNotMatch(choosingNext(n, done, 0, true), /Post/);
  assert.match(choosingNext(n, done, 2), /^Nothing to do: C is rendering again/); assert.match(choosingNext(n, [row(0, "failed")], 0), /didn't render/);
});

test("the next actions are the real ones, in order, and personal videos are not posted", () => {
  assert.deepEqual(nextActions(false).map(a => a.label), ["Post it", "Edit it myself", "Change something", "Save to phone"]);
  assert.deepEqual(nextActions(true).map(a => a.id), ["edit", "change", "save"]); assert.match(nextActions(true)[1].hint, /25–40 minutes/);
});

test("changes that are not in the video yet are said out loud", () => {
  assert.equal(notInVideo(0, false), null); assert.equal(notInVideo(2, false)!.go, "decisions"); assert.match(notInVideo(1, true)!.text, /^1 change isn't applied yet.*isn't sent either/);
  assert.deepEqual([notInVideo(0, true)!.go, notInVideo(0, true)!.button], ["change", "Finish the request"]);
});

test("when every version failed there is nothing to watch, and it says why in plain words", () => {
  const n = ["A", "B", "C"], bad = [0, 1, 2].map(i => row(i, "failed"));
  assert.match(choosingNext(n, bad, null), /^Your video didn't finish\. Your clips are saved/); assert.match(choosingNext(["A"], [row(0, "failed")], null), /^Your video didn't finish\./);
  assert.equal(noneRendered(3, bad), true); assert.equal(noneRendered(3, [row(0, "failed")]), true); assert.equal(noneRendered(3, []), false); assert.equal(noneRendered(3, null), false); assert.equal(noneRendered(0, []), false);
  assert.equal(noneRendered(3, [row(0, "completed"), ...bad.slice(1)]), false);
  assert.match(whyFailed("Worker lease expired after the retry limit."), /machine stopped/); assert.match(whyFailed("Out of memory: this footage needs more"), /more memory/); assert.equal(whyFailed("ffmpeg timed out"), "ffmpeg timed out"); assert.equal(whyFailed(null), "no reason was saved.");
});

test("the Editor's finished video counts, also with no upload record", () => {
  const link = "https://x.test/reels/personal/a/edit.mp4";
  assert.equal(finishedEdit(v({ link, stage: "review" })), link);
  assert.equal(finishedEdit(v({ link: "https://x.test/content/review.html?g=1" })), "");
  assert.equal(finishedEdit(v({ link, stage: "dropped" })), "");
  assert.equal(finishedEdit(v({ link: "javascript:a.mp4" })), "");
  assert.equal(finishedEdit(v({})), "");
  assert.equal(phaseOf(v({ link, stage: "review", turn: "editor", engineId: "e1", source: "personal" })), "review");
  assert.equal(phaseOf(v({ link, stage: "review", upload: { done: true }, directorStatus: "needs_retry" })), "create");
});

test("the page shows one video: his choice, or the recommended one", () => {
  const done = [row(0, "completed"), row(1, "completed"), row(2, "completed")];
  assert.equal(mainVersion(3, done, null, 0), 0); assert.equal(mainVersion(3, done, 2, 0), 2); assert.equal(mainVersion(3, null, null, 9), 0);
  assert.equal(mainVersion(3, [row(0, "failed"), row(1, "completed")], null, 0), 1, "a failed one gives way to one that plays");
  assert.equal(mainVersion(3, [row(0, "rendering"), row(1, "completed")], null, 0), 0, "one on its way stays the video");
  assert.equal(mainVersion(3, [row(0, "failed"), row(1, "completed")], 0, 0), 0, "his own choice is never swapped");
});
