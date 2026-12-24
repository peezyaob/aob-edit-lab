import { ALLOWED, ROLES, assignRoles, cleanAnimations, cleanEdits, cleanHiggsfield, cleanMoments, clientAnimations, clientRecipe, keepApart, roleRecipe, structured } from "./recipe.ts";

function eq(a: unknown, b: unknown, msg: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg + ": " + JSON.stringify(a) + " !== " + JSON.stringify(b));
}

Deno.test("every version gets a different role, the Director's own when free", () => {
  eq(assignRoles(["hype", "clean", "cinematic"]), ["hype", "clean", "cinematic"], "all valid");
  eq(assignRoles(["hype", "hype", undefined]), ["hype", "clean", "cinematic"], "duplicate and missing");
  eq(assignRoles([null, "nonsense", "clean"]), ["hype", "cinematic", "clean"], "fills around a taken role");
});

Deno.test("roles start from different looks, captions and pace", () => {
  for (const key of ["look", "captions", "pace"] as const) eq(new Set(ROLES.map((r) => ALLOWED[r][key][0])).size, 3, key + " starts the same");
});

Deno.test("any version may use any setting the renderer has; the role fills the gaps", () => {
  const r = roleRecipe("clean", { look: "punchy", captions: "word-pop", pace: "fast", camera: "spin", frame: "full" });
  eq([r.look, r.captions, r.pace, r.camera, r.frame], ["punchy", "word-pop", "fast", "drift", "full"], "clean recipe");
  eq(roleRecipe("cinematic", null).frame, "letterbox", "cinematic default");
});

Deno.test("no two versions keep the same look and captions", () => {
  const same = { look: "punchy", captions: "word-pop" }, out = keepApart(ROLES.map((r) => roleRecipe(r, same)), ROLES);
  eq(new Set(out.map((r) => r.look + r.captions)).size, 3, "all different");
  eq([out[0].look, out[0].captions], ["punchy", "word-pop"], "the first keeps its own");
});

Deno.test("graphics: one at a time, after the hook, only with words that were said", () => {
  const m = cleanMoments([{ at: 1, until: 3, visual: "chat" }, { at: 2, until: 5, visual: "chat", text: "Pull your report" }, { at: 4, until: 6, visual: "step" },
    { at: 6, until: 9, visual: "step", text: "Guaranteed approval", items: ["your report", "free money"] }, { at: 9, until: 12, visual: "email" }], ["chat", "step"], 20, "First, pull your credit report today.");
  eq(m.map((x) => [x.at, x.visual, x.text || "", x.items || []]), [[2, "chat", "Pull your report", []], [6, "step", "", ["your report"]]], "moments");
});

Deno.test("a graphic that hides the picture is saved with the 4 seconds it really gets", () => {
  const said = "Pull your report", m = cleanMoments([{ at: 4, until: 10, visual: "statement" }, { at: 8.5, until: 11.5, visual: "step" }, { at: 12, until: 18, visual: "step" }], ["statement", "step"], 20, said);
  eq(m.map((x) => [x.at, x.until, x.visual]), [[4, 8, "statement"], [8.5, 11.5, "step"], [12, 18, "step"]], "capped");
});

Deno.test("timed edits stay inside the clip, after the first second, without overlap", () => {
  const e = cleanEdits([{ at: 0.5, until: 1.5, type: "punch-in" }, { at: 2, until: 3, type: "punch-in" }, { at: 2.5, until: 4, type: "mono" },
    { at: 5, until: 6, type: "explode" }, { at: 9, until: 12, type: "hard-punch" }], 10);
  eq(e.map((x) => [x.at, x.type]), [[2, "punch-in"]], "edits");
});

Deno.test("word-pop only shows words that were said; flashes get a short default length", () => {
  const a = cleanAnimations([{ at: 1, type: "flash" }, { at: 2, until: 3, type: "word-pop", text: "credit" },
    { at: 4, until: 5, type: "word-pop", text: "guaranteed" }], 20, "Your credit is the key");
  eq(a.map((x) => [x.type, x.until]), [["flash", 1.12], ["word-pop", 3]], "animations");
});

Deno.test("Higgsfield ideas are prompts only, at most two, with a sane length", () => {
  const h = cleanHiggsfield([{ idea: "Slow push-in", prompt: "Slow aerial over a city at dusk, 9:16 vertical, no text", at: 4, seconds: 30 },
    { idea: "x", prompt: "short" }, { idea: "Warm rim light", prompt: "Close up of a pen on a clean desk, soft window light, 9:16", at: 2 },
    { idea: "Third", prompt: "A third idea that should be dropped because only two are kept" }], 20);
  eq(h.map((x) => [x.idea, x.seconds]), [["Slow push-in", 10], ["Warm rim light", 5]], "higgsfield");
});

Deno.test("structured fills a role with no Director input", () => {
  const s = structured("hype", {}, 30, "");
  eq([s.archetype, s.recipe.captions, s.recipe.pace, s.edits.length, s.higgsfield.length], ["hype", "word-pop", "fast", 0, 0], "hype defaults");
});

Deno.test("a client's first recipe has white captions and no cream border, and keeps the rest", () => {
  for (const r of ROLES) {
    const was = roleRecipe(r, {}), now = clientRecipe(was);
    eq([now.captionColor, now.frame === "border"], ["white", false], r);
    eq(clientRecipe({ ...was, captions: "top-box" }).captions, "lower-clean", r + " has no burgundy box");
    eq(clientAnimations([{ type: "gold-sweep" }, { type: "flash" }]).length, 1, "no gold sweep");
    eq({ ...now, captionColor: was.captionColor, frame: was.frame }, was, r + " keeps the rest");
  }
});
