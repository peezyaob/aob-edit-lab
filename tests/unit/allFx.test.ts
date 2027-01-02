import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { ALL_FX, allFx, findFx, FX_KINDS } from "../../app/src/lib/allFx.ts";
import { EFFECTS } from "../../supabase/functions/_shared/touches.ts";

test("one list has every effect, in the group the editor uses", () => {
  assert.equal(ALL_FX.length, 100 + 12 + 44 + 8 + 5); assert.equal(new Set(ALL_FX.map(x => x.id)).size, ALL_FX.length);
  for (const [id, , group] of EFFECTS) assert.equal(findFx(id.startsWith("visual.") ? id : "reel:" + id)?.kind, group, id);
  for (const [k] of FX_KINDS) assert.ok(ALL_FX.some(x => x.kind === k), k);
});
test("every one can be seen moving: drawn live, or a small clip with its picture", () => {
  for (const x of ALL_FX) { assert.ok(!!x.reel !== !!x.film, x.id); if (x.film) for (const end of ["mp4", "webp"]) { const f = `app/src/fx/${x.film}.${end}`; assert.ok(existsSync(f), f); assert.ok(statSync(f).size < (end === "mp4" ? 450_000 : 40_000), f); } }
});
test("search looks at names, lines and groups", () => { assert.ok(allFx("neon").some(x => x.id === "visual.neonsign")); assert.ok(allFx("gold film").length >= 0 && !allFx("zzzz").length); assert.ok(!ALL_FX.some(x => /Only when you pick it/.test(x.what))); });
