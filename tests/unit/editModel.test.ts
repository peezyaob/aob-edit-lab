// Studio edit model (batch 2). Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TB, createDoc, split, trim, move, remove, history, commit, undo, redo, locate, seqToSource, mapCues,
  exportList, parseDoc, serialize, totalLen, frameTicks, ticks, validate, type EditDoc,
} from "../../app/src/lib/editModel.ts";

const base = { kind: "render" as const, url: "https://example.test/v.mp4", duration: ticks(10), fps: 30, label: "Signature" };
const fresh = () => createDoc({ videoId: "v1", versionIndex: 0, renderId: "r1", base,
  captions: [{ start: 1, end: 3, text: "hello there" }, { start: 6, end: 7, text: "end" }] });
const ok = (r: ReturnType<typeof split>): EditDoc => { if ("error" in r) throw new Error(r.error); return r.doc; };

test("new draft is one clip covering the whole render", () => {
  const d = fresh();
  assert.equal(d.clips.length, 1);
  assert.equal(totalLen(d), ticks(10));
  assert.deepEqual(validate(d), []);
});

test("split keeps the left id and gives the right a new id", () => {
  const d = ok(split(fresh(), ticks(4)));
  assert.equal(d.clips.length, 2);
  assert.equal(d.clips[0].out, ticks(4));
  assert.equal(d.clips[1].in, ticks(4));
  assert.notEqual(d.clips[0].id, d.clips[1].id);
  assert.equal(totalLen(d), ticks(10));
});

test("split within one frame of an edge is refused", () => {
  const f = frameTicks(30);
  assert.ok("error" in split(fresh(), f - 1));
  assert.ok("error" in split(fresh(), ticks(10) - f + 1));
  assert.ok(!("error" in split(fresh(), f)));
});

test("half-open: the cut point belongs to the right clip", () => {
  const d = ok(split(fresh(), ticks(4)));
  assert.equal(locate(d, ticks(4) - 1)!.index, 0);
  assert.equal(locate(d, ticks(4))!.index, 1);
  assert.equal(locate(d, totalLen(d))!.index, 1); // end of timeline maps to last frame
  assert.equal(locate(d, totalLen(d) + 1), null);
});

test("reorder maps sequence time to the right source time", () => {
  let d = ok(split(fresh(), ticks(4)));
  d = ok(move(d, d.clips[1].id, 0));
  assert.equal(seqToSource(d, 0), ticks(4));
  assert.equal(seqToSource(d, ticks(6)), 0);
});

test("trim clamps to the source and to one frame", () => {
  const d = fresh();
  const t1 = ok(trim(d, d.clips[0].id, "in", -500));
  assert.equal(t1.clips[0].in, 0);
  const t2 = ok(trim(d, d.clips[0].id, "out", 0));
  assert.equal(t2.clips[0].out, frameTicks(30));
  const t3 = ok(trim(d, d.clips[0].id, "out", ticks(99)));
  assert.equal(t3.clips[0].out, ticks(10));
});

test("captions follow trims, splits and reorders", () => {
  let d = ok(split(fresh(), ticks(2)));           // cue 1-3 spans the cut
  d = ok(move(d, d.clips[1].id, 0));             // [2-10][0-2]
  const cues = mapCues(d);
  // part 2-3 is at seq 0-1, part 1-2 is at seq 9-10, "end" 6-7 at seq 4-5
  assert.deepEqual(cues.map(c => [c.start / TB, c.end / TB, c.text]), [[0, 1, "hello there"], [4, 5, "end"], [9, 10, "hello there"]]);
  d = ok(trim(d, d.clips[0].id, "out", ticks(5)));  // drops "end"
  assert.ok(!mapCues(d).some(c => c.text === "end"));
});

test("cannot delete the last clip", () => {
  const d = fresh();
  assert.ok("error" in remove(d, d.clips[0].id));
  const s = ok(split(d, ticks(5)));
  assert.equal(ok(remove(s, s.clips[0].id)).clips.length, 1);
});

test("undo and redo walk the history; a new edit clears redo", () => {
  let h = history(fresh());
  h = commit(h, split(h.present, ticks(5))).h;
  h = commit(h, remove(h.present, h.present.clips[1].id)).h;
  assert.equal(h.present.clips.length, 1);
  h = undo(h); assert.equal(h.present.clips.length, 2);
  h = undo(h); assert.equal(h.present.clips.length, 1); assert.equal(totalLen(h.present), ticks(10));
  h = redo(h); assert.equal(h.present.clips.length, 2);
  h = commit(h, split(h.present, ticks(2))).h;
  assert.equal(h.future.length, 0);
  const bad = commit(h, remove(h.present, "nope"));
  assert.ok(bad.error); assert.equal(bad.h, h);
});

test("export quantizes once and frames add up", () => {
  let d = fresh();
  for (const s of [1.01, 2.02, 3.03, 7.77]) d = ok(split(d, ticks(s)));
  d = ok(move(d, d.clips[4].id, 0));
  const e = exportList(d);
  assert.equal(e.frames, 300);
  assert.equal(e.clips[0].startFrame, 0);
  for (let i = 1; i < e.clips.length; i++) assert.equal(e.clips[i].startFrame, e.clips[i - 1].endFrame);
  assert.equal(e.clips[e.clips.length - 1].endFrame, 300);
});

test("unknown fields survive a round trip; bad drafts get a repair message", () => {
  const d = fresh();
  const raw = { ...JSON.parse(serialize(d)), futureThing: { keep: true } };
  const p = parseDoc(raw);
  assert.ok(p.doc);
  assert.deepEqual(JSON.parse(serialize(p.doc!)).futureThing, { keep: true });
  assert.match(parseDoc({ ...raw, base: { ...raw.base, url: "javascript:alert(1)" } }).error!, /secure link/);
  assert.match(parseDoc({ ...raw, schema: 9 }).error!, /different Studio version/);
  assert.match(parseDoc({ ...raw, clips: [{ id: "a", in: 0, out: ticks(20) }] }).error!, /outside the video/);
  assert.ok(parseDoc(null).error);
});
