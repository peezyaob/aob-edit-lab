import { test } from "node:test";
import assert from "node:assert/strict";
import { FINISH_FX, bestFinishAt, chooseFinishAlternative, suggestFinish } from "../../app/src/lib/finishAdvisor.ts";
import { REEL_MOODS } from "../../app/src/lib/reelAdvisor.ts";
import { reelAlternatives } from "../../app/src/lib/suggestReel.ts";
import { addIdeas } from "../../app/src/lib/autoPlace.ts";
import { ticks as t, validate, type EditDoc } from "../../app/src/lib/editModel.ts";

function sample(): EditDoc {
  return { schema: 1, id: "d", videoId: "v", versionIndex: 0, renderId: "r",
    base: { kind: "render", url: "https://example.invalid/sample.mp4", duration: t(18), fps: 30, label: "Sample finished copy" },
    clips: [{ id: "a", in: 0, out: t(8) }, { id: "b", in: t(10), out: t(18) }],
    captions: [{ id: "q", start: t(.5), end: t(2), text: "Sample line." }], markers: [], layers: [], extra: {},
    createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" };
}
test("finished Best 3 has only the verified low-strength color washes, with one selected and no geometry or text", () => {
  const d = sample(), before = JSON.stringify(d);
  for (const [mood] of REEL_MOODS) {
    const ideas = bestFinishAt(d, {}, t(1), mood);
    assert.equal(ideas.length, 3);
    assert.deepEqual(new Set(ideas.map(i => i.layer.effect)), new Set(FINISH_FX));
    assert.equal(ideas.filter(i => i.on).length, 1);
    assert.deepEqual(bestFinishAt(d, {}, t(1), mood), ideas);
    for (const idea of ideas) {
      assert.equal(idea.layer.text, undefined);
      assert.equal(idea.layer.x, undefined);
      assert.equal(idea.layer.y, undefined);
      assert.equal(idea.start, t(1));
      assert.equal(idea.len, t(4));
      const r = addIdeas(d, [{ ...idea, on: true }], 1.6, true);
      assert.ok("doc" in r); assert.deepEqual(validate(r.doc), []);
      assert.ok(r.doc.layers![0].amount! <= .16);
      assert.deepEqual(r.doc.base, d.base);
      assert.deepEqual(r.doc.clips, d.clips);
      assert.deepEqual(r.doc.captions, d.captions);
    }
  }
  assert.equal(JSON.stringify(d), before);
});
test("only finished copies get finish suggestions, including explicit burned flag", () => {
  const d = sample(); d.base.kind = "source";
  assert.deepEqual(bestFinishAt(d, {}, t(0)), []);
  assert.deepEqual(suggestFinish(d, {}), []);
  assert.equal(bestFinishAt(d, { burned: true }, t(0)).length, 3);
  assert.equal(suggestFinish(d, { burned: true }).length, 1);
});
test("never crosses clip or occupied picture-layer boundaries; ignores audio and hidden layers", () => {
  const d = sample();
  d.layers = [
    { id: "old", kind: "effect", effect: "slow-push", start: t(2), end: t(5) },
    { id: "hidden", kind: "effect", effect: "zoom", hidden: true, start: t(0), end: t(16) },
    { id: "sound", kind: "music", start: t(0), end: t(16) },
  ];
  assert.deepEqual(bestFinishAt(d, {}, t(2)), []);
  assert.equal(bestFinishAt(d, {}, t(0))[0].len, t(2));
  assert.equal(bestFinishAt(d, {}, t(6))[0].len, t(2));
  assert.deepEqual(bestFinishAt(d, {}, t(7.5)), []);
  assert.deepEqual(bestFinishAt(d, {}, t(16)), []);
  assert.deepEqual(bestFinishAt(d, {}, NaN), []);
  assert.deepEqual(bestFinishAt(d, {}, -1), []);
});
test("finish plan is one treatment with valid alternatives and skips an occupied opening", () => {
  const d = sample();
  d.layers = [{ id: "old", kind: "effect", effect: "zoom", start: 0, end: t(5) }];
  const plan = suggestFinish(d, {});
  assert.equal(plan.length, 1);
  assert.equal(plan[0].start, t(5));
  assert.deepEqual(new Set(reelAlternatives(plan[0]).map(o => o.id)), new Set(FINISH_FX));
  const swapped = chooseFinishAlternative(plan[0], "burgundy-tint");
  assert.equal(swapped.layer.effect, "burgundy-tint");
  assert.match(swapped.why, /brand tint/);
  assert.notEqual(swapped.why, plan[0].why);
  assert.equal(swapped.start, plan[0].start);
  assert.equal(swapped.len, plan[0].len);
  assert.equal(chooseFinishAlternative(plan[0], "slow-push"), plan[0]);
  d.layers[0].end = t(16);
  assert.deepEqual(suggestFinish(d, {}), []);
});

test("a finished copy with a color treatment gets no additional automatic polish", () => {
  const d = sample(), list = suggestFinish(d, {});
  assert.equal(list.length, 1);
  const r = addIdeas(d, list, 1, true);
  assert.ok("doc" in r);
  assert.deepEqual(suggestFinish(r.doc, {}), []);
  // A deliberate playhead request is still permitted elsewhere.
  assert.equal(bestFinishAt(r.doc, {}, t(5)).length, 3);
});
