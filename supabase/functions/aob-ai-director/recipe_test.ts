import { ALLOWED, ROLES, assignRoles, cleanAnimations, cleanEdits, cleanHiggsfield, clientAnimations, clientRecipe, roleRecipe, structured } from "./recipe.ts";

function eq(a: unknown, b: unknown, msg: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg + ": " + JSON.stringify(a) + " !== " + JSON.stringify(b));
}

Deno.test("every version gets a different role, the Director's own when free", () => {
  eq(assignRoles(["hype", "clean", "cinematic"]), ["hype", "clean", "cinematic"], "all valid");
  eq(assignRoles(["hype", "hype", undefined]), ["hype", "clean", "cinematic"], "duplicate and missing");
  eq(assignRoles([null, "nonsense", "clean"]), ["hype", "cinematic", "clean"], "fills around a taken role");
});

Deno.test("roles never share a look, caption style or pace", () => {
  for (const key of ["look", "captions", "pace"] as const) {
    const all = ROLES.flatMap((r) => ALLOWED[r][key] as readonly string[]);
    eq(new Set(all).size, all.length, key + " overlaps between roles");
  }
});

Deno.test("a recipe keeps only what its role allows", () => {
  const r = roleRecipe("clean", { look: "punchy", captions: "word-pop", pace: "fast", camera: "steady", frame: "full" });
  eq([r.look, r.captions, r.pace, r.camera, r.frame], ["natural", "lower-clean", "steady", "steady", "full"], "clean recipe");
  eq(roleRecipe("cinematic", null).frame, "letterbox", "cinematic default");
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
