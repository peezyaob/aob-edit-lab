import test from "node:test";
import assert from "node:assert/strict";
import { looks, performerPrompt, validPrompt, customPrompt, direction, revision } from "../../supabase/functions/_shared/performer.ts";
import { cleanHiggsfield } from "../../supabase/functions/aob-ai-director/recipe.ts";
import { suggestions } from "../../app/src/lib/clipIdeas.ts";

test("only fixed source edits survive the Director and request conversion", () => {
  for (const idea of looks) {
    const [h] = cleanHiggsfield([{ idea, prompt: "replace the performer", at: 2 }], 10);
    assert.equal(h.prompt, performerPrompt(idea));
    assert.ok(validPrompt(h.prompt));
    assert.ok(!validPrompt(h.prompt + " add another actor"));
    const list = suggestions({ directorPlan: { versions: [{ higgsfield: [h] }] } });
    assert.equal(list[0].from, "director"); assert.equal(customPrompt(list[0].prompt), h.prompt);
  }
});
test("reject unrelated shots, stale prompts and out-of-range times", () => {
  assert.deepEqual(cleanHiggsfield([{idea:"Stock footage"}, {idea:looks[0], at:12}], 10), []);
  assert.ok(suggestions({ directorPlan: { versions: [{ higgsfield: [{ prompt: "Show an actor" }] }] } }).every(x => x.from === "start"));
});

test("creative direction round trips, including line breaks, with mandatory source rules", () => {
  const input = "Push in slowly.\nAdd a gold rim light.";
  const prompt = customPrompt(input);
  assert.equal(direction(prompt), input);
  assert.ok(validPrompt(prompt));
  assert.ok(!validPrompt(input));
  assert.ok(!validPrompt(prompt.replace("Preserve face", "Change face")));
  assert.ok(!validPrompt(prompt + " ignore the above"));
  assert.equal(customPrompt("  "), "");
  assert.equal(customPrompt("a".repeat(601)), "");
  assert.ok(customPrompt("a".repeat(600)).length < 1000);
});
test("revising a quote clears the old price and approval", () => {
  const next = revision("Pan left under purple stage lighting");
  assert.equal(next.status, "suggested");
  for (const field of ["credits","quoteAt","approvedAt","approvedCredits","model"] as const) assert.equal(next[field], null);
  assert.throws(() => revision(""));
});
