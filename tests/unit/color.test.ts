// Curves, balance, .cube files, looks and scopes. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { FLAT, PRESETS, colorOf, curveAt, curveTable, hasColor, histogram, parseCube, toneShift, waveform } from "../../app/src/lib/color.ts";
import { createDoc, fxProblems, parseDoc, serialize, setFx, split, ticks } from "../../app/src/lib/editModel.ts";

const cube = (n: number, f: (r: number, g: number, b: number) => number[], head = "") => { const o = [head, `LUT_3D_SIZE ${n}`]; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) o.push(f(r / (n - 1), g / (n - 1), b / (n - 1)).join(" ")); return o.join("\n"); };
const err = (t: string) => { const c = parseCube(t); return "error" in c ? c.error : ""; };

test("a straight curve changes nothing, and a bent one goes through its points without overshooting", () => {
  for (let i = 0; i <= 20; i++) assert.ok(Math.abs(curveAt(FLAT, i / 20) - i / 20) < 1e-9);
  const p = [0, 0.1, 0.8, 0.8, 1]; p.forEach((v, i) => assert.ok(Math.abs(curveAt(p, i / 4) - v) < 1e-9));
  let last = -1; for (let i = 0; i <= 200; i++) { const v = curveAt(p, i / 200); assert.ok(v >= last - 1e-9 && v <= 1); last = v; }
  const t = curveTable({ m: [0, 0.5, 0.75, 0.9, 1], r: [0, 0, 0, 0, 0] }); assert.equal(t[4 * 100], 0); assert.ok(t[4 * 100 + 1] > 100); assert.equal(t[4 * 100 + 3], 255);
});
test("balance points at the color it is dragged to", () => {
  const [r, g, b] = toneShift({ x: 1 }); assert.ok(r > 0.2 && g < 0 && b < 0); const t = toneShift({ x: -0.5, y: 0.866 }); assert.ok(t[1] > 0.2 && t[0] < 0 && t[2] < 0);
  assert.deepEqual(toneShift({ l: 1 }), [0.3, 0.3, 0.3]);
});
test("a .cube file is read with its title, size and range", () => {
  const c = parseCube("\uFEFF# made up\r\n" + cube(3, (r, g, b) => [b, g, r], 'TITLE "Swap"\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2')); if ("error" in c) throw new Error(c.error);
  assert.deepEqual([c.title, c.size, c.max[0], c.data.length], ["Swap", 3, 2, 108]); assert.deepEqual([...c.data.subarray(8, 12)], [0, 0, 255, 255]);
});
test("a .cube file that is cut short, too long, 1D, huge or broken is refused with the reason", () => {
  const good = cube(2, (r, g, b) => [r, g, b]);
  assert.match(err(good.split("\n").slice(0, -1).join("\n")), /cut short: 7 of 8/); assert.match(err(good + "\n1 1 1"), /more colors/); assert.match(err("LUT_1D_SIZE 4\n0 0 0"), /1D/);
  assert.match(err("LUT_3D_SIZE 300"), /size/); assert.match(err(good.replace("1 1 1", "1 nope 1")), /Line 10/); assert.match(err(good.replace("1 1 1", "nan 1 1")), /Line 10/); assert.match(err("hello there"), /size is missing/); assert.match(err("0.1 what 0.2"), /Line 1/); assert.match(err(""), /size is missing/); assert.match(err("DOMAIN_MIN 1 1 1\n" + good), /range/);
});
test("every ready-made look is valid and does something", () => { for (const p of PRESETS) { assert.deepEqual(fxProblems(p.fx), []); assert.ok(hasColor(p.fx), p.label); } });
test("copying color leaves the rest of the clip alone and clears color that isn't in it", () => {
  const c = colorOf({ curve: { m: [0, 0.1, 0.5, 0.9, 1] }, gain: 0.4, fit: "fit" }); assert.ok(!("gain" in c) && !("fit" in c)); let d = createDoc({ videoId: "v", versionIndex: 0, renderId: "r", base: { kind: "render", url: "https://example.test/v.mp4", duration: ticks(4), fps: 30, label: "S" } });
  let r = setFx(d, "all", { gain: 0.7, look: "mono", color: { exposure: 0.5 } }); if ("error" in r) throw 0; r = setFx(r.doc, "all", c); if ("error" in r) throw 0; d = r.doc;
  assert.equal(d.clips[0].fx!.gain, 0.7); assert.equal(d.clips[0].fx!.look, undefined); assert.equal(d.clips[0].fx!.color, undefined); assert.deepEqual(d.clips[0].fx!.curve!.m, [0, 0.1, 0.5, 0.9, 1]);
  const s = split(d, ticks(2)); if ("error" in s) throw 0; assert.deepEqual(s.doc.clips[1].fx!.curve, d.clips[0].fx!.curve); const p = parseDoc(JSON.parse(serialize(s.doc))); assert.deepEqual(p.doc!.clips[0].fx!.curve, d.clips[0].fx!.curve);
  assert.ok("error" in setFx(d, "all", { curve: { m: [0, 2, 0, 0, 0] } })); assert.ok("error" in setFx(d, "all", { tone: { s: { x: 3 } } }));
});
test("scopes count the frame's own pixels", () => {
  const px = new Uint8ClampedArray(4 * 4 * 4); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) px.set(x < 2 ? [255, 255, 255, 255] : [255, 0, 0, 255], (y * 4 + x) * 4);
  const h = histogram(px); assert.equal(h.r[63], 16); assert.equal(h.g[0], 8); assert.equal(h.b[63], 8);
  const w = waveform(px, 4, 4, 2, 10); assert.equal(w[0], 8); assert.equal(w[1 + 7 * 2], 8);
});
