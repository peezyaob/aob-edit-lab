// Original-footage suggestions and alternatives, using the same synthetic media as reelfx.mjs.
// Serve the dev app on LAB_PORT=5199 after tests/browser/make-media.sh, then run this file.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const host = `http://localhost:${process.env.LAB_PORT || 5199}`, key = "studio.edit.v1.v1.0.r1", T = 120000;
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const button = (p, name) => p.getByRole("button", { name, exact: true });
const saved = p => p.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const waitLayers = (p, count) => p.waitForFunction(([key, count]) => JSON.parse(localStorage.getItem(key)).layers.length === count, [key, count]);
async function open(w, h, local = true) {
  const c = await b.newContext({ viewport: { width: w, height: h }, screen: { width: w, height: h }, hasTouch: w < 900, isMobile: w < 900, reducedMotion: "reduce" });
  const p = await c.newPage(), errors = [], external = [];
  p.on("pageerror", e => errors.push(e.message));
  await p.route("**/*", async r => {
    if (new URL(r.request().url()).origin === host) return r.continue();
    external.push(r.request().url());
    return r.abort();
  });
  await p.addInitScript(([key, T, local]) => {
    localStorage.setItem("studio.editor.mode", "pro");
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      schema: 1, id: "d", videoId: "v1", versionIndex: 0, renderId: "r1",
      base: { kind: local ? "source" : "render", url: location.origin + "/dev/clip.webm", duration: 12 * T, fps: 30, label: "Sample" },
      createdAt: "2026-12-20T00:00:00Z", updatedAt: "2026-12-20T00:00:00Z",
      captions: [{ id: "q", start: .5 * T, end: 2 * T, text: "Check this out." }],
      clips: [{ id: "a", in: 0, out: 4 * T }, { id: "b", in: 6 * T, out: 11 * T }],
      layers: [], markers: [{ id: "beat", t: 7.5 * T, beat: true }], extra: {},
    }));
  }, [key, T, local]);
  await p.goto(host + "/dev/editor.html" + (local ? "?local=1" : ""));
  await p.waitForSelector(".tl-clip");
  return { p, c, errors, external };
}
async function suggestions(p) {
  await button(p, "AI Tools").click();
  await p.getByRole("button", { name: /^Suggest effects/ }).click();
  const dialog = p.getByRole("dialog", { name: "Suggested effects" });
  await dialog.waitFor();
  return dialog;
}
try {
  for (const [w, h] of [[320, 640], [390, 844], [1440, 900]]) {
    const { p, c, errors, external } = await open(w, h);
    const d = await suggestions(p);
    assert.equal(await d.getByRole("button", { name: "Reel effects", exact: true }).getAttribute("aria-pressed"), "true");
    assert.match(await d.getByRole("status", { name: "Effect plan count" }).innerText(), /3 selected.*0 on timeline.*up to 3 total/);
    await d.getByRole("button", { name: "Reel effects", exact: true }).click();
    const openRows = d.locator(".auto li");
    assert.equal(await openRows.count(), 3, "opening, cut and beat are suggested");
    const row = openRows.filter({ hasText: "Slow push in" });
    await row.getByRole("button", { name: /^Change Slow push in/ }).click();
    const select = row.getByRole("combobox", { name: /^Effect style at/ });
    const dims = await select.boundingBox();
    assert.ok(dims && dims.height >= 43.5, "effect styles are easy to tap");
    await select.selectOption("slow-pull");
    assert.ok(await openRows.filter({ hasText: "Slow pull out" }).getByRole("button", { name: /^Change Slow pull out/ }).count(), "alternative changes displayed name");
    await d.getByRole("button", { name: "Standard" }).click();
    await d.getByRole("button", { name: "Reel effects", exact: true }).click();
    assert.ok(await openRows.filter({ hasText: "Slow pull out" }).count(), "the choice survives switching tabs");
    const beat = openRows.filter({ hasText: "Beat pulse" });
    await beat.getByRole("checkbox").uncheck();
    assert.match(await d.getByRole("status", { name: "Effect plan count" }).innerText(), /2 selected/);
    await p.waitForFunction(() => !!document.querySelector(".ed-badge") && document.querySelector(".ed-badge").textContent === "Preview");
    assert.equal((await saved(p)).layers.length, 0, "preview does not save layers");
    await d.getByRole("button", { name: "Close Suggested effects" }).click();
    assert.equal((await saved(p)).layers.length, 0, "closing discards preview");
    await suggestions(p);
    await d.getByRole("button", { name: "Reel effects", exact: true }).click();
    await openRows.filter({ hasText: "Slow push in" }).getByRole("button", { name: /^Change Slow push in/ }).click();
    await d.getByRole("combobox", { name: /^Effect style at/ }).selectOption("slow-pull");
    await openRows.filter({ hasText: "Beat pulse" }).getByRole("checkbox").uncheck();
    await d.getByRole("button", { name: "Apply plan · 2", exact: true }).click();
    await waitLayers(p, 2);
    const layers = (await saved(p)).layers;
    assert.deepEqual(layers.map(l => l.effect), ["slow-pull", "snap-in"]);
    assert.equal(layers[0].start, .5 * T);
    assert.equal(layers[0].end, 2 * T);
    assert.equal(layers[1].start, 4 * T);
    await button(p, "Undo").click();
    await waitLayers(p, 0);
    await suggestions(p);
    await d.getByRole("button", { name: "Best 3", exact: true }).click();
    await d.getByRole("combobox", { name: "Effect type" }).selectOption("light");
    await d.getByRole("combobox", { name: "Recommendation style" }).selectOption("cinematic");
    const ranked = d.getByRole("radiogroup", { name: "Best effect recommendations" });
    assert.equal(await ranked.getByRole("radio").count(), 3);
    await ranked.getByRole("radio", { name: /^Lens streak/ }).check();
    assert.equal((await saved(p)).layers.length, 0);
    await d.getByRole("button", { name: "Add selected effect", exact: true }).click();
    await waitLayers(p, 1);
    assert.equal((await saved(p)).layers[0].effect, "lens-streak");
    await button(p, "Undo").click();
    await waitLayers(p, 0);
    await suggestions(p);
    await d.getByRole("button", { name: "Best 3", exact: true }).click();
    await d.getByRole("button", { name: "Browse all 100 effects" }).click();
    await p.getByRole("dialog", { name: "Add an effect" }).waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(external, [], "the local fixture makes no external requests");
    await c.close();
    console.log(`ok ${w}: select, preview, cancel, accept and undo`);
  }
  const { p, c, errors } = await open(390, 844, false), d = await suggestions(p);
  assert.equal(await d.getByRole("button", { name: "Reel effects", exact: true }).count(), 0, "source effects remain restricted");
  assert.equal(await d.getByRole("button", { name: "Finish polish" }).getAttribute("aria-pressed"), "true");
  assert.match(await d.getByRole("status", { name: "Effect plan count" }).innerText(), /1 selected.*0 color treatments/);
  const original = await saved(p);
  await d.getByRole("button", { name: /^Change Golden hour/ }).click();
  await d.getByRole("combobox", { name: /^Effect style at/ }).selectOption("burgundy-tint");
  assert.match(await d.locator(".auto li").innerText(), /brand tint/);
  assert.equal((await saved(p)).layers.length, 0);
  await d.getByRole("button", { name: "Add finish", exact: true }).click();
  await waitLayers(p, 1);
  assert.equal((await saved(p)).layers[0].effect, "burgundy-tint");
  await button(p, "Undo").click();
  await waitLayers(p, 0);
  await suggestions(p);
  await d.getByRole("button", { name: "Best 3", exact: true }).click();
  assert.equal(await d.getByRole("combobox", { name: "Effect type" }).count(), 0);
  const best = d.getByRole("radiogroup", { name: "Best effect recommendations" });
  assert.equal(await best.getByRole("radio").count(), 3);
  await best.getByRole("radio", { name: /^Night blue/ }).check();
  assert.equal((await saved(p)).layers.length, 0);
  await d.getByRole("button", { name: "Add selected effect" }).click();
  await waitLayers(p, 1);
  const finished = await saved(p);
  assert.equal(finished.layers[0].effect, "night-blue");
  assert.deepEqual(finished.base, original.base);
  assert.deepEqual(finished.clips, original.clips);
  assert.deepEqual(finished.captions, original.captions);
  await button(p, "Undo").click();
  await waitLayers(p, 0);
  assert.deepEqual(errors, []);
  await c.close();
  console.log("ok finished version restrictions");
} finally { await b.close(); }

