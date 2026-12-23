// The master song, clips from several files, cutting on the beat and lining takes up. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { clipLen, clipStart, createDoc, exportList, fileOf, footLen, locate, mapCues, masterOf, parseDoc, remove, serialize, setFx, setSpeed, split, ticks, totalLen, trim, type EditDoc, type Layer } from "../../app/src/lib/editModel.ts";
import { addLayer, copyLayer, dropLayer, patchLayer, planLayers, setBeats, slideLayer, splitLayer, trimLayer } from "../../app/src/lib/layers.ts";
import { addClips, beatCuts, clearMaster, cutOnBeats, fitToSong, nudge, offBy, reline, setMaster, setSync, songGap, sources, trimSong } from "../../app/src/lib/song.ts";
import { RATE, findInSong } from "../../app/src/lib/align.ts";
import { propose } from "../../app/src/lib/revisions.ts";
import { directorMarks } from "../../app/src/lib/directorMarks.ts";

const T = ticks, ok = (r: { doc: EditDoc } | { error: string }): EditDoc => { if ("error" in r) throw new Error(r.error); return r.doc; }, bad = (r: object) => "error" in r;
const fresh = () => createDoc({ videoId: "v", versionIndex: 0, renderId: "r", base: { kind: "source", url: "https://example.test/v.mp4", duration: T(12), fps: 30, label: "Main" }, captions: [{ start: 6, end: 8, text: "pay it down" }] });
const song = (x: Partial<Layer> = {}): Omit<Layer, "id"> => ({ kind: "music", media: "m", mediaLen: T(20), start: 0, end: T(12), duck: 0.6, ...x });
const set = (d = fresh(), x: Partial<Layer> = {}) => { d = ok(addLayer(d, song(x))); return ok(setMaster(d, d.layers![d.layers!.length - 1].id)); };
const beats = (d: EditDoc, every = 0.5) => ok(setBeats(d, Array.from({ length: Math.floor(20 / every) }, (_, i) => T(i * every))));

test("the edit is as long as the master song, and footage tools never touch the song", () => {
  let d = set(fresh(), { start: T(2) }); const l = () => masterOf(d)!; assert.deepEqual([l().start, l().end, l().duck, totalLen(d), songGap(d)], [0, T(20), 0, T(20), T(8)]);
  d = ok(split(d, T(4))); d = ok(trim(d, d.clips[0].id, "out", T(3))); d = ok(setSpeed(d, "all", 2)); d = ok(remove(d, d.clips[0].id)); assert.deepEqual([l().start, l().end, l().mediaIn, totalLen(d)], [0, T(20), undefined, T(20)]);
  assert.equal(locate(d, T(15)), null); for (const r of [slideLayer(d, l().id, T(1)), trimLayer(d, l().id, "out", T(3)), splitLayer(d, l().id, T(3)), patchLayer(d, l().id, { end: T(4) })]) assert.ok(bad(r));
  assert.equal(exportList(d).frames, 600); assert.ok(bad(copyLayer(d, l().id))); // a copy would double the song
  const held = ok(patchLayer(d, l().id, { locked: true })); for (const r of [trimSong(held, T(2), T(5)), clearMaster(held), setMaster(held, l().id), dropLayer(held, l().id)]) assert.ok(bad(r));
  assert.equal(totalLen(ok(clearMaster(d))), footLen(d)); assert.equal(totalLen(ok(dropLayer(d, l().id))), footLen(d));
});
test("pauses are never cut out of an edit that runs on a song", () => {
  const quiet = Array(240).fill(0.5).fill(0, 60, 120), d = fresh(); assert.ok("doc" in propose(d, "dead", quiet)); const p = propose(set(), "dead", quiet); assert.ok("none" in p && p.none.includes("song"));
  const e = propose(set(), "energy", Array(240).fill(0)); assert.ok(!("doc" in e) || footLen(e.doc) === T(12));
});
test("only trimSong changes what is heard, and beats and lined-up takes follow it", () => {
  let d = beats(set()); d = ok(setSync(d, "", T(1))); assert.equal(d.clips[0].in, T(1)); d = ok(trimSong(d, T(2), T(10)));
  assert.deepEqual([masterOf(d)!.mediaIn, masterOf(d)!.end, d.sync![""], d.clips[0].in], [T(2), T(8), T(3), T(3)]); assert.equal(d.markers![0].t, 0); assert.equal(d.markers!.length, 16); assert.ok(bad(trimSong(d, T(3), T(3.5))));
  assert.equal(footLen(ok(fitToSong(d))), T(8)); assert.equal(songGap(ok(fitToSong(d))), 0);
});
test("clips from other files keep their own length, captions and marks, and old drafts open as before", () => {
  let d = ok(addClips(fresh(), [{ id: "a", name: "Take 1", seconds: 5 }, { id: "b", name: "Street", seconds: 3 }])); assert.equal(totalLen(d), T(20)); assert.deepEqual(sources(d).map(s => [s.key, s.name, s.len]), [["", "Main", T(12)], ["a", "Take 1", T(5)], ["b", "Street", T(3)]]);
  assert.equal(ok(trim(d, d.clips[1].id, "out", T(50))).clips[1].out, T(5)); assert.equal(mapCues(d).length, 1); assert.equal(directorMarks(d.clips, [{ at: 2, until: 3, type: "punch-in" }], []).length, 1); assert.equal(planLayers(d, [{ at: 2, until: 3, type: "punch-in" }]).layers.length, 1);
  assert.deepEqual(parseDoc(JSON.parse(serialize(d))).doc!.clips, d.clips); assert.equal(exportList(d).clips[1].file, "Take 1"); assert.ok(parseDoc({ ...d, clips: [{ id: "x", in: 0, out: T(6), media: "a", mediaLen: T(5) }] }).error);
  const text = ok(addLayer(d, { kind: "text", text: "HI", start: T(13), end: T(14) })); assert.equal(ok(trim(text, text.clips[0].id, "out", T(10))).layers![0].start, T(11));
});
test("cutting on the beat fills the song, takes turns, and lined-up takes show the matching moment", () => {
  let d = beats(set(ok(addClips(fresh(), [{ id: "a", name: "Take", seconds: 30 }, { id: "b", name: "Street", seconds: 3 }])))); d = ok(setSync(d, "a", T(4)));
  d = ok(setFx(d, "all", { mute: true, look: "mono", fadeIn: T(1) })); const r = cutOnBeats(d, ["a", "b"], 4), n = ok(r);
  assert.equal(footLen(n), T(20)); assert.equal(r.pieces, 10); assert.equal(r.loose, 0); assert.deepEqual(n.clips.map(fileOf).slice(0, 4), ["a", "b", "a", "b"]);
  for (const c of n.clips) { const at = clipStart(n, c.id)!; assert.equal(at % T(2), 0); assert.equal(c.fx!.look, "mono"); assert.equal(c.fx!.mute, true); assert.equal(c.fx!.fadeIn, undefined); if (c.media === "a") assert.equal(c.in, at + T(4)); assert.ok(c.out <= c.mediaLen!); }
  assert.equal(masterOf(n), masterOf(d)); assert.deepEqual(n.layers, d.layers); assert.deepEqual(beatCuts(d, 4, 1).slice(0, 3), [0, T(0.5), T(2.5)]);
});
test("a take that doesn't reach a stretch is skipped there, and gaps in cover are counted, not hidden", () => {
  let d = beats(set(ok(addClips(fresh(), [{ id: "a", name: "Take", seconds: 6 }])))); d = ok(setSync(d, "a", -T(4))); const n = ok(cutOnBeats(d, ["", "a"], 2));
  for (const c of n.clips) if (c.media) { const at = clipStart(n, c.id)!; assert.ok(at >= T(4) && at + clipLen(c) <= T(10)); assert.equal(c.in, at - T(4)); } assert.equal(footLen(n), T(20));
  const only = cutOnBeats(d, ["a"], 2); assert.ok(only.loose! > 0); assert.equal(footLen(ok(only)), T(20)); const same = ok(cutOnBeats(d, [""], 2)); assert.ok(same.clips.slice(1, 5).every((c, i) => c.in !== same.clips[i].out));
  assert.ok(bad(cutOnBeats(ok(setBeats(d, [])), ["a"], 2))); assert.ok(bad(cutOnBeats(ok(setFx(d, [d.clips[0].id], {}, { locked: true })), [""], 2))); assert.ok(bad(cutOnBeats(fresh(), [""], 1)));
});
test("nudging slips the picture and never the song; edits before a take can be put back in line", () => {
  let d = set(ok(addClips(fresh(), [{ id: "a", name: "Take", seconds: 9 }]))); d = ok(trim(d, d.clips[1].id, "in", T(2))); const id = d.clips[1].id, was = d.clips[1]; assert.equal(offBy(d, was), null);
  d = ok(nudge(d, id, T(0.1))); assert.equal(d.clips[1].in, was.in - T(0.1)); assert.equal(d.clips[1].out, was.out - T(0.1)); assert.equal(masterOf(d)!.start, 0); assert.equal(offBy(d, d.clips[1]), 0);
  const e = ok(trim(d, d.clips[0].id, "out", T(11))); assert.equal(offBy(e, e.clips[1]), T(1)); const back = ok(reline(e, "a")); assert.equal(offBy(back, back.clips[1]), 0); assert.equal(back.clips[1].in, d.clips[1].in - T(1));
  let far = ok(setSync(d, "a", -T(13))); assert.equal(far.clips[1].in, d.clips[1].in); far = ok(nudge(far, id, T(0.1))); assert.equal(far.sync!.a, -T(13.1));
  assert.ok(bad(nudge(d, d.clips[0].id, T(1)))); assert.ok(bad(nudge(ok(setSpeed(d, [id], 2)), id, T(0.1))));
});
test("matching by sound finds a noisy, echoing take, and says it isn't sure about a loop or another song", () => {
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, notes = [110, 147, 165, 220, 196, 131];
  const tune = (len: number, loop = 0) => { const seq = Array.from({ length: len * 4 }, () => [notes[Math.floor(rnd() * 6)], 0.3 + rnd() * 0.5]); return Float32Array.from({ length: len * RATE }, (_, i) => { const t = loop ? (i / RATE) % loop : i / RATE, [f, a] = seq[Math.floor(t * 4)]; let v = 0; for (let h = 1; h < 6; h++) v += Math.sin(2 * Math.PI * f * h * t) / h; return v * a * Math.exp(-3 * ((t * 4) % 1)) * 0.3; }); };
  const room = (s: Float32Array, at: number, len: number) => Float32Array.from({ length: len * RATE }, (_, i) => { const j = i + Math.round(at * RATE); return 0.2 * ((s[j] || 0) + 0.6 * (s[j - 44] || 0) + 0.4 * (s[j - 164] || 0) + 0.2 * (s[j - 360] || 0)) + (rnd() - 0.5) * 0.05; });
  const s = tune(40), a = findInSong(s, room(s, 12.3, 10)), b = findInSong(s, room(s, -3, 12)); assert.ok(a.sure && Math.abs(a.at - 12.3) < 0.005); assert.ok(b.sure && Math.abs(b.at + 3) < 0.005);
  const l = tune(40, 2); assert.equal(findInSong(l, room(l, 10.5, 8)).sure, false); assert.equal(findInSong(s, room(tune(40), 5, 10)).sure, false); assert.equal(findInSong(s, new Float32Array(RATE * 8)).sure, false);
});
test("cutting to the song never cuts a locked clip", () => {
  const d = set(fresh(), { mediaLen: T(8), end: T(8) }), held = { ...d, clips: d.clips.map(c => ({ ...c, locked: true })) };
  const r = fitToSong(held); assert.ok("error" in r && /locked/.test(r.error)); assert.equal(footLen(ok(fitToSong(d))), T(8));
});
