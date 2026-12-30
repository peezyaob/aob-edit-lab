import test from "node:test";
import assert from "node:assert/strict";
import { build, cubeText, design, looksLog, madeForLog, measure, mix, pack, paint, readCube, sample, SIZE, unpack } from "../../app/src/room/color.ts";

const same = build((r, g, b) => [r, g, b]), warm = build((r, g, b) => [r * 1.08 + 0.01, g, b * 0.85]), unlog = build((r, g, b) => [r, g, b].map(v => (v - 0.1) * 1.7));
const near = (a: ArrayLike<number>, b: ArrayLike<number>, by: number) => { for (let i = 0; i < b.length; i++) if (!(Math.abs(a[i] - b[i]) <= by)) assert.fail(`at ${i}: ${a[i]} is not ${b[i]}`); };
const picture = (f: (i: number) => number[]) => Uint8ClampedArray.from(Array.from({ length: 4000 }, (_, i) => [...f(i).map(v => v * 255), 255]).flat());
const scene = (i: number) => { const v = 0.02 + (i % 100) / 105, k = (i % 7 - 3) / 60; return [v + k, v, v - k]; };

test("a table gives back what went in", () => { near(sample(same, 0.31, 0.62, 0.05), [0.31, 0.62, 0.05], 1e-5); near(sample(same, 1, 0, 1), [1, 0, 1], 1e-6); });
test("a .cube file survives reading, saving and downloading", () => {
  const c = readCube(cubeText(warm, 'My "look"')); assert.ok(!("error" in c)); assert.equal(c.title, "My look"); near(c.table, warm, 2e-6);
  const t = unpack(pack(warm)); assert.ok(t); near(t, warm, 1e-5); assert.equal(unpack("abc"), null); assert.equal(unpack(null), null);
  assert.ok("error" in readCube("not a lut"));
});
test("other sizes and ranges are brought to ours", () => {
  const n = 5, l = ["LUT_3D_SIZE 5", "DOMAIN_MIN 0 0 0", "DOMAIN_MAX 2 2 2"]; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) l.push(`${r / 4} ${g / 4} ${b / 4}`);
  const c = readCube(l.join("\n")); assert.ok(!("error" in c)); assert.equal(c.table.length, SIZE ** 3 * 3); near(sample(c.table, 1, 0.5, 0), [0.5, 0.25, 0], 1e-5);
});
test("files for log footage are told apart", () => { assert.equal(madeForLog(unlog), true); assert.equal(madeForLog(warm), false); assert.equal(madeForLog(same, "DJI_D-Log M to Rec709"), true); assert.equal(madeForLog(same, "Catalog summer"), false); });
test("mixing two of a kind meets in the middle", () => near(sample(mix({ table: same, log: false }, { table: warm, log: false }, 0.5).table, 0.5, 0.5, 0.5), [0.525, 0.5, 0.4625], 1e-3));
test("a log conversion and a look stack in the right order, whichever is picked first", () => {
  const want = sample(warm, 0.34, 0.51, 0.17), a = mix({ table: unlog, log: true }, { table: warm, log: false }, 1), b = mix({ table: warm, log: false }, { table: unlog, log: true }, 0);
  for (const m of [a, b]) { assert.equal(m.log, true); near(sample(m.table, 0.3, 0.4, 0.2), want, 5e-3); }
});
test("log footage is spotted by its missing blacks", () => { assert.equal(looksLog(picture(scene)), false); assert.equal(looksLog(picture(i => scene(i).map(v => 0.12 + v * 0.7))), true); });
test("copying a look brings its tint and contrast over, and leaves skin and white sane", () => {
  const graded = picture(scene); paint(graded, [build((r, g, b) => { const l = (r + g + b) / 3; return [r + 0.06 * l, g + 0.01, b + 0.08 * (1 - l) - 0.07 * l]; })]);
  const t = design(measure([graded])), dark = sample(t, 0.2, 0.2, 0.2), light = sample(t, 0.75, 0.75, 0.75);
  assert.ok(dark[2] > dark[0], "cool shadows " + dark); assert.ok(light[0] > light[2] + 0.02, "warm highlights " + light);
  const white = sample(t, 1, 1, 1); assert.ok(Math.min(...white) > 0.93, "white " + white); near(sample(t, 0, 0, 0), [0, 0, 0], 0.02);
  const skin = sample(t, 0.78, 0.57, 0.45); assert.ok(skin[0] > skin[1] && skin[1] > skin[2] && skin[0] - skin[2] < 0.6, "skin " + skin);
  let last = -1; for (let i = 0; i <= 40; i++) { const v = sample(t, i / 40, i / 40, i / 40)[1]; assert.ok(v >= last - 1e-3, "brighter stays brighter"); last = v; }
});
test("a black and white reference gives black and white", () => { const [r, g, b] = sample(design(measure([picture(i => { const v = (i % 100) / 100; return [v, v, v]; })])), 0.8, 0.3, 0.2); assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 0.03, `${r} ${g} ${b}`); });
