import test from "node:test";
import assert from "node:assert/strict";
import { due, find, HOUSE, keepLocked, left, mark, matches, moved, picturePrompt, reading, respoken, seconds, slidesFrom } from "../../app/src/vault/beats.ts";
import { cleanShots, cleanWork, modeOf, type Shot } from "../../supabase/functions/_shared/room.ts";

const shot = (text: string, x: Partial<Shot> = {}): Shot => ({ text, line: "", on: "camera", how: "", screen: "", spot: "", ...x });
test("everything he sets on a beat is kept, and nothing odd gets in", () => {
  const full = shot("Close on the letter", { move: "Lean in", sound: "Paper", props: "Letter", locked: true, take: "Take 3", state: "again", card: { kind: "checklist", text: "One\nTwo" }, clip: { id: "b-1", name: "City" } });
  assert.deepEqual(cleanShots([full])[0], full);
  const odd = cleanShots([{ text: "x", state: "later", card: { kind: "3d", text: "x" }, clip: {}, locked: "yes" }])[0];
  assert.deepEqual(odd, shot("x", { on: "broll" }));
  assert.equal("state" in cleanShots([{ text: "x", done: true, state: "skip" }])[0], false, "a filmed beat is not also skipped");
  const w = cleanWork({ results: [{ cut: 1, views: -4, saves: 2 }, { cut: 7 }], slides: [{ title: "A" }] }, modeOf("yap"));
  assert.equal(w.results!.length, 1); assert.equal(w.results![0].views, null); assert.deepEqual(w.slides, [{ title: "A", text: "" }]);
  assert.equal("results" in cleanWork({}, modeOf("yap")), false);
});
test("a new list leaves the locked beats where they were", () => {
  const now = [shot("a"), shot("b", { locked: true, line: "Say b" }), shot("c")], out = keepLocked(now, [shot("x"), shot("y", { line: "say B" }), shot("z")]);
  assert.deepEqual(out.map(s => s.text), ["x", "b", "z"]);
  assert.deepEqual(moved([1, 2, 3], 0, 1), [2, 1, 3]); assert.deepEqual(moved([1, 2], 0, -1), [1, 2]);
  assert.equal(find([shot("n"), shot("a")], 0, shot("a")), 1); assert.equal(find([], 0, shot("a")), -1);
});
test("changed words change the script once, and nothing else", () => {
  const lines = [{ part: "hook", text: "I said no. I said no.", point: "" }];
  assert.equal(respoken(lines, "I said no.", "I said $& yes.")[0].text, "I said $& yes. I said no.");
  assert.deepEqual(respoken(lines, "Not there", "x"), lines); assert.deepEqual(respoken(lines, "I said no.", " "), lines);
});
test("filmed, again and skipped never overlap", () => {
  const a = mark(shot("a"), "done"), b = mark(a, "again"), c = mark(b, "skip");
  assert.deepEqual([a.done, a.state, b.done, b.state, c.state, mark(c, "open").state], [true, undefined, undefined, "again", "skip", undefined]);
  assert.equal(left([a, b, c, shot("d")]).length, 2);
});
test("clips are matched by shared words and say which ones", () => {
  const clips = [{ id: "1", name: "Mailbox at night", words: "letters street", seconds: 5 }, { id: "2", name: "Coffee", words: "", seconds: 3 }];
  const m = matches(shot("Open the mailbox", { line: "The letter came", spot: "Street" }), clips);
  assert.equal(m.length, 1); assert.deepEqual(m[0].on.sort(), ["letter", "mailbox", "street"]); assert.equal(m[0].sure, "Strong match");
  assert.equal(matches(shot("Close shot of you"), clips).length, 0);
});
test("times are estimates from the words, and slides stay between 4 and 10", () => {
  assert.equal(seconds(""), null); assert.equal(seconds("one two three four five"), 2);
  assert.equal(slidesFrom("T", [], "").length, 4);
  const many = slidesFrom("T", [{ part: "a", text: "One more. ".repeat(60), point: "" }], "Comment WORD"); assert.equal(many.length, 10); assert.equal(many[9].title, "Comment WORD");
});
test("results are only compared when there is enough to compare", () => {
  const r = (cut: number, views: number | null, saves: number | null = null) => ({ cut, trial: true, views, saves, shares: null, follows: null, at: "" }), n = ["A", "B", "C"];
  assert.equal(reading([r(0, 900)], n), ""); assert.match(reading([r(0, 1000), r(1, 900)], n), /Too close/); assert.match(reading([r(0, 100), r(1, 10)], n), /Too close/);
  assert.match(reading([r(0, 3000, 3), r(1, 1000, 90)], n), /^A got 3.0 times the views of B\. B was saved more often/);
  assert.equal(due("2026-01-01", "posted", [], Date.parse("2026-01-05")), true); assert.equal(due("2026-01-01", "approved", [], Date.parse("2026-01-05")), false); assert.equal(due("2026-01-04", "posted", [], Date.parse("2026-01-05")), false);
});
test("five looks, and picture words never ask for a person", () => {
  assert.equal(HOUSE.length, 5); assert.ok(HOUSE.every(h => h.colors.length === 4 && /^#/.test(h.colors[0])));
  assert.match(picturePrompt(shot("A letter")), /No people/);
});
