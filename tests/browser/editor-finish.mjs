// Dissolves, speed curves, suggested effects, opening at a moment, the AI clip and saved looks, by touch.
// Run: node tests/browser/editor-finish.mjs [folder for screenshots]. Needs the same server and media as export.mjs.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2], HOST = `http://localhost:${process.env.LAB_PORT || 5199}`, KEY = "studio.edit.v1.v1.0.r1", T = 120000;
let bad = 0; const ok = (n, pass, got) => { console.log(`${pass ? "ok  " : "FAIL"} ${n}${pass ? "" : "  got " + JSON.stringify(got)}`); if (!pass) bad++; };
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
async function open(w, h, { q = "", clips, more = {}, mode = "pro", looks, init } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, reducedMotion: "reduce" }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.addInitScript(([key, clips, more, mode, looks, T]) => {
    localStorage.setItem("studio.editor.mode", mode); if (looks) localStorage.setItem("studio.color.looks.v1", JSON.stringify(looks));
    if (clips && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ schema: 1, id: "d", videoId: "v1", versionIndex: 0, renderId: "r1", base: { kind: "render", url: location.origin + "/dev/clip.webm", duration: 12 * T, fps: 30, label: "S" }, createdAt: "2026-12-20T00:00:00Z", updatedAt: "2026-12-20T00:00:00Z", captions: [], clips, ...more }));
  }, [KEY, clips, more, mode, looks, T]);
  if (init) await p.addInitScript(init);
  await p.goto(`${HOST}/dev/editor.html${q}`); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(700); return p;
}
const btn = (p, name) => p.getByRole("button", { name, exact: true }).first(), tap = (p, n) => btn(p, n).click(), radio = (p, n) => p.getByRole("radio", { name: n, exact: true }).first();
const draft = async p => { await p.waitForTimeout(300); return JSON.parse(await p.evaluate(k => localStorage.getItem(k), KEY)); };
const now = async p => parseFloat((await p.locator(".ws-time b").textContent()).split(":")[1]), toast = p => p.locator(".ws-toast").allTextContents().then(x => x.join(" "));
const spot = p => p.evaluate(() => { const c = document.querySelector(".ws-frame canvas"); return [...c.getContext("2d").getImageData(c.width / 2, c.height / 5, 1, 1).data].slice(0, 3); });
/** Nothing runs off the screen, every target is 44px and no text is under 12px. */
async function fits(p, name) {
  const r = await p.evaluate(() => { const root = document.querySelector(".sheet") || document.querySelector(".ws-stretch"), seen = e => { const r = e.getBoundingClientRect(); return r.width && r.height; };
    return { wide: document.documentElement.scrollWidth - screen.width, small: [...root.querySelectorAll("button,input[type=checkbox]")].filter(seen).map(e => { const r = (e.closest("label") || e).getBoundingClientRect(); return [e.getAttribute("aria-label") || e.textContent || e.type, Math.round(r.width), Math.round(r.height)]; }).filter(x => x[1] < 43.5 || x[2] < 43.5),
      tiny: [...root.querySelectorAll("*")].filter(e => seen(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map(e => e.textContent.slice(0, 30)), off: [...root.querySelectorAll("button,p,b,small,output")].filter(e => seen(e) && !e.closest(".seg,[role=radiogroup],[role=tablist]") && e.getBoundingClientRect().right > screen.width + 1).map(e => e.textContent.slice(0, 30)) }; });
  ok(`${name}: fits, 44px targets, readable text`, r.wide <= 0 && !r.small.length && !r.tiny.length && !r.off.length, r); if (out) await p.screenshot({ path: `${out}/${name.replace(/\W+/g, "-")}.png` });
}
const two = [{ id: "a", in: T, out: 3 * T }, { id: "b", in: 5 * T, out: 7 * T }], near = (c, w, t = 30) => c.every((v, i) => Math.abs(v - w[i]) <= t);

for (const w of [320, 390, 1440]) {
  const p = await open(w, w === 320 ? 640 : 844, { clips: two }); await tap(p, "Transitions"); await radio(p, "Dissolve").click(); let d = await draft(p);
  ok(`${w}: Dissolve sets half a second and moves nothing`, d.clips[1].dissolve === T / 2 && d.clips.map(c => [c.in, c.out]).join() === two.map(c => [c.in, c.out]).join(), d.clips); await fits(p, `${w} dissolve`);
  await radio(p, "Flash").click(); d = await draft(p); ok(`${w}: another transition takes its place`, d.clips[1].into === "flash" && !d.clips[1].dissolve, d.clips[1]);
  await btn(p, "Close Edit").or(p.locator(".sheet [aria-label^=Close]")).first().click(); await tap(p, "Speed"); await tap(p, "Slow in the middle"); d = await draft(p); ok(`${w}: a ready-made speed curve`, d.clips.some(c => c.ramp?.length === 6), d.clips); await fits(p, `${w} speed curve`); await p.context().close();

  const s = await open(w, w === 320 ? 640 : 844, { clips: two, more: { captions: [{ id: "q", start: 1 * T, end: 3 * T, text: "It cost me 500 dollars" }] } }); await tap(s, "AI Tools"); await s.getByText("Suggest effects", { exact: true }).click(); await s.locator(".auto li").first().waitFor();
  await s.locator(".auto .ed-icon").first().click(); await fits(s, `${w} suggestions`); await s.context().close();
}
{ // the preview shows the same dissolve the file gets
  const p = await open(390, 844, { clips: [two[0], { ...two[1], dissolve: T }], more: { extra: { playhead: 2 * T }, playhead: 2 * T } }), v = await spot(p); ok("preview: halfway through a dissolve, paused, both clips show", v[0] > 90 && v[0] < 165 && v[1] > 75 && v[1] < 135, [v, await now(p)]);
  await p.evaluate(() => { const c = document.querySelector(".ws-frame canvas"); window.seen = []; const go = () => { window.seen.push([document.querySelector(".ws-time b").textContent, ...c.getContext("2d").getImageData(c.width / 2, c.height / 5, 1, 1).data].slice(0, 3)); window.r = requestAnimationFrame(go); }; go(); });
  await btn(p, "Back").waitFor(); await p.locator(".tl-ruler").waitFor(); await tap(p, "Play"); await p.waitForTimeout(1500); const r = await p.evaluate(() => window.seen.map(x => x[1])); ok("preview: playing on, red fades out and never jumps back", r.at(-1) < 70 && r.every((x, i) => !i || x <= r[i - 1] + 12), r.filter((_, i) => i % 6 === 0)); await p.context().close();
}
{ // the reasons a dissolve can't be had, or is shorter
  const p = await open(390, 844, { clips: [{ id: "a", in: 8 * T, out: 12 * T }, { id: "b", in: 0, out: 4 * T }] }); await tap(p, "Transitions"); ok("dissolve: off, with the reason, when there's no spare footage", await radio(p, "Dissolve").isDisabled() && /no spare footage/.test(await p.locator(".sheet").textContent()), await p.locator(".sheet").textContent()); await p.context().close();
  const q = await open(390, 844, { clips: [{ id: "a", in: 8 * T, out: 12 * T }, { id: "b", in: 0.3 * T, out: 4 * T, dissolve: T }] }); await tap(q, "Transitions"); ok("dissolve: says how much there really is", /only 0\.3 s of spare footage/.test(await q.locator(".sheet").textContent()), await q.locator(".sheet").textContent()); await q.context().close();
}
{ // a short clip holds it back, and the sheet doesn't blame the footage
  const p = await open(390, 844, { clips: [{ id: "a", in: T, out: 3 * T }, { id: "b", in: 5 * T, out: 5.4 * T, dissolve: 2 * T }, { id: "c", in: 8 * T, out: 9 * T }] }); await p.locator(".tl-clip").nth(1).click(); await p.locator(".ws-tools").getByRole("button", { name: "Done with this clip" }).click(); await tap(p, "Transitions"); const text = await p.locator(".sheet").textContent();
  ok("dissolve: says when a short clip holds it back", /at most half of a clip, so it lasts 1\.2 s/.test(text) && !/spare footage at this cut/.test(text), text); await fits(p, "390 short clip dissolve"); await p.context().close();
}
{ // an iPhone loads no picture until a file is moved: the second clip of a dissolve must still show before the first tap on Play
  const init = () => { const M = HTMLMediaElement.prototype, r = Object.getOwnPropertyDescriptor(M, "readyState"), c = Object.getOwnPropertyDescriptor(M, "currentTime"), moved = new WeakSet();
    Object.defineProperty(M, "currentTime", { ...c, set(v) { moved.add(this); c.set.call(this, v); } }); Object.defineProperty(M, "readyState", { ...r, get() { const n = r.get.call(this); return moved.has(this) ? n : Math.min(1, n); } }); };
  const p = await open(390, 844, { init, clips: [two[0], { ...two[1], dissolve: T }], more: { extra: { playhead: 2 * T }, playhead: 2 * T } }), v = await spot(p); ok("preview: a dissolve shows on a phone that loads nothing by itself", v[0] > 90 && v[0] < 165 && v[1] > 75 && v[1] < 135, v); await p.context().close();
}
{ // curve points, and Simple mode without them
  const p = await open(390, 844, { clips: [{ id: "a", in: 0, out: 10 * T }] }); await tap(p, "Speed"); await tap(p, "Ramp up"); let d = await draft(p); const was = d.clips[0].ramp;
  await radio(p, "End").click(); await p.getByLabel("Speed here").focus(); await p.keyboard.press("ArrowRight"); await p.keyboard.press("ArrowRight"); d = await draft(p); ok("curve: a point's speed changes, the others stay", d.clips[0].ramp.at(-1).v === 2.1 && d.clips[0].ramp[1].v === was[1].v, d.clips[0].ramp);
  await p.locator(".pace").getByText("Add a point").click(); d = await draft(p); const n = d.clips[0].ramp.length; await tap(p, "Remove this point"); d = await draft(p); ok("curve: points can be added and removed", n === 5 && d.clips[0].ramp.length === 4, [n, d.clips[0].ramp.length]);
  ok("curve: the sheet says the sound is muted while it changes", /own sound is muted/.test(await p.locator(".sheet").textContent())); await radio(p, "1x").click(); d = await draft(p); ok("curve: one speed takes it away", !d.clips[0].ramp && !d.clips[0].speed, d.clips[0]); await p.context().close();
  const full = await open(320, 640, { clips: [{ id: "a", in: T, out: 11 * T, ramp: Array.from({ length: 8 }, (_, i) => ({ t: (2 + i) * T, v: 1 + (i % 2) })) }] }); await tap(full, "Speed"); await radio(full, "End").click(); await full.getByLabel("Speed here").focus(); await full.keyboard.press("ArrowRight"); d = await draft(full); ok("curve: a full curve on a clip made longer can still be changed", d.clips[0].ramp.at(-1).v === 2.05, d.clips[0].ramp); await fits(full, "320 full curve"); await full.context().close();
  const s = await open(390, 844, { mode: "simple", clips: [{ id: "a", in: 0, out: 10 * T, ramp: was }] }); ok("simple: no Transitions or Speed on the main row", await btn(s, "Transitions").count() === 0 && await btn(s, "Speed").count() === 0); await tap(s, "Edit"); await tap(s, "Speed"); ok("simple: ready-made curves only, no points", await btn(s, "Ramp up").count() === 1 && await s.locator(".pace").count() === 0); await s.context().close();
}
{ // suggestions: preview, turn off, move, remove, add, one undo
  const s = await open(390, 844, { clips: [{ id: "a", in: 0, out: 4 * T }, { id: "b", in: 5 * T, out: 12 * T }], more: { captions: [{ id: "q", start: 0, end: 1.5 * T, text: "Listen to this" }, { id: "r", start: 8 * T, end: 10 * T, text: "It cost me 500 dollars" }] } }); await tap(s, "AI Tools"); await s.getByText("Suggest effects", { exact: true }).click(); const li = s.locator(".auto li"), n = await li.count(), text = await s.locator(".sheet").textContent();
  ok("suggest: a list, each with a reason, and it says it's rules, not AI", n === 3 && /fixed rules, not AI/.test(text) && (await s.locator(".auto small").allTextContents()).every(x => x.length > 10), text); ok("suggest: nothing is in the edit yet", !(await draft(s)).layers?.length);
  await s.locator(".auto input").first().uncheck(); const at = await li.nth(1).locator("b").textContent(); await li.nth(1).locator(".ed-icon").click(); await tap(s, "0.1 seconds later"); ok("suggest: one can be moved", await li.nth(1).locator("b").textContent() !== at, at); ok("suggest: the button counts what's on", await btn(s, `Add ${n - 1}`).count() === 1);
  await tap(s, `Add ${n - 1}`); let d = await draft(s); ok("suggest: the rest become ordinary layers", d.layers.length === n - 1 && d.layers.every(l => l.kind === "effect"), d.layers); await tap(s, "Undo"); d = await draft(s); ok("suggest: one undo takes them all back", !d.layers?.length, d.layers);
  await tap(s, "AI Tools"); await s.getByText("Suggest effects", { exact: true }).click(); for (let i = 0; i < n; i++) { await li.first().locator(".ed-icon").click(); await tap(s, "Remove"); } ok("suggest: all can be removed", await li.count() === 0); await s.locator(".sheet [aria-label^=Close]").click(); ok("suggest: closing leaves the edit as it was", !(await draft(s)).layers?.length && await btn(s, "Export").isEnabled()); await s.context().close();
}
{ // opening at a moment, a marked stretch, an AI clip
  const p = await open(390, 844, { q: "?at=6", clips: two }); ok("at: the timeline is there too, not at its start", Math.abs(await p.locator(".tl-strip").evaluate(e => e.scrollLeft) - 3 * 64) < 3, await p.locator(".tl-strip").evaluate(e => e.scrollLeft)); ok("at: opens on that moment, wherever the edit has it now", Math.abs(await now(p) - 3) < 0.05, await now(p)); await p.context().close();
  const r = await open(390, 844, { q: "?from=5.5&to=6.5", clips: two }); ok("range: marked, and the playhead is on it", Math.abs(await now(r) - 2.5) < 0.05 && await r.locator(".tl-stretch").count() === 1, await now(r)); await fits(r, "390 marked stretch"); await tap(r, "Cut it out"); let d = await draft(r); ok("range: can be cut out", d.clips.length === 3 && d.clips[1].out === 5.5 * T && d.clips[2].in === 6.5 * T, d.clips); ok("range: then says it's gone", /isn't in the edit/.test(await r.locator(".ws-stretch").textContent())); await tap(r, "Undo"); ok("range: undo brings it back", (await draft(r)).clips.length === 2); await r.context().close();
  for (const q of ["?at=NaN", "?at=-3", "?at=999", "?from=9&to=2", "?from=x&to=y", "?clip=javascript:alert(1)", "?clip="]) { const b = await open(390, 844, { q, clips: two }); ok(`bad value ignored: ${q}`, await now(b) === 0 && await b.locator(".ws-stretch").count() === 0 && await b.locator("[role=alert]").count() === 0, [await now(b)]); await b.context().close(); }
  const c = await open(390, 844, { q: "?from=5.5&to=6.5&clip=/dev/clip.webm", clips: two }); await c.locator(".sheet").waitFor(); await fits(c, "390 AI clip"); ok("clip: nothing is added until asked", !(await draft(c)).layers?.length); await c.getByText("Cover the selected stretch").click(); await c.locator(".tl-item").first().waitFor({ timeout: 15000 }); d = await draft(c); const l = d.layers[0];
  ok("clip: covers the stretch as B-roll, and the footage under it is untouched", l.kind === "broll" && l.start === 2.5 * T && l.end === 3.5 * T && l.name === "Skyline" && d.clips.length === 2 && !d.clips.some(x => x.fx?.mute), [l, d.clips]); ok("clip: says the sound stays", /sound under it stays/.test(await toast(c)), await toast(c));
  await c.waitForTimeout(500); ok("clip: it shows in the preview", near(await spot(c), [200, 55, 45], 40), await spot(c)); await tap(c, "Delete"); ok("clip: it can be deleted", !(await draft(c)).layers?.length); await c.context().close();
  const h = await open(390, 844, { q: "?at=2&clip=/dev/clip.webm", clips: two }); await h.getByText("Put it at the playhead").click(); await h.locator(".tl-item").first().waitFor({ timeout: 15000 }); d = await draft(h); ok("clip: or goes at the playhead", Math.abs(d.layers[0].start / T - 1) < 0.05, d.layers); await h.context().close();
  const slow = await open(390, 844, { q: "?at=2&clip=/dev/clip.webm?slow", clips: two }); let let_go; const held = new Promise(r => { let_go = r; }); await slow.route("**/clip.webm?slow", async q => { await held; await q.continue().catch(() => {}); });
  await slow.getByText("Put it at the playhead").click(); await tap(slow, "Don't add the AI clip"); let_go(); await slow.waitForTimeout(1500); d = await draft(slow); const left = await slow.evaluate(() => new Promise(r => { const q = indexedDB.open("studio-media"); q.onsuccess = () => { if (!q.result.objectStoreNames.length) return r(0); const n = q.result.transaction("files").objectStore("files").count(); n.onsuccess = () => r(n.result); }; }));
  ok("clip: turned down while it loads, it never lands and leaves nothing behind", !d.layers?.length && left === 0, [d.layers, left]); await slow.context().close();
  const x = await open(390, 844, { q: "?clip=/dev/gone.webm", clips: two }); await x.route("**/gone.webm", q => q.fulfill({ status: 404 })); await x.getByText("Put it at the playhead").click(); ok("clip: a dead link says so", /couldn't be loaded/.test(await x.locator(".sheet [role=alert]").textContent())); await x.context().close();
}
{ // saved looks
  const p = await open(320, 640, { clips: two, looks: [{ id: "l1", name: "A warm evening look with a long name", fx: { look: "grade", amount: 1 } }] }); await tap(p, "Color"); const r = p.getByRole("button", { name: /^Rename/ }); if (!await r.count()) for (const t of await p.locator(".sheet [role=radio]").all()) { await t.click(); if (await r.count()) break; }
  await r.scrollIntoViewIfNeeded(); await r.click(); await p.getByLabel(/^New name/).fill("Evening"); await p.getByRole("button", { name: /^Save the new name/ }).click(); ok("looks: renamed", await p.evaluate(() => JSON.parse(localStorage.getItem("studio.color.looks.v1"))[0].name) === "Evening"); await fits(p, "320 looks"); await p.context().close();
}
await b.close(); console.log(bad ? `${bad} failed` : "all passed"); process.exit(bad ? 1 : 0);
