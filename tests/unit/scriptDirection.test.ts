import test from "node:test";
import assert from "node:assert/strict";
import { scriptDirection } from "../../app/src/room/scriptDirection.ts";
import type { Line, Shot } from "../../app/src/room/modes.ts";

const line = (part: string, text: string): Line => ({ part, text, point: "" });
const shot = (text: string, excerpt: string): Shot => ({ text, line: excerpt, on: "camera", how: "Pause", spot: "Desk", screen: "Sample text" });

test("script view matches exact words and unique whole-word excerpts in shot order", () => {
  const lines = [line("hook", "Here’s what I learned."), line("proof", "I tried the simple habit first, then wrote it down.")];
  const a = shot("Sample wide", "Here's what I learned"), b = shot("Sample close-up", "the simple habit first"), c = shot("Sample detail", "wrote it down");
  const result = scriptDirection(lines, [a, b, c]);
  assert.deepEqual(result.byPart.get("hook"), [a]);
  assert.deepEqual(result.byPart.get("proof"), [b, c]);
  assert.deepEqual(result.unlinked, []);
});
test("ambiguous, short, partial-word, blank and rewritten phrases stay unlinked", () => {
  const lines = [line("hook", "Start with one habit."), line("proof", "I said start with one habit again."), line("ask", "Try the habit tomorrow.")];
  const ambiguous = shot("A", "with one habit"), short = shot("B", "one habit"), edited = shot("C", "A line that was changed"), blank = shot("D", ""), partial = shot("E", "try the hab");
  const result = scriptDirection(lines, [ambiguous, short, edited, blank, partial]);
  assert.deepEqual([...result.byPart.values()], [[], [], []]);
  assert.deepEqual(result.unlinked, [ambiguous, short, edited, blank, partial]);
});
test("identical saved lines do not cause duplicated shots", () => {
  const s = shot("Sample", "The same line");
  const result = scriptDirection([line("one", "The same line."), line("two", "The same line.")], [s]);
  assert.deepEqual(result.unlinked, [s]);
  assert.deepEqual([...result.byPart.values()], [[], []]);
});
test("read-only alignment neither changes nor drops the saved shot details", () => {
  const l = Object.freeze(line("proof", "Here is my example."));
  const s = Object.freeze({ ...shot("Sample", "Here is my example"), shoot: "Window light", why: "It supports the line", done: true });
  const result = scriptDirection([l], [s]);
  assert.equal(result.byPart.get("proof")?.[0], s);
  assert.deepEqual(scriptDirection([l], []).byPart.get("proof"), []);
});

test("a full line repeated inside another beat is still ambiguous", () => {
  const s = shot("Sample", "Try a small step");
  const result = scriptDirection([line("one", "Try a small step."), line("two", "Try a small step before you film.")], [s]);
  assert.deepEqual(result.unlinked, [s]);
});
