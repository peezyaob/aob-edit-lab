import test from "node:test";
import assert from "node:assert/strict";
import { isDay, monday, monthDays, near, plus, ymd } from "../../app/src/room/dates.ts";
import { brainText, cleanKnown, cleanLines, cleanWork, makePrompt, MODES, SCHEMAS } from "../../supabase/functions/_shared/room.ts";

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
test("part and step ids saved on videos never change", () => {
  assert.deepEqual(MODES.map(m => [m.id, m.parts.map(p => p.id).join(), m.steps.map(s => s.id).join()]), [
    ["cinematic", "object,problem,turn,camera,ask", "story,script,mood,look,shots,watch"], ["yap", "hook,point,proof,payoff,ask", "topic,hook,script,film,look,watch"], ["music", "title,verse1,hook,verse2,outro", "song,concept,clips,look,effects,watch"]]);
});
test("no mode sets a length: the script does", () => { assert.ok(!/\d+ ?(s|sec|seconds|minutes)\b/i.test(JSON.stringify(MODES))); });
test("a script always comes out in the mode's own order", () => {
  const l = cleanLines([{ part: "ask", text: "Last" }, { part: "nope", text: "x" }, { part: "hook", text: "First" }, { part: "hook", text: "still first" }], MODES[1]);
  assert.deepEqual(l.map(x => [x.part, x.text]), [["hook", "First still first"], ["ask", "Last"]]);
});
test("a new sentence is marked until he rewrites it", () => {
  const l = (text: string) => cleanLines([{ part: "turn", text, added: ["Then it hit me.", "Not here."] }], MODES[0])[0].added;
  assert.deepEqual(l("I sat down. Then it hit me."), ["Then it hit me."]); assert.equal(l("I sat down. It hit me."), undefined);
});
test("the Director asks first, then writes from the answer", () => {
  const w = cleanWork({ question: "Where were you?", said: "In my car" }, MODES[0]), step = MODES[0].steps[1];
  assert.ok(makePrompt("T", MODES[0], w, step, -1, true).includes("one question")); assert.ok(makePrompt("T", MODES[0], w, step).includes('asked "Where were you?": In my car')); assert.ok(!MODES[2].steps.some(s => s.first));
});
test("broken saved work opens as a fresh start", () => {
  for (const x of [undefined, null, 4, "x", { at: "gone", made: { look: "x" }, picks: { look: 9 }, lines: {}, shots: [null, {}] }]) { const w = cleanWork(x, MODES[0]); assert.equal(w.at, "story"); assert.deepEqual([w.made, w.lines, w.shots], [{}, [], []]); }
  assert.equal(cleanWork({ made: { look: [{ name: "A" }] }, picks: { look: 7 } }, MODES[0]).picks.look, 0);
});
test("what he rules out never reaches the Director, and ask-first is marked", () => {
  const t = brainText(cleanKnown([{ kind: "story", title: "Out", text: "secret", use: "no" }, { kind: "story", title: "Careful", text: "maybe", use: "ask" }, { kind: "rule", mode: "yap", title: "Yap rule", text: "y", use: "yes" }, { kind: "rule", mode: "music", title: "Song rule", text: "m", use: "yes" }, { kind: "rule", title: "No mode", text: "z" }]), "yap");
  assert.ok(!t.includes("secret") && t.includes("Careful (ASK FIRST)") && t.includes("Yap rule") && !t.includes("Song rule") && !t.includes("No mode"));
});
test("a step's prompt carries the idea, and a swap asks for one shot", () => {
  const w = cleanWork({ brief: "The idea", shots: [{ text: "Drone over the city" }] }, MODES[0]), shots = MODES[0].steps[4];
  assert.ok(makePrompt("T", MODES[0], w, shots).includes("The idea")); assert.ok(makePrompt("T", MODES[0], w, shots, 0).includes("exactly one easier shot"));
});
test("answer shapes are strict all the way down", () => {
  const walk = (s: any) => { if (s.type === "object") { assert.equal(s.additionalProperties, false); assert.deepEqual(s.required, Object.keys(s.properties)); Object.values(s.properties).forEach(walk); } if (s.items) walk(s.items); }; Object.values(SCHEMAS).forEach(walk);
});

test("look comes before shots, and why and how to shoot are kept", () => {
  assert.deepEqual(MODES[0].steps.map(s => s.id), ["story", "script", "mood", "look", "shots", "watch"]);
  const w = cleanWork({ made: { mood: [{ name: "Night", why: "The script starts with doubt." }, { name: "Day" }] }, shots: [{ text: "Hands", shoot: "Low, window light", why: "It opens the story." }, { text: "Door" }] }, MODES[0]);
  assert.equal(w.made.mood[0].why, "The script starts with doubt."); assert.ok(!("why" in w.made.mood[1])); assert.equal(w.shots[0].shoot, "Low, window light"); assert.ok(!("shoot" in w.shots[1]));
});
