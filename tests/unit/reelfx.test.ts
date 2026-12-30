import { test } from "node:test";
import assert from "node:assert/strict";
import { layerProblem, TB } from "../../app/src/lib/editModel.ts";
import { FX_GROUPS, REEL_FX, drawReelFx, newFx, overCaptions, placed, reelFx } from "../../app/src/lib/reelfx.ts";
import { REEL_FX_IDS } from "../../app/src/lib/reelfxIds.ts";

/** A canvas that draws nothing but refuses any number that isn't real. */
function canvas(w = 1080, h = 1920): any {
  const el: any = { width: w, height: h }, grad = { addColorStop: (n: number, c: string) => { assert.ok(n >= 0 && n <= 1 && !/NaN|undefined/.test(c), `bad color stop ${n} ${c}`); } }; let font = "10px x", depth = 0;
  const ctx: any = new Proxy({ canvas: el } as any, { get(o, k) {
    if (k === "font") return font; if (k === "measureText") return (t: string) => ({ width: t.length * 0.5 * Number(/([\d.]+)px/.exec(font)![1]) }); if (k === "depth") return depth;
    if (k in o) return o[k]; if (k === "createLinearGradient" || k === "createRadialGradient") return (...a: number[]) => { real(k, a); return grad; };
    return (...a: unknown[]) => { if (k === "save") depth++; if (k === "restore") depth--; real(String(k), a); };
  }, set(o, k, v) { if (k === "font") font = v; else { if (typeof v === "number") assert.ok(Number.isFinite(v), `${String(k)} is ${v}`); if (typeof v === "string") assert.ok(!/NaN|undefined/.test(v), `${String(k)} is ${v}`); o[k] = v; } return true; } });
  const real = (k: string, a: unknown[]) => { for (const v of a) if (typeof v === "number") assert.ok(Number.isFinite(v), `${k}(${a.join(", ")})`); if (/arc$/.test(k)) assert.ok((a[2] as number) >= 0, `${k} radius ${a[2]}`); if (k === "createRadialGradient") assert.ok((a[2] as number) >= 0 && (a[5] as number) >= 0); };
  el.getContext = () => ctx; return el;
}
(globalThis as any).document = { createElement: () => canvas() };

test("there are exactly 100, each with its own id, name and one plain line", () => {
  assert.equal(REEL_FX.length, 100); assert.equal(new Set(REEL_FX.map(f => f.id)).size, 100); assert.equal(new Set(REEL_FX.map(f => f.name)).size, 100);
  assert.deepEqual([...REEL_FX_IDS].sort(), REEL_FX.map(f => f.id).sort());
  for (const f of REEL_FX) { assert.ok(f.what.length > 10 && f.what.length < 90, f.id); assert.ok(FX_GROUPS.some(g => g[0] === f.group)); assert.ok(f.secs > 0 && f.amount > 0 && f.amount <= 1); }
});
test("every effect draws at every moment, strength and shape, and leaves the canvas as it found it", () => {
  for (const f of REEL_FX) for (const [w, h] of [[1080, 1920], [1080, 1080], [1920, 1080]]) for (const amount of [0.05, 0.6, 1]) for (const secs of [0.2, f.secs, 20]) {
    const c = canvas(w, h).getContext("2d"), end = Math.round(secs * TB);
    for (let i = 0; i <= 10; i++) drawReelFx(c, { id: "x", start: 0, end, ...newFx(f, [], 0, end).layer, amount } as any, Math.min(end - 1, Math.round((end * i) / 10)), {});
    assert.equal(c.depth, 0, f.id);
  }
});
test("long words, one word and empty words are safe", () => {
  for (const f of REEL_FX.filter(x => x.text)) for (const text of ["A", "supercalifragilisticexpialidocious ".repeat(6).trim(), "one\ntwo\nthree\nfour\nfive\nsix\nseven", "", "$1,250.75 paid"]) { const c = canvas().getContext("2d"); for (const p of [0, 0.3, 0.7, 0.99]) drawReelFx(c, { id: "x", kind: "effect", effect: f.id, start: 0, end: 2 * TB, text }, Math.round(p * 2 * TB), {}); }
});
test("a new one is a layer the editor accepts, and a transition lands on the nearest cut", () => {
  for (const f of REEL_FX) assert.equal(layerProblem({ id: "x", start: 0, end: Math.round(f.secs * TB), ...newFx(f, [], 0, 9 * TB).layer } as any), "", f.id);
  const whip = reelFx("whip-left")!, n = newFx(whip, [2 * TB, 6 * TB], 5 * TB, 9 * TB); assert.equal(n.at + (whip.secs * TB) / 2, 6 * TB); assert.equal(n.onCut, true);
  assert.equal(newFx(whip, [], 5 * TB, 9 * TB).onCut, false); assert.equal(newFx(reelFx("slow-push")!, [2 * TB], 5 * TB, 9 * TB).at, 5 * TB);
  assert.notEqual(layerProblem({ id: "x", start: 0, end: 9, kind: "effect", effect: "not-real" }), "");
});
test("words and graphics sit over captions; only those and the marked spots can be dragged", () => {
  assert.equal(overCaptions("word-slam"), true); assert.equal(overCaptions("blur-box"), true); assert.equal(overCaptions("golden-hour"), false); assert.equal(overCaptions("zoom"), false);
  assert.equal(placed("magnifier"), true); assert.equal(placed("slow-push"), false); assert.equal(placed("confetti"), false);
});
