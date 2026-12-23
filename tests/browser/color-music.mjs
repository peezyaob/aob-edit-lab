// Drives the color lab and the music video tools with touch in Chromium. Needs the same dev server and media as export.mjs.
// Run: node tests/browser/color-music.mjs [folder for screenshots]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2], dir = mkdtempSync(join(tmpdir(), "cm-")), T = 120000; let bad = 0;
const ok = (n, pass, got) => { console.log(`${pass ? "ok  " : "FAIL"} ${n}${pass ? "" : "  got " + JSON.stringify(got)}`); if (!pass) bad++; };
const cube = (n, f) => { const o = [`LUT_3D_SIZE ${n}`]; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) o.push(f(r / (n - 1), g / (n - 1), b / (n - 1)).join(" ")); return Buffer.from(o.join("\n")); };
const SWAP = cube(9, (r, g, b) => [b, g, r]), file = (name, buffer, mimeType = "application/octet-stream") => ({ name, mimeType, buffer });
const ff = (name, ...a) => { const f = join(dir, name); execFileSync("ffmpeg", ["-v", "error", ...a, f]); return readFileSync(f); };
const NOISE = ["-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*(200+90*sin(1.7*t)+60*sin(0.31*t*t))*t)+0.3*sin(2*PI*(500+200*sin(0.9*t+1))*t)*exp(-9*mod(t,0.5))':d=12:s=44100"]; // never repeats
const TUNE = ff("tune.wav", ...NOISE, "-ac", "1"), TAKE = ff("take.webm", "-f", "lavfi", "-i", "color=0xC8B428:s=360x480:r=30:d=6", ...NOISE, "-filter_complex", "[1]atrim=2.5:8.5,asetpts=PTS-STARTPTS,volume=0.5[a]", "-map", "0:v", "-map", "[a]", "-c:v", "libvpx", "-b:v", "500k", "-c:a", "libopus");
const HUM = ff("hum.webm", "-f", "lavfi", "-i", "color=0x8228A0:s=480x360:r=30:d=5", "-f", "lavfi", "-i", "sine=f=1200:d=5", "-c:v", "libvpx", "-b:v", "500k", "-c:a", "libopus");
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const open = async (w, h) => { const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, reducedMotion: "reduce" }), p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on("pageerror", e => ok("no page errors", false, e.message)); p.on("request", q => { if (!/^(blob:|data:|http:\/\/localhost)/.test(q.url())) ok("asked the internet for " + q.url(), false); });
  await p.goto(`http://localhost:${process.env.LAB_PORT || 5199}/dev/editor.html`); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(600); return p; };
const tap = (p, name) => p.getByRole("button", { name, exact: true }).first().click(), radio = (p, name) => p.getByRole("radio", { name, exact: true }).first().click();
const draft = async p => { await p.waitForTimeout(280); return JSON.parse(await p.evaluate(() => localStorage.getItem("studio.edit.v1.v1.0.r1"))); };
const pixel = p => p.evaluate(() => { const c = document.querySelector(".ws-frame canvas"); return [...c.getContext("2d").getImageData(c.width / 2, c.height * .2, 1, 1).data].slice(0, 3); });
const tight = p => p.evaluate(() => { const over = document.documentElement.scrollWidth > innerWidth, small = [...document.querySelectorAll(".ws button,.ws [role=slider],.ws label:has(input[type=checkbox])")].filter(e => { const r = e.getBoundingClientRect(); return r.width && e.checkVisibility() && !e.closest(".cues") && (r.width < 43.5 || r.height < 43.5); }).map(e => e.getAttribute("aria-label") || e.textContent), sheet = document.querySelector(".sheet"); const wide = sheet && [...sheet.querySelectorAll("*")].some(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === "auto" && !e.closest(".tabs6")); return { over, small, wide }; });
const shot = async (p, n) => { if (out) await p.screenshot({ path: `${out}/${n}.png` }); };
const pick = (p, i, f) => p.locator("input[type=file]").nth(i).setInputFiles(f);

async function color() {
  const p = await open(390, 844), was = await pixel(p); await tap(p, "Color"); const seen = [];
  await p.waitForTimeout(400); const lit = await p.evaluate(() => { const c = document.querySelector(".scope-box canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 60) n++; return n; }); ok("the waveform draws this frame's light", lit > 50, lit);
  await radio(p, "Curve"); const dot = p.getByRole("slider", { name: "Shadows, all" }); await dot.evaluate(e => e.scrollIntoView({ block: "center" })); await p.waitForTimeout(150); const r = await dot.boundingBox(), c = await p.context().newCDPSession(p), at = (type, y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: r.x + r.width / 2, y }] });
  await at("touchStart", r.y + r.height * .75); for (let y = .7; y >= .4; y -= .05) { await at("touchMove", r.y + r.height * y); await p.waitForTimeout(16); } await at("touchEnd"); let d = await draft(p);
  ok("dragging a curve point lifts the shadows on the picture", d.clips[0].fx.curve.m[1] > .5 && (await pixel(p))[1] > was[1] + 40, [d.clips[0].fx, await pixel(p), was]); seen.push(await tight(p)); await shot(p, "color-curve");
  const before = p.getByRole("button", { name: "Hold to see before" }); await before.evaluate(e => e.scrollIntoView({ block: "center" })); await p.waitForTimeout(150); const g = await before.boundingBox(); await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: g.x + 20, y: g.y + 20 }] }); await p.waitForTimeout(200); const flat = await pixel(p); await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await p.waitForTimeout(200);
  ok("holding shows the picture without color, letting go brings it back", flat.every((v, i) => Math.abs(v - was[i]) < 4) && (await pixel(p))[1] > was[1] + 40, [flat, was]);
  await tap(p, "Undo"); d = await draft(p); ok("the whole drag is one undo", !d.clips[0].fx?.curve, d.clips[0].fx); await tap(p, "Redo");
  await radio(p, "Balance"); const pad = p.getByRole("slider", { name: "Shadows color" }); await pad.focus(); for (let i = 0; i < 5; i++) await p.keyboard.press("ArrowLeft"); d = await draft(p); ok("the balance pad works from the keyboard", Math.abs(d.clips[0].fx.tone.s.x + .2) < .01, d.clips[0].fx.tone); seen.push(await tight(p)); await shot(p, "color-balance");
  await radio(p, "LUT"); const lut = p.locator(".lab input[type=file]"); await lut.setInputFiles(file("broken.cube", SWAP.subarray(0, 2000))); await p.waitForSelector(".lab .warn"); ok("a cut-off file is refused in plain words", /cut short|can't be read/.test(await p.locator(".lab .warn").textContent()));
  await lut.setInputFiles(file("photo.jpg", Buffer.from([255, 216, 255, 0, 1, 2]))); await p.waitForTimeout(300); ok("a file that isn't a LUT is refused", await p.locator(".lab .warn").count() === 1 && !(await draft(p)).clips[0].fx.lut);
  await lut.setInputFiles(file("Swap.cube", SWAP)); await p.getByRole("slider", { name: "LUT strength" }).waitFor(); await p.waitForTimeout(500); const swapped = await pixel(p); ok("a good one goes on the picture", swapped[2] > swapped[0] + 40, swapped); seen.push(await tight(p)); await shot(p, "color-lut");
  // Copy to another clip, save a look, wear it, delete it.
  await tap(p, "Copy color"); await radio(p, "Looks"); await p.getByLabel("Name for this look").fill("Swap night"); await tap(p, "Save look"); await p.waitForSelector(".looks li"); seen.push(await tight(p)); await shot(p, "color-looks");
  await tap(p, "Strong black and white"); d = await draft(p); ok("a ready-made look replaces the color, LUT included", d.clips[0].fx.look === "mono" && !d.clips[0].fx.lut, d.clips[0].fx);
  await tap(p, "Paste color"); d = await draft(p); ok("paste brings the copied color back", d.clips[0].fx.lut?.name === "Swap.cube" && !d.clips[0].fx.look && !!d.clips[0].fx.curve, d.clips[0].fx);
  await tap(p, "Delete Swap night"); await tap(p, "Tap again to delete Swap night"); ok("a saved look takes two taps to delete", await p.locator(".looks li").count() === 0);
  // Gone from the phone: say so, block the save, and take the same file back.
  await p.evaluate(() => new Promise((y, n) => { const r = indexedDB.open("studio-media"); r.onsuccess = () => { const t = r.result.transaction("files", "readwrite"); t.objectStore("files").clear(); t.oncomplete = () => { r.result.close(); y(); }; t.onerror = n; }; })); await p.reload(); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(800);
  ok("a missing LUT is named", /Swap\.cube/.test(await p.locator("[role=alert]").first().textContent())); await tap(p, "Color"); await radio(p, "LUT"); await p.getByText("isn't on this device").waitFor(); await shot(p, "color-missing");
  await p.locator(".lab input[type=file]").setInputFiles(file("Swap.cube", SWAP)); await p.getByText("isn't on this device").waitFor({ state: "detached" }); await p.waitForTimeout(600); ok("importing it again brings the color back", (await pixel(p))[2] > (await pixel(p))[0] + 40, await pixel(p));
  ok("color sheets fit at 390 with 44px targets", seen.every(s => !s.over && !s.small.length && !s.wide), seen); await p.context().close();
}
async function music() {
  const p = await open(390, 844), seen = []; await tap(p, "Music video"); seen.push(await tight(p)); await shot(p, "music-start");
  await p.locator(".mv input[type=file]").first().setInputFiles(file("tune.wav", TUNE, "audio/wav")); await p.getByText("Master track, 12.0 s, the whole song").waitFor(); let d = await draft(p); const song = JSON.stringify(d.layers[0]); ok("the song becomes the master track", d.layers[0].master && d.layers[0].end === 12 * T, d.layers);
  await p.locator(".mv input[type=file]").nth(1).setInputFiles([file("take.webm", TAKE, "video/webm"), file("notes.txt", Buffer.from("hi"), "text/plain"), file("hum.webm", HUM, "video/webm")]); await p.locator(".mv-files li").nth(2).waitFor(); d = await draft(p);
  ok("two clips come in together, and the file that isn't a video is named", d.clips.length === 3 && /notes\.txt/.test(await p.locator(".mv .warn").last().textContent()), d.clips);
  await p.getByText("s past the song").waitFor(); ok("footage past the song is pointed out", true); await shot(p, "music-clips"); seen.push(await tight(p));
  const row = i => p.locator(".mv-files li").nth(i); await row(1).getByRole("button", { name: "Line up with the song" }).click(); seen.push(await tight(p)); await row(1).getByRole("button", { name: "Line it up by its sound" }).click(); await p.getByText("Lined up by sound").first().waitFor({ timeout: 20000 }); d = await draft(p); const id = d.clips[1].media;
  ok("a take of the song lines up by its sound (within 20 ms)", Math.abs(d.sync[id] / T + 2.5) < .02, d.sync); await row(1).getByRole("button", { name: "Show the picture 33 milliseconds later" }).click(); let e = await draft(p);
  ok("a nudge moves the picture by that much and leaves the song alone", d.sync[id] - e.sync[id] === Math.round(.033 * T) && JSON.stringify(e.layers[0]) === song, [d.sync, e.sync]); await shot(p, "music-lineup");
  await row(1).getByRole("button", { name: "Line up with the song" }).click(); await row(2).getByRole("button", { name: "Line up with the song" }).click(); await row(2).getByRole("button", { name: "Line it up by its sound" }).click(); await p.getByText("Not sure where this one goes").waitFor({ timeout: 20000 }); d = await draft(p); ok("a clip without the song in it isn't guessed at", d.sync[d.clips[2].media] === undefined, d.sync);
  await p.getByRole("radio", { name: "Clip sound off" }).click(); ok("one switch mutes every clip's own sound", (await draft(p)).clips.every(c => c.fx?.mute)); await tap(p, "Find the beats"); await p.getByText("beats marked").first().waitFor(); await p.getByRole("radio", { name: "Every 2", exact: true }).click(); seen.push(await tight(p)); await shot(p, "music-beats"); const old = await draft(p);
  await p.getByRole("button", { name: /^Cut into \d+ on the beat$/ }).click(); d = await draft(p); let at = 0; const marks = d.markers.filter(m => m.beat).map(m => m.t), cuts = d.clips.map(c => (at += c.out - c.in)); ok("cutting on the beat fills the song exactly, with every cut on a mark", at === 12 * T && new Set(d.clips.map(c => c.media || "")).size === 3 && cuts.slice(0, -1).filter(c => marks.includes(c)).length >= cuts.length - 3, [at, cuts, marks]);
  ok("the song and its place never changed", JSON.stringify(d.layers[0]) === song); await tap(p, "Close Music video"); await p.waitForTimeout(1500); await shot(p, "music-cut"); await tap(p, "Undo"); e = await draft(p); ok("one undo brings the old cut back", JSON.stringify(e.clips) === JSON.stringify(old.clips));
  // Ordinary edits leave the master alone.
  await p.locator(".tl-clip").first().click(); await tap(p, "Delete"); e = await draft(p); ok("deleting footage doesn't move or shorten the song", JSON.stringify(e.layers[0]) === song && e.clips.length === 2, e.layers); await tap(p, "Undo");
  await p.locator(".tl-item").first().click(); ok("the master track has no trim handles and no split", await p.locator(".tl-item .tl-edge").count() === 0 && await p.getByRole("button", { name: "Split", exact: true }).count() === 0); await shot(p, "music-master");
  await tap(p, "Play"); await p.waitForTimeout(1500); await tap(p, "Pause"); const t = await p.locator(".ws-time b").textContent(); ok("it plays", parseFloat(t.split(":")[1]) > .8, t);
  ok("music sheets fit at 390 with 44px targets", seen.every(s => !s.over && !s.small.length && !s.wide), seen); await p.context().close();
}
async function fits(w, h) {
  const p = await open(w, h), seen = []; await tap(p, "Color"); for (const t of ["Looks", "Sliders", "Curve", "Balance", "LUT"]) { await radio(p, t); await p.waitForTimeout(60); seen.push([t, await tight(p)]); if (t === "Balance") await shot(p, `color-${w}`); }
  await p.evaluate(() => document.querySelector(".sheet [aria-label^=Close]").click()); if (await p.locator(".tool.back").count()) await p.locator(".tool.back").click(); await tap(p, "Music video"); await p.locator(".mv input[type=file]").first().setInputFiles(file("tune.wav", TUNE, "audio/wav")); await p.getByText("Master track, 12.0 s").waitFor(); await p.getByRole("button", { name: "Line up with the song" }).click(); await tap(p, "Use part of the song"); seen.push(["Music", await tight(p)]); await shot(p, `music-${w}`);
  ok(`${w}x${h}: nothing spills sideways and controls are 44px`, seen.every(([, s]) => !s.over && !s.small.length && !s.wide), seen.filter(([, s]) => s.over || s.small.length || s.wide)); await p.context().close();
}
async function simple() {
  const p = await open(375, 667); await tap(p, "Simple"); ok("Simple mode adds only Add clips", await p.getByRole("button", { name: "Add clips", exact: true }).count() === 1 && await p.getByRole("button", { name: "Music video", exact: true }).count() === 0);
  await p.locator(".tl-clip").first().click(); await tap(p, "Color"); ok("Simple color is looks and sliders, no scopes or curves", await p.locator(".scope-box").count() === 0 && await p.getByRole("radio", { name: "Curve", exact: true }).count() === 0 && await p.getByRole("button", { name: "Warm skin" }).count() === 1); await tap(p, "Warm skin"); ok("a look lands on the clip", !!(await draft(p)).clips[0].fx.tone?.h); const s = await tight(p); ok("Simple color fits", !s.over && !s.small.length, s); await shot(p, "color-simple"); await p.context().close();
}
for (const f of [color, music, simple]) try { await f(); } catch (e) { const pages = b.contexts().flatMap(c => c.pages()), last = pages[pages.length - 1]; if (last) { console.log("said:", await last.locator(".ws [role=alert], .ws [role=status]").allTextContents()); await shot(last, "failed-" + f.name); await last.context().close(); } ok(f.name + " ran to the end", false, e.message.slice(0, 500)); }
try { await Promise.all([fits(320, 568), fits(768, 1024)]); await Promise.all([fits(1024, 768), fits(1440, 900)]); } catch (e) { ok("sizes ran to the end", false, e.message.slice(0, 500)); }
await b.close(); console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
