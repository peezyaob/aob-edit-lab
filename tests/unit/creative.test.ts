// Batch 3 creative controls and one-tap revisions. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDoc, split, setFx, setCapStyle, motionPreset, sampleKeys, exportList, parseDoc, serialize, trim, remove, ticks, TB, type EditDoc } from "../../app/src/lib/editModel.ts";
import { propose, silences } from "../../app/src/lib/revisions.ts";
import { gainAt, dipLevel, lookFilter, wrapLines } from "../../app/src/lib/renderDraft.ts";

const base = { kind: "render" as const, url: "https://example.test/v.mp4", duration: ticks(10), fps: 30, label: "Signature" };
const fresh = () => createDoc({ videoId: "v", versionIndex: 0, renderId: "r", base, captions: [{ start: 1, end: 3, text: "keep these exact words" }] });
const ok = (r: { doc: EditDoc } | { error: string }): EditDoc => { if ("error" in r) throw new Error(r.error); return r.doc; };

test("split keeps the motion exactly where it was at the cut", () => {
  let d = fresh();
  d = ok(setFx(d, [d.clips[0].id], { keys: motionPreset(d.clips[0], "push"), ease: "ease" }));
  const before = sampleKeys(d.clips[0].fx, ticks(4));
  d = ok(split(d, ticks(4)));
  const l = sampleKeys(d.clips[0].fx, ticks(4)), r = sampleKeys(d.clips[1].fx, ticks(4));
  assert.ok(Math.abs(l.s - before.s) < 1e-9 && Math.abs(r.s - before.s) < 1e-9);
  const orig = { keys: motionPreset(fresh().clips[0], "push"), ease: "ease" as const };
  for (const s of [0.5, 2, 3.9]) assert.ok(Math.abs(sampleKeys(d.clips[0].fx, ticks(s)).s - sampleKeys(orig, ticks(s)).s) < 1e-9);
  for (const s of [4.1, 7, 9.9]) assert.ok(Math.abs(sampleKeys(d.clips[1].fx, ticks(s)).s - sampleKeys(orig, ticks(s)).s) < 1e-9);
});

test("split gives the fade-in to the left half and the fade-out to the right half", () => {
  let d = fresh();
  d = ok(setFx(d, "all", { fadeIn: TB, fadeOut: TB }));
  d = ok(split(d, ticks(5)));
  assert.equal(d.clips[0].fx!.fadeOut, 0); assert.equal(d.clips[1].fx!.fadeIn, 0);
  assert.equal(d.clips[0].fx!.fadeIn, TB); assert.equal(d.clips[1].fx!.fadeOut, TB);
});

test("locked clips are never changed by edits, Apply to all or revisions", () => {
  let d = ok(split(fresh(), ticks(5)));
  d = ok(setFx(d, [d.clips[0].id], null, { locked: true }));
  assert.ok("error" in split(d, ticks(2)));
  assert.ok("error" in trim(d, d.clips[0].id, "in", ticks(1)));
  assert.ok("error" in remove(d, d.clips[0].id));
  const all = ok(setFx(d, "all", { look: "mono" }));
  assert.equal(all.clips[0].fx, undefined); assert.equal(all.clips[1].fx!.look, "mono");
  for (const id of ["movement", "energy", "fewer", "hook"] as const) {
    const p = propose(d, id, null);
    if ("doc" in p) assert.deepEqual(p.doc.clips[0], d.clips[0], id);
  }
});

test("out-of-range settings are refused with a plain message", () => {
  const d = fresh();
  assert.match((setFx(d, "all", { gain: 3 }) as { error: string }).error, /between 0 and 2/);
  assert.match((setFx(d, "all", { look: "neon" as "mono" }) as { error: string }).error, /isn't available/);
  assert.ok("error" in setCapStyle(d, { size: 5 }));
});

test("settings survive save and reload and reach the export list", () => {
  let d = fresh();
  d = ok(setFx(d, "all", { look: "grade", amount: 0.5, gain: 1.5, keys: motionPreset(d.clips[0], "pan-left") }));
  d = ok(setCapStyle(d, { size: 1.3 }));
  const back = parseDoc(JSON.parse(serialize(d))).doc!;
  assert.deepEqual(back.clips, d.clips); assert.equal(back.capStyle!.size, 1.3);
  const e = exportList(back);
  assert.equal((e.clips[0].fx as { gain: number }).gain, 1.5);
  assert.equal(e.capStyle.size, 1.3);
  assert.equal(e.captions[0].text, "keep these exact words");
});

test("volume, fades, mute and dip to black", () => {
  let d = ok(split(fresh(), ticks(5)));
  d = ok(setFx(d, [d.clips[0].id], { gain: 2, fadeIn: TB }));
  assert.equal(gainAt(d.clips[0], 0), 0); assert.equal(gainAt(d.clips[0], TB / 2), 1); assert.equal(gainAt(d.clips[0], ticks(3)), 2);
  d = ok(setFx(d, [d.clips[1].id], { mute: true }, { into: "dip" }));
  assert.equal(gainAt(d.clips[1], ticks(1)), 0);
  assert.equal(dipLevel(d, 1, 0), 0); assert.equal(dipLevel(d, 0, ticks(5)), 0); assert.equal(dipLevel(d, 0, ticks(1)), 1);
  assert.equal(lookFilter(undefined), "none"); assert.equal(lookFilter({ look: "mono", amount: 0.4 }), "grayscale(0.4)");
});

test("Remove dead space cuts only measured silence and reports each cut", () => {
  const peaks = Array.from({ length: 200 }, (_, i) => (i >= 60 && i < 100) ? 0 : 0.5); // 3.0–5.0 s quiet
  assert.equal(silences(peaks).length, 1);
  const p = propose(fresh(), "dead", peaks);
  assert.ok("doc" in p);
  const total = p.doc.clips.reduce((t, c) => t + c.out - c.in, 0);
  assert.ok(Math.abs(total / TB - (10 - (2 - 0.24))) < 0.01);
  assert.equal(p.changes.length, 1); assert.match(p.changes[0].text, /silence/);
  assert.ok("none" in propose(fresh(), "dead", null));
});

test("Make captions pop changes the style, never the words", () => {
  const p = propose(fresh(), "captions", null);
  assert.ok("doc" in p);
  assert.equal(p.doc.captions[0].text, "keep these exact words");
  assert.equal(p.doc.capStyle!.size, 1.25);
});

test("caption wrapping never drops words", () => {
  const ctx = { measureText: (t: string) => ({ width: t.length * 10 }) } as unknown as CanvasRenderingContext2D;
  const text = "one two three four five six seven eight nine ten";
  const lines = wrapLines(ctx, text, 60, 2);
  assert.equal(lines.length, 2);
  assert.equal(lines.join(" "), text);
});

test("Remove dead space keeps a clip's fades at its two ends only", () => {
  const d = ok(setFx(fresh(), "all", { fadeIn: TB, fadeOut: TB })), peaks = Array(200).fill(0.5); peaks.fill(0, 60, 80); peaks.fill(0, 120, 140);
  const p = propose(d, "dead", peaks); assert.ok("doc" in p);
  assert.deepEqual(p.doc.clips.map(c => [c.fx!.fadeIn, c.fx!.fadeOut]), [[TB, 0], [0, 0], [0, TB]]);
});
test("Fewer effects also takes off flash and zoom", () => {
  const s = ok(split(fresh(), ticks(5)));
  for (const into of ["flash", "zoom", "dip"] as const) { const p = propose(ok(setFx(s, [s.clips[1].id], null, { into })), "fewer", null); assert.ok("doc" in p, into); assert.equal(p.doc.clips[1].into, "cut"); }
  assert.ok("none" in propose(s, "fewer", null));
});
