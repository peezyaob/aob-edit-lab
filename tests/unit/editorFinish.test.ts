// Dissolves, speed curves, suggested effects, marked stretches and saved looks. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CAP_DEFAULT, RAMPS, TB, adjoins, clipLen, clipStart, createDoc, crossing, cutOut, keepOnly, dissolveAt, dissolveFor, duplicate, exportList, lengthOf, locate, mapCues, momentIn, move, offAt, parseDoc, rampPoints, relink,
  serialize, setDissolve, setFx, setRamp, setSpeed, speedAt, split, srcAt, stretchIn, ticks, totalLen, trim, validate, type Clip, type EditDoc, type Result,
} from "../../app/src/lib/editModel.ts";
import { crossGain, gainAt, rampGain } from "../../app/src/lib/renderDraft.ts";
import { saidAt } from "../../app/src/lib/compose.ts";
import { propose } from "../../app/src/lib/revisions.ts";
import { directorMarks } from "../../app/src/lib/directorMarks.ts";
import { addLayer, setBeats } from "../../app/src/lib/layers.ts";
import { nudge, offBy } from "../../app/src/lib/song.ts";
import { MOST, addIdeas, captionBand, layerFor, retime, strongWord, suggest } from "../../app/src/lib/autoPlace.ts";
import { dropLook, keepLooks, lookParts, renameLook, savedLooks } from "../../app/src/lib/color.ts";

const T = ticks, ok = (r: Result): EditDoc => { if ("error" in r) throw new Error(r.error); return r.doc; };
const doc = (clips: Partial<Clip>[], captions: { start: number; end: number; text: string }[] = [], kind: "render" | "source" = "render"): EditDoc => ({
  ...createDoc({ videoId: "v", versionIndex: 0, renderId: "r", base: { kind, url: "https://example.test/v.mp4", duration: T(12), fps: 30, label: "S" }, captions }),
  clips: clips.map((c, i) => ({ id: "c" + i, in: 0, out: T(12), ...c })),
});
const close = (a: number, b: number, tol = 2) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

// --- dissolves
test("a dissolve moves nothing: starts, length, captions and layers stay", () => {
  let d = doc([{ in: T(1), out: T(3) }, { in: T(5), out: T(8) }], [{ start: 1.5, end: 2.5, text: "one" }, { start: 6, end: 7, text: "two" }]);
  d = ok(setBeats(ok(addLayer(d, { kind: "text", text: "hi", start: T(2.5), end: T(4) })), [T(1), T(2)]));
  const e = ok(setDissolve(d, "c1", T(1)));
  assert.equal(totalLen(e), totalLen(d)); assert.equal(clipStart(e, "c1"), clipStart(d, "c1"));
  assert.deepEqual(mapCues(e), mapCues(d)); assert.deepEqual(e.layers, d.layers); assert.deepEqual(e.markers, d.markers);
  assert.deepEqual(dissolveAt(e, 1), { before: T(0.5), after: T(0.5), want: T(1) });
});
test("a dissolve leans to the side with spare footage, shortens, or refuses with a plain reason", () => {
  close(dissolveFor(doc([{ in: T(1), out: T(4) }, { in: 0, out: T(3) }]), 1, T(1)).after, T(1)); // nothing before the second clip
  const late = dissolveFor(doc([{ in: T(8), out: T(12) }, { in: T(2), out: T(6) }]), 1, T(1)); assert.deepEqual([late.before, late.after], [T(1), 0]);
  const short = dissolveFor(doc([{ in: T(8), out: T(12) }, { in: T(0.3), out: T(4) }]), 1, T(1)); close(short.before + short.after, T(0.3));
  const none = doc([{ in: T(8), out: T(12) }, { in: 0, out: T(4) }]), r = setDissolve(none, "c1", T(1)); assert.ok("error" in r && /spare footage/.test(r.error));
  const same = setDissolve(doc([{ in: 0, out: T(4) }, { in: T(4), out: T(8) }]), "c1", T(1)); assert.ok("error" in same && /same picture/.test(same.error));
  const first = setDissolve(doc([{}]), "c0", T(1)); assert.ok("error" in first && /before this one/.test(first.error));
});
test("a dissolve never uses more than half of a clip, so two never meet inside one", () => {
  const d = ok(setDissolve(ok(setDissolve(doc([{ in: T(1), out: T(4) }, { in: T(5), out: T(5.6) }, { in: T(8), out: T(11) }]), "c1", T(2))), "c2", T(2)));
  assert.ok(dissolveAt(d, 1)!.after <= T(0.3) && dissolveAt(d, 2)!.before <= T(0.3));
  for (let t = 0; t < totalLen(d); t += T(0.02)) { const l = locate(d, t)!, x = crossing(d, l); if (x) { assert.ok(x.p >= 0 && x.p <= 1); assert.equal(Math.abs(x.index - l.index), 1); } }
});
test("a dissolve counts spare footage at each clip's own speed", () => {
  const d = doc([{ in: 0, out: T(4), speed: 2 }, { in: T(6), out: T(10), speed: 0.5 }]), x = dissolveFor(d, 1, T(2)); assert.deepEqual([x.before, x.after], [T(1), T(1)]);
  close(dissolveFor(doc([{ in: T(5), out: T(11), speed: 2 }, { in: 0, out: T(4) }]), 1, T(2)).after, T(0.5) - TB / 30, 3);
});
test("a dissolve crosses evenly from one side to the other, in picture and sound", () => {
  const d = ok(setDissolve(doc([{ in: T(1), out: T(3) }, { in: T(5), out: T(7) }]), "c1", T(1))), at = (s: number) => crossing(d, locate(d, T(s)));
  assert.equal(at(1.4), null); assert.equal(at(2.6), null); close(at(1.75)!.p * 1000, 250, 1); close(at(2.25)!.p * 1000, 750, 1);
  assert.equal(at(1.75)!.leaving, false); assert.equal(at(2.25)!.leaving, true); assert.equal(at(1.75)!.off, -T(0.25)); assert.equal(at(2.25)!.off, T(2.25));
  for (const p of [0, 0.3, 0.5, 1]) assert.ok(Math.abs(crossGain(p, true) ** 2 + crossGain(p, false) ** 2 - 1) < 1e-9);
});
test("splitting, copying and pause removal keep a dissolve where it was, once", () => {
  const d = ok(setDissolve(doc([{ in: T(1), out: T(3) }, { in: T(5), out: T(9) }]), "c1", T(0.6)));
  assert.deepEqual(ok(split(d, T(4))).clips.map(c => c.dissolve), [undefined, T(0.6), undefined]);
  assert.deepEqual(ok(duplicate(d, "c1")).clips.map(c => c.dissolve), [undefined, T(0.6), undefined]);
  assert.deepEqual(ok(setFx(d, ["c1"], {}, { into: "dip", dissolve: undefined })).clips[1].dissolve, undefined);
  assert.equal(ok(move(d, "c1", 0)).clips[0].dissolve, T(0.6)); assert.equal(dissolveAt(ok(move(d, "c1", 0)), 0)!.why, "first");
  const quiet = Array.from({ length: 240 }, (_, i) => i >= 130 && i < 160 ? 0 : 0.5), r = propose(d, "dead", quiet); assert.ok("doc" in r); assert.deepEqual(r.doc.clips.map(c => c.dissolve), [undefined, T(0.6), undefined]);
  const few = propose(d, "fewer", null); assert.ok("doc" in few && few.doc.clips.every(c => !c.dissolve));
  const bend = propose(curved(), "dead", quiet); assert.ok("doc" in bend); assert.equal(bend.doc.clips.length, 2); assert.ok(bend.doc.clips.every(c => c.ramp?.length === 2)); close(totalLen(bend.doc), totalLen(curved()) - (offAt(curved().clips[0], T(7.88)) - offAt(curved().clips[0], T(6.62))), 4);
});

test("a dissolve never plays footage the edit already shows beside it", () => {
  const x = dissolveFor(doc([{ in: 0, out: T(4) }, { in: T(4.2), out: T(8) }]), 1, T(1)); close(x.before, T(0.2)); close(x.after, T(0.2)); // only the 0.2 s that was cut out, once on each side
  assert.equal(dissolveFor(doc([{ in: 0, out: T(4) }, { in: T(4), out: T(8), speed: 2 }]), 1, T(1)).why, "same"); // nothing cut out, whatever the speeds
  const back = dissolveFor(doc([{ in: T(5), out: T(8) }, { in: T(2), out: T(4) }]), 1, T(1)); assert.deepEqual([back.before, back.after], [T(0.5), T(0.5)]); // clips in another order
});
test("a dissolve held back by a short clip says so, and doesn't blame the footage", () => {
  const d = doc([{ in: T(1), out: T(4) }, { in: T(6), out: T(6.4) }]), x = dissolveFor(d, 1, T(2)); assert.equal(x.short, true); assert.equal(x.why, undefined);
  const r = setDissolve(doc([{ in: T(1), out: T(1.1) }, { in: T(6), out: T(6.05) }]), "c1", T(1)); assert.ok("error" in r && /too short/.test(r.error), JSON.stringify(r));
  assert.equal(dissolveFor(doc([{ in: T(8), out: T(12) }, { in: T(0.3), out: T(4) }]), 1, T(1)).short, undefined);
});

// --- speed curves
const curved = () => doc([{ in: 0, out: T(10), ramp: [{ t: T(2), v: 1 }, { t: T(6), v: 2 }] }], [{ start: 1, end: 7, text: "one two three four five six" }]);
test("a speed curve has the exact length, and both directions agree everywhere", () => {
  const c = curved().clips[0]; close(clipLen(c), T(2 + Math.log(2) * 4 + 2));
  let last = -1; for (let s = 0; s < T(10); s += 7001) { const off = offAt(c, s); assert.ok(off >= last); last = off; close(srcAt(c, off), s, 3); }
  assert.equal(speedAt(c, 0), 1); assert.equal(speedAt(c, T(4)), 1.5); assert.equal(speedAt(c, T(9)), 2);
});
test("split, trim and copy leave the curve where it was on the footage", () => {
  const d = curved(), c = d.clips[0], e = ok(split(d, T(3))); assert.equal(e.clips.length, 2); assert.deepEqual(e.clips[1].ramp, c.ramp); assert.ok(adjoins(e.clips[0], e.clips[1]));
  close(totalLen(e), totalLen(d)); for (const t of [1, 2.9, 3.1, 5, 6]) close(srcAt(locate(e, T(t))!.clip, locate(e, T(t))!.offset), srcAt(c, T(t)), 4);
  const f = ok(trim(d, "c0", "in", T(4))).clips[0]; assert.equal(speedAt(f, f.in), 1.5); close(clipLen(f), clipLen(c) - offAt(c, T(4)));
  assert.deepEqual(ok(duplicate(d, "c0")).clips[1].ramp, c.ramp);
});
test("captions, lit words, Director marks and layers follow the curve", () => {
  const d = curved(), c = d.clips[0], q = mapCues(d)[0]; close(q.start, offAt(c, T(1))); close(q.end, offAt(c, T(7)));
  close(saidAt(d, q, offAt(c, T(4))) * 1000, 500, 1); // half the phrase is said at 4 s of footage, though not halfway through its time on screen
  assert.ok(Math.abs((offAt(c, T(4)) - q.start) / (q.end - q.start) - 0.5) > 0.03);
  close(directorMarks(d.clips, [{ at: 4, until: 5, type: "punch-in" }])[0].at, offAt(c, T(4)));
  const base = doc([{ in: 0, out: T(10) }]), withText = ok(addLayer(base, { kind: "text", text: "x", start: T(4), end: T(5) })), fast = ok(setRamp(withText, ["c0"], curved().clips[0].ramp!)); close(fast.layers![0].start, offAt(fast.clips[0], T(4)));
});
test("ready-made curves run end to end, and one speed takes them away", () => {
  for (const k of Object.keys(RAMPS) as (keyof typeof RAMPS)[]) { const d = ok(setRamp(doc([{ in: T(2), out: T(10) }]), "all", k)), c = d.clips[0]; assert.deepEqual(validate(d), []); assert.equal(c.speed, undefined); assert.equal(rampPoints(c)[0].t, c.in); assert.equal(rampPoints(c).at(-1)!.t, c.out); const one = ok(setSpeed(d, "all", 1)).clips[0]; assert.equal("ramp" in one, false); assert.equal(clipLen(one), T(8)); }
  assert.ok("error" in setRamp(doc([{ locked: true }]), ["c0"], "up"));
});
test("a clip's own sound is silent only while the speed changes", () => {
  const c = curved().clips[0]; assert.equal(gainAt(c, T(1)), 1); assert.equal(gainAt(c, T(3)), 0); assert.equal(gainAt(c, offAt(c, T(8))), 1);
  assert.equal(rampGain({ ...c, ramp: [{ t: 0, v: 2 }, { t: T(5), v: 2 }] }, T(1)), 1);
});
test("sound stays off while the speed changes in the footage a dissolve borrows, and a split doesn't change it", () => {
  const c = { ...curved().clips[0], in: T(5) }; assert.equal(gainAt(c, -T(0.2)), 0); // 5 s is mid-change, so just before it is too
  const past = { ...curved().clips[0], out: T(5) }; assert.equal(gainAt(past, clipLen(past) + T(0.2)), 0);
  const early = { ...curved().clips[0], in: T(6) }; assert.equal(gainAt(early, -T(0.2)), 0); assert.equal(gainAt(early, T(0.2)), 1);
  const d = curved(), at = offAt(d.clips[0], T(6)) + T(0.01), e = ok(split(d, at)); for (const k of [0.002, 0.01, 0.02, 0.1]) { const l = locate(e, at + T(k))!; assert.ok(Math.abs(gainAt(l.clip, l.offset) - gainAt(d.clips[0], at + T(k))) < 0.01); }
});
test("a full curve can still be changed after its clip is made longer", () => {
  const ramp = Array.from({ length: 8 }, (_, i) => ({ t: T(2 + i), v: 1 + (i % 2) })), d = ok(setRamp(doc([{ in: T(2), out: T(9) }]), ["c0"], ramp)), long = ok(trim(ok(trim(d, "c0", "in", T(1))), "c0", "out", T(11)));
  const pts = rampPoints(long.clips[0]); assert.equal(pts.length, 10); ok(setRamp(long, ["c0"], pts.map((p, i) => i === 3 ? { ...p, v: 3 } : p))); ok(setRamp(long, ["c0"], pts.filter((_, i) => i !== 3)));
});
test("a bad curve or dissolve is refused, not opened", () => {
  for (const ramp of [[], [{ t: 0, v: 1 }], [{ t: 5, v: 1 }, { t: 5, v: 2 }], [{ t: 0, v: 0 }, { t: 9, v: 1 }], [{ t: 0, v: 9 }, { t: 9, v: 1 }], "fast"]) assert.ok(parseDoc(JSON.parse(serialize({ ...curved(), clips: [{ ...curved().clips[0], ramp: ramp as never }] }))).error);
  assert.ok(parseDoc(JSON.parse(serialize(doc([{ dissolve: -4 }])))).error);
});
test("a clip on a curve can't be lined up to the song, like any clip off normal speed", () => {
  const d = { ...curved(), sync: { "": T(3) } }; assert.equal(offBy(d, d.clips[0], 0), null); assert.ok("error" in nudge(d, "c0", T(0.1)));
});

// --- old drafts
test("a draft from before opens unchanged and constant speed is computed as before", () => {
  const old = { schema: 1, id: "d", videoId: "v", versionIndex: 0, renderId: "r", base: { kind: "render", url: "https://example.test/v.mp4", duration: T(12), fps: 30, label: "S" }, createdAt: "2026-12-22T00:00:00.000Z", updatedAt: "2026-12-22T00:00:00.000Z",
    clips: [{ id: "a", in: 0, out: T(4), speed: 1.75 }, { id: "b", in: T(5), out: T(9), into: "dip", fx: { look: "mono", amount: 0.5 } }], captions: [{ id: "q", start: T(1), end: T(3), text: "hello there" }] };
  const d = parseDoc(JSON.parse(JSON.stringify(old))).doc!; assert.deepEqual(d.clips, old.clips); assert.deepEqual(JSON.parse(serialize(d)).clips, old.clips);
  for (const speed of [undefined, 0.25, 0.5, 0.75, 1.1, 1.75, 2, 4]) { const c: Clip = { id: "x", in: 12345, out: T(7) + 77, ...(speed ? { speed } : {}) }, v = speed || 1;
    assert.equal(clipLen(c), Math.max(1, Math.round((c.out - c.in) / v))); for (const o of [0, 1, 999, T(1), T(3.3)]) { assert.equal(srcAt(c, o), Math.min(c.out - 1, c.in + Math.round(o * v))); assert.equal(offAt(c, c.in + o), Math.round(o / v)); } }
  const list = exportList(d); assert.deepEqual(Object.keys(list.clips[0]).filter(k => k === "ramp" || k === "dissolve"), []); assert.equal(dissolveAt(d, 1), null); assert.equal(crossing(d, locate(d, T(1))), null);
});
test("the edit list names a dissolve and a curve in seconds", () => {
  const d = ok(setDissolve({ ...doc([{ in: T(1), out: T(3) }, { in: T(5), out: T(9), ramp: [{ t: T(6), v: 1 }, { t: T(8), v: 2 }] }]) }, "c1", T(1))), c = exportList(d).clips[1];
  assert.deepEqual(c.dissolve, { before: 0.5, after: 0.5 }); assert.deepEqual(c.ramp, [{ at: 5, speed: 1 }, { at: 6, speed: 1 }, { at: 8, speed: 2 }, { at: 9, speed: 2 }]);
});

// --- suggestions
const talk = () => ({ ...doc([{ in: 0, out: T(4) }, { in: T(5), out: T(10) }], [{ start: 0, end: 3, text: "They charged me 500 dollars" }, { start: 6, end: 8, text: "and it was a mistake" }], "source"), capStyle: CAP_DEFAULT });
test("suggestions come only from words, cuts, beats and the plan, each with its reason", () => {
  const d = talk(), list = suggest(d); assert.deepEqual(list.map(i => i.what), ["Zoom", "Big word: 500", "Zoom", "Big word: MISTAKE"]); assert.ok(list.every(i => i.why.length > 10 && !/face/i.test(i.why)));
  assert.deepEqual(suggest(doc([{}], [], "source")), []); // nothing known, nothing proposed
  const beats = suggest(ok(setBeats(doc([{}], [], "source"), Array.from({ length: 16 }, (_, i) => T(i / 2 + 0.5))))); assert.equal(beats.length, 4); assert.ok(beats.every(i => /beat/.test(i.why)));
  const plan = suggest(doc([{}], [], "source"), { edits: [{ at: 2, until: 3, type: "punch-in", why: "Money line" }] }); assert.equal(plan.length, 1); assert.match(plan[0].why, /plan: Money line/); assert.deepEqual(suggest(doc([{}]), { burned: true, edits: [{ at: 2, until: 3, type: "punch-in" }] }), []);
  assert.deepEqual(strongWord("I owed $4,000, then nothing")!.word, "$4,000"); assert.equal(strongWord("just some words"), null);
});
test("big words stay off the captions at every caption size and place, and inside the frame", () => {
  for (const size of [0.6, 1, 1.6]) for (const anchor of [0.2, 0.5, 0.72, 0.85]) for (const ratio of [9 / 16, 1, 16 / 9]) {
    const d = { ...talk(), capStyle: { ...CAP_DEFAULT, size, anchor } }, [t, u] = captionBand(d, ratio);
    for (const i of suggest(d, { ratio })) if (i.layer.kind === "text") for (const k of [0.4, 1, 1.6]) { const l = layerFor(i, k), h = l.size! * ratio * 0.6; assert.ok(l.y! + h < t || l.y! - h > u, `${size} ${anchor} ${ratio}`); assert.ok(l.y! - h > 0 && l.y! + h < 1); }
  }
});
test("on a finished version there are no big words, and zooms stay small", () => {
  const d = { ...talk(), base: { ...talk().base, kind: "render" as const } }, list = suggest(d, { burned: true }); assert.ok(list.length && list.every(i => i.layer.effect === "zoom")); assert.ok(list.every(i => layerFor(i, 1.6, true).amount! <= 0.1601));
});
test("suggestions can be turned off, moved and added in one step as ordinary layers", () => {
  const d = talk(), list = suggest(d), off = list.map((i, k) => k === 0 ? { ...i, on: false } : i), e = ok(addIdeas(d, off, 1)); assert.equal(e.layers!.length, list.length - 1); assert.deepEqual(validate(e), []); assert.equal(d.layers, undefined);
  assert.equal(retime(d, list[1], T(99)).start, totalLen(d) - list[1].len); assert.equal(retime(d, list[1], -5).start, 0); assert.ok("error" in addIdeas(d, list.map(i => ({ ...i, on: false })), 1));
  assert.ok(layerFor(list[0], 1.5).amount! > layerFor(list[0], 0.5).amount!); assert.equal(suggest(e).filter(i => i.what.startsWith("Big")).length, 0); // asking again doesn't stack
});

test("a suggestion at a cut says only what is true there", () => {
  assert.deepEqual(suggest(doc([{ in: 0, out: T(4) }, { in: T(4), out: T(8), speed: 2 }], [], "source")), []); // a new speed, but the picture doesn't jump
  const back = suggest(doc([{ in: T(6), out: T(10) }, { in: 0, out: T(4) }], [], "source")); assert.equal(back.length, 1); assert.doesNotMatch(back[0].why, /cut out/); // moved, not cut out
});
test("a long edit says how many suggestions there are, not only the first ones", () => {
  const d = ok(setBeats({ ...doc([{}], [], "source"), clips: Array.from({ length: 10 }, (_, i) => ({ id: "k" + i, in: 0, out: T(12) })) }, Array.from({ length: 238 }, (_, i) => T(i / 2 + 0.5))));
  assert.equal(suggest(d).length, MOST); assert.ok(suggest(d, {}, Infinity).length > MOST);
});

// --- marked stretches
test("a marked stretch follows the footage through the edit, and can be cut out", () => {
  const d = doc([{ in: 0, out: T(3) }, { in: T(5), out: T(12), speed: 2 }]); assert.deepEqual(stretchIn(d, T(1), T(2)), [T(1), T(2)]); assert.deepEqual(stretchIn(d, T(2), T(7)), [T(2), T(4)]); assert.equal(stretchIn(d, T(3.2), T(4)), null);
  assert.equal(momentIn(d, T(7)), T(4)); assert.equal(momentIn(d, T(4)), T(3)); assert.equal(momentIn(doc([{ in: 0, out: T(3) }]), T(8)), T(3) - 1); // trimmed off the end: the last moment kept, not the start
  const e = ok(cutOut(d, T(1), T(2))); assert.equal(totalLen(e), totalLen(d) - T(1)); assert.deepEqual(e.clips.map(c => [c.in, c.out]), [[0, T(1)], [T(2), T(3)], [T(5), T(12)]]); assert.equal(new Set(e.clips.map(c => c.id)).size, 3);
  assert.ok("error" in cutOut(d, 0, totalLen(d))); assert.ok("error" in cutOut({ ...d, clips: d.clips.map(c => ({ ...c, locked: true })) }, T(1), T(2)));
});

// --- saved looks
test("saved looks can be renamed and deleted from any screen", () => {
  const box = new Map<string, string>(); (globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); }, removeItem: (k: string) => { box.delete(k); } };
  keepLooks([{ id: "a", name: "Warm", fx: { look: "grade", amount: 1 } }, { id: "b", name: "Cold", fx: { color: { exposure: 0.2 } } }]);
  assert.equal(renameLook("a", " Night "), ""); assert.deepEqual(savedLooks().map(l => l.name), ["Night", "Cold"]); assert.notEqual(renameLook("a", "  "), ""); assert.notEqual(renameLook("zz", "x"), "");
  assert.equal(dropLook("b"), ""); assert.deepEqual(savedLooks().map(l => l.id), ["a"]); assert.deepEqual(lookParts({ look: "grade", color: { exposure: 0.1 } }), ["House grade", "Sliders"]);
});
test("keep only this leaves the stretch, its captions and nothing else", () => {
  const d = doc([{ in: 0, out: T(3) }, { in: T(5), out: T(12), speed: 2 }], [{ start: 0.5, end: 1, text: "early" }, { start: 6, end: 7, text: "mid" }, { start: 10, end: 11, text: "late" }]);
  const e = ok(keepOnly(d, T(2), T(4.5))); close(totalLen(e), T(2.5)); assert.deepEqual(e.clips.map(c => [c.in, c.out]), [[T(2), T(3)], [T(5), T(8)]]); assert.deepEqual(mapCues(e).map(c => c.text), ["mid"]);
  assert.ok("error" in keepOnly(d, 0, totalLen(d))); assert.ok("error" in keepOnly({ ...d, clips: d.clips.map(c => ({ ...c, locked: true })) }, T(1), T(2)));
  const song = ok(addLayer(d, { kind: "music", media: "s", start: 0, end: T(6) } as never)); assert.match((keepOnly({ ...song, layers: song.layers!.map(l => ({ ...l, master: true })) }, T(1), T(2)) as { error: string }).error, /song/);
});
// --- things that went missing or were taken too far
test("two dissolves in one clip leave time between them", () => {
  let d = doc([{ in: T(1), out: T(3) }, { in: T(5), out: T(6) }, { in: T(8), out: T(10) }]); d = ok(setDissolve(d, "c1", T(2))); d = ok(setDissolve(d, "c2", T(2)));
  const a = dissolveFor(d, 1, d.clips[1].dissolve!), b = dissolveFor(d, 2, d.clips[2].dissolve!); assert.ok(a.after > 0 && b.before > 0); assert.ok(clipLen(d.clips[1]) - a.after - b.before >= TB / 4);
});
test("Fewer effects keeps how loud a clip is and how it sits in the frame", () => {
  const fx = { mute: true, gain: 0.5, fadeIn: T(0.2), fit: "fill", focalX: 0.3 } as Clip["fx"], d = doc([{ out: T(4), fx: { ...fx, look: "film" } as Clip["fx"] }, { in: T(4), out: T(8), fx }]), p = propose(d, "fewer", null);
  assert.ok("doc" in p); assert.deepEqual(p.doc.clips[0].fx, fx); assert.equal(p.changes.length, 1, "a clip with no effect is not touched"); assert.deepEqual(p.doc.clips[1], d.clips[1]);
});
test("a lost file is found again everywhere it was used", () => {
  let d = doc([{ out: T(4), media: "old", mediaLen: T(9) }, { out: T(3) }]); d = { ...ok(addLayer(d, { kind: "broll", media: "old", mediaLen: T(9), start: 0, end: T(2) } as Parameters<typeof addLayer>[1])), sync: { old: 5 } };
  assert.equal(lengthOf(d, "old"), 9); assert.equal(lengthOf(d, "never"), null);
  const e = relink(d, "old", "new"); assert.ok(!JSON.stringify(e).includes('"old"')); assert.deepEqual([e.clips[0].media, e.layers![0].media, e.sync], ["new", "new", { new: 5 }]); assert.equal(e.clips[0].out, d.clips[0].out);
});
