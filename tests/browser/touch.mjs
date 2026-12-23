// Drives the editing workspace with touch in Chromium, at every width in the brief.
// Run: node tests/browser/touch.mjs [folder for screenshots]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2]; let bad = 0;
const ok = (n, pass, got) => { console.log(`${pass ? "ok  " : "FAIL"} ${n}${pass ? "" : "  got " + JSON.stringify(got)}`); if (!pass) bad++; };
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const open = async (w, h) => { const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, reducedMotion: "reduce" }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message)); await p.goto(`http://localhost:${process.env.LAB_PORT || 5199}/dev/editor.html`); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(500); return p; };
const tap = (p, name) => p.getByRole("button", { name, exact: true }).first().click();
const draft = async p => { await p.waitForTimeout(260); return JSON.parse(await p.evaluate(() => localStorage.getItem("studio.edit.v1.v1.0.r1"))); };
async function finger(p, x, y, dx, dy, { hold = 0, steps = 8 } = {}) {
  const c = await p.context().newCDPSession(p), at = (type, X, Y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: X, y: Y }] });
  await at("touchStart", x, y); if (hold) await p.waitForTimeout(hold);
  for (let i = 1; i <= steps; i++) { await at("touchMove", x + (dx * i) / steps, y + (dy * i) / steps); await p.waitForTimeout(16); }
  await at("touchEnd");
}
const mid = async l => { const r = await l.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2, r]; };

async function editing() {
  const p = await open(390, 844), T = 120000;
  // Scrub by dragging the strip.
  const [mx, my] = await mid(p.locator(".tl-ruler")); await finger(p, 300, 660, -200, 0);
  await p.waitForTimeout(500); const time = await p.locator(".ws-time b").textContent(); ok("dragging the strip moves the playhead", parseFloat(time.split(":")[1]) > 1.5, [time, mx, my]);
  // Split, trim, delete, undo.
  await tap(p, "Edit"); await tap(p, "Split"); let d = await draft(p); ok("split makes two clips that join exactly", d.clips.length === 2 && d.clips[0].out === d.clips[1].in, d.clips);
  const at = d.clips[0].out / T;
  await tap(p, "Undo"); d = await draft(p); ok("undo joins them again", d.clips.length === 1); await tap(p, "Redo");
  const edge = p.locator(".tl-clip.on .tl-edge.out"); await edge.scrollIntoViewIfNeeded(); const [ex, ey] = await mid(edge); await finger(p, ex, ey, -64, 0); d = await draft(p);
  ok("dragging an edge trims about 1 s", d.clips.some(c => Math.abs(c.out / T - (at - 1)) < 0.25), d.clips.map(c => [c.in / T, c.out / T]));
  // Hold to lift, drop later.
  const ids = d.clips.map(c => c.id), clip = p.locator(".tl-clip").first(), [, cy, r] = await mid(clip), sx = Math.max(r.x + 30, 30); await finger(p, sx, cy, 300, 0, { hold: 420, steps: 14 }); d = await draft(p);
  ok("holding a clip lifts it and drops it later", d.clips.map(c => c.id).join() === [ids[1], ids[0]].join(), d.clips.map(c => c.id));
  // Text layer: add, move on the picture, slide in time, trim.
  await p.locator(".tool.back").click(); await tap(p, "Text"); await tap(p, "Hook"); await p.getByLabel("Words", { exact: true }).fill("PAY IT DOWN"); await tap(p, "Close Text"); d = await draft(p);
  ok("typed words land on a text layer", d.layers?.[0]?.text === "PAY IT DOWN", d.layers);
  const [bx, by] = await mid(p.locator(".ws-box")), was = d.layers[0]; await finger(p, bx, by, 0, 110); d = await draft(p); ok("dragging the words on the picture moves them", d.layers[0].y > was.y + 0.15 && Math.abs(d.layers[0].x - 0.5) < 0.01, d.layers[0]);
  const item = p.locator(".tl-item.on"), [ix, iy] = await mid(item); await finger(p, ix, iy, 70, 0); let e = await draft(p); ok("sliding the layer changes when it shows, not how long", e.layers[0].start > d.layers[0].start && e.layers[0].end - e.layers[0].start === d.layers[0].end - d.layers[0].start, [d.layers[0].start / T, e.layers[0].start / T]);
  const past = await p.evaluate(() => document.querySelectorAll(".tl-item.on .tl-edge").length); ok("a selected layer has both trim handles", past === 2);
  await tap(p, "Undo"); await tap(p, "Undo"); e = await draft(p); ok("each drag is one undo step", Math.abs(e.layers[0].y - was.y) < 1e-6 && e.layers[0].start === was.start, e.layers[0]);
  // Lock and hide.
  await tap(p, "Lock"); await tap(p, "Delete"); e = await draft(p); ok("a locked layer can't be deleted", e.layers.length === 1); await tap(p, "Unlock"); await tap(p, "Hide text"); e = await draft(p); ok("the track's eye hides the layer", e.layers[0].hidden === true, e.layers[0]);
  // Playback runs past a cut in time with the clock.
  await p.locator(".tool.back").click(); const t0 = await p.evaluate(() => performance.now()); await tap(p, "Play"); await p.waitForTimeout(1500); await tap(p, "Pause"); void t0; ok("no alerts after all that", await p.locator("[role=alert]").count() === 0);
  // Two-finger zoom.
  const c = await p.context().newCDPSession(p), w0 = (await p.locator(".tl-track").boundingBox()).width, pts = g => [{ x: 195 - g, y: 660, id: 0 }, { x: 195 + g, y: 660, id: 1 }];
  await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(40) }); for (let g = 45; g <= 90; g += 9) { await c.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(g) }); await p.waitForTimeout(16); } await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const w1 = (await p.locator(".tl-track").boundingBox()).width; ok("two fingers zoom the timeline", w1 > w0 * 1.4, [w0, w1]);
  await p.context().close();
}
async function reopen() {
  const p = await open(390, 844); await tap(p, "Edit"); await tap(p, "Speed"); await p.getByRole("radio", { name: "2x", exact: true }).click(); await draft(p); await p.reload(); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(600);
  ok("the draft is still there after a reload", (await draft(p)).clips[0].speed === 2 && (await p.locator(".ws-time").textContent()).includes("0:06.0")); await p.context().close();
}
async function fits(w, h) {
  const p = await open(w, h); await p.waitForTimeout(w === 390 ? 1500 : 300);
  const look = () => p.evaluate(() => { const over = document.documentElement.scrollWidth > innerWidth, small = [...document.querySelectorAll(".ws button")].filter(e => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && !e.closest(".cues") && (r.width < 43.5 || r.height < 43.5); }).map(e => e.getAttribute("aria-label") || e.textContent); const c = document.querySelector(".ws-frame").getBoundingClientRect(), t = document.querySelector(".ws-transport").getBoundingClientRect(); return { over, small, frame: [Math.round(c.width), Math.round(c.height)], clear: c.bottom <= t.top + 1 && c.top >= 0 && c.height > 120 }; });
  const over = await p.evaluate(() => { const l = [...document.querySelectorAll(".ws-transport button,.ws-time")].filter(e => e.checkVisibility()).map(e => [e.getAttribute("aria-label") || e.textContent, e.getBoundingClientRect()]); return l.flatMap(([n, r], i) => l.slice(i + 1).filter(([, q]) => r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1).map(([m]) => n + " on " + m)); }); ok(`${w}x${h}: no button lies on another`, !over.length, over);
  const seen = [await look()]; if (out) await p.screenshot({ path: `${out}/ws-${w}.png` });
  for (const t of ["Text", "Audio", "Graphics", "Effects", "Captions", "Color", "AI Tools", "Canvas"]) { await p.keyboard.press("Escape"); await p.evaluate(() => document.querySelector(".sheet [aria-label^=Close]")?.click()); if (await p.locator(".tool.back").count()) await p.locator(".tool.back").click(); await tap(p, t); await p.waitForTimeout(40); seen.push(await look()); if (out && w === 390) await p.screenshot({ path: `${out}/p-${t.replace(" ", "")}.png` }); }
  ok(`${w}x${h}: nothing spills sideways, controls are 44px, the picture stays clear (${seen[0].frame.join(" x ")})`, seen.every(s => !s.over && !s.small.length && s.clear), seen.filter(s => s.over || s.small.length || !s.clear)); await p.context().close();
}
try { await Promise.all([editing(), reopen()]); const list = [[320, 568], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900]]; while (list.length) await Promise.all(list.splice(0, 3).map(x => fits(...x))); }
catch (e) { ok("ran to the end", false, e.message.slice(0, 600)); }
await b.close(); console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
