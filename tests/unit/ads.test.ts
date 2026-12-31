import assert from "node:assert/strict";
import test from "node:test";
import { callNow, funnel, judge, lastDays, readAds, stale, usd, usual, type Ad, type Ads } from "../../app/src/vault/ads.ts";
import { hashOf, readHash, spotFor } from "../../app/src/vault/place.ts";

// Made-up numbers. This repo is public: his real ones live only in the database.
const doc = (x: Record<string, unknown> = {}) => ({ at: "2026-05-10T20:00:00Z", through: "2026-05-10", spans: [{ from: "2026-05-05", to: "2026-05-07", spent: 60, leads: 6 }, { from: "2026-05-08", to: "2026-05-10", spent: 40, leads: 0 }], sales: { count: 1, money: 100, allTime: 2, allTimeMoney: 200 },
  campaigns: [{ name: "Now", on: true, kind: "leads", budget: 15, spent: 100, shown: 2000, taps: 50, results: 6 }, { name: "Then", on: false, kind: "leads", spent: 200, shown: 3000, taps: null, results: 6 }, { name: "Chats", on: false, kind: "messages", spent: 900, shown: 900, taps: 9, results: 50 }], ads: [], fixes: [], ...x });
const read = (x?: Record<string, unknown>) => readAds(doc(x)) as Ads, ad = (spent: number, leads: number): Ad => ({ id: "a", name: "A", set: "", on: true, spent, shown: 1, leads });

test("the usual cost of a lead leaves message campaigns out and needs five leads", () => {
  assert.equal(usual(read()), 25);
  assert.equal(usual(read({ campaigns: [{ name: "x", on: true, kind: "leads", spent: 50, shown: 1, results: 4 }] })), null);
});
test("the last days count only what falls fully inside them", () => {
  assert.deepEqual(lastDays(read(), 3), { from: "2026-05-08", to: "2026-05-10", spent: 40, leads: 0 });
  assert.equal(lastDays(read(), 6)?.leads, 6); assert.equal(lastDays(read(), 1), null);
});
test("an ad is judged only against his own usual, and not before it spent enough", () => {
  for (const [spent, leads, want] of [[10, 0, "early"], [25, 0, "watch"], [50, 0, "off"], [40, 4, "winner"], [20, 2, "keep"], [30, 1, "watch"], [80, 2, "off"]] as const) assert.equal(judge(ad(spent, leads), 25), want, `${spent} for ${leads}`);
  assert.equal(judge(ad(500, 0), null), "early");
});
test("today's call follows the last three days", () => {
  const recent = (spent: number, leads: number, ads: Ad[] = []) => callNow(read({ spans: [{ from: "2026-05-08", to: "2026-05-10", spent, leads }], ads }));
  assert.equal(recent(40, 0).head, "Hold the budget."); assert.equal(recent(40, 0).next, "Swap in new images."); assert.equal(recent(40, 0, [ad(60, 0)]).next, "Turn off 1 ad.");
  assert.equal(recent(20, 0).head, "Leave it alone."); assert.equal(recent(45, 1).head, "Hold the budget."); assert.equal(recent(45, 3).head, "Raise the budget a little."); assert.equal(recent(45, 2).head, "Keep it running.");
  assert.equal(callNow(read({ campaigns: [] })).head, "No ads are running."); assert.match(callNow(read({ spans: [] })).why, /haven't been read/);
});
test("the funnel covers what is running, and skips a step nobody counted", () => {
  assert.deepEqual(funnel(read()).map(s => [s.name, s.n]), [["Saw it", 2000], ["Tapped", 50], ["Became a lead", 6], ["Bought", 1]]);
  assert.deepEqual(funnel(read({ campaigns: [{ name: "x", on: true, kind: "leads", spent: 5, shown: 0, taps: null, results: 0 }] })).map(s => s.of), [null, null, null]);
});
test("a missing or broken record is never shown as zero", () => {
  assert.equal(readAds(null), null); assert.equal(readAds({ at: "soon", through: "2026-05-10" }), null);
  assert.equal(usd(null), "None yet"); assert.deepEqual([.7, 10, 531.2].map(usd), ["$0.70", "$10", "$531"]); assert.equal(read({ ads: [{ spent: "9", leads: -2 }] }).ads[0].spent, 0);
  assert.equal(stale(read(), Date.parse("2026-05-11T20:00:00Z")), false); assert.equal(stale(read(), Date.parse("2026-05-12T20:00:00Z")), true);
});
test("Ads has its own address", () => { assert.deepEqual(readHash("#brain/ads"), { place: "brain", part: "ads", id: "" }); assert.equal(hashOf(spotFor("ads")!), "#brain/ads"); });
