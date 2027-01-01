import assert from "node:assert/strict";
import test from "node:test";
import { brief, callNow, each, funnel, judge, lastDays, perLead, readAds, readParts, share, stale, usd, usual, type Ad, type Ads } from "../../app/src/vault/ads.ts";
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
test("the funnel covers what is running, always shows four steps, and never works out a share from a step nobody counted", () => {
  assert.deepEqual(funnel(read()).map(s => [s.name, s.n, share(s.of)]), [["Saw it", 2000, "—"], ["Tapped", 50, "2.5%"], ["Became a lead", 6, "12.0%"], ["Bought", 1, "16.7%"]]);
  const one = (x: Record<string, unknown>, sales: unknown = { count: 0 }) => funnel(read({ sales, campaigns: [{ name: "x", on: true, kind: "leads", spent: 5, shown: 900, taps: 30, results: 0, ...x }] })).map(s => [s.n, share(s.of)]);
  assert.deepEqual(one({}), [[900, "—"], [30, "3.3%"], [0, "0.0%"], [0, "—"]], "a real zero is 0.0%, and nothing is divided by zero");
  assert.deepEqual(one({ taps: null }, {}), [[900, "—"], [null, "—"], [0, "—"], [null, "—"]]);
  for (const a of [null, read({ campaigns: [] }), read({ campaigns: undefined })]) assert.deepEqual(funnel(a).map(s => s.n), [null, null, null, null]);
});
test("no read, then old numbers, then no ads win over the day's advice", () => {
  const now = Date.parse("2026-05-11T01:00:00Z"), on = [{ id: "1", name: "A", on: true, spent: 10, leads: 4 }], good = { ads: on, spans: [{ from: "2026-05-08", to: "2026-05-10", spent: 45, leads: 3 }] };
  assert.equal(brief(null, now).head, "Waiting for data."); assert.deepEqual(brief(read(good), now), callNow(read(good))); assert.equal(brief(read(good), now).head, "Raise the budget a little.");
  const late = brief(read(good), now + 3 * 864e5); assert.equal(late.head, "Wait for current data."); assert.match(late.why, /last read [34] days ago/); assert.equal(brief(read(), now + 3 * 864e5).head, "Wait for current data.", "old wins over no ads");
  assert.equal(brief(read(), now).head, "Check your campaigns."); assert.equal(brief(read({ ...good, ads: undefined }), now).head, "Raise the budget a little.", "ads nobody read are not the same as none running");
});
test("a missing or broken record is never shown as zero", () => {
  assert.equal(readAds(null), null); assert.equal(readAds({ at: "soon", through: "2026-05-10" }), null);
  assert.equal(usd(null), "—"); assert.deepEqual([.7, 10, 531.2].map(usd), ["$0.70", "$10", "$531"]); assert.deepEqual([perLead(each(120, 24)), perLead(each(120, 0)), perLead(each(null, 3))], ["$5.00", "—", "—"]);
  const a = read({ ads: [{ spent: "9", leads: -2, on: true }], sales: { count: 0 }, spans: [{ from: "2026-05-08", to: "2026-05-10", spent: 40 }] });
  assert.deepEqual([a.ads![0].spent, a.ads![0].leads, a.sales.count, a.sales.allTime], [null, null, 0, null]); assert.equal(judge({ ...ad(500, 0), leads: null }, 25), "early"); assert.deepEqual(lastDays(a, 3), { from: "2026-05-08", to: "2026-05-10", spent: 40, leads: null });
  assert.equal(callNow(a).head, "Leave it alone."); assert.match(callNow(read({ campaigns: undefined })).why, /haven't been read/);
  assert.deepEqual([readParts({}).campaigns, readParts({}).fixes, readParts({ fixes: [{ id: "a", title: "T" }] }).fixes?.length], [null, null, 1]);
  assert.equal(stale(read(), Date.parse("2026-05-11T20:00:00Z")), false); assert.equal(stale(read(), Date.parse("2026-05-12T20:00:00Z")), true);
});
test("Ads has its own address", () => { assert.deepEqual(readHash("#brain/ads"), { place: "brain", part: "ads", id: "" }); assert.equal(hashOf(spotFor("ads")!), "#brain/ads"); });
