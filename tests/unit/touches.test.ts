import test from "node:test";
import assert from "node:assert/strict";
import { REEL_FX } from "../../app/src/lib/reelfx.ts";
import { SOUND_FX } from "../../app/src/lib/soundfx.ts";
import { VIS } from "../../app/src/lib/catalog.ts";
import { cutPrompt, planOf, type Heard, type Row } from "../../supabase/functions/_shared/cut.ts";
import { cleanWork, modeOf } from "../../supabase/functions/_shared/room.ts";
import { cleanTouches, EFFECTS, FX, mark, mostOf, placedOf, placeIn, SCENES, SFX, touchPrompt } from "../../supabase/functions/_shared/touches.ts";

const row = (start: number, end: number): Row => ({ start, end, picture: -1, part: "object", move: "cut" });
// Three pieces of footage that play out of order: 20 to 30, 0 to 10, 40 to 50. The finished video is 30 seconds.
const rows = [row(20, 30), row(0, 10), row(40, 50)], may = (t: string) => /^(lock in|500 dollars|one\ntwo)$/i.test(t);
const fx = (id: string, at: number, x = {}) => ({ id, at, secs: 0, text: "", x: 0, y: 0, why: "Because.", ...x }), sfx = (id: string, at: number, x = {}) => ({ id, at, secs: 0, why: "Because.", ...x });
const clean = (effects: unknown[], sounds: unknown[] = [], o = {}) => cleanTouches({ effects, sounds }, rows, [], { may, ...o });

test("the editor picks from one list: the 100 Reel effects and the Director's own 44", () => {
  assert.equal(FX.length, 100); assert.equal(SFX.length, 50);
  assert.deepEqual(FX.map(f => [f[0], f[1], f[2], f[3]]), REEL_FX.map(f => [f.id, f.name, f.group, f.secs]));
  assert.deepEqual(SFX.map(f => [f[0], f[1], f[2], f[3], f[4]]), SOUND_FX.map(f => [f.id, f.name, f.group, f.secs, f.use]));
  assert.deepEqual(SCENES.map(f => f[0]).sort(), VIS.flatMap(g => g[1]).map(v => "visual." + v[0]).sort()); assert.equal(EFFECTS.length, 144); assert.equal(new Set(EFFECTS.map(f => f[0])).size, 144);
  const p = touchPrompt(0); for (const [id] of [...EFFECTS, ...SFX]) assert.ok(p.includes(id + " ("), id);
});
test("a moment of the footage becomes its moment in the finished video", () => {
  assert.equal(placeIn(rows, 22), 2); assert.equal(placeIn(rows, 3), 13); assert.equal(placeIn(rows, 41), 21); assert.equal(placeIn(rows, 35), -1);
  const t = clean([fx("tilt", 3)], [sfx("ding", 41), sfx("ding", 35)]); assert.deepEqual([t.effects[0].start, t.effects[0].end], [13, 15.5]); assert.deepEqual(t.sounds.map(s => s.start), [21]);
});
test("a transition sits on the nearest cut, and nowhere else", () => {
  const [e] = clean([fx("whip-left", 0.3)]).effects; assert.deepEqual([e.start, e.end], [9.75, 10.25]);
  assert.equal(clean([fx("whip-left", 25)]).effects.length, 0); assert.equal(clean([fx("whip-left", 20)]).effects.length, 0); // mid shot, and the opening
  assert.equal(cleanTouches({ effects: [fx("curtains", 5)] }, [row(0, 5), row(5, 6), row(6, 20)], [], { may }).effects.length, 0); // longer than the piece it opens
});
test("a camera move ends with its shot", () => { const [e] = clean([fx("slow-push", 27)]).effects; assert.deepEqual([e.start, e.end], [7, 10]); assert.equal(clean([fx("slow-push", 29.5)]).effects.length, 0); });
test("a build ends on its moment and a whoosh starts just before it", () => {
  const t = clean([], [sfx("long-riser", 5), sfx("soft-whoosh", 0.36), sfx("long-riser", 21)]); assert.deepEqual(t.sounds.map(s => [s.id, s.start]), [["soft-whoosh", 10], ["long-riser", 12.8]]);
});
test("words are only ever words that were said or planned", () => {
  assert.equal(clean([fx("word-slam", 25, { text: "Guaranteed" })]).effects.length, 0); assert.equal(clean([fx("word-slam", 25)]).effects.length, 0);
  assert.equal(clean([fx("word-slam", 25, { text: "Lock in" })]).effects[0].text, "Lock in"); assert.equal(clean([fx("checklist", 25, { text: "One\n Two " })]).effects[0].text, "One\nTwo");
  assert.equal(clean([fx("tilt", 25, { text: "Lock in" })]).effects[0].text, undefined); assert.equal(clean([fx("count-up", 25, { text: "Lock in" })]).effects.length, 0);
  assert.equal(clean([fx("word-slam", 21, { text: "Lock in" })], [], { title: true }).effects.length, 0); // the title is up
});
test("something that points needs a spot to point at", () => { assert.equal(clean([fx("draw-arrow", 25)]).effects.length, 0); const [e] = clean([fx("draw-arrow", 25, { x: 0.4, y: 0.5 })]).effects; assert.deepEqual([e.x, e.y], [0.4, 0.5]); });
test("never two at once, never over a graphic, never a camera move on a zoom", () => {
  assert.equal(clean([fx("dust", 22), fx("tilt", 23)]).effects.length, 1); assert.equal(clean([fx("dust", 22)], [], { busy: [{ start: 4, end: 6 }] }).effects.length, 0);
  assert.equal(clean([fx("tilt", 22)], [], { zooms: [{ start: 3, end: 6 }] }).effects.length, 0); assert.equal(clean([fx("dust", 22)], [], { zooms: [{ start: 3, end: 6 }] }).effects.length, 1);
});
test("a good number, never tacky", () => {
  const ids = ["tilt", "sway", "quake", "dust", "neon", "color-split", "negative", "crash-zoom", "drop-bounce", "spin-settle", "home-video"], all = Array.from({ length: 28 }, (_, i) => (i < 10 ? 20 + i : i < 20 ? i - 10 : 20 + i));
  const t = clean(all.map((at, i) => fx(ids[i % ids.length], at, { secs: 0.8 })), all.map((at, i) => sfx(SFX[i][0], at)));
  assert.ok(t.effects.length <= 11 && t.sounds.length <= 10 && t.effects.length > 8, JSON.stringify([t.effects.length, t.sounds.length])); assert.ok(mostOf(600).effects === 18 && mostOf(600).sounds === 16 && mostOf(30, 2).effects < mostOf(30).effects);
  assert.equal(clean([fx("dust", 21), fx("dust", 1), fx("dust", 41)]).effects.length, 1); assert.equal(clean([fx("negative", 21), fx("camera-flash", 0), fx("color-split", 45)]).effects.length, 2);
  assert.equal(clean([], [sfx("rain", 21), sfx("wind", 41)]).sounds.length, 1);
});
test("the Director's own visuals live by the same rules", () => {
  const ask = [{ start: 24, end: 24.5, text: "Comment" }], one = (id: string, x = {}, o = {}, words = [] as any[]) => cleanTouches({ effects: [fx(id, 25, x)] }, rows, words, { may, ...o }).effects;
  const [e] = one("visual.colorpop"); assert.deepEqual([e.id, e.start, e.end, e.text], ["visual.colorpop", 5, 8, undefined]);
  assert.equal(one("visual.statement", { text: "Lock in" })[0].text, "Lock in"); assert.equal(one("visual.statement", { text: "Guaranteed" })[0].text, undefined); // then it shows what he says
  assert.equal(one("visual.beforeafter", { text: "Lock in" }).length, 0); assert.equal(one("visual.beforeafter", { text: "One\nTwo" }).length, 1); // needs both
  assert.equal(one("visual.commentbar").length, 0); assert.equal(one("visual.commentbar", {}, {}, ask).length, 1); // only when he asks for a comment
  assert.equal(clean([fx("visual.statement", 22)], [], { title: true }).effects.length, 0); assert.equal(clean([fx("visual.colorpop", 24), fx("dust", 25)]).effects.length, 1);
  assert.equal(one("visual.glitchcut", { secs: 6 })[0].end, 6); assert.equal(one("visual.vertigo", { secs: 9 })[0].end, 8.75); assert.equal(one("visual.nothing").length, 0);
  const cards = ["visual.statement", "visual.sticky", "visual.step", "visual.checklist", "visual.window", "visual.pinned", "visual.click"]; // words and cards share one limit
  assert.equal(clean(cards.map((id, i) => fx(id, [22, 26, 1, 5, 41, 45, 48][i]))).effects.length, 4);
});
test("sounds stay under his voice", () => {
  const words = [{ start: 25, end: 25.5, text: "hi" }], t = cleanTouches({ sounds: [sfx("ding", 25), sfx("ding", 45)] }, rows, words, { may }); assert.deepEqual(t.sounds.map(s => s.gain), [0.45, 0.7]);
});
test("nonsense places nothing", () => { for (const a of [null, {}, { effects: "x", sounds: 4 }, { effects: [null, { id: "zoom" }, fx("tilt", NaN)], sounds: [{}, sfx("boom", 3)] }]) assert.deepEqual(cleanTouches(a, rows, [], { may }), { effects: [], sounds: [] }); });
test("what he sees leaves out what couldn't be made, and marks what he took off", () => {
  const t = clean([fx("tilt", 25), fx("dust", 1)], [sfx("ding", 41)]), off = mark(t, ["s0"], "off"), gone = mark(off, ["e1"], "missed");
  assert.deepEqual(placedOf(gone).map(p => [p.key, p.kind, p.name, p.off]), [["e0", "effect", "Tilt", false], ["s0", "sound", "Ding", true]]); assert.equal(mark(gone, [], "off").sounds[0].off, undefined); assert.deepEqual(placedOf(undefined), []);
  const again = touchPrompt(0, off); assert.ok(again.includes("ding at 21.0s of the finished video (he took this off: never put it back)") && again.includes("tilt at 5.0s of the finished video;"));
});
test("the plan carries them, and one move at a time on a cut", () => {
  const mode = modeOf("cinematic"), heard: Heard = { seconds: 60, clips: [{ start: 0, end: 60 }], words: [{ start: 24, end: 24.4, text: "Lock" }, { start: 24.4, end: 24.8, text: "in." }] }, w = cleanWork({ lines: [], shots: [], picks: {}, made: {} }, mode);
  const p = planOf({ rows: [row(20, 30), { ...row(0, 10), move: "blur" }, { ...row(40, 50), move: "blur" }], effects: [fx("whip-left", 0), fx("word-slam", 24, { text: "Lock in" }), fx("stamp", 42, { text: "Approved" })], sounds: [sfx("whip-pan", 0)] }, heard, mode, w, [])!;
  assert.deepEqual(p.touches.effects.map(e => e.id), ["word-slam", "whip-left"]); assert.equal(p.touches.sounds.length, 1); assert.deepEqual(p.rows.map(r => r.move), ["cut", "cut", "blur"]);
  assert.deepEqual(planOf({ rows: [row(20, 30)] }, heard, mode, w, [])!.touches, { effects: [], sounds: [] });
  assert.ok(cutPrompt("T", mode, w, [], heard, null, 9, []).includes("EFFECTS AND SOUNDS")); assert.ok(cutPrompt("T", mode, w, [], heard, null, 9, [], false, [], 2).includes("This cut is the quiet one"));
});
