import assert from "node:assert/strict";
import test from "node:test";
import { adSuggestion, brief, byLeadCost, callNow, canTickFix, each, funnel, judge, lastDays, leadCost, leadToSale, patchFixDone, perLead, readAds, readParts, readiness, share, stale, usd, usual, type Ad, type Ads } from "../../app/src/vault/ads.ts";
import { hashOf, readHash, spotFor } from "../../app/src/vault/place.ts";

// Made-up numbers. This repo is public: his real ones live only in the database.
const doc = (x: Record<string, unknown> = {}) => ({ at: "2026-05-10T20:00:00Z", through: "2026-05-10", spans: [{ from: "2026-05-05", to: "2026-05-07", spent: 60, leads: 6 }, { from: "2026-05-08", to: "2026-05-10", spent: 40, leads: 0 }], sales: { count: 1, money: 100, allTime: 2, allTimeMoney: 200 },
  campaigns: [{ name: "Now", on: true, kind: "leads", budget: 15, spent: 100, shown: 2000, taps: 50, results: 6 }, { name: "Then", on: false, kind: "leads", spent: 200, shown: 3000, taps: null, results: 6 }, { name: "Chats", on: false, kind: "messages", spent: 900, shown: 900, taps: 9, results: 50 }], ads: [{ id: "1", name: "One", on: true, spent: 20, shown: 100, leads: 2 }], fixes: [], ...x });
const NOW = Date.parse("2026-05-11T01:00:00Z");
const read = (x?: Record<string, unknown>) => readAds(doc(x)) as Ads, ad = (spent: number, leads: number): Ad => ({ id: "a", name: "A", set: "", on: true, spent, shown: 100, leads });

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
  const recent = (spent: number, leads: number, ads: Ad[] = [ad(20, 2)]) => callNow(read({ spans: [{ from: "2026-05-08", to: "2026-05-10", spent, leads }], ads }), NOW);
  assert.equal(recent(40, 0).head, "Hold the budget."); assert.equal(recent(40, 0).next, "Swap in new images."); assert.equal(recent(40, 0, [ad(60, 0)]).next, "Turn off 1 ad.");
  assert.equal(recent(20, 0).head, "Leave it alone."); assert.equal(recent(45, 1).head, "Hold the budget."); assert.equal(recent(45, 3).head, "Review a small budget increase."); assert.equal(recent(45, 2).head, "Keep it running.");
  for (const recentLeads of [0, 2]) {
    const r = recent(20, recentLeads, [ad(60, 0)]);
    assert.equal(r.head, "Hold the budget.", "never say leave it alone while advising turning an ad off");
    assert.equal(r.next, "Turn off 1 ad.");
  }
  assert.equal(callNow(read({ campaigns: [], ads: [], sales: { count: 0 } }), NOW).head, "Check your campaigns."); assert.match(callNow(read({ spans: [] }), NOW).why, /all 3 days/);
});
test("the funnel covers what is running, always shows four steps, and never works out a share from a step nobody counted", () => {
  assert.deepEqual(funnel(read()).map(s => [s.name, s.n, share(s.of)]), [["Saw it", 2000, "—"], ["Tapped", 50, "2.5%"], ["Became a lead", 6, "12.0%"], ["Bought", 1, "16.7%"]]);
  const one = (x: Record<string, unknown>, sales: unknown = { count: 0 }) => funnel(read({ sales, campaigns: [{ name: "x", on: true, kind: "leads", spent: 5, shown: 900, taps: 30, results: 0, ...x }] })).map(s => [s.n, share(s.of)]);
  assert.deepEqual(one({}), [[900, "—"], [30, "3.3%"], [0, "0.0%"], [0, "—"]], "a real zero is 0.0%, and nothing is divided by zero");
  assert.deepEqual(one({ taps: null }, {}), [[900, "—"], [null, "—"], [0, "—"], [null, "—"]]);
  for (const a of [null, read({ campaigns: [] }), read({ campaigns: undefined })]) assert.deepEqual(funnel(a).map(s => s.n), [null, null, null, null]);
});
test("no read, then old numbers, then no ads win over the day's advice", () => {
  const now = NOW, on = [{ id: "1", name: "A", on: true, spent: 10, shown: 100, leads: 4 }], good = { ads: on, spans: [{ from: "2026-05-08", to: "2026-05-10", spent: 45, leads: 3 }] };
  assert.equal(brief(null, now).head, "Waiting for data."); assert.deepEqual(brief(read(good), now), callNow(read(good), now)); assert.equal(brief(read(good), now).head, "Review a small budget increase.");
  const late = brief(read(good), now + 3 * 864e5); assert.equal(late.head, "Wait for current data."); assert.match(late.why, /fresh read/); assert.equal(brief(read(), now + 3 * 864e5).head, "Wait for current data.", "old wins over no ads");
  assert.equal(brief(read({ campaigns: [], ads: [], sales: { count: 0 } }), now).head, "Check your campaigns."); assert.equal(brief(read({ ...good, ads: undefined }), now).head, "Wait for complete data.", "ads nobody read are not the same as none running");
});
test("a missing or broken record is never shown as zero", () => {
  assert.equal(readAds(null), null); assert.equal(readAds({ at: "soon", through: "2026-05-10" }), null);
  assert.equal(usd(null), "—"); assert.deepEqual([.7, 10, 531.2].map(usd), ["$0.70", "$10", "$531.20"]); assert.deepEqual([perLead(each(120, 24)), perLead(each(120, 0)), perLead(each(null, 3))], ["$5.00", "—", "—"]);
  const a = read({ ads: [{ spent: "9", leads: -2, on: true }], sales: { count: 0 }, spans: [{ from: "2026-05-08", to: "2026-05-10", spent: 40 }] });
  assert.deepEqual([a.ads![0].spent, a.ads![0].leads, a.sales.count, a.sales.allTime], [null, null, 0, null]); assert.equal(judge({ ...ad(500, 0), leads: null }, 25), "early"); assert.deepEqual(lastDays(a, 3), { from: "2026-05-08", to: "2026-05-10", spent: 40, leads: null });
  assert.equal(callNow(a, NOW).head, "Wait for complete data."); assert.match(callNow(read({ campaigns: undefined }), NOW).why, /missing/);
  assert.deepEqual([readParts({}).campaigns, readParts({}).fixes, readParts({ fixes: [{ id: "a", title: "T" }] }).fixes?.length], [null, null, 1]);
  assert.equal(stale(read(), Date.parse("2026-05-11T20:00:00Z")), false); assert.equal(stale(read(), Date.parse("2026-05-12T20:00:00Z")), true);
});
test("Ads has its own address", () => { assert.deepEqual(readHash("#brain/ads"), { place: "brain", part: "ads", id: "" }); assert.equal(hashOf(spotFor("ads")!), "#brain/ads"); });

test("fresh read timestamp cannot revive an old reporting day; future or malformed timestamps are rejected", () => {
  const freshCopy = read({ at: "2026-05-10T23:00:00Z", through: "2026-05-01" });
  assert.equal(readiness(freshCopy, NOW).state, "old");
  for (const x of [{ at: "2026-05-11T02:00:00Z" }, { through: "2026-05-11" }]) assert.equal(readiness(read(x), NOW).state, "incomplete");
  for (const x of [{ through: "2026-02-30" }, { through: "2026-13-01" }, { at: "2026-02-30T12:00:00Z" }, { at: "2026-05-10" }]) assert.equal(readAds(doc(x)), null);
  const nearExpiry = read({ at: "2026-05-10T13:00:00Z" });
  const expiry = Date.parse("2026-05-12T01:00:00Z");
  assert.equal(stale(nearExpiry, expiry), false);
  assert.equal(stale(nearExpiry, expiry + 1), true);
});
test("last 3 days need exact non-overlapping coverage; range can be split into multiple daily spans", () => {
  const daily = (from: string, to = from) => ({ from, to, spent: 15, leads: 1 });
  const complete = [daily("2026-05-08"), daily("2026-05-09"), daily("2026-05-10")];
  assert.deepEqual(lastDays(read({ spans: complete.reverse() }), 3), { from: "2026-05-08", to: "2026-05-10", spent: 45, leads: 3 });
  for (const spans of [
    [daily("2026-05-09"), daily("2026-05-10")],
    [daily("2026-05-08"), daily("2026-05-10")],
    [daily("2026-05-08", "2026-05-10"), daily("2026-05-09")],
    [daily("2026-05-08", "2026-05-10"), daily("2026-05-08", "2026-05-10")],
    [daily("2026-05-07", "2026-05-09"), daily("2026-05-08", "2026-05-10")],
    [daily("2026-05-08", "2026-05-11")],
    [daily("2026-05-08", "2026-05-10"), null],
    [daily("2026-05-08", "2026-05-10"), daily("2026-02-30")],
  ]) {
    const a = read({ spans });
    assert.equal(lastDays(a, 3), null, JSON.stringify(spans));
    assert.equal(brief(a, NOW).head, "Wait for complete data.");
    assert.equal(adSuggestion(a, a.ads![0], NOW), "paused");
  }
});
test("missing fields, malformed rows, mixed objectives and partial baselines fail closed", () => {
  const base = doc(), campaigns = base.campaigns, ads = base.ads;
  const variants = [
    { campaigns: undefined }, { ads: undefined }, { ads: [] }, { ads: [null, ...ads] },
    { campaigns: [...campaigns, null] }, { campaigns: campaigns.map((c, i) => i ? c : { ...c, on: undefined }) },
    { campaigns: campaigns.map((c, i) => i ? c : { ...c, kind: "unknown" }) },
    { campaigns: campaigns.map((c, i) => i === 1 ? { ...c, spent: null } : c) },
    { campaigns: campaigns.map((c, i) => i === 1 ? { ...c, results: null } : c) },
    { campaigns: campaigns.map(c => ({ ...c, on: true })) },
    { campaigns: campaigns.map((c, i) => i ? c : { ...c, budget: null }) },
    { campaigns: campaigns.map((c, i) => i ? c : { ...c, taps: null }) },
    { ads: [...ads, { ...ads[0] }] }, { ads: ads.map(a => ({ ...a, on: null })) },
    { ads: ads.map(a => ({ ...a, spent: null })) }, { ads: ads.map(a => ({ ...a, leads: 1.2 })) },
    { ads: ads.map(a => ({ ...a, spent: 0, leads: 1 })) },
    { spans: [{ from: "2026-05-08", to: "2026-05-10", spent: 100 }] },
    { sales: {} }, { sales: { count: 20 } },
  ];
  for (const x of variants) {
    const a = read(x);
    assert.equal(brief(a, NOW).head, "Wait for complete data.", JSON.stringify(x));
    assert.equal(callNow(a, NOW).head, "Wait for complete data.");
    assert.equal(adSuggestion(a, ad(100, 0), NOW), "paused");
  }
  assert.equal(usual(read({ campaigns: campaigns.map((c, i) => i === 1 ? { ...c, spent: null } : c) })), null);
  assert.equal(usual(read({ campaigns: campaigns.map(c => ({ ...c, spent: 0 })) })), null);
});
test("ready labels retain the existing CPL rules but old data cannot label any ad a winner or turn-off", () => {
  const a = read({ ads: [ad(40, 4)] });
  assert.equal(adSuggestion(a, a.ads![0], NOW), "winner");
  assert.equal(adSuggestion(a, a.ads![0], NOW + 3 * 864e5), "paused");
  const b = read({ ads: [ad(80, 0)] });
  assert.equal(adSuggestion(b, b.ads![0], NOW), "off");
  assert.equal(adSuggestion(b, b.ads![0], NOW + 3 * 864e5), "paused");
});
test("lead-to-sale uses active lead cohort, never all-time sales or last 3 days; true zero survives", () => {
  assert.equal(share(leadToSale(read())), "16.7%");
  assert.equal(share(leadToSale(read({ sales: { count: 0, allTime: 999 } }))), "0.0%");
  for (const sales of [{ allTime: 10 }, { count: 7 }, { count: -1 }, { count: 1.5 }]) assert.equal(leadToSale(read({ sales })), null);
  const base = doc(), noLeads = base.campaigns.map((c, i) => i ? c : { ...c, results: 0 });
  assert.equal(leadToSale(read({ campaigns: noLeads, sales: { count: 0 } })), null);
  assert.equal(leadToSale(read({ campaigns: undefined })), null);
  assert.equal(leadToSale(read({ campaigns: base.campaigns.map((c, i) => i ? c : { ...c, results: null }) })), null);
});
test("cheap leads alone cannot recommend scaling: known zero sales holds, unknown or impossible sales blocks", () => {
  const spans = [{ from: "2026-05-08", to: "2026-05-10", spent: 45, leads: 3 }];
  assert.equal(brief(read({ spans, sales: { count: 0 } }), NOW).next, "Check lead follow-up.");
  assert.equal(brief(read({ spans, sales: {} }), NOW).head, "Wait for complete data.");
  assert.equal(brief(read({ spans, sales: { count: 10 } }), NOW).head, "Wait for complete data.");
  assert.equal(brief(read({ spans }), NOW).head, "Review a small budget increase.");
  assert.equal(brief(read({ spans, ads: [ad(60, 0)] }), NOW).head, "Hold the budget.", "no conflicting raise and turn-off advice");
});

test("reconcile running ad and campaign totals without requiring equality", () => {
  const base = doc(), campaign = base.campaigns[0];
  assert.equal(leadCost(0, 1), null);
  assert.equal(readiness(read(), NOW).state, "ready", "paused ads may account for the difference");
  for (const ads of [[ad(101, 2)], [ad(20, 7)], [{ ...ad(20, 2), shown: 2001 }], [{ ...ad(20, 2), shown: 1 }], [{ ...ad(20, 2), id: " " }]]) {
    const a = read({ ads });
    assert.equal(readiness(a, NOW).state, "incomplete");
    assert.equal(adSuggestion(a, a.ads![0], NOW), "paused");
  }
  for (const changes of [
    { campaigns: [...base.campaigns, { ...campaign }] },
    { campaigns: [{ ...campaign, spent: 0 }, ...base.campaigns.slice(1)] },
    { spans: [{ from: "2026-05-08", to: "2026-05-10", spent: 45, leads: 13 }] },
    { spans: [{ from: "2026-05-08", to: "2026-05-10", spent: 1201, leads: 3 }] },
    { sales: { count: 2, allTime: 1 } },
    { campaigns: [], ads: [], sales: { count: 1 } },
  ]) assert.equal(readiness(read(changes), NOW).state, "incomplete");
  assert.equal(leadToSale(read({ sales: { count: 2, allTime: 1 } })), null);
  const duplicate = read({ campaigns: [...base.campaigns, { ...campaign }] });
  assert.equal(usual(duplicate), null);
  assert.deepEqual(funnel(duplicate).map(s => s.n), [null, null, null, null]);
});
test("a bad campaign ratio cannot be covered up by another campaign's totals", () => {
  const campaigns = [
    { name: "One", on: true, kind: "leads", shown: 10, taps: 20, results: 2 },
    { name: "Two", on: true, kind: "leads", shown: 1000, taps: 10, results: 12 },
  ];
  const a = read({ campaigns, sales: { count: 1 } });
  assert.deepEqual(funnel(a).map(x => x.of), [null, null, null, 1 / 14]);
  assert.equal(funnel(read({ campaigns: campaigns.map(c => ({ ...c, shown: Number.MAX_SAFE_INTEGER })) }))[0].n, null);
});
test("ad order uses the lowest measured CPL, not highest total leads or missing-as-zero", () => {
  const ads = [{ ...ad(40, 8), id: "many" }, { ...ad(6, 2), id: "cheap" }, { ...ad(60, 0), id: "zero" }, { ...ad(0, 0), id: "unknown", spent: null }];
  assert.deepEqual(byLeadCost(ads).map(x => x.id), ["cheap", "many", "zero", "unknown"]);
  assert.equal(ads[0].id, "many", "source order is not mutated");
});
test("a checklist tick never invents an ID, overwrites a changed task or strips other fields", () => {
  const task = { id: "f1", title: "Synthetic task", done: "", extra: { source: "test" } }, other = { id: "f2", title: "Other", done: "already" };
  const d = { fixes: [task, null, other], other: 42 };
  assert.deepEqual(patchFixDone(d, "f1", "", "done"), { fixes: [{ ...task, done: "done" }, null, other] });
  assert.equal(task.done, "");
  for (const input of [null, {}, { fixes: [{ ...task, id: "" }] }, { fixes: [task, { id: "f1" }] }, { fixes: [{ ...task, done: {} }] }]) {
    assert.equal(canTickFix(input, "f1"), false);
    assert.throws(() => patchFixDone(input, "f1", "", "done"));
  }
  assert.throws(() => patchFixDone(d, "f1", "old", "new"));
  assert.throws(() => patchFixDone({ fixes: [{ ...task, done: "newer" }] }, "f1", "done", ""));
  assert.throws(() => patchFixDone({ fixes: [{ ...task, title: "Changed instructions" }] }, "f1", "", "done", readParts(d).fixes![0]));
  assert.equal(readParts({ fixes: [{ title: "Missing ID" }] }).fixes![0].id, "");
});
