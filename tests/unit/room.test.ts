import test from "node:test";
import assert from "node:assert/strict";
import { isDay, monday, monthDays, near, plus, ymd } from "../../app/src/room/dates.ts";
import { clock, MODES, startIn } from "../../app/src/room/modes.ts";

test("post dates stay on their own day across months, years and clock changes", () => {
  assert.equal(plus("2026-12-31", 1), "2027-01-01"); assert.equal(plus("2027-03-13", 2), "2027-03-15"); assert.equal(plus("2028-02-28", 1), "2028-02-29");
  assert.equal(monday("2027-01-03"), "2026-12-28"); assert.equal(monday("2027-01-04"), "2027-01-04");
  assert.equal(ymd(new Date(2027, 0, 6, 23, 59)), "2027-01-06");
});
test("a real day is told from a broken one", () => {
  assert.ok(isDay("2027-02-28")); for (const x of ["2027-02-30", "", "tomorrow", undefined, "2027-1-3"]) assert.ok(!isDay(x));
});
test("a month shows whole weeks, Monday first, with every day in it", () => {
  for (let m = 0; m < 24; m++) { const l = monthDays(2027, m), first = new Date(2027, m, 1); assert.equal(l.length % 7, 0); assert.equal(monday(l[0]), l[0]);
    assert.ok(l.includes(ymd(first))); assert.ok(l.includes(ymd(new Date(2027, m + 1, 0)))); assert.equal(new Set(l).size, l.length); }
});
test("days read the way people say them", () => {
  assert.equal(near("2027-01-06", "2027-01-06"), "today"); assert.equal(near("2027-01-07", "2027-01-06"), "tomorrow");
  assert.equal(near("2027-01-05", "2027-01-06"), "yesterday"); assert.equal(near("2027-01-09", "2027-01-06"), "Saturday"); assert.equal(near("2027-01-14", "2027-01-06"), "Thu, Jan 14");
});
test("every mode has ordered parts with their own ids, inside its length", () => {
  for (const m of MODES) { assert.equal(m.parts[0].at, 0); assert.equal(new Set(m.parts.map(p => p.id)).size, m.parts.length);
    m.parts.forEach((p, i) => assert.ok(p.at < (m.parts[i + 1]?.at ?? m.length))); }
  assert.equal(clock(167), "2:47"); assert.equal(startIn(MODES[0], MODES[0].parts[4], 116), 98);
});
