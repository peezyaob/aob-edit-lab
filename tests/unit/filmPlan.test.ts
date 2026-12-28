import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, byPlace, PER_DAY, placesOf, planned, proposeWeek, todayLA, unplanned } from "../../app/src/lib/filmPlan.ts";
const S = (setup: string, x = {}) => ({ id: setup + JSON.stringify(x), setup, status: "new", approved: true, ...x }) as any;
const LIVE: [string, number][] = [["Parked car", 10], ["Kitchen table", 9], ["Kitchen table at night", 3], ["Mailbox or front door", 3], ["Outside an apartment building", 3], ["Store counter or kitchen counter", 3], ["Couch at night", 2], ["Couch or bed at night", 2], ["Couch or kitchen", 2],
  ["Outside a building with a glass door", 2], ["Parked car or couch", 2], ["Bathroom or hallway mirror", 1], ["Couch", 1], ["Couch or desk", 1], ["Desk at night with the laptop", 1], ["Desk or kitchen table", 1], ["Driveway or parked car with the hood up", 1], ["Front door or apartment hallway", 1], ["Garage or parked car with the hood up", 1],
  ["Kitchen by the trash can", 1], ["Living room by a TV or couch", 1], ["Outside by the car at night", 1], ["Storage shelf, garage or kitchen", 1], ["Work spot, back room or parked car on lunch", 1]];
const live = () => LIVE.flatMap(([s, n]) => Array.from({ length: n }, (_, i) => S(s, { i })));

test("many spots become a few places, and no script is lost or put somewhere it doesn't fit", () => {
  assert.deepEqual(placesOf(S("Store counter or kitchen counter")), ["Store", "Kitchen"]); assert.deepEqual(placesOf(S("Outside a building with a glass door")), ["Outside"]); assert.deepEqual(placesOf(S("Bathroom or hallway mirror")), ["Bathroom mirror"]);
  assert.deepEqual(placesOf(S("Barbershop chair")), ["Barbershop chair"]); assert.deepEqual(placesOf({ id: "a" } as any), ["Any spot"]); assert.deepEqual(placesOf({ id: "a", filming: "DESK SETUP. Window." } as any), ["Desk"]);
  const all = live(), g = byPlace(all); assert.ok(g.length <= 7, g.map(x => x.place).join()); assert.equal(g[0].place, "Kitchen"); assert.deepEqual(g.flatMap(x => x.scripts.map(s => s.id)).sort(), all.map(s => s.id).sort()); for (const x of g) for (const s of x.scripts) assert.ok(placesOf(s).includes(x.place));
  assert.deepEqual(byPlace([S("Couch at night"), S("Couch")])[0].scripts.map(s => s.setup), ["Couch", "Couch at night"]); assert.deepEqual(byPlace([]), []);
});
test("a week of filming: five a day at most, two places at most, never on a day that has a plan", () => {
  const T = "2026-12-28", { days, left } = proposeWeek([...live(), S("Desk", { filmDate: "2026-12-30" }), S("Desk", { approved: false }), S("Desk", { status: "filmed" })], T);
  assert.equal(days.length, 6); assert.ok(days.every(d => d.date > T && d.date <= addDays(T, 7) && d.date !== "2026-12-30")); assert.equal(new Set(days.map(d => d.date)).size, 6);
  for (const d of days) { assert.ok(d.stops.length <= 2); assert.ok(d.stops.reduce((n, x) => n + x.scripts.length, 0) <= PER_DAY); }
  assert.equal(days.flatMap(d => d.stops.flatMap(x => x.scripts)).length + left.length, live().length);
  const few = proposeWeek([S("Couch"), S("Desk"), S("Outside", { postDate: "2026-12-31" }), ...Array.from({ length: 4 }, (_, i) => S("Parked car", { i }))], T).days;
  assert.equal(few.length, 2); assert.deepEqual(few.map(d => d.date), ["2026-12-29", "2027-01-01"]); assert.ok(few[0].stops.some(x => x.place === "Outside"), "what posts soonest is filmed first"); assert.deepEqual(proposeWeek([], T), { days: [], left: [] });
});
test("a planned day shows until it passes, and then the script can be planned again", () => {
  const l = [S("Desk", { filmDate: "2026-12-29" }), S("Couch", { filmDate: "2026-12-27" }), S("Couch", { filmDate: "soon" }), S("Desk", { filmDate: "2026-12-29", status: "filmed" })];
  assert.deepEqual(planned(l, "2026-12-28").map(d => [d.date, d.stops.length]), [["2026-12-29", 1]]); assert.equal(unplanned(l, "2026-12-28").length, 2);
  assert.equal(todayLA(new Date("2026-12-28T05:00:00Z")), "2026-12-27"); assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});
