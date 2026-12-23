// Layers, speed and the rule that a layer stays on the moment it was placed over. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { TB, createDoc, split, trim, move, remove, duplicate, setSpeed, setCue, setFx, clipLen, totalLen, mapCues, phrases, history, settle, undo, locate, srcAt, parseDoc, serialize, exportList, ticks, type EditDoc, type Layer } from "../../app/src/lib/editModel.ts";
import { addLayer, slideLayer, trimLayer, splitLayer, patchLayer, dropLayer, orderLayer, placeLayer, placeAt, addKey, packRows, snap, snapPoints, detectBeats, layerGain, speech, planLayers, setBeats, toggleMarker, hideKind, fitLayers } from "../../app/src/lib/layers.ts";
import { directorMarks } from "../../app/src/lib/directorMarks.ts";
import { mixAt, wordAt } from "../../app/src/lib/compose.ts";

const T = ticks, ok = (r: { doc: EditDoc } | { error: string }): EditDoc => { if ("error" in r) throw new Error(r.error); return r.doc; };
const fresh = () => createDoc({ videoId: "v", versionIndex: 0, renderId: "r", base: { kind: "render", url: "https://example.test/v.mp4", duration: T(12), fps: 30, label: "S" }, captions: [{ start: 6, end: 8, text: "pay it down" }] });
const text = (start: number, end: number): Omit<Layer, "id"> => ({ kind: "text", text: "HI", start: T(start), end: T(end) });
const music = (x: Partial<Layer> = {}): Omit<Layer, "id"> => ({ kind: "music", media: "m", mediaLen: T(30), start: 0, end: T(12), ...x });

test("a layer stays on its moment when earlier footage is trimmed, removed, moved or sped up", () => {
  let d = ok(split(ok(addLayer(fresh(), text(6, 7))), T(4))); const [a, b] = d.clips;
  assert.equal(ok(trim(d, a.id, "out", T(3))).layers![0].start, T(5));
  assert.equal(ok(remove(d, a.id)).layers![0].start, T(2));
  assert.equal(ok(move(d, a.id, 1)).layers![0].start, T(2));
  assert.equal(ok(setSpeed(d, [a.id], 2)).layers![0].start, T(4));
  const l = ok(setSpeed(d, [b.id], 2)).layers![0]; assert.equal(l.start, T(5)); assert.equal(l.end - l.start, T(1));
  d = ok(duplicate(d, a.id)); assert.equal(d.layers![0].start, T(10));
});
test("a layer whose moment was cut stays on the timeline, and music never moves", () => {
  let d = ok(addLayer(ok(addLayer(fresh(), text(10, 11))), music({ start: T(1) }))); d = ok(trim(d, d.clips[0].id, "out", T(5)));
  assert.ok(d.layers![0].start < T(5) && d.layers![0].start >= T(4.9)); assert.equal(d.layers![1].start, T(1));
});
test("speed changes length, captions, marks and splits together", () => {
  let d = fresh(); d = ok(setSpeed(d, "all", 2)); assert.equal(totalLen(d), T(6));
  assert.deepEqual(mapCues(d).map(q => [q.start, q.end]), [[T(3), T(4)]]);
  assert.equal(directorMarks(d.clips, [{ at: 6, until: 7, type: "punch-in" }], [])[0].at, T(3));
  const s = ok(split(d, T(2))); assert.equal(s.clips[0].out, T(4)); assert.equal(s.clips[1].in, T(4)); assert.equal(clipLen(s.clips[0]) + clipLen(s.clips[1]), T(6));
  const l = locate(s, T(2.5))!; assert.equal(srcAt(l.clip, l.offset), T(5));
  assert.ok("error" in setSpeed(d, "all", 9)); assert.equal(exportList(d).clips[0].speed, 2); assert.equal(ok(setSpeed(d, "all", 1)).clips[0].speed, undefined);
});
test("trimming a sound layer moves into the file and never past its end", () => {
  const d = ok(addLayer(fresh(), music({ start: T(2), end: T(6), mediaIn: T(1), mediaLen: T(8) }))), id = d.layers![0].id;
  const a = ok(trimLayer(d, id, "in", T(3))).layers![0]; assert.deepEqual([a.start, a.mediaIn], [T(3), T(2)]);
  const b = ok(trimLayer(d, id, "in", 0)).layers![0]; assert.deepEqual([b.start, b.mediaIn], [T(1), 0]);
  assert.equal(ok(trimLayer(d, id, "out", T(12))).layers![0].end, T(9));
  const [l, r] = ok(splitLayer(d, id, T(4))).layers!; assert.equal(l.end, r.start); assert.equal(r.mediaIn, T(3));
});
test("split and trimmed layers keep the same motion", () => {
  let d = ok(addLayer(fresh(), { ...text(2, 6), x: 0.2, y: 0.5 })); const id = d.layers![0].id;
  d = ok(addKey(d, id, T(2))); d = ok(placeLayer(d, id, T(6), { x: 0.8 }));
  const at = (x: EditDoc, t: number) => placeAt(x.layers!.find(l => T(t) >= l.start && T(t) < l.end)!, T(t)).x;
  const s = ok(splitLayer(d, id, T(4))), t = ok(trimLayer(d, id, "in", T(3)));
  for (const k of [3.2, 4.5, 5.9]) { assert.ok(Math.abs(at(d, k) - at(s, k)) < 1e-6); assert.ok(Math.abs(at(d, k) - at(t, k)) < 1e-6); }
});
test("locked layers refuse every change but unlock; order and hide work", () => {
  let d = ok(addLayer(ok(addLayer(fresh(), text(1, 2))), text(1, 3))); const [a, b] = d.layers!.map(l => l.id);
  assert.deepEqual(ok(orderLayer(d, a, 1)).layers!.map(l => l.id), [b, a]); assert.ok("error" in orderLayer(d, b, 1));
  d = ok(patchLayer(d, a, { locked: true }));
  for (const r of [slideLayer(d, a, 0), trimLayer(d, a, "in", 0), dropLayer(d, a), patchLayer(d, a, { text: "x" }), placeLayer(d, a, 0, { x: 0 })]) assert.ok("error" in r);
  assert.equal(ok(patchLayer(d, a, { locked: false })).layers![0].locked, false); assert.ok(ok(hideKind(d, "text", true)).layers!.every(l => l.hidden));
});
test("drafts with layers save and open; broken ones are refused; old drafts still open", () => {
  const d = { ...ok(setBeats(ok(addLayer(fresh(), text(1, 2))), [T(1), T(2)])), canvas: "1:1" as const }, back = parseDoc(JSON.parse(serialize(d)));
  assert.deepEqual(back.doc!.layers, d.layers); assert.equal(back.doc!.canvas, "1:1"); assert.equal(back.doc!.markers!.length, 2);
  const bad = JSON.parse(serialize(d)); bad.layers[0].end = bad.layers[0].start; assert.match(parseDoc(bad).error!, /timing/);
  const nofile = JSON.parse(serialize(d)); nofile.layers[0] = { ...music(), id: "x", media: undefined }; assert.match(parseDoc(nofile).error!, /file/);
  assert.equal(parseDoc(JSON.parse(serialize(fresh()))).doc!.layers, undefined);
});
test("overlapping layers get their own rows and edges snap", () => {
  const list = [text(0, 3), text(1, 2), text(3, 4)].map((l, i) => ({ ...l, id: "l" + i })), p = packRows(list);
  assert.deepEqual([p.rows, p.row.get("l0"), p.row.get("l1"), p.row.get("l2")], [2, 0, 1, 0]);
  const pts = snapPoints(fresh(), T(5)); assert.deepEqual(snap(T(5.05), pts, T(0.1)), { t: T(5), hit: true }); assert.equal(snap(T(5.3), pts, T(0.1)).hit, false);
  let d = ok(toggleMarker(fresh(), T(3))); assert.equal(d.markers!.length, 1); d = ok(toggleMarker(d, T(3.02))); assert.equal(d.markers!.length, 0);
});
test("beats are found in a steady song and not in a flat tone", () => {
  const rate = 22050, hit = new Float32Array(rate * 6), flat = new Float32Array(rate * 6);
  for (let i = 0; i < hit.length; i++) { const t = i / rate; hit[i] = 0.8 * Math.sin(2 * Math.PI * 110 * t) * Math.exp(-18 * (t % 0.5)); flat[i] = 0.5 * Math.sin(2 * Math.PI * 300 * t); }
  const beats = detectBeats(hit, rate); assert.ok(beats.length >= 11 && beats.length <= 12); for (const b of beats) assert.ok(Math.abs(b - Math.round(b * 2) / 2) < 0.03);
  assert.ok(detectBeats(flat, rate).length <= 1);
});
test("music dips under captions and fades at its ends", () => {
  const d = fresh(), m = { ...music({ gain: 0.5, duck: 0.6, fadeIn: T(1), fadeOut: T(2) }), id: "m" }, talk = speech(d), g = (t: number) => layerGain(m, T(t), talk);
  assert.deepEqual(talk, [[T(6), T(8)]]); assert.equal(g(0), 0); assert.equal(g(4), 0.5); assert.ok(Math.abs(g(7) - 0.2) < 1e-9); assert.equal(g(11), 0.25); assert.equal(g(12), 0); assert.equal(layerGain({ ...m, hidden: true }, T(4), talk), 0);
});
test("the Director's plan becomes layers, and what can't is named", () => {
  const p = planLayers(fresh(), [{ at: 2, until: 3, type: "punch-in" }, { at: 40, until: 41, type: "mono" }], [{ at: 5, until: 5.5, type: "word-pop", text: "money" }, { at: 6, until: 7, type: "gold-sweep" }]);
  assert.deepEqual(p.layers.map(l => [l.kind, l.start, l.end]), [["effect", T(2), T(3)], ["text", T(5), T(5.5)]]); assert.deepEqual(p.skipped, ["gold-sweep"]);
});
test("effects and transitions only act in their own time", () => {
  let d = ok(addLayer(fresh(), { kind: "effect", effect: "zoom", amount: 1, start: T(2), end: T(3) }));
  assert.equal(mixAt(d, T(1.9)).zoom, 1); assert.ok(mixAt(d, T(2.5)).zoom > 1.4); assert.equal(mixAt(d, T(3)).zoom, 1);
  d = ok(split(d, T(6))); d = ok(setFx(d, [d.clips[1].id], {}, { into: "flash" })); assert.equal(mixAt(d, T(5)).flash, 0); assert.ok(mixAt(d, T(6)).flash === 1 && mixAt(d, T(6) - TB / 100).flash > 0.8); assert.equal(totalLen(d), T(12));
});
test("caption words can be fixed without touching their timing", () => {
  const d = fresh(), id = d.captions[0].id, e = ok(setCue(d, id, "Pay it down.")); assert.equal(e.captions[0].text, "Pay it down."); assert.equal(e.captions[0].start, T(6)); assert.equal(ok(setCue(d, id, null)).captions.length, 0);
});
test("the Director's plan lands on its footage after cuts, reorders, speed and splits", () => {
  const plan = (d: EditDoc, at = 5, until = 6) => planLayers(d, [{ at, until, type: "punch-in" }]), spots = (d: EditDoc, at?: number, until?: number) => plan(d, at, until).layers.map(l => [l.start, l.end]);
  let d = fresh(); d = ok(trim(d, d.clips[0].id, "in", T(3))); assert.deepEqual(spots(d), [[T(2), T(3)]]);
  assert.deepEqual(spots(ok(setSpeed(d, "all", 2))), [[T(1), T(1.5)]]);
  assert.deepEqual([spots(d, 1, 2), plan(d, 1, 2).cut], [[], 1]); // that moment was cut out
  let s = ok(split(fresh(), T(5.5))); assert.deepEqual(spots(s), [[T(5), T(6)]]); // a split alone changes nothing
  s = ok(move(s, s.clips[0].id, 1)); assert.deepEqual(spots(s), [[T(11.5), T(12)]]); // the rest of it went elsewhere
  s = fresh(); s = ok(split(s, T(4))); s = ok(duplicate(s, s.clips[1].id)); assert.deepEqual(spots(s).map(x => x[0]), directorMarks(s.clips, [{ at: 5, until: 6, type: "punch-in" }], []).map(m => m.at));
});
test("fades and exits finish at the end of a shortened edit", () => {
  let d = ok(addLayer(fresh(), music({ fadeOut: T(1) }))); assert.equal(fitLayers(d), d);
  d = ok(trim(d, d.clips[0].id, "out", T(5))); const l = fitLayers(d).layers![0]; assert.equal(l.end, T(5)); assert.equal(layerGain(l, T(4.5), []), 0.5); assert.equal(d.layers![0].end, T(12)); // trimming back out still has the whole song
});
test("word highlighting carries on through a split, and the caption file lists the phrase once", () => {
  let d: EditDoc = { ...fresh(), captions: [{ id: "q", start: T(1), end: T(5), text: "one two three four five six" }] };
  const word = (x: EditDoc, t: number) => { const q = mapCues(x).find(c => T(t) >= c.start && T(t) < c.end)!; return wordAt(q.text, q.p0 + ((q.p1 - q.p0) * (T(t) - q.start)) / (q.end - q.start)); };
  const s = ok(split(d, T(3))); for (const t of [1.1, 2.2, 2.9, 3.1, 4.9]) assert.equal(word(s, t), word(d, t));
  assert.deepEqual(exportList(s).captions, exportList(d).captions); assert.equal(phrases(s).length, 1);
  d = ok(trim(s, s.clips[1].id, "in", T(4))); assert.equal(phrases(d).length, 2); // something was cut, so it stays in two
});
test("a live change is one undo step, and none when nothing changed", () => {
  const a = fresh(), b = ok(setSpeed(a, "all", 2)), h = { ...history(a), present: b };
  assert.equal(undo(settle(h, a)).present, a); assert.equal(settle(h, b), h); assert.equal(settle(h, null), h);
});
