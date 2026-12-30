import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { layerProblem } from "../../app/src/lib/editModel.ts";
import { getAsset } from "../../app/src/lib/media.ts";
import { SOUNDS } from "../../app/src/lib/postKit.ts";
import { RATE, SOUND_FX, SOUND_GROUPS, SOUND_ID, render, soundFx, startGain, wav } from "../../app/src/lib/soundfx.ts";

test("there are 50 sounds, each with its own id, name and use, in a kind that exists", () => {
  assert.equal(SOUND_FX.length, 50); assert.equal(new Set(SOUND_FX.map(f => f.id)).size, 50); assert.equal(new Set(SOUND_FX.map(f => f.name)).size, 50);
  for (const f of SOUND_FX) { assert.match(f.id, /^[a-z-]+$/); assert.ok(f.use && SOUND_GROUPS.some(g => g[0] === f.group), f.id); }
  for (const g of SOUND_GROUPS) assert.ok(SOUND_FX.some(f => f.group === g[0]), g[1]);
});
test("every sound on his short list can now be heard", () => { for (const [name] of SOUNDS) assert.ok(SOUND_FX.some(f => f.name === name), name); });
test("each one is a real sound: right length, loud enough, never clipped, no click at the ends, the same every time", () => {
  const seen = new Set<string>();
  for (const f of SOUND_FX) {
    const w = render(f), [l, r] = w, hash = (a: Float32Array) => createHash("sha1").update(new Uint8Array(a.buffer)).digest("hex");
    assert.equal(l.length, Math.round(f.secs * RATE)); assert.equal(r.length, l.length);
    let peak = 0; for (const a of w) for (const v of a) { assert.ok(Number.isFinite(v), f.id); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak <= 0.9 && peak > 0.3, `${f.id} peaks at ${peak}`);
    for (const a of w) assert.ok(Math.abs(a[0]) < 0.001 && Math.abs(a[a.length - 1]) < 0.001, f.id);
    let mean = 0; for (const v of l) mean += v; assert.ok(Math.abs(mean / l.length) < 0.01, f.id + " leans to one side");
    assert.equal(hash(render(f)[0]), hash(l), f.id); assert.ok(!seen.has(hash(l)), f.id); seen.add(hash(l));
  }
});
test("a bass hit still has something a phone speaker can play", () => {
  for (const id of ["sub-boom", "cinematic-hit", "heavy-punch", "heartbeat"]) {
    const [l] = render(soundFx(id)!); let low = 0, all = 0, had = 0; for (const v of l) { low += (v - low) * (1 - Math.exp(-2 * Math.PI * 200 / RATE)); had += (v - low) ** 2; all += v * v; } assert.ok(had / all > 0.03, `${id} ${had / all}`);
  }
});
test("an edit finds its sound by id with nothing kept on the device", async () => {
  const a = await getAsset(SOUND_ID + "ding"); assert.equal(a?.name, "Ding"); assert.equal(a?.type, "audio/wav"); assert.equal(a!.blob.size, 44 + Math.round(1.3 * RATE) * 4);
  assert.equal(await getAsset(SOUND_ID + "nope"), undefined); assert.equal(String.fromCharCode(...new Uint8Array(await wav(soundFx("ding")!).slice(0, 4).arrayBuffer())), "RIFF");
  for (const f of SOUND_FX) assert.equal(layerProblem({ id: "a", kind: "sfx", start: 0, end: 100, media: SOUND_ID + f.id, gain: startGain(f) }), "");
});
