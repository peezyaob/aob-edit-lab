// The 50 sound effects: the Library page, adding one in the editor by touch, taking one from the Library into a video, and the
// sound itself inside a saved file. Run: LAB_PORT=5199 node tests/browser/soundfx.mjs [folder for screenshots]
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { b, dock, failed, ok, open, out, part, PORT } from "./lab.mjs";
const HOST = `http://localhost:${PORT}`, KEY = "studio.edit.v1.v1.0.r1", T = 120000, tiny = sel => { const s = document.querySelector(sel); return { wide: document.documentElement.scrollWidth - innerWidth, small: [...s.querySelectorAll("button,summary,input:not([type=file])")].map(e => { const q = e.getBoundingClientRect(); return [e.getAttribute("aria-label") || e.textContent, Math.round(q.width), Math.round(q.height)]; }).filter(x => x[1] && (x[1] < 43.5 || x[2] < 43.5)) }; };
/** Notes what is played, without needing speakers. */
const spy = () => { window.heard = []; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (this instanceof HTMLAudioElement) heard.push(this); return p.call(this); }; };

for (const [w, h] of [[320, 640], [390, 844], [1440, 900]]) {
  const { p, writes, calls } = await open(w, h); await p.evaluate(spy); await dock(p, "Assets"); await part(p, "Sounds"); await p.waitForSelector(".sfx-list li");
  const r = await p.evaluate(tiny, ".sfx"); ok(`${w}: the page fits, 44px targets`, r.wide <= 0 && !r.small.length, r); if (out) await p.screenshot({ path: `${out}/sounds-${w}.png`, fullPage: true });
  const n = await p.locator(".sfx .lib-tabs small").allInnerTexts(); ok(`${w}: 50 sounds in eight kinds`, n.length === 8 && n.reduce((a, x) => a + Number(x), 0) === 50, n); ok(`${w}: silent until he taps`, await p.evaluate(() => heard.length) === 0);
  await p.getByLabel("Find a sound").fill("money"); await p.locator(".sfx-row", { hasText: "Cha-ching" }).click(); await p.waitForTimeout(250);
  ok(`${w}: a tap plays it and picks it`, await p.evaluate(() => heard.length === 1 && heard[0].duration > 1.2 && !heard[0].paused) && await p.locator(".sfx-now h3").innerText() === "Cha-ching");
  await p.locator(".sfx-row", { hasText: "Coin drop" }).click(); ok(`${w}: one at a time`, await p.evaluate(() => new Set(heard.filter(a => !a.paused)).size) <= 1); await p.locator(".sfx-row", { hasText: "Coin drop" }).click(); ok(`${w}: a second tap stops it`, await p.evaluate(() => heard.every(a => a.paused)));
  await p.getByLabel("Favorite Coin drop").click(); await p.locator(".sfx .lib-tabs button", { hasText: "Saved" }).click(); ok(`${w}: saved ones are kept together`, (await p.locator(".sfx-row b").allInnerTexts()).join() === "Coin drop");
  if (w > 900) { const [d] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Save the sound" }).click()]); ok("it saves as a sound file", d.suggestedFilename() === "Coin drop.wav", d.suggestedFilename()); }
  await p.locator(".sfx-now input[type=file]").setInputFiles("app/dev/clip.webm"); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(600);
  const d = await p.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith("studio.edit.v1.phone-")); return JSON.parse(localStorage.getItem(k)); });
  ok(`${w}: Use it on a video opens the editor with the sound in place`, d.layers?.length === 1 && d.layers[0].media === "sfx:coin-drop" && d.layers[0].start === 0 && !(await p.locator("[role=alert]").count()), d.layers);
  ok(`${w}: nothing was sent anywhere`, !writes.length && !calls.some(a => !["render-status", "source-url", "saved-plan", "fx-list", "fx-prices"].includes(a.action)), [writes, calls]); await p.context().close();
}
async function editor(w, h) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, reducedMotion: "reduce" }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.addInitScript(([key, T]) => { localStorage.setItem("studio.editor.mode", "pro"); if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ schema: 1, id: "d", videoId: "v1", versionIndex: 0, renderId: "r1", base: { kind: "render", url: location.origin + "/dev/clip.webm", duration: 12 * T, fps: 30, width: 360, height: 640 }, canvas: "9:16", clips: [{ id: "a", in: 0, out: 4 * T }], captions: [], layers: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" })); }, [KEY, T]);
  await p.goto(`${HOST}/dev/editor.html`); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(700); await p.evaluate(spy); return p;
}
const draft = async p => { await p.waitForTimeout(350); return JSON.parse(await p.evaluate(k => localStorage.getItem(k), KEY)); };
for (const [w, h] of [[320, 640], [390, 844], [1440, 900]]) {
  const p = await editor(w, h), sheet = async () => { const back = p.locator(".ws-tools .tool.back"); if (await back.count()) await back.click(); await p.getByRole("button", { name: "Audio", exact: true }).first().click(); await p.locator(".sheet .rowbtn", { hasText: "Add a sound effect" }).click(); await p.waitForSelector(".in-sheet .sfx-list li"); };
  await sheet(); const r = await p.evaluate(tiny, ".sheet"); ok(`${w}: the editor's list fits, 44px targets`, r.wide <= 0 && !r.small.length, r); if (out) await p.screenshot({ path: `${out}/sounds-editor-${w}.png` });
  await p.locator(".sheet .lib-tabs button", { hasText: "Hits" }).click(); await p.getByRole("button", { name: "Hear Sub boom" }).click(); await p.waitForTimeout(200); let d = await draft(p); ok(`${w}: hearing one adds nothing`, await p.evaluate(() => heard.length === 1) && !d.layers.length, d.layers);
  await p.getByRole("button", { name: "Add Sub boom" }).click(); d = await draft(p); const l = d.layers[0]; ok(`${w}: Add puts it at the playhead, quieter than his voice`, l?.kind === "sfx" && l.media === "sfx:sub-boom" && l.end - l.start === 1.6 * T && l.gain === 0.7 && await p.evaluate(() => heard.every(a => a.paused)), d.layers);
  await p.getByRole("button", { name: "Undo", exact: true }).first().click(); d = await draft(p); ok(`${w}: undo takes it off`, !d.layers.length, d.layers); await p.getByRole("button", { name: "Redo", exact: true }).first().click();
  await p.evaluate(() => new Promise(r => { const q = indexedDB.deleteDatabase("studio-media"); q.onsuccess = q.onerror = q.onblocked = r; })); await p.reload(); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(500); d = await draft(p);
  ok(`${w}: it is still there after closing, even with this browser's files cleared`, d.layers.length === 1 && !(await p.locator("[role=alert]").count()), d.layers); await p.context().close();
}
{ // the saved file really has it: the picture changes at 1 second, and the beeps start with that change. A browser writes the
  // picture a little late and the Lab holds the sound back by the same amount, so the two are compared with each other.
  const p = await editor(1440, 900), f = join(mkdtempSync(join(tmpdir(), "sfx-")), "a.webm");
  const data = await p.evaluate(async ([T, key]) => { const doc = JSON.parse(localStorage.getItem(key)); doc.clips = [{ id: "a", in: 0, out: T, fx: { mute: true } }, { id: "b", in: 5 * T, out: 8 * T, fx: { mute: true } }]; doc.layers = [{ id: "s", kind: "sfx", media: "sfx:countdown", mediaLen: 2 * T, gain: 1, start: T, end: 3 * T }];
    const r = await lab.saveVideo(doc, () => {}, { stop: false }).catch(e => ({ err: String(e) })); if (r.err) return r; const u = new Uint8Array(await r.blob.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return { b: btoa(s) }; }, [T, KEY]);
  if (!data.b) ok("saves a file", false, data); else { writeFileSync(f, Buffer.from(data.b, "base64")); const run = a => execFileSync("ffmpeg", ["-v", "error", "-i", f, ...a, "-"], { maxBuffer: 1e8 });
    const raw = run(["-ac", "1", "-ar", "16000", "-f", "f32le"]), a = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), on = a.findIndex(v => Math.abs(v) > 0.1) / 16000;
    const px = run(["-vf", "fps=100,crop=8:8:iw*0.5:ih*0.2,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24"]); let cut = 0; while (cut < px.length / 3 && Math.abs(px[cut * 3] - px[30]) + Math.abs(px[cut * 3 + 1] - px[31]) < 60) cut++; cut /= 100;
    const part = t => a.subarray(Math.round((on + t) * 16000), Math.round((on + t + 0.08) * 16000)), level = t => { const s = part(t); return Math.sqrt(s.reduce((n, v) => n + v * v, 0) / s.length); }, hz = t => { const s = part(t); let n = 0; for (let i = 1; i < s.length; i++) if (s[i - 1] < 0 && s[i] >= 0) n++; return n / 0.08; };
    const got = { on, cut, quiet: [-0.3, 0.25, 0.8].map(level), loud: [0.02, 0.52, 1.02, 1.6].map(level), notes: [hz(0.02), hz(1.6)] };
    ok("the saved file has the sound, in time with the picture and at its own pitch", Math.abs(on - cut) < 0.09 && got.quiet.every(v => v < 0.02) && got.loud.every(v => v > 0.05) && Math.abs(got.notes[0] - 880) < 40 && Math.abs(got.notes[1] - 1760) < 40, got); console.log("     sound", on.toFixed(3), "picture", cut); } await p.context().close();
}
await b.close(); console.log(failed() ? `${failed()} failed` : "all passed"); process.exit(failed() ? 1 : 0);
