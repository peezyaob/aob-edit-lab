import { test } from "node:test";
import assert from "node:assert/strict";
import { ticks as t, phrases, validate, type EditDoc, type SeqCue } from "../../app/src/lib/editModel.ts";
import { effectBudget, speechSignal, visibleEffectCount, REEL_MOST } from "../../app/src/lib/reelSpeech.ts";
import { bestReelAt } from "../../app/src/lib/reelAdvisor.ts";
import { suggestReel } from "../../app/src/lib/suggestReel.ts";
import { addIdeas } from "../../app/src/lib/autoPlace.ts";

function sample(seconds = 60): EditDoc {
  return { schema: 1, id: "d", videoId: "v", versionIndex: 0, renderId: "r",
    base: { kind: "source", url: "https://example.invalid/sample.mp4", duration: t(seconds + 20), fps: 30, label: "Sample" },
    clips: [{ id: "a", in: 0, out: t(seconds) }], captions: [], markers: [], layers: [], extra: {},
    createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" };
}
const cue = (text: string, start = 5, end = 7): SeqCue => ({ id: "sample", text, start: t(start), end: t(end), p0: 0, p1: 1 });
test("duration sets an automatic ceiling but silence/no editing evidence never fills it", () => {
  for (const [seconds, expected] of [[3, 1], [9, 3], [30, 4], [60, 7], [90, 10], [180, REEL_MOST]]) {
    const d = sample(seconds);
    assert.equal(effectBudget(d).limit, expected);
    assert.equal(effectBudget(d).pace, "unknown");
    assert.deepEqual(suggestReel(d), []);
  }
  assert.equal(effectBudget(sample(60), "punchy").limit, 8);
});
test("measured vs quick caption pacing adjusts the ceiling only with enough timed evidence", () => {
  const d = sample(), text = "One two three four five six seven eight nine ten";
  d.captions = [{ id: "one", text, start: t(4), end: t(7) }, { id: "two", text, start: t(12), end: t(15) }];
  // Use a sufficiently quick and complete set, otherwise no pace classification.
  d.captions.forEach(q => { q.end = q.start + t(2.5); });
  assert.deepEqual(effectBudget(d), { limit: 8, existing: 0, remaining: 8, pace: "quick" });
  d.captions.forEach(q => { q.end = q.start + t(6); });
  assert.deepEqual(effectBudget(d), { limit: 6, existing: 0, remaining: 6, pace: "measured" });
  d.captions.pop();
  assert.equal(effectBudget(d).pace, "unknown");
});
test("question, contrast, emphasis and call to action are based only on complete timed words", () => {
  for (const [text, expected] of [
    ["Have you ever tried this?", "question"], ["But there is another way.", "contrast"],
    ["Remember the important part.", "emphasis"], ["Save this for later.", "call"],
    ["Here are six plain words together", "quick"],
  ]) {
    const q = cue(text, 0, 1);
    assert.equal(speechSignal(q)?.kind, expected);
    assert.equal(speechSignal({ ...q, p0: .3 }), undefined);
    assert.equal(speechSignal({ ...q, p1: .8 }), undefined);
  }
  assert.equal(speechSignal(cue("Here are six plain words together", 0, 4))?.kind, "measured");
  assert.equal(speechSignal(cue("Plain line.", 0, 1)), undefined);
  assert.equal(speechSignal(cue("3 sample steps.", 0, 1))?.kind, "emphasis");
  assert.equal(speechSignal(cue("They said they follow for updates.", 0, 3)), undefined);
});
test("best three adapt to the complete line without adding text, and use real Director motion above caption heuristics", () => {
  const d = sample();
  d.captions = [cue("But here is another way.", 5, 7)];
  // Stored cues need only the original id, words and source times.
  const at = t(5.2), before = JSON.stringify(d);
  const alternatives = bestReelAt(d, {}, at, "auto", "clean");
  assert.deepEqual(alternatives.map(i => i.layer.effect), ["snap-in", "slow-push", "slow-pull"]);
  assert.ok(alternatives.every(i => /contrast/.test(i.why) && !i.layer.text && i.start >= t(5) && i.start + i.len <= t(7)));
  assert.equal(JSON.stringify(d), before);
  const marked = bestReelAt(d, { edits: [{ at: 5, until: 7, type: "punch-in" }] }, at);
  assert.ok(marked.every(i => /Director marked/.test(i.why)));
  d.captions = [cue("Save this for later.", 5, 7)];
  assert.equal(bestReelAt(d, {}, at, "auto", "punchy")[0].layer.effect, "slow-push");
});
test("smart plan selects evidence before routine jumps; retains script, clips, and safe layer spacing", () => {
  const d = sample(24);
  d.clips = [{ id: "a", in: 0, out: t(4) }, { id: "b", in: t(6), out: t(10) }, { id: "c", in: t(12), out: t(16) }, { id: "d", in: t(18), out: t(22) }];
  d.captions = [cue("Have you ever tried this?", .2, 2), cue("Save this for later.", 19, 21)];
  const list = suggestReel(d);
  assert.equal(list.length, 3);
  assert.ok(list.some(i => /asks a question/.test(i.why)));
  assert.ok(list.some(i => /invites the viewer/.test(i.why) && i.start === t(13)));
  assert.ok(!list.some(i => i.start === t(12)), "prioritize the actual CTA over the conflicting jump");
  assert.ok(list.every((i, j) => !j || i.start >= list[j - 1].start + list[j - 1].len + t(2)));
  const r = addIdeas(d, list, 1.6);
  assert.ok("doc" in r);
  assert.deepEqual(validate(r.doc), []);
  assert.deepEqual(r.doc.captions, d.captions);
  assert.deepEqual(r.doc.clips, d.clips);
  assert.equal(visibleEffectCount(r.doc), 3);
  assert.equal(effectBudget(r.doc).remaining, 0);
  assert.deepEqual(suggestReel(r.doc), []);
});
test("only visible effect layers count toward the cap; trimmed words don't trigger text-based advice", () => {
  const d = sample(9);
  d.clips = [{ id: "a", in: t(2), out: t(11) }];
  d.captions = [cue("Never invent a moment.", 0, 3)];
  assert.equal(phrases(d)[0].p0, 2 / 3);
  assert.equal(speechSignal(phrases(d)[0]), undefined);
  assert.ok(bestReelAt(d, {}, t(.5)).every(i => !/emphasis/.test(i.why)));
  d.layers = [
    { id: "one", kind: "effect", effect: "slow-push", start: 0, end: t(1) },
    { id: "two", kind: "effect", effect: "breathe", start: t(2), end: t(3) },
    { id: "three", kind: "effect", effect: "slow-pull", start: t(4), end: t(5) },
    { id: "hidden", kind: "effect", effect: "zoom", start: t(6), end: t(7), hidden: true },
    { id: "sound", kind: "music", start: 0, end: t(8) },
  ];
  assert.equal(visibleEffectCount(d), 3);
  assert.equal(effectBudget(d).remaining, 0);
  assert.deepEqual(suggestReel(d), []);
});

test("overlapping caption timing is not treated as reliable speaking pace", () => {
  const d = sample();
  d.captions = [
    cue("One two three four five six seven eight nine ten", 5, 7.5),
    cue("One two three four five six seven eight nine ten", 6, 8.5),
  ];
  assert.equal(effectBudget(d).pace, "unknown");
});
test("an existing effect also protects its immediate neighborhood from automatic layering", () => {
  const d = sample();
  d.captions = [cue("But here is another way.", 5, 7), cue("Save this for later.", 20, 22)];
  d.layers = [{ id: "existing", kind: "effect", effect: "zoom", start: t(3), end: t(4) }];
  const list = suggestReel(d);
  assert.equal(list.length, 1);
  assert.equal(list[0].start, t(20));
});
