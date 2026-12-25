// What went wrong on Peezy's iPhone on 2026-12-23, each kept fixed by a check. Run: node tests/browser/phone-playback.mjs
// Needs `npx vite --port 5199` (or LAB_PORT). The Lab's answers are pretend. Chromium copies the phone's faults; it is not an iPhone.
import { readFileSync } from "node:fs";
import { b, failed, LINK, ok, open, out, plan, PORT, vid } from "./lab.mjs";

async function project() {
  let n = 0;
  const docs = [vid("video-aaaa", "Steady player", { stage: "review", turn: "you", directorStatus: "ready", directorPlan: { ...plan, recommended: 2 }, link: LINK + "a.mp4" }, 1)];
  const row = (i, status, more = {}) => ({ id: "r" + i, version_index: i, version_name: plan.versions[i].name, status, ...more });
  const answer = a => a.action === "render-status" ? { ok: true, renders: [row(0, "failed", { error: "x" }), row(1, "rendering"), row(2, "completed", { output_url: `${LINK}c.webm?k=${++n}`, completed_at: "2026-12-23T21:54:59Z" })] } : null;
  const { p, c } = await open(390, 844, { docs, answer }), clip = readFileSync("app/dev/clip.webm"), v = p.locator(".stage-player video");
  // Served in parts, as the Lab's storage does, so the video can be moved.
  await p.route("https://media.test/**", q => { const m = /bytes=(\d+)-(\d*)/.exec(q.request().headers().range || ""), a = +(m?.[1] || 0), z = m?.[2] ? +m[2] : clip.length - 1;
    return q.fulfill({ status: m ? 206 : 200, headers: { "access-control-allow-origin": "*", "accept-ranges": "bytes", ...(m ? { "content-range": `bytes ${a}-${z}/${clip.length}` } : {}) }, contentType: "video/webm", body: clip.subarray(a, z + 1) }); });
  await p.getByRole("button", { name: "Projects" }).first().click(); await p.getByText("Steady player").first().click(); await v.waitFor();
  await p.waitForFunction(() => { const v = document.querySelector(".stage-player video"); return v.readyState >= 2 && !v.seeking && v.currentTime > 0.1; }, null, { timeout: 8000 }).then(() => ok("the player rests on a picture, not on the black first moment", true), () => ok("the player rests on a picture, not on the black first moment", false));
  await v.evaluate(e => { e.dataset.same = "yes"; e.muted = true; return e.play(); }); const from = await v.evaluate(e => e.currentTime); ok("and still plays from the start", from < 0.5, from);
  await v.evaluate(e => e.pause());
  await p.locator(".focus-toggle").click(); await p.waitForTimeout(300);
  const full = await p.evaluate(() => { const v = document.querySelector(".stage-player video").getBoundingClientRect(), x = document.querySelector(".focus-toggle"), r = x.getBoundingClientRect(); return { tall: v.height, out: x.textContent.trim(), hit: x.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }; });
  ok("full screen shows the video and a way out", full.tall > 400 && full.hit && full.out === "Exit full screen", full);
  await p.locator(".focus-toggle").click(); ok("and leaving it brings the page back", await p.locator(".review-head").isVisible());
  const was = n; for (let i = 0; i < 40 && n === was; i++) await p.waitForTimeout(500); await p.waitForTimeout(500);
  ok("a new check of the renders keeps the same player", n > was && await v.evaluate(e => e.dataset.same) === "yes", [was, n]); await c.close();
}

async function editor() {
  // Footage that stops for 450 ms after every 700 ms of playing, like a slow connection.
  const c = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.addInitScript(() => { const m = HTMLMediaElement.prototype, play = m.play, pause = m.pause, at = Object.getOwnPropertyDescriptor(m, "currentTime"), on = new Set(); window.seeks = 0; window.stalls = 0;
    m.play = function () { on.add(this); return play.call(this); }; m.pause = function () { on.delete(this); return pause.call(this); };
    Object.defineProperty(m, "currentTime", { ...at, set(t) { if (on.has(this) || window.go) window.seeks++; at.set.call(this, t); } });
    setInterval(() => { if (!window.go) return; for (const v of on) { window.stalls++; pause.call(v); setTimeout(() => { if (on.has(v)) void play.call(v).catch(() => 0); }, 450); } }, 1150); });
  await p.goto(`http://localhost:${PORT}/dev/editor.html`); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(4000);
  const r = await p.evaluate(async () => {
    const t = () => { const [m, s] = document.querySelector(".ws-time b").textContent.split(":"); return m * 60 + +s; }, key = n => document.querySelector(`[aria-label="${n}"]`).click();
    key("Play"); await new Promise(r => setTimeout(r, 300)); window.seeks = 0; window.go = true; const a = t(), start = performance.now(); let last = a, back = 0, jump = 0, prev = start, said = false;
    while (performance.now() - start < 6500) { await new Promise(requestAnimationFrame); const x = t(), w = performance.now(); back = Math.max(back, last - x); jump = Math.max(jump, x - last - (w - prev) / 1000); if (x !== last) prev = w; last = x; said ||= document.body.textContent.includes("Getting ready"); }
    window.go = false; return { moved: last - a, seeks: window.seeks, stalls: window.stalls, back, jump };
  });
  ok("footage that keeps stopping is waited for, not jumped over", r.stalls > 3 && r.seeks === 0 && r.back < 0.02 && r.jump < 0.15 && r.moved > 2, r); await c.close();
}
async function music() {
  // The same slow footage with a song added. The song has to stop and come back with the picture, never run on alone or start the edit over.
  const c = await b.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.addInitScript(() => { const m = HTMLMediaElement.prototype, play = m.play, pause = m.pause, at = Object.getOwnPropertyDescriptor(m, "currentTime"), on = new Set(); window.seeks = 0; window.songs = []; window.on = on;
    m.play = function () { on.add(this); return play.call(this); }; m.pause = function () { on.delete(this); return pause.call(this); };
    Object.defineProperty(m, "currentTime", { ...at, set(t) { if (window.go) window.seeks++; at.set.call(this, t); } });
    window.stall = ms => { for (const v of [...on]) { pause.call(v); setTimeout(() => { if (on.has(v)) void play.call(v).catch(() => 0); }, ms); } };
    const s = AudioBufferSourceNode.prototype, start = s.start, stop = s.stop;
    s.start = function (when, off, len) { if (len > 1) window.songs.push({ at: performance.now(), off, end: 0, node: this }); return start.apply(this, arguments); };
    s.stop = function () { const x = window.songs.find(x => x.node === this); if (x && !x.end) x.end = performance.now(); return stop.apply(this, arguments); }; });
  await p.goto(`http://localhost:${PORT}/dev/editor.html`); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(3000);
  await p.getByRole("button", { name: "Music video", exact: true }).last().click(); await p.locator(".mv input[type=file]").first().setInputFiles("app/dev/beat.wav"); await p.getByText(/Master track/).first().waitFor();
  await p.getByRole("button", { name: "Close Music video" }).click(); await p.waitForTimeout(800);
  const r = await p.evaluate(async () => {
    const t = () => { const [m, s] = document.querySelector(".ws-time b").textContent.split(":"); return m * 60 + +s; }, nap = n => new Promise(r => setTimeout(r, n)), playing = () => window.songs.filter(x => !x.end).length;
    document.querySelector('[aria-label="Play"]').click(); await nap(700); const first = playing(); window.seeks = 0; window.go = true;
    let last = t(), back = 0; const from = last, end = performance.now() + 7000; let silent = 0, most = 0, stalled = false; const t0 = performance.now();
    while (performance.now() < end) { await new Promise(requestAnimationFrame); const e = performance.now() - t0; if (!stalled && e > 500) { stalled = true; window.stall(1200); } if (e > 1000 && e < 1600 && !playing()) silent++; const x = t(); back = Math.max(back, last - x); last = x; most = Math.max(most, playing()); }
    const v = [...window.on][0], song = window.songs[window.songs.length - 1]; window.go = false;
    return { first, silent, most, back, moved: last - from, seeks: window.seeks, laid: window.songs.length, now: playing(), apart: Math.abs(song.off + (performance.now() - song.at) / 1000 - v.currentTime) };
  });
  ok("a song stops with stuck footage, then both go on together", r.first === 1 && r.silent > 5 && r.now === 1 && r.most === 1 && r.laid === 2 && r.apart < 0.25, r);
  ok("and nothing jumps or starts over", r.seeks === 0 && r.back < 0.02 && r.moved > 4, r); await c.close();
}
async function link() {
  // A finished personal video whose only link is the file itself.
  const { p, c } = await open(390, 844, { docs: [vid("video-aaaa", "Night drive", { source: "personal", stage: "review", link: LINK + "edit-v2.mp4", upload: { done: false } }, 1)] });
  await p.getByRole("button", { name: "Projects" }).first().click(); await p.getByText("Night drive").first().click();
  await p.locator(".review-head").waitFor(); await p.evaluate(() => document.querySelectorAll("details").forEach(d => { d.open = true; }));
  const pages = c.pages().length, at = p.url(); await p.getByText("Watch it", { exact: true }).first().click(); await p.locator(".film video").waitFor();
  ok("Watch it plays the video inside the Lab", c.pages().length === pages && p.url() === at); await p.getByRole("button", { name: "Close video" }).click();  await p.locator(".film").waitFor({ state: "detached", timeout: 3000 }).catch(() => 0);
  ok("and closing it leaves you on the same project", await p.locator(".film").count() === 0 && await p.locator(".review-head").isVisible()); await c.close();
}

/** Save to phone. The pretend iPhone refuses its share sheet unless a tap has just happened, which is how the real one behaves. */
async function saving() {
  const docs = [vid("video-aaaa", "Keep me", { stage: "review", turn: "you", directorStatus: "ready", directorPlan: { ...plan, recommended: 0, chosenAt: new Date().toISOString() }, link: LINK + "a.mp4" }, 1)];
  let links = 0; const answer = a => a.action === "render-status" ? { ok: true, renders: [{ id: "r0", version_index: 0, version_name: plan.versions[0].name, status: "completed", output_url: `${LINK}keep.mp4?k=${++links}`, completed_at: "2026-12-23T21:50:00Z" }] } : undefined;
  const { p, c } = await open(390, 844, { docs, answer }), clip = readFileSync("app/dev/clip.webm"), pages = c.pages().length; let mode = "ok"; const got = [];
  await p.route("https://media.test/**", async q => { const u = q.request().url(); if (q.request().resourceType() !== "fetch") return q.fulfill({ status: 200, contentType: "video/webm", body: clip });
    got.push(u); if (mode === "down" || (mode === "old" && u === got[0])) return q.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, body: "expired" });
    await new Promise(r => setTimeout(r, 400)); return q.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "video/mp4", body: clip }); });
  await p.evaluate(() => { window.shared = []; window.tap = 0; window.end = ""; addEventListener("click", () => { window.tap = performance.now(); }, true); navigator.canShare = d => d.files?.length === 1 && d.files[0].type === "video/mp4";
    navigator.share = async d => { if (performance.now() - window.tap > 200) throw new DOMException("no tap", "NotAllowedError"); if (window.end) throw new DOMException("closed", window.end); window.shared.push([d.files[0].name, d.files[0].type, d.files[0].size]); }; });
  await p.getByRole("button", { name: "Projects" }).first().click(); await p.getByText("Keep me").first().click(); const box = p.locator("#choice"), btn = t => box.getByRole("button", { name: t }), at = p.url();
  await btn(/^Save to phone/).waitFor(); mode = "down"; await btn(/^Save to phone/).click(); await btn(/^Try again/).waitFor(); ok("a failed save says so and offers Files", await box.getByRole("link", { name: "Download to Files instead" }).count() === 1 && !(await p.evaluate(() => window.shared.length)));
  mode = "old"; got.length = 0; await btn(/^Try again/).click(); await btn(/^Save it now/).waitFor(); ok("a link that stopped working is replaced by itself", got.length === 2 && got[0] !== got[1], got);
  if (out) await p.screenshot({ path: `${out}/save-ready.png` });
  await p.evaluate(() => { window.end = "AbortError"; }); await btn(/^Save it now/).click(); await p.waitForTimeout(100); ok("closing the share sheet keeps the video ready", await btn(/^Save it now/).count() === 1);
  await p.evaluate(() => { window.end = ""; }); const n = got.length; await btn(/^Save it now/).click(); await btn(/^Save it again/).waitFor();
  const sent = await p.evaluate(() => window.shared); ok("Save hands the whole video file to the share sheet", sent.length === 1 && sent[0][1] === "video/mp4" && sent[0][2] === clip.length && /^keep-me-.*\.mp4$/.test(sent[0][0]), sent);
  ok("without loading it twice, opening a player or leaving the Lab", got.length === n && c.pages().length === pages && p.url() === at); await c.close();
}

/** A Story picture used to open in a new tab instead of being saved. */
async function story() {
  const docs = [vid("video-aaaa", "Keep me", { stage: "review", turn: "you", directorStatus: "ready", directorPlan: { ...plan, recommended: 0 }, link: LINK + "a.mp4", stories: [{ url: LINK + "one.png?token=1", text: "One" }] }, 1)];
  const { p, c } = await open(390, 844, { docs }), pages = c.pages().length, body = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await p.route("**/one.png*", q => q.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "image/png", body }));
  await p.evaluate(() => { window.shared = []; navigator.canShare = d => d.files?.[0].type === "image/png"; navigator.share = async d => { window.shared.push([d.files[0].name, d.files[0].type, d.files[0].size]); }; });
  await p.getByRole("button", { name: "Projects" }).first().click(); await p.getByText("Keep me").first().click(); await p.locator(".vset > summary").first().click();
  await p.evaluate(() => { for (let e = document.querySelector('[id^="sec-stories-"]'); e; e = e.parentElement) if (e.tagName === "DETAILS") e.open = true; });
  const box = p.locator('[id^="sec-stories-"]'); await box.getByRole("button", { name: "Save", exact: true }).click(); await box.getByRole("button", { name: /^Save it again/ }).waitFor();
  const sent = await p.evaluate(() => window.shared); ok("a Story picture goes to the share sheet as a picture", JSON.stringify(sent) === JSON.stringify([["keep-me-story-1.png", "image/png", body.length]]) && (await box.innerText()).includes("Save Image") && c.pages().length === pages, sent);
  if (out) await box.screenshot({ path: `${out}/story-save.png` }); await c.close();
}

await Promise.all([project(), editor(), music(), link(), saving(), story()]); await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
