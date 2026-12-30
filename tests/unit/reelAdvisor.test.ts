import { test } from "node:test";
import assert from "node:assert/strict";
import { bestReelAt, rankReel, ADVISOR_CATALOG, REEL_FOCUS, REEL_MOODS, type ReelFocus } from "../../app/src/lib/reelAdvisor.ts";
import { REEL_FX_IDS } from "../../app/src/lib/reelfxIds.ts";
import { ticks as t, validate, totalLen, type EditDoc } from "../../app/src/lib/editModel.ts";
import { addIdeas } from "../../app/src/lib/autoPlace.ts";

function draft(): EditDoc {
  return { schema: 1, id: "d", videoId: "v", renderId: "r", versionIndex: 0,
    base: { kind: "source", url: "https://example.invalid/sample.mp4", duration: t(40), fps: 30, label: "Sample" },
    clips: [{ id: "a", in: 0, out: t(8) }, { id: "b", in: t(10), out: t(18) }, { id: "c", media: "sample", mediaLen: t(20), in: 0, out: t(12) }],
    captions: [{ id: "q", start: t(.5), end: t(2), text: "Check this out." }],
    markers: [{ id: "beat", t: t(24), beat: true }], layers: [], extra: {}, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" };
}
test("advisor knows exactly the real 100 effects without making manual-only effects unavailable in the editor", () => {
  assert.deepEqual(new Set(ADVISOR_CATALOG.map(f => f.id)), REEL_FX_IDS);
  assert.equal(ADVISOR_CATALOG.length, 100);
  assert.equal(new Set(ADVISOR_CATALOG.map(f => f.group)).size, 6);
  for (const group of ["camera", "cut", "light", "frame", "words", "graphic"] as const) for (const [mood] of REEL_MOODS) {
    const ranked = rankReel(group, mood);
    assert.ok(ranked.length >= 3);
    assert.ok(ranked.every(f => f.group === group && !ADVISOR_CATALOG.find(x => x.id === f.id)?.manual));
  }
  for (const id of ["blur-box", "spotlight", "slow-strobe", "text-message", "name-tag", "count-up"])
    assert.equal(ADVISOR_CATALOG.find(f => f.id === id)?.manual, true);
});

test("best three choices are real, single-selected, deterministic, local and valid for every focus", () => {
  const d = draft(), before = JSON.stringify(d);
  for (const [focus] of REEL_FOCUS) for (const [mood] of REEL_MOODS) {
    const at = focus === "cut" ? t(16) : t(.7), ideas = bestReelAt(d, {}, at, focus, mood);
    assert.equal(ideas.length, 3, [focus, mood].join(":"));
    assert.equal(ideas.filter(i => i.on).length, 1);
    assert.deepEqual(bestReelAt(d, {}, at, focus, mood), ideas);
    for (const i of ideas) {
      assert.ok(i.start >= 0 && i.start + i.len <= totalLen(d) && REEL_FX_IDS.has(i.layer.effect!));
      if (focus === "cut") assert.equal(i.start + i.len / 2, t(16));
      if (focus === "words" || focus === "graphic") assert.equal(i.layer.text, "Check this out.");
      else assert.equal(i.layer.text, undefined);
      const r = addIdeas(d, [{ ...i, on: true }], 1.6);
      assert.ok("doc" in r, JSON.stringify(r)); assert.deepEqual(validate(r.doc), []);
    }
    const applied = addIdeas(d, ideas, 1);
    assert.ok("doc" in applied);
    assert.equal(applied.doc.layers?.length, 1);
    assert.equal(JSON.stringify(d), before);
  }
});
test("auto reads actual cut, opening and beat evidence; manual focus still respects context", () => {
  const d = draft();
  assert.equal(bestReelAt(d, {}, t(.7))[0].layer.effect, "slow-push");
  assert.equal(bestReelAt(d, {}, t(8))[0].layer.effect, "snap-in");
  assert.equal(bestReelAt(d, {}, t(16))[0].layer.effect, "blur-through");
  assert.equal(bestReelAt(d, {}, t(24))[0].layer.effect, "beat-pulse");
  assert.deepEqual(bestReelAt(d, {}, t(4), "cut"), []);
  assert.deepEqual(bestReelAt(d, {}, t(4), "words"), []);
  assert.deepEqual(bestReelAt(d, {}, t(4), "graphic"), []);
  assert.deepEqual(bestReelAt(d, { burned: true }, t(4)), []);
  assert.deepEqual(bestReelAt({ ...d, base: { ...d.base, kind: "render" } }, {}, t(4)), []);
  assert.deepEqual(bestReelAt(d, {}, NaN), []);
});
test("never stacks on an occupied stretch or creates a caption from edited-away words", () => {
  const d = draft();
  d.layers = [{ id: "old", kind: "effect", effect: "slow-push", start: 0, end: t(5) }];
  assert.deepEqual(bestReelAt(d, {}, t(.7)), []);
  d.layers = [];
  d.clips[0].in = t(1);
  assert.deepEqual(bestReelAt(d, {}, t(.1), "words"), []);
  d.captions = [{ id: "q", start: t(1), end: t(2), text: "This sentence is deliberately too long to safely repeat just part of it here." }];
  assert.deepEqual(bestReelAt(d, {}, t(.1), "words"), []);
});

test("best three can reuse a mapped AI Director motion mark rather than guessing a new moment", () => {
  const d = draft(), known = { edits: [{ at: 11, until: 12, type: "punch-in" }] };
  const ideas = bestReelAt(d, known, t(9.4));
  assert.ok(ideas.every(i => i.why.includes("Director marked")));
  assert.equal(ideas[0].layer.effect, "snap-in");
});

test("text choices avoid the caption band when possible and decline a crowded wide frame", () => {
  const d = draft();
  d.capStyle = { size: 1, anchor: .25, bg: false, emphasis: "#fff", lines: 2 };
  const words = bestReelAt(d, { ratio: 9 / 16 }, t(.7), "words");
  assert.equal(words.length, 3);
  assert.ok(words.every(i => (i.layer.y || 0) > .5));
  assert.deepEqual(bestReelAt(d, { ratio: 16 / 9 }, t(.7), "words"), []);
});

test("the best transition is never shifted off a real cut by a short first clip", () => {
  const d = draft(); d.clips = [{ id: "a", in: 0, out: t(.1) }, { id: "b", media: "sample", mediaLen: t(20), in: 0, out: t(2) }];
  d.captions = []; d.markers = [];
  assert.deepEqual(bestReelAt(d, {}, t(.1), "cut"), []);
});
