// The 100 Reel effects: each one drawn for real, the Library page, adding them in the editor by touch, and one saved to a file.
// Run: node tests/browser/reelfx.mjs [folder for screenshots]. Needs the same server and media as export.mjs.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2], HOST = `http://localhost:${process.env.LAB_PORT || 5199}`, KEY = "studio.edit.v1.v1.0.r1", T = 120000;
let bad = 0; const ok = (n, pass, got) => { console.log(`${pass ? "ok  " : "FAIL"} ${n}${pass ? "" : "  got " + JSON.stringify(got)}`); if (!pass) bad++; };
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });

{ // every effect, on real pixels
  const p = await b.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message)); await p.goto(`${HOST}/dev/reelfx.html`); await p.waitForFunction(() => document.title === "ready");
  const r = await p.evaluate(() => fx.list.map(f => { const m = [0.03, 0.1, 0.2, 0.35, 0.5, 0.65, 0.85].map(q => fx.changed(f.id, q)); return { id: f.id, group: f.group, most: Math.max(...m.map(x => x.diff)), blank: m.every(x => x.blank > 0.97), same: fx.same(f.id, 0.4) }; }));
  ok("there are 100", r.length === 100, r.length);
  ok("every one changes the picture you can see", r.every(x => x.most > 0.25), r.filter(x => x.most <= 0.25));
  ok("none of them leaves only black", r.every(x => !x.blank), r.filter(x => x.blank));
  ok("the same moment always draws the same", r.every(x => x.same), r.filter(x => !x.same));
  const hid = await p.evaluate(() => fx.list.filter(f => ["burgundy-wipe", "stripe-wipe", "slant-wipe", "shutter", "curtains", "blinds", "paper-rip", "iris"].includes(f.id)).map(f => { const at = q => { const c = document.createElement("canvas"); c.width = 108; c.height = 192; fx.paintFx(c, fx.reelFx(f.id), q); return c.getContext("2d").getImageData(0, 0, 108, 192).data; }, a = at(0.499), z = at(0.501); let n = 0; for (let i = 0; i < a.length; i++) n = Math.max(n, 0) + (Math.abs(a[i] - z[i]) > 40 ? 1 : 0); return [f.id, n / a.length]; }));
  ok("the wipes hide the cut itself", hid.every(x => x[1] < 0.03), hid); await p.close();
}
async function editor(w, h, layers = []) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, reducedMotion: "reduce" }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.addInitScript(([key, T, layers]) => { localStorage.setItem("studio.editor.mode", "pro"); if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ schema: 1, id: "d", videoId: "v1", versionIndex: 0, renderId: "r1", base: { kind: "render", url: location.origin + "/dev/clip.webm", duration: 12 * T, fps: 30, label: "S" }, createdAt: "2026-12-20T00:00:00Z", updatedAt: "2026-12-20T00:00:00Z", captions: [], clips: [{ id: "a", in: T, out: 3 * T }, { id: "b", in: 5 * T, out: 9 * T }], layers })); }, [KEY, T, layers]);
  await p.goto(`${HOST}/dev/editor.html`); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(700); return p;
}
const draft = async p => { await p.waitForTimeout(300); return JSON.parse(await p.evaluate(k => localStorage.getItem(k), KEY)); };
const btn = (p, n) => p.getByRole("button", { name: n, exact: true }).first();
for (const [w, h] of [[320, 640], [390, 844], [1440, 900]]) {
  const p = await editor(w, h), open = async () => { const back = p.locator(".ws-tools .tool.back"); if (await back.count()) await back.click(); await btn(p, "Effects").click(); await p.waitForSelector(".fxr-tiles canvas"); };
  await open(); if (out) await p.screenshot({ path: `${out}/fx-sheet-${w}.png` });
  const r = await p.evaluate(() => { const s = document.querySelector(".sheet"); return { wide: document.documentElement.scrollWidth - screen.width, small: [...s.querySelectorAll("button")].map(e => { const q = e.getBoundingClientRect(); return [e.textContent, q.width, q.height]; }).filter(x => x[1] < 43.5 || x[2] < 43.5), tiny: [...s.querySelectorAll("b,small,p")].filter(e => parseFloat(getComputedStyle(e).fontSize) < 12).map(e => e.textContent) }; });
  ok(`${w}: the picker fits, 44px targets, readable text`, r.wide <= 0 && !r.small.length && !r.tiny.length, r);
  await p.locator(".sheet .lib-tabs button", { hasText: "Transitions" }).click(); await p.locator(".fxr-tiles .tile", { hasText: "Whip left" }).click(); let d = await draft(p), l = d.layers[0];
  ok(`${w}: a transition lands on the cut`, l?.effect === "whip-left" && Math.abs((l.start + l.end) / 2 - 2 * T) < 2, d.layers);
  await open(); await p.getByLabel("Find an effect").fill("slam"); await p.locator(".fxr-tiles .tile").first().click(); await p.locator(".sheet textarea").fill("MADE IT"); d = await draft(p); l = d.layers[1];
  ok(`${w}: words can be typed right away`, l?.effect === "word-slam" && l.text === "MADE IT", d.layers); if (out) await p.screenshot({ path: `${out}/fx-words-${w}.png` });
  await p.locator(".sheet [aria-label^=Close]").click();
  const box = await p.locator(".ws-frame canvas").boundingBox(), y0 = l.y; await p.mouse.move(box.x + box.width / 2, box.y + box.height * y0); await p.mouse.down(); await p.mouse.move(box.x + box.width / 2, box.y + box.height * (y0 + 0.2), { steps: 6 }); await p.mouse.up(); d = await draft(p);
  ok(`${w}: they can be dragged on the picture`, Math.abs(d.layers[1].y - (y0 + 0.2)) < 0.03, [y0, d.layers[1].y]);
  await btn(p, "Undo").click(); d = await draft(p); ok(`${w}: undo puts them back`, Math.abs(d.layers[1].y - y0) < 0.001, d.layers[1]);
  await p.reload(); await p.waitForSelector(".tl-clip"); d = await draft(p); ok(`${w}: they are still there after closing`, d.layers.length === 2 && !(await p.locator("[role=alert]").count()), d.layers.length); await p.context().close();
}
{ // the saved file has what the screen showed: red clip, negative from 0.5 to 1, a burgundy card from 1.5 to 2
  const p = await editor(1440, 900), dir = mkdtempSync(join(tmpdir(), "fx-")), f = join(dir, "a.webm");
  const data = await p.evaluate(async T => { const doc = JSON.parse(localStorage.getItem("studio.edit.v1.v1.0.r1")); doc.clips = [{ id: "a", in: T, out: 3.5 * T }]; doc.layers = [{ id: "n", kind: "effect", effect: "negative", amount: 1, start: T / 2, end: 1.2 * T }, { id: "c", kind: "effect", effect: "chapter-card", text: "TWO", start: 1.4 * T, end: 2.4 * T }];
    const r = await lab.saveVideo(doc, () => {}, { stop: false }).catch(e => ({ err: String(e) })); if (r.err) return r; const u = new Uint8Array(await r.blob.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return { b: btoa(s) }; }, T);
  if (!data.b) ok("saves a file", false, data); else { writeFileSync(f, Buffer.from(data.b, "base64")); const px = t => [...execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", f, "-frames:v", "1", "-vf", "crop=8:8:iw*0.5:ih*0.2,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])], near = (c, w, t = 34) => c.every((v, i) => Math.abs(v - w[i]) <= t), got = [px(0.35), px(0.9), px(2)];
    ok("the saved file has the effects, at their times", near(got[0], [192, 48, 48]) && near(got[1], [63, 207, 207]) && near(got[2], [107, 36, 56]), got); } await p.context().close();
}
await b.close(); console.log(bad ? `${bad} failed` : "all ok"); process.exit(bad ? 1 : 0);
