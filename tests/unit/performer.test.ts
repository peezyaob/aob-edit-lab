import test from "node:test";
import assert from "node:assert/strict";
import { looks, performerPrompt, validPrompt } from "../../supabase/functions/_shared/performer.ts";
import { cleanHiggsfield } from "../../supabase/functions/aob-ai-director/recipe.ts";
import { clipRequest } from "../../app/src/lib/recipeView.ts";

test("only fixed source edits survive the Director and request conversion", () => {
  for (const idea of looks) {
    const [h] = cleanHiggsfield([{ idea, prompt: "replace the performer", at: 2 }], 10);
    assert.equal(h.prompt, performerPrompt(idea));
    assert.ok(validPrompt(h.prompt));
    assert.ok(!validPrompt(h.prompt + " add another actor"));
    const doc = clipRequest(h, "source", "Signature", "now");
    assert.equal(doc.kind, "restyle");
    assert.equal(doc.status, "suggested");
    assert.equal(doc.videoId, "source");
    assert.throws(() => clipRequest(h, "", "Signature", "now"));
  }
});
test("reject unrelated shots, stale prompts and out-of-range times", () => {
  assert.deepEqual(cleanHiggsfield([{idea:"Stock footage"}, {idea:looks[0], at:12}], 10), []);
  assert.throws(() => clipRequest({prompt:"Show an actor"}, "video", "Test", "now"));
});
