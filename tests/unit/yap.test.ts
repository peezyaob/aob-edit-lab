import test from "node:test";
import assert from "node:assert/strict";
import { cutPrompt, type Heard } from "../../supabase/functions/_shared/cut.ts";
import { cleanWork, modeOf, stepsOf } from "../../supabase/functions/_shared/room.ts";
import { cusses, mergeReels, MOST_REELS, noises, planYap, spoken, tighten, yapPrompt } from "../../supabase/functions/_shared/yap.ts";
import { prepped } from "../../app/src/room/ready.ts";

// All of it made up: 60 seconds, a new short line every 5 seconds.
const mode = modeOf("yap"), say = (at: number, text: string) => text.split(" ").map((t, i) => ({ start: at + i * 0.4, end: at + i * 0.4 + 0.35, text: t }));
const LINES = ["Everybody reads the box.", "Nobody reads the back.", "I read the damn back.", "It said shake it.", "I never shook it once.", "That is on me.", "So now I shake everything.", "Even the soda.", "Bad idea by the way.", "Wrecked a whole shirt.", "What the fuck was that.", "What do you never read?"];
const heard: Heard = { seconds: 60, clips: [{ start: 0, end: 60 }], words: LINES.flatMap((l, i) => say(i * 5 + 1, l)) };
const work = (x = {}) => cleanWork({ cuss: "keep", ...x }, mode), row = (start: number, end: number, x = {}) => ({ start, end, picture: -1, part: "point", move: "cut", why: "", shot: 0, ...x });
const answer = (x = {}) => ({ rows: LINES.map((_, i) => row(i * 5, i * 5 + 5)), holds: [], punches: [], zooms: [], graphics: [], fixes: [], effects: [], sounds: [], title: "Read the back", titleStyle: "slam", look: "natural", name: "Read the back", reels: [], note: "", missing: "", ...x });
const total = (l: { start: number; end: number }[]) => l.reduce((n, r) => n + r.end - r.start, 0);

test("dead air comes out by itself, and no word is touched", () => {
  const p = planYap(answer(), heard, mode, work())!;
  assert.ok(total(p.plan.rows) < 32, String(total(p.plan.rows))); assert.equal(spoken(p.plan.rows, heard), LINES.join(" "));
  for (const r of p.plan.rows) assert.ok(!heard.words.some(w => (r.start > w.start && r.start < w.end) || (r.end > w.start && r.end < w.end)), JSON.stringify(r));
  assert.equal(p.told.length, LINES.length);
});
test("a pause he wants before the joke stays", () => {
  const words = [...say(1, "Wait for it"), ...say(4, "nothing")], r = row(0.9, 4.5) as any;
  assert.equal(tighten([r], words, [])[0].length, 2); assert.equal(tighten([r], words, [3])[0].length, 1);
});
test("a covering picture carries on where it was after a pause comes out", () => {
  const [l] = tighten([row(0.9, 4.5, { picture: 20 }) as any], [...say(1, "Wait for it"), ...say(4, "nothing")], []);
  assert.equal(l.length, 2); assert.ok(Math.abs(l[1].picture - (20 + l[0].end - l[0].start)) < 0.02, JSON.stringify(l));
});
test("muting silences every cuss word in the cut and keeps it off the screen; keeping changes nothing", () => {
  assert.ok(cusses("Fuckin'") && cusses("bullshit,") && !cusses("class") && !cusses("damn") && !cusses("Dickens") && !cusses("assume"));
  const a = answer({ title: "What the fuck", graphics: [{ at: 51, until: 52.5, kind: "statement", text: "fuck" }] }), bad = heard.words.find(w => w.text === "fuck")!;
  const muted = planYap(a, heard, mode, work({ cuss: "mute" }), { mute: true })!, kept = planYap(a, heard, mode, work())!;
  assert.deepEqual(muted.plan.hush.map((s: any) => Math.round(s.start * 10)), [Math.round(bad.start * 10)]); assert.ok(!JSON.stringify(muted.plan.moments).includes("fuck")); assert.ok(!spoken(muted.plan.rows, heard, true).includes("fuck"));
  assert.deepEqual(kept.plan.hush, []); assert.ok(spoken(kept.plan.rows, heard).includes("fuck"));
});
test("punchlines are few, short, and only on what is in the cut", () => {
  const p = planYap(answer({ rows: [row(0, 30)], punches: [{ at: 1, until: 2 }, { at: 1.5, until: 2.5 }, { at: 11, until: 25 }, { at: 41, until: 42 }, { at: "x" }] }), heard, mode, work())!;
  assert.deepEqual(p.plan.punches, [{ start: 1, end: 2 }]);
});
const reel = (name: string, from: number, to: number, x = {}) => ({ name, why: "It works alone.", title: "Shake it", rows: Array.from({ length: to - from }, (_, i) => ({ start: (from + i) * 5, end: (from + i) * 5 + 5, part: i ? "point" : "hook" })), ...x });
test("up to two Reels, never the whole yap again and never the same one twice", () => {
  const p = planYap(answer({ reels: [reel("Whole thing", 0, 12), reel("The soda", 5, 10), reel("The soda again", 5, 9), reel("", 0, 4), reel("The back", 0, 4), reel("One more", 10, 12)] }), heard, mode, work())!;
  assert.deepEqual(p.reels.map(r => r.name), ["The soda", "The back"]); assert.ok(p.reels.length <= MOST_REELS && p.reels.every(r => r.seconds >= 6 && r.plan.rows.length));
});
test("a Reel he already made keeps its place when the yap is cut again", () => {
  const made = planYap(answer({ reels: [reel("The soda", 5, 10), reel("The back", 0, 4)] }), heard, mode, work())!.reels, fresh = planYap(answer({ reels: [reel("Soda, new words", 5, 10), reel("The shirt", 8, 12)] }), heard, mode, work())!.reels;
  const all = mergeReels(undefined, [], made); assert.deepEqual([all[1].name, all[2].name], ["The soda", "The back"]);
  const next = mergeReels(all, [1], fresh); assert.equal(next[1].name, "The soda"); assert.equal(next[2]?.name, "The shirt");
});
test("a laugh or a bump with no words is pointed out", () => {
  const levels = Array.from({ length: 120 }, (_, i) => heard.words.some(w => w.start < i / 2 + 0.4 && w.end > i / 2 + 0.1) ? -20 : i === 8 ? -18 : -60);
  assert.deepEqual(noises(heard, { every: 0.5, levels } as any).map(n => n.start), [4]);
});
test("the ask covers his rules, and a Reel's own cut looks for no more Reels", () => {
  const base = { title: "T", mode, asks: [], heard, loud: null, pictures: 9 }, long = yapPrompt({ ...base, w: work() }), muted = yapPrompt({ ...base, w: work({ cuss: "mute" }) }), one = yapPrompt({ ...base, w: work(), reel: "The soda" });
  assert.ok(long.includes("full yap") && long.includes("He is fine with cussing") && long.includes("None. He just talked")); assert.ok(muted.includes("wants this one clean")); assert.ok(one.includes("The soda") && one.includes("Leave `reels` empty"));
  assert.ok(!cutPrompt("T", modeOf("cinematic"), cleanWork({}, modeOf("cinematic")), [], heard, null, 9, []).includes("YAP"));
});
test("just talking takes two steps, planning takes six, and the cussing answer is never guessed", () => {
  assert.deepEqual(stepsOf(mode, work({ way: "talk" })).map(s => s.id), ["topic", "watch"]); assert.equal(stepsOf(mode, work()).length, 6);
  assert.equal(cleanWork({}, mode).cuss, undefined); assert.equal(cleanWork({ cuss: "maybe" }, mode).cuss, undefined); assert.equal(cleanWork({ from: { post: "p1", cut: 1 } }, mode).from?.cut, 1); assert.equal(cleanWork({ from: { post: "p1", cut: 7 } }, mode).from, undefined);
});
test("a yap the Lab cut gets a caption and a cover here, one he cut himself doesn't", () => {
  assert.ok(prepped({ mode: "yap", work: { yap: { clips: { id: "v", n: 1 } } } }) && !prepped({ mode: "yap", work: {} }) && prepped({ mode: "cinematic", work: {} }) && !prepped({ mode: "music", work: {} }));
});
