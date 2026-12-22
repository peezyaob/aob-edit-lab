// Batch 6 analytics rules. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { count, rate, aggregateRate, dedupe, baseline, median, snapshotOf, nextExperiment, inWindow, type Snapshot } from "../../app/src/lib/analytics.ts";

const snap = (id: string, at: string | null, c: Partial<Snapshot["counts"]>, extra: Partial<Snapshot> = {}): Snapshot => ({
  videoId: id, title: id, platform: "instagram", format: "reel", window: "48h", postId: id, at, source: "Instagram",
  counts: { views: null, saves: null, shares: null, follows: null, comments: null, ...c }, avgWatch: null, skipRate: null, kept: null, ...extra,
});

test("brief example: 1,000 views, 25 saves, 10 shares, 4 follows", () => {
  assert.equal(rate(25, 1000), 2.5); assert.equal(rate(10, 1000), 1); assert.equal(rate(4, 1000), 0.4);
});

test("null is unavailable, zero is real", () => {
  assert.equal(count(null), null); assert.equal(count(""), null); assert.equal(count("abc"), null); assert.equal(count(-3), null);
  assert.equal(count(0), 0); assert.equal(count("1,200"), 1200);
  assert.equal(rate(0, 500), 0);
  assert.equal(rate(null, 500), null); assert.equal(rate(5, 0), null); assert.equal(rate(5, null), null);
});

test("aggregates sum counts and skip posts missing the count in both sums", () => {
  const list = [snap("a", "2026-12-01", { views: 1000, saves: 25 }), snap("b", "2026-12-02", { views: 3000, saves: 15 }),
    snap("c", "2026-12-03", { views: 5000 }), snap("d", "2026-12-04", { views: 0, saves: 0 })];
  const r = aggregateRate(list, "saves");
  assert.equal(r.posts, 2); assert.equal(r.views, 4000); assert.equal(r.rate, 1); // 40 / 4000, not mean(2.5, 0.5)
});

test("snapshots dedupe by platform, post and window, keeping the latest read", () => {
  const list = dedupe([snap("a", "2026-12-01", { views: 100 }), snap("a", "2026-12-03", { views: 300 }), snap("a", "2026-12-02", { views: 999 }, { window: "lifetime" })]);
  assert.equal(list.length, 2);
  assert.equal(list.find(s => s.window === "48h")!.counts.views, 300);
});

test("baseline: prior 10 same-platform 48h posts, median, minimum 5, sample size shown", () => {
  const prior = [100, 200, 300, 400, 500, 600].map((v, i) => snap("p" + i, `2026-11-0${i + 1}`, { views: v }));
  const other = snap("t", "2026-11-05", { views: 99999 }, { platform: "tiktok" });
  const life = snap("l", "2026-11-05", { views: 99999 }, { window: "lifetime" });
  const target = snap("x", "2026-12-01", { views: 700 });
  const b = baseline(target, [...prior, other, life, target])!;
  assert.equal(b.sample, 6); assert.equal(b.median, 350); assert.equal(b.ratio, 2);
  assert.equal(baseline(target, [...prior.slice(0, 4), target]), null); // fewer than 5
  assert.equal(median([]), null);
});

test("personal videos and empty debriefs never count", () => {
  assert.equal(snapshotOf({ id: "1", source: "personal", debrief: { views: 10 } } as never), null);
  assert.equal(snapshotOf({ id: "2", debrief: { read: "nice" } } as never), null);
  const s = snapshotOf({ id: "3", title: "T", debrief: { views: "1000", saves: 0, source: "Instagram insights", at: "2026-12-01" } } as never)!;
  assert.equal(s.counts.saves, 0); assert.equal(s.counts.shares, null); assert.equal(s.platform, "instagram");
});

test("7/30/90-day windows and the next experiment need real numbers", () => {
  const now = Date.parse("2026-12-21T00:00:00Z");
  const list = [snap("a", "2026-12-18", { views: 1000, saves: 30 }), snap("b", "2026-12-01", { views: 1000, saves: 10 }), snap("c", "2026-10-01", { views: 1000, saves: 5 })];
  assert.equal(inWindow(list, 7, now).length, 1); assert.equal(inWindow(list, 30, now).length, 2); assert.equal(inWindow(list, 90, now).length, 3);
  assert.equal(nextExperiment(list.slice(0, 2)), null);
  assert.match(nextExperiment(list)!, /“a” had your best save rate \(3\.0% vs 1\.5% across 3 posts\)/);
});
