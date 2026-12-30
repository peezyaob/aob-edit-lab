import test from "node:test";
import assert from "node:assert/strict";
import { colorOf, cleanHeard, cleanRows, cutPrompt, linesOf, planOf, type Heard } from "../../supabase/functions/_shared/cut.ts";
import { validLease } from "../../supabase/functions/_shared/lease.ts";
import { cleanWork, modeOf } from "../../supabase/functions/_shared/room.ts";

const mode = modeOf("cinematic"), say = (at: number, text: string) => text.split(" ").map((t, i) => ({ start: at + i * 0.4, end: at + i * 0.4 + 0.35, text: t }));
// Two clips: he talks in the first (0 to 10), the second (10 to 14) is a picture with no talking.
const heard: Heard = { seconds: 14, clips: [{ start: 0, end: 10 }, { start: 10, end: 14 }], words: [...say(1, "I opened the letter."), ...say(4, "Then the store said no.")] };
const work = cleanWork({ lines: [{ part: "object", text: "I opened the letter." }], shots: [{ text: "Close-up of a letter", on: "broll", screen: "DECLINED" }], picks: {}, made: {} }, mode);
const row = (start: number, end: number, x = {}) => ({ start, end, picture: -1, part: "object", move: "cut", ...x });

test("a cut never lands inside a word", () => {
  const [r] = cleanRows([row(1.2, 2.3)], heard, mode);
  assert.ok(!heard.words.some(w => (r.start > w.start && r.start < w.end) || (r.end > w.start && r.end < w.end)), JSON.stringify(r));
});
test("the same sound never plays twice and nothing runs past the footage", () => {
  const l = cleanRows([row(4, 6), row(1, 5), row(12, 40), row(3, 3.1), { start: "x" }, null], heard, mode);
  for (const a of l) for (const b of l) if (a !== b) assert.ok(a.end <= b.start || a.start >= b.end);
  assert.ok(l.every(r => r.end <= 14 && r.end - r.start >= 0.4)); assert.equal(l[0].start < 5, true);
});
test("a picture over the voice stays inside its own clip", () => {
  assert.equal(cleanRows([row(1, 3, { picture: 13.5 })], heard, mode)[0].picture <= 12.1, true);
  assert.equal(cleanRows([row(0, 6, { picture: 11 })], heard, mode)[0].picture, -1); // the clip is too short for it
  assert.equal(cleanRows([row(1, 3, { picture: 99 })], heard, mode)[0].picture, -1);
});
test("blur moves stay rare and never open the video", () => {
  const l = cleanRows([0, 1, 2, 3, 4, 5].map(i => row(8 + i, 9 + i, { move: "blur" })), { ...heard, words: [] }, mode);
  assert.equal(l[0].move, "cut"); assert.equal(l.filter(r => r.move === "blur").length, 3);
});
test("the plan holds only what the worker knows and words that were said or planned", () => {
  const p = planOf({ rows: [row(1, 3), row(4, 6, { picture: 10 })], title: "The letter", titleStyle: "behind", look: "cream", frame: "border", captions: "word-pop", captionSize: "huge", zooms: [{ at: 1, until: 2.5 }, { at: 8, until: 9 }],
    graphics: [{ at: 1, until: 2.4, kind: "scribble", text: "guaranteed approval" }, { at: 4, until: 5.5, kind: "statement", text: "DECLINED" }], fixes: [{ heard: "store", right: "Store" }, { heard: "x" }], note: "n", missing: "" }, heard, mode, work, ["#101010", "", "", "nope"])!;
  assert.deepEqual([p.recipe.look, p.recipe.frame, p.recipe.captions, p.recipe.captionSize], ["night", "full", "lower-clean", "small"]);
  assert.deepEqual(p.moments.map((m: any) => m.text), ["DECLINED"]); assert.equal(p.edits.length, 1); assert.equal(p.fixes.length, 1);
  assert.deepEqual(p.palette, { main: "#101010", text: "#FFFFFF", accent: "#E3C37E" }); assert.equal(p.hookFx, "behind");
  assert.equal(planOf({ rows: [] }, heard, mode, work, []), null); assert.equal(planOf(null, heard, mode, work, []), null);
});
test("what was heard is tidied and read out line by line", () => {
  const h = cleanHeard({ duration: 14, clips: heard.clips, words: [...heard.words, { start: 5, end: 4, text: "bad" }, { start: 1, end: 2, text: " " }] });
  assert.equal(h.words.length, heard.words.length); assert.equal(linesOf(h).split("\n").length, 2); assert.equal(cleanHeard({}).seconds, 0);
});
test("a new cut is told the last one and every change, a first cut neither", () => {
  const first = cutPrompt("T", mode, work, [], heard, null, 9, []), again = cutPrompt("T", mode, work, [{ part: "turn", text: "Hold it longer" }], heard, null, 9, cleanRows([row(1, 3)], heard, mode));
  assert.ok(!first.includes("YOUR LAST CUT")); assert.ok(again.includes("YOUR LAST CUT") && again.includes("Turn: Hold it longer")); assert.ok(first.includes("I opened the letter.") && first.includes("DECLINED"));
});
test("the worker's pass opens only its own job, until it runs out", async () => {
  const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_"), e = new TextEncoder();
  const pass = async (x: object, secret = "s") => { const p = b64(e.encode(JSON.stringify({ aud: "aob-director-render", repo: "peezyaob/aob-edit-lab", jobId: "j1", exp: Date.now() / 1000 + 60, ...x }))), k = await crypto.subtle.importKey("raw", e.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return p + "." + b64(new Uint8Array(await crypto.subtle.sign("HMAC", k, e.encode(p)))); };
  assert.equal(await validLease(await pass({}), "j1", "s"), true);
  for (const [t, id] of [[await pass({}), "j2"], [await pass({ exp: 1 }), "j1"], [await pass({}, "other"), "j1"], [await pass({ aud: "x" }), "j1"], ["", "j1"], ["a.b", "j1"]]) assert.equal(await validLease(t, id, "s"), false);
});

test("his color: the conversion, his look, or nothing", () => {
  const cam = { profile: "dlogm", lut: "c1" };
  assert.deepEqual(colorOf(cam, null), { camera: "c1", look: "", log: false }); assert.deepEqual(colorOf(cam, { log: true }, "s1"), { camera: "c1", look: "s1", log: true });
  assert.deepEqual(colorOf({ ...cam, profile: "normal" }, { log: false }, "s1"), { camera: "", look: "s1", log: false });
  assert.equal(colorOf({ ...cam, profile: "normal" }, null), null); assert.equal(colorOf(undefined, null, "deleted"), null);
});
