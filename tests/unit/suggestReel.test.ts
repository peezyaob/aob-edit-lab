import { test } from "node:test";
import assert from "node:assert/strict";
import { ticks, validate, totalLen, type EditDoc } from "../../app/src/lib/editModel.ts";
import { addIdeas, layerFor } from "../../app/src/lib/autoPlace.ts";
import { REEL_FX_IDS } from "../../app/src/lib/reelfxIds.ts";
import { chooseReelAlternative, reelAlternatives, suggestReel, REEL_MOST } from "../../app/src/lib/suggestReel.ts";

const t = ticks;
function draft(): EditDoc {
  return { schema: 1, id: "d", videoId: "v", renderId: "r", versionIndex: 0,
    base: { kind: "source", url: "https://example.invalid/sample.mp4", duration: t(40), fps: 30, label: "Sample" },
    clips: [{ id: "a", in: 0, out: t(8) }, { id: "b", in: t(10), out: t(18) }, { id: "c", media: "sample", mediaLen: t(20), in: 0, out: t(12) }],
    captions: [{ id: "q", start: t(0.5), end: t(2), text: "Check this out." }],
    markers: [{ id: "beat", t: t(24), beat: true }], layers: [], extra: {}, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" };
}

test("Reel suggestions choose real effects from the opening, cuts and marked beats, without modifying the draft", () => {
  const d = draft(), before = JSON.stringify(d), ideas = suggestReel(d);
  assert.deepEqual(ideas.map(i => i.layer.effect), ["slow-push", "snap-in", "blur-through", "beat-pulse"]);
  assert.equal(ideas[2].start + ideas[2].len / 2, t(16));
  assert.equal(ideas[3].start, t(24));
  assert.equal(JSON.stringify(d), before);
  assert.deepEqual(suggestReel(d), ideas);
  assert.ok(ideas.every(i => REEL_FX_IDS.has(i.layer.effect!) && i.start >= 0 && i.start + i.len <= totalLen(d) && !i.layer.text));
  assert.ok(ideas.length <= REEL_MOST);
  const applied = addIdeas(d, ideas, 1.6);
  assert.ok("doc" in applied, JSON.stringify(applied));
  assert.deepEqual(validate(applied.doc), []);
  assert.equal(applied.doc.layers?.length, 4);
  assert.equal(d.layers?.length, 0);
  for (const i of ideas) assert.ok(layerFor(i, 1.6).amount! <= 0.56);
});

test("a finished copy, existing transition, keyframed clip, or occupied moment does not get an additional effect", () => {
  const d = draft();
  assert.deepEqual(suggestReel(d, { burned: true }), []);
  assert.deepEqual(suggestReel({ ...d, base: { ...d.base, kind: "render" } }), []);
  const busy: EditDoc = { ...d, clips: [d.clips[0], { ...d.clips[1], into: "dip" }, { ...d.clips[2], fx: { keys: [{ t: 0, s: 1, x: .5, y: .5, o: 1 }] } }],
    layers: [{ id: "aob-effect", kind: "effect", effect: "slow-push", start: 0, end: t(3) }] };
  assert.deepEqual(suggestReel(busy), []);
});

test("reopening after accepting all recommendations does not duplicate them; clips too short for a transition are skipped", () => {
  const d = draft(), applied = addIdeas(d, suggestReel(d), 1);
  assert.ok("doc" in applied);
  assert.deepEqual(suggestReel(applied.doc), []);
  const tiny: EditDoc = { ...d, captions: [], markers: [], clips: [{ id: "a", in: 0, out: t(.2) }, { id: "b", in: 0, out: t(.2), media: "sample", mediaLen: t(20) }] };
  assert.deepEqual(suggestReel(tiny), []);
});

test("long drafts remain selective, with at least two seconds between suggested effects", () => {
  const d = draft();
  d.captions = []; d.markers = [];
  d.base.duration = t(300);
  d.clips = Array.from({ length: 20 }, (_, i) => ({ id: "clip" + i, in: t(i * 10), out: t(i * 10 + 8) }));
  const ideas = suggestReel(d);
  assert.equal(ideas.length, REEL_MOST);
  assert.ok(ideas.every((i, n) => !n || i.start >= ideas[n - 1].start + ideas[n - 1].len + t(2)));
});

test("compatible alternatives preserve moment, duration, strength and enabled state; unrelated effects are rejected", () => {
  const d = draft(), ideas = suggestReel(d), alternatives = ideas.flatMap(i => reelAlternatives(i));
  assert.equal(new Set(alternatives.map(a => a.id)).size, 12);
  for (const i of ideas) {
    const options = reelAlternatives(i);
    assert.ok(options.length >= 2);
    assert.ok(options.every(a => REEL_FX_IDS.has(a.id)));
    for (const a of options) {
      const off = { ...i, on: false }, j = chooseReelAlternative(off, a.id);
      assert.deepEqual([j.id, j.start, j.len, j.layer.amount, j.on, j.why], [off.id, off.start, off.len, off.layer.amount, false, off.why]);
      assert.equal(j.layer.effect, a.id);
      assert.equal(j.what, a.name);
      const result = addIdeas(d, [{ ...j, on: true }], 1);
      assert.ok("doc" in result);
      assert.deepEqual(validate(result.doc), []);
    }
    assert.equal(chooseReelAlternative(i, "word-slam"), i);
  }
});

test("the creator's chosen energy changes the automatic plan, while all moments stay on actual footage", () => {
  const d = draft(), clean = suggestReel(d), cinema = suggestReel(d, {}, "cinematic"), punchy = suggestReel(d, {}, "punchy");
  assert.deepEqual(clean.map(x => x.layer.effect), ["slow-push", "snap-in", "blur-through", "beat-pulse"]);
  assert.deepEqual(cinema.map(x => x.layer.effect), ["rise", "side-drift", "paper-rip", "heartbeat"]);
  assert.deepEqual(punchy.map(x => x.layer.effect), ["snap-in", "crash-zoom", "whip-left", "step-zoom"]);
  for (const list of [clean, cinema, punchy]) {
    assert.equal(list[2].start + list[2].len / 2, t(16));
    assert.equal(list[3].start, t(24));
    assert.ok(list.every(i => reelAlternatives(i).length === 3 && REEL_FX_IDS.has(i.layer.effect!)));
    const result = addIdeas(d, list, 1);
    assert.ok("doc" in result);
    assert.deepEqual(validate(result.doc), []);
  }
});

test("the editor can use existing AI Director motion choices mapped through a trimmed edit, but doesn't invent effects for flash or cut-away cues", () => {
  const d = draft(), known = { edits: [{ at: 11, until: 12, type: "punch-in", why: "Pace" }, { at: 9, until: 9.5, type: "shake" }, { at: 4, until: 4.2, type: "flash" }] };
  const list = suggestReel(d, known);
  const mark = list.find(i => i.why.includes("Director"));
  assert.ok(mark);
  assert.equal(mark.start, ticks(9)); // 8 seconds first clip + 1 second inside the second source stretch
  assert.equal(mark.layer.effect, "snap-in");
  assert.equal(list.filter(i => i.why.includes("Director")).length, 1);
  assert.ok(!list.some(i => i.layer.effect === "camera-flash"));
});
