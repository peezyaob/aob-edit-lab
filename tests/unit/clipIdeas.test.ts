import test from "node:test";
import assert from "node:assert/strict";
import { planNote, suggestions, when } from "../../app/src/lib/clipIdeas.ts";
import { customPrompt, performerPrompt, limit } from "../../supabase/functions/_shared/performer.ts";

test("every starting point is a prompt the form accepts, inside the video", () => {
  for (const v of [{ songTitle: "Test", lengthSec: 125 }, { projectType: "music" }, { lengthSec: 30 }, { lengthSec: 3 }, {}]) {
    const list = suggestions(v);
    assert.ok(list.length >= 3);
    for (const x of list) {
      assert.ok(customPrompt(x.prompt) && x.prompt.length <= limit && x.edits && x.effects);
      assert.ok(x.at >= 0 && (!v.lengthSec || v.lengthSec <= 5 ? x.at === 0 : x.at + x.seconds <= v.lengthSec));
    }
  }
  assert.equal(suggestions({ songTitle: "Test", lengthSec: 125 }).length, 5);
});
test("the Director's ideas come first, once each, and older ideas that aren't about the footage are left out", () => {
  const h = { idea: "Warm rim light", prompt: performerPrompt("Warm rim light"), at: 2, seconds: 7, why: "Bright wall" };
  const list = suggestions({ directorPlan: { versions: [{ higgsfield: [h, { idea: "Stock", prompt: "A city" }] }, { higgsfield: [h] }, {}] } });
  assert.deepEqual(list.filter(x => x.from === "director").map(x => [x.prompt, x.at, x.seconds]), [["Warm rim light", 2, 8]]);
  assert.equal(list[0].from, "director");
});
test("a plan made for the video replaces the rest, and broken rows are skipped", () => {
  const list = suggestions({ songTitle: "x", clipPlan: [{ title: "One", prompt: "Dim the room slowly.", at: 43.5, seconds: 5, edits: "Hold it.", effects: "None." }, null, { title: "No prompt" }, { prompt: "a".repeat(limit + 1) }] });
  assert.deepEqual(list.map(x => x.title), ["One"]);
  assert.equal(when(list[0]), "0:43 to 0:48");
  assert.equal(planNote(list[0].edits, ""), "Edit: Hold it.");
  assert.equal(suggestions({ songTitle: "x", clipPlan: "no" }).length, 5);
});
