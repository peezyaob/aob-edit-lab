// Growth center rules. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { comparable, dayOf, dimsOf, followerCount, followerNote, leadsOf, lengthBand, nextSteps, patterns, perVideo, readings, sayFinding, toGoal, type Row } from "../../app/src/lib/growth.ts";
import type { Snapshot } from "../../app/src/lib/analytics.ts";

const snap = (id: string, saves: number | null, x: Partial<Snapshot> = {}): Snapshot => ({ videoId: id, title: id, platform: "instagram", format: "reel", window: "48h", postId: id, at: "2026-12-01T20:00:00Z", source: "Instagram",
  counts: { views: 1000, saves, shares: 0, follows: null, comments: null }, avgWatch: null, skipRate: null, kept: null, ...x });
const row = (id: string, saves: number | null, pillar = "", x: Partial<Snapshot> = {}): Row => ({ snap: snap(id, saves, x), dims: { pillar, hook: "", length: "", version: "" } });

test("a follower count is a whole number, never a rounded one", () => {
  assert.equal(followerCount("12,480"), 12480); assert.equal(followerCount(" 900 "), 900); assert.equal(followerCount("0"), 0);
  for (const bad of ["12.4K", "12k", "1,24", "", "-5", "1e4", "about 900", "99999999999"]) assert.equal(followerCount(bad), null, bad);
});
test("the note reads back exactly, one count per day, last one wins, oldest first", () => {
  const n = (text: string, at: string) => ({ text, at });
  assert.deepEqual(readings([n(followerNote(1300), "2026-12-20T20:00:00Z"), n(followerNote(12400), "2026-12-10T18:00:00Z"), n(followerNote(1240), "2026-12-10T19:00:00Z"),
    n("Get me to Followers: 20,000 on Instagram.", "2026-12-21T20:00:00Z"), n("Followers: lots on Instagram.", "2026-12-21T20:00:00Z"), n(followerNote(5), "")]),
    [{ day: "2026-12-10", count: 1240 }, { day: "2026-12-20", count: 1300 }]);
  assert.equal(readings([n(followerNote(7), "2026-12-11T05:00:00Z")])[0].day, "2026-12-10"); // still the evening before in Los Angeles
});
test("progress stops at the goal", () => { assert.deepEqual(toGoal(5000), { share: 25, left: 15000 }); assert.deepEqual(toGoal(25000), { share: 100, left: 0 }); });
test("lengths and what a video is", () => {
  assert.equal(lengthBand(29.9), "Under 30 seconds"); assert.equal(lengthBand(30), "30 to 59 seconds"); assert.equal(lengthBand(60), "60 seconds or more"); assert.equal(lengthBand(undefined), ""); assert.equal(lengthBand(0), "");
  const script = { id: "s", pillar: "report", hookType: "Myth", hooks: [{ text: "a", type: "Mistake" }, { text: "b", type: "Warning" }], hookPick: "1" };
  assert.deepEqual(dimsOf({ lengthSec: 40, pickedVariant: "B", variants: [{ name: "B", label: "Viral" }] }, script), { pillar: "Read Your Report", hook: "Warning", length: "30 to 59 seconds", version: "Viral" });
  assert.equal(dimsOf({}, { ...script, hookPick: "all" }).hook, ""); assert.deepEqual(dimsOf({}, null), { pillar: "", hook: "", length: "", version: "" });
});
test("only like is compared with like", () => {
  const c = comparable([row("a", 1), row("b", 2), row("c", 3, "", { platform: "tiktok" }), row("d", 4, "", { window: "7d" }), row("e", null), row("f", 5, "", { at: null })]);
  assert.deepEqual(c.rows.map(r => r.snap.videoId), ["a", "b"]); assert.equal(c.left, 4); assert.equal(comparable([]).rows.length, 0);
});
test("below three of each it says there is not enough", () => {
  const p = patterns([row("a", 50, "X"), row("b", 50, "X"), row("c", 5, "Y"), row("d", 5, "Y"), row("e", 5, "Y")])[0];
  assert.equal(p.finding, null); assert.match(p.note, /^Not enough videos yet\. 5 of 5 have a pillar/); assert.match(patterns([])[1].note, /^Not enough/);
});
test("a finding carries its counts", () => {
  const f = patterns([row("a", 50, "X"), row("b", 40, "X"), row("c", 30, "X"), row("d", 5, "Y"), row("e", 10, "Y"), row("f", 15, "Z")])[0].finding!;
  assert.deepEqual([f.value, f.videos, f.restVideos, f.above], ["X", 3, 3, 3]); assert.equal(f.rate, 4); assert.equal(f.rest, 1);
  assert.equal(sayFinding(f), "X: 4.0% of views saved or shared, against 1.0% for the rest. 3 videos against 3, and 3 of the 3 beat the middle one of those 6.");
});
test("one big post can't carry its kind", () => {
  const p = patterns([row("a", 500, "X"), row("b", 1, "X"), row("c", 1, "X"), row("d", 20, "Y"), row("e", 20, "Y"), row("f", 20, "Y")])[0];
  assert.equal(p.finding, null); assert.match(p.note, /No clear difference across 6/);
});
test("the middle is of the videos compared, so low ones with no kind recorded can't make a finding", () => {
  const big = row("f", 50, "Y"); big.snap.counts.views = 100000; // seen by many, saved by few
  const known = [row("a", 30, "X"), row("b", 30, "X"), row("c", 30, "X"), row("d", 50, "Y"), row("e", 50, "Y"), big], none = Array.from({ length: 8 }, (_, i) => row("n" + i, 0));
  assert.equal(patterns([...known, ...none])[0].finding, null);
});
test("a plain date stays that day", () => { assert.equal(dayOf("2026-12-10"), "2026-12-10"); assert.equal(dayOf("2026-12-10T02:00:00Z"), "2026-12-09"); assert.equal(dayOf("soon"), ""); });
test("nothing saved or shared is not a video to reuse", () => assert.deepEqual(nextSteps({ follow: null, found: [], rows: [row("a", 0), row("b", 0), row("c", 0)], videos: [] }), []));
test("per video numbers leave out what isn't recorded and keep zero", () => {
  const p = perVideo([snap("a", 0), snap("b", null), snap("c", 9)], "saves"); assert.deepEqual(p.rows.map(x => x.videoId), ["c", "a"]); assert.equal(p.missing, 1); assert.equal(p.max, 9);
});
test("leads come only from recorded keyword counts and the newest report", () => {
  const l = leadsOf({ list: [{ keyword: "LETTER", leads: 4 }, { keyword: "PLAN" }, { keyword: "X", leads: "many" }, { keyword: "CARD", leads: 0 }, { keyword: "BIG", leads: "1,200" }, { keyword: "ODD", leads: -3 }], updatedAt: "2026-12-02T20:00:00Z" }, [{ id: "2026-12-01", leads: ["old"] }, { id: "2026-12-08", title: "Week 2", leads: ["6 new", ""] }]);
  assert.deepEqual(l.list, [{ keyword: "BIG", leads: 1200 }, { keyword: "LETTER", leads: 4 }, { keyword: "CARD", leads: 0 }]); assert.equal(l.at, "2026-12-02"); assert.deepEqual(l.report, { title: "Week 2", lines: ["6 new"] });
  assert.deepEqual(leadsOf(null, []), { list: [], at: "", report: null });
});
test("next steps come only from what is recorded", () => {
  const now = Date.parse("2026-12-20T20:00:00Z"), keys = (x: Parameters<typeof nextSteps>[0]) => nextSteps(x).map(s => s.key);
  assert.deepEqual(keys({ follow: [], found: [], rows: [], videos: [], now }), ["follow"]);
  assert.deepEqual(keys({ follow: null, found: [], rows: [], videos: [], now }), []); // couldn't load is not "none"
  assert.deepEqual(keys({ follow: [{ day: "2026-12-19", count: 5 }], found: [], rows: [], videos: [], now }), []);
  assert.match(nextSteps({ follow: [{ day: "2026-12-10", count: 5 }], found: [], rows: [], videos: [], now })[0].why, /10 days old/);
  const rows = [row("a", 50, "X"), row("b", 40, "X"), row("c", 30, "X"), row("d", 5, "Y"), row("e", 10, "Y"), row("f", 15, "Y")];
  const steps = nextSteps({ follow: null, found: patterns(rows), rows, now, videos: [{ id: "p", title: "P", stage: "posted" }, { id: "q", stage: "posted", source: "personal" }, { id: "r", stage: "posted", debrief: { views: 5 } }] });
  assert.deepEqual(steps.map(s => s.key), ["again", "reuse", "missing"]); assert.equal(steps[1].videoId, "a"); assert.equal(steps[2].videoId, "p"); assert.match(steps[2].do, /^1 posted video has/);
});
