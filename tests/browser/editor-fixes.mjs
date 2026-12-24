// Faults once found in the editor, each kept fixed by one check. Run: node tests/browser/editor-fixes.mjs [name]
// Needs the same server and media as export.mjs, plus ffmpeg. The Lab's answers are pretend; nothing live is called.
// Five cases save short videos in real time, so run it by itself.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const HOST = `http://localhost:${process.env.LAB_PORT || 5199}`, KEY = "studio.edit.v1.v1.0.r1", T = 120000, WIDE = { viewport: { width: 1280, height: 800 } }, only = process.argv[2];
let bad = 0; const ok = (n, pass, got) => { console.log(`${pass ? "ok  " : "FAIL"} ${n}${pass ? "" : "  got " + JSON.stringify(got)}`); if (!pass) bad++; };
const clip = readFileSync("app/dev/clip.webm"), dir = mkdtempSync(join(tmpdir(), "fix-"));
execFileSync("ffmpeg", ["-v", "error", "-t", "3", "-i", "app/dev/clip.webm", "-c:v", "mpeg4", "-c:a", "libopus", join(dir, "sound.mp4")]);
const deaf = readFileSync(join(dir, "sound.mp4"));
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
/** `dead` links answer 400, like a signed link that has run out. */
async function open({ v = "", up = "", opts = {}, init, arg, dead = new Set(), wait = true, calls = [] } = {}) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ["microphone"], ...opts }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message));
  await c.route(u => !u.href.startsWith(HOST), async r => {
    const u = new URL(r.request().url()), head = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "content-length" };
    if (u.host === "media.test") {
      if (dead.has(u.search)) return r.fulfill({ status: 400, headers: head, body: "" });
      const f = u.pathname.includes("sound") ? deaf : clip, type = u.pathname.includes("sound") ? "video/mp4" : "video/webm", m = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || ""); if (!m) return r.fulfill({ status: 200, headers: { ...head, "accept-ranges": "bytes", "content-length": String(f.length) }, contentType: type, body: f });
      const s = +m[1], e = m[2] ? +m[2] : f.length - 1; return r.fulfill({ status: 206, headers: { ...head, "accept-ranges": "bytes", "content-range": `bytes ${s}-${e}/${f.length}` }, contentType: type, body: f.subarray(s, e + 1) });
    }
    if (u.pathname.includes("/functions/")) {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 200, headers: head });
      const a = JSON.parse(r.request().postData() || "{}"); calls.push(a.action);
      return r.fulfill({ status: 200, headers: head, contentType: "application/json", body: JSON.stringify(a.action === "source-url" ? { ok: true, sourceUrl: "https://media.test/src.webm?k=" + calls.length } : { ok: true, renders: [{ id: "r1", version_index: 0, status: "completed", output_url: "https://media.test/a.webm?k=new" }] }) });
    }
    return r.abort();
  });
  if (init) await p.addInitScript(init, arg);
  const q = new URLSearchParams({ ...(v ? { v } : {}), ...(up ? { up } : {}) }); await p.goto(`${HOST}/dev/editor.html?${q}`);
  if (wait) { await p.waitForSelector(".tl-clip"); await p.waitForTimeout(600); }
  return p;
}
const btn = (p, n) => p.getByRole("button", { name: n, exact: true }).first(), draft = async p => { await p.waitForTimeout(300); return JSON.parse(await p.evaluate(k => localStorage.getItem(k), KEY)); };
const shut = p => p.locator(".sheet [aria-label^=Close]").click();
const drag = async (p, id, a, z) => { const r = await p.locator(id).boundingBox(), y = r.y + r.height / 2; await p.mouse.move(r.x + r.width * a, y); await p.mouse.down(); for (let i = 1; i <= 6; i++) await p.mouse.move(r.x + r.width * (a + ((z - a) * i) / 6), y); await p.mouse.up(); };
/** A short draft, so a real save takes about 2 s. */
const short = [([k, T]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ schema: 1, id: "d", videoId: "v1", versionIndex: 0, renderId: "r1", base: { kind: "render", url: new URL(new URLSearchParams(location.search).get("v") || "/dev/clip.webm", location.href).href, duration: 12 * T, fps: 30, label: "S" }, clips: [{ id: "c1", in: T, out: 3 * T }], captions: [], createdAt: "", updatedAt: "", extra: {} })); }, [KEY, T]];
const make = async p => { await btn(p, "Export").click(); await btn(p, "Make the video").click(); }, saved = p => p.locator(".ws-saved").waitFor({ timeout: 40000 }).then(() => true, () => false), toast = p => p.locator(".ws-toast").allTextContents();

const S = {
  async link() {
    const dead = new Set(), calls = [], p = await open({ v: "https://media.test/a.webm?k=old", up: "up-1", init: short[0], arg: short[1], dead, calls }); dead.add("?k=old");
    await make(p); ok("link: a save after the link ran out gets a new one and finishes", await saved(p), await toast(p)); ok("link: the new link came from the Lab's own render list", calls.includes("render-status"), calls); await p.context().close();
    const q = await open({ v: "https://media.test/a.webm?k=old", up: "up-1", dead }); ok("link: the preview reloads itself with a new link", await q.locator("[role=alert]").count() === 0 && await q.locator(".tl-clip").count() === 1, await q.locator("[role=alert]").allTextContents());
    dead.add("?k=1").add("?k=2"); await q.context().close();
    const n = await open({ v: "https://media.test/a.webm?k=old", up: "up-1", dead: { has: () => true }, wait: false }); await n.locator("[role=alert]").waitFor(); ok("link: a file that is really gone says so", (await n.locator("[role=alert]").first().textContent()).includes("missing"));
  },
  async lut() {
    const p = await open({ opts: WIDE, init: () => { const t = Blob.prototype.text; Blob.prototype.text = async function () { await new Promise(r => setTimeout(r, 1500)); return t.call(this); }; } });
    await btn(p, "Edit").click(); await btn(p, "Color").click(); await p.getByRole("radio", { name: "LUT", exact: true }).click(); const size = 2, cube = "LUT_3D_SIZE 2\n" + Array.from({ length: size ** 3 }, (_, i) => `${i & 1} ${(i >> 1) & 1} ${i >> 2}`).join("\n");
    const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.getByText("Import a .cube file").click()]); await fc.setFiles({ name: "slow.cube", mimeType: "text/plain", buffer: Buffer.from(cube) });
    await btn(p, "Copy").evaluate(b => b.click()); const n = (await draft(p)).clips.length; await p.getByText("LUT strength").waitFor(); const d = await draft(p);
    ok("lut: an edit made while a LUT is being checked is kept", n === 2 && d.clips.length === 2 && d.clips.filter(c => c.fx?.lut).length === 1, [n, d.clips.map(c => c.fx)]);
  },
  async listen() {
    const go = async (up, calls, dead) => {
      const p = await open({ v: "https://media.test/a.webm?k=old", up, dead, calls }); await btn(p, "Music video").click(); const [fc] = await Promise.all([p.waitForEvent("filechooser"), btn(p, "Add the song").click()]); await fc.setFiles("app/dev/beat.wav");
      await btn(p, "Line up with the song").click(); dead.add("?k=old"); calls.length = 0; await btn(p, "Line it up by its sound").click(); await p.locator(".mv [role=alert]").waitFor({ timeout: 20000 }); return p.locator(".mv [role=alert]").textContent();
    };
    const calls = [], a = await go("up-1", calls, new Set()); ok("listen: after the link ran out, the take is still heard through a new one", a.startsWith("Not sure") && calls.includes("render-status"), [a, calls]);
    const b = await go("", [], new Set()); ok("listen: a main video that can't be loaded isn't called missing from the phone", b.includes("couldn't be loaded"), b);
  },
  async timing() {
    // Without a way to read frames back, the save still works and says its timing wasn't checked.
    const p = await open({ init: () => { delete HTMLVideoElement.prototype.requestVideoFrameCallback; } }), r = await p.evaluate(async () => {
      const { model: m, layers: L, saveVideo, keepFile, url } = window.lab, a = await keepFile(new File([await (await fetch("/dev/beat.wav")).blob()], "beat.wav", { type: "audio/wav" }), "sound");
      const d = m.createDoc({ videoId: "v", versionIndex: 0, renderId: "x", base: { kind: "render", url, duration: m.ticks(2), fps: 30, label: "t" } }), go = x => saveVideo(x, () => {}, { stop: false }).then(o => o.notes.join(), e => "failed: " + e.message);
      return [await go(L.addLayer(d, { kind: "music", media: a.id, mediaLen: m.ticks(12), start: 0, end: m.ticks(2), gain: 1 }).doc), await go(d)];
    });
    ok("timing: unchecked sound timing is said, and only when there is added sound", r[0].includes("timing of the added sound") && !r[0].startsWith("failed") && r[1] === "", r);
  },
  async tap() {
    // The rule an iPhone applies: a video with sound may only start inside a tap, or later if a tap started it once.
    const init = [a => { const seen = new WeakSet(), m = HTMLMediaElement.prototype, play = m.play; let tap = false; addEventListener("click", () => { tap = true; setTimeout(() => { tap = false; }, 0); }, true);
      m.play = function () { if (tap) seen.add(this); return this.muted || seen.has(this) ? play.call(this) : Promise.reject(new DOMException("no tap", "NotAllowedError")); }; (0, eval)(`(${a[2]})`)(a); }, [...short[1], String(short[0])]];
    const p = await open({ init: init[0], arg: init[1] }); await make(p); ok("tap: a save starts even though loading takes longer than the tap", await saved(p), await toast(p));
  },
  async mic() {
    // The rule an iPhone applies: no microphone while the page is set to playback only.
    const init = () => { const s = { type: "auto" }; Object.defineProperty(navigator, "audioSession", { value: s }); const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__s = s; window.__err = "InvalidStateError"; navigator.mediaDevices.getUserMedia = async o => { if (s.type === "playback" || window.__no) throw new DOMException("no", window.__err); return g(o); }; };
    const p = await open({ init }); await btn(p, "Play").click(); await p.waitForTimeout(500); await btn(p, "Pause").click(); ok("mic: playing uses playback mode", await p.evaluate(() => window.__s.type) === "playback");
    await btn(p, "Audio").click(); await p.getByText("Record a voiceover").click(); await p.getByText("Stop recording").waitFor(); await p.waitForTimeout(700); await p.getByText("Stop recording").click(); await p.waitForTimeout(1200);
    ok("mic: a voiceover records after Play, and playback mode comes back", (await draft(p)).layers?.[0]?.kind === "voice" && await p.evaluate(() => window.__s.type) === "playback", await p.locator("[role=alert]").allTextContents());
    await btn(p, "Done with this layer").click(); await btn(p, "Audio").click(); await p.evaluate(() => { window.__no = true; }); await p.getByText("Record a voiceover").click(); const other = await p.locator(".sheet .warn").textContent(); await p.evaluate(() => { window.__err = "NotAllowedError"; }); await p.getByText("Record a voiceover").click(); await p.waitForTimeout(200);
    ok("mic: only a refused permission sends you to settings", !other.includes("settings") && (await p.locator(".sheet .warn").textContent()).includes("settings"), other);
  },
  async late() {
    const p = await open(); await btn(p, "Text").click(); await btn(p, "Hook").click(); await p.waitForTimeout(300); await shut(p); await btn(p, "Done with this layer").evaluate(e => e.click());
    await btn(p, "Audio").click(); await p.getByText("Record a voiceover").click(); await p.getByText("Stop recording").waitFor(); await p.waitForTimeout(500); await btn(p, "Undo").click(); await p.getByText("Stop recording").click(); await p.waitForTimeout(1200);
    const d = await draft(p); ok("late: Undo while recording stays undone, and the voice still lands", d.layers?.map(l => l.kind).join() === "voice", d.layers?.map(l => l.kind)); await p.context().close();
    const slow = () => { const put = IDBObjectStore.prototype.put, m = HTMLMediaElement.prototype, src = Object.getOwnPropertyDescriptor(m, "src"); void put; Object.defineProperty(m, "src", { ...src, set(v) { if (this.tagName === "AUDIO") setTimeout(() => src.set.call(this, v), 1500); else src.set.call(this, v); } }); };
    const q = await open({ init: slow }); await btn(q, "Edit").click(); await btn(q, "Split").click().catch(() => {}); await btn(q, "Copy").click(); const n = (await draft(q)).clips.length; await btn(q, "Done with this clip").click(); await btn(q, "Audio").click();
    const [fc] = await Promise.all([q.waitForEvent("filechooser"), q.getByText("Add music").click()]); await fc.setFiles("app/dev/beat.wav"); await btn(q, "Undo").click(); await q.waitForTimeout(2600); const e = await draft(q);
    ok("late: Undo while a file is being copied stays undone too", n === 2 && e.clips.length === 1 && e.layers?.[0]?.kind === "music", [n, e.clips.length, e.layers?.length]);
  },
  async undo() {
    const p = await open(); await btn(p, "Edit").click(); await btn(p, "Frame").click(); await p.waitForTimeout(500);
    await drag(p, "#s-focus-left-right", 0.5, 0.9); await drag(p, "#s-focus-top-bottom", 0.5, 0.1); const both = (await draft(p)).clips[0].fx; await btn(p, "Undo").click(); const one = (await draft(p)).clips[0].fx; await btn(p, "Undo").click(); const none = (await draft(p)).clips[0].fx;
    ok("undo: two sliders are two steps", both.focalY < 0.4 && both.focalX > 0.6 && one.focalX > 0.6 && one.focalY === undefined && !none, [both, one, none]);
    await shut(p); await btn(p, "Done with this clip").click(); await btn(p, "Text").click(); await btn(p, "Hook").click(); await p.waitForTimeout(400); const words = p.getByLabel("Words", { exact: true }); await words.fill("ABC"); await drag(p, "#s-text-size", 0.4, 0.8);
    const l = (await draft(p)).layers[0]; await btn(p, "Undo").click(); const m = (await draft(p)).layers[0]; await btn(p, "Undo").click(); const o = (await draft(p)).layers[0]; ok("undo: typing, then a size change, are two steps", l.text === "ABC" && l.size > 0.2 && m.text === "ABC" && m.size === 0.17 && o.text.startsWith("SAY"), [l, m, o].map(x => [x.text, x.size]));
    await words.fill("DEF"); await p.evaluate(() => [...document.querySelectorAll(".sheet .seg button")].find(b => b.textContent === "Clean").click()); await btn(p, "Undo").evaluate(b => b.click()); const r = (await draft(p)).layers[0]; ok("undo: a button tapped while the words box is still active is its own step", r.text === "DEF" && r.font === "display", r);
    await p.locator("#s-text-size").focus(); await p.keyboard.down("ArrowRight"); for (let i = 0; i < 5; i++) await p.keyboard.down("ArrowRight"); await p.keyboard.up("ArrowRight"); const big = (await draft(p)).layers[0].size; await btn(p, "Undo").click(); const back = (await draft(p)).layers[0].size; ok("undo: holding an arrow key is one step", big > 0.19 && back === 0.17, [big, back]);
  },
  async color() {
    const p = await open(); await btn(p, "Text").click(); await btn(p, "Hook").click(); await p.waitForTimeout(300);
    await p.evaluate(async () => { const i = document.querySelector(".swatches input"), set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; for (let k = 0; k < 110; k++) { set.call(i, "#" + (0x100000 + k * 999).toString(16)); i.dispatchEvent(new Event("input", { bubbles: true })); if (k % 10 === 0) await new Promise(r => setTimeout(r, 8)); } i.dispatchEvent(new Event("change", { bubbles: true })); });
    const c = (await draft(p)).layers[0].color; await btn(p, "Undo").click(); const d = (await draft(p)).layers[0].color; await btn(p, "Undo").click(); ok("color: a drag through the picker is one step", c !== "#FFF8ED" && d === "#FFF8ED" && !(await draft(p)).layers?.length, [c, d]);
  },
  async old() {
    const p = await open({ opts: WIDE, init: short[0], arg: short[1] }); await make(p); ok("old: saved", await saved(p), await toast(p)); ok("old: a new file is offered as it is", await btn(p, "Save to this device").count() === 1);
    await shut(p); await btn(p, "Edit").click(); await btn(p, "Speed").click(); await p.getByRole("radio", { name: "0.5x", exact: true }).click(); await btn(p, "Export").click(); const t = await p.locator(".sheet").innerText();
    ok("old: after another edit the sheet says the file is the older one", t.includes("This is the older edit") && !t.includes("Save to this device") && t.includes("Save the older video"), t); await btn(p, "Undo").click(); ok("old: undoing that edit makes it current again", !(await p.locator(".sheet").innerText()).includes("older edit") && await btn(p, "Save to this device").count() === 1);
  },
  async trial() {
    const p = await open({ opts: WIDE }); await btn(p, "AI Tools").click(); await p.getByText("One-tap changes").click(); await btn(p, "More movement").click(); await p.locator(".ed-badge", { hasText: "Preview" }).waitFor(); await p.locator(".cues button").first().click(); await p.waitForTimeout(200); await shut(p); await p.waitForTimeout(200);
    ok("trial: leaving a preview through a caption ends it", await p.locator(".ed-badge").count() === 0 && await btn(p, "Export").isEnabled() && await p.locator(".ws-tools button:disabled").count() === 0);
  },
  async scrub() {
    // Footage that takes 150 ms to settle after every jump, like a slow connection.
    const init = () => { const busy = new WeakSet(), m = HTMLMediaElement.prototype, at = Object.getOwnPropertyDescriptor(m, "currentTime"), is = Object.getOwnPropertyDescriptor(m, "seeking"); Object.defineProperty(m, "currentTime", { ...at, set(v) { busy.add(this); at.set.call(this, v); } }); Object.defineProperty(m, "seeking", { ...is, get() { return busy.has(this) || is.get.call(this); } });
      addEventListener("seeked", e => { if (!e.isTrusted) return; e.stopImmediatePropagation(); const v = e.target; setTimeout(() => { busy.delete(v); v.dispatchEvent(new Event("seeked")); }, 150); }, true); };
    const p = await open({ init }), r = await p.evaluate(async () => { const e = document.querySelector(".tl-strip"), t = () => { const [m, s] = document.querySelector(".ws-time b").textContent.split(":"); return m * 60 + +s; }, f = () => new Promise(r => requestAnimationFrame(r)), w = n => new Promise(r => setTimeout(r, n)); for (const x of [120, 240, 330, 410]) { e.scrollLeft = x; await f(); } const b = document.querySelector(".ed-play"); b.click(); await w(2500); b.click(); const a = t(); await w(1200); return [a, t()]; });
    ok("scrub: Pause stays where it was paused", r[0] > 7 && Math.abs(r[0] - r[1]) < 0.1, r);
  },
  async picture() {
    const p = await open({ v: "https://media.test/sound.mp4", wait: false }); await p.locator("[role=alert]").waitFor({ timeout: 15000 }); await p.waitForTimeout(400);
    ok("picture: a video this browser can only hear is refused with the reason", (await p.locator("[role=alert]").first().textContent()).includes("can't show the picture") && await btn(p, "Export").isDisabled() && await p.evaluate(k => localStorage.getItem(k), KEY) === null, await p.locator("[role=alert]").allTextContents());
    const e = await p.evaluate(async () => { const { model: m, saveVideo, url } = window.lab; return saveVideo(m.createDoc({ videoId: "v", versionIndex: 0, renderId: "x", base: { kind: "render", url, duration: m.ticks(2), fps: 30, label: "t" } }), () => {}, { stop: false }).then(() => "saved", x => x.message); }); ok("picture: and never saved as a black file", e.includes("can't show the picture"), e);
  },
  async closed() {
    const p = await open({ init: () => { const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = async o => { await new Promise(r => setTimeout(r, 900)); return (window.__m = await g(o)); }; } });
    await btn(p, "Audio").click(); await p.getByText("Record a voiceover").click(); await shut(p); await p.waitForFunction(() => window.__m); await p.waitForTimeout(500); ok("closed: the microphone goes off if the sheet closed before the answer", await p.evaluate(() => window.__m.getTracks().every(t => t.readyState === "ended")));
  },
  async gpu() {
    const p = await open({ opts: WIDE, init: () => { const g = HTMLCanvasElement.prototype.getContext; window.__g = []; HTMLCanvasElement.prototype.getContext = function (k, ...a) { const c = g.call(this, k, ...a); if (k === "webgl" && c && !window.__g.includes(c)) window.__g.push(c); return c; }; } });
    await btn(p, "Edit").click(); await btn(p, "Color").click(); await p.getByRole("radio", { name: "Mono", exact: true }).click(); await p.waitForTimeout(500);
    const px = () => p.evaluate(() => [...document.querySelector(".ws-frame canvas").getContext("2d").getImageData(50, 50, 1, 1).data]), was = await px(); await p.evaluate(() => window.__g.forEach(g => g.getExtension("WEBGL_lose_context").loseContext())); await p.waitForTimeout(200); await btn(p, "Forward one frame").click(); await p.waitForTimeout(600); const is = await px();
    ok("gpu: losing the graphics context keeps the picture and its color", was[0] > 40 && Math.abs(is[0] - was[0]) < 6 && Math.max(...is.slice(0, 3)) - Math.min(...is.slice(0, 3)) < 6, [was, is]);
  },
  async unread() {
    const bad = JSON.stringify({ schema: 2, id: "x", layers: [{ id: "keep" }] }), p = await open({ init: ([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, arg: [KEY, bad] }); const d = await draft(p);
    ok("unread: a draft that can't be opened is kept beside the new one", d.schema === 1 && await p.evaluate(k => localStorage.getItem(k + ".unread"), KEY) === bad && (await p.locator("[role=alert]").first().textContent()).includes("copy of the old one was kept"), await p.locator("[role=alert]").allTextContents());
  },
  async leave() {
    const init = ([k, T, s]) => { window.__u = new Set(); const C = URL.createObjectURL, R = URL.revokeObjectURL; URL.createObjectURL = b => { const u = C.call(URL, b); window.__u.add(u); return u; }; URL.revokeObjectURL = u => { window.__u.delete(u); R.call(URL, u); }; window.__v = []; const c = document.createElement.bind(document); document.createElement = (t, ...a) => { const e = c(t, ...a); if (t === "video") window.__v.push(e); return e; }; eval("(" + s + ")")([k, T]); };
    const arg = [...short[1], String(short[0])], state = p => p.evaluate(() => ({ title: document.title, playing: window.__v.filter(v => !v.paused).length, urls: window.__u.size }));
    const p = await open({ init, arg }); await make(p); await p.waitForTimeout(900); await btn(p, "Back").click(); const asked = await toast(p), first = (await state(p)).title; await btn(p, "Back").click(); await p.waitForTimeout(2500); const s = await state(p);
    ok("leave: Back during a save asks first", asked.join().includes("still saving") && first !== "back", [asked, first]); ok("leave: leaving stops the save and lets go of its files", s.title === "back" && s.playing === 0 && s.urls === 0, s); await p.context().close();
    const q = await open({ init, arg }); await make(q); const done = await saved(q); await btn(q, "Back").click(); await q.waitForTimeout(300); const z = await state(q); ok("leave: leaving after a save lets go of the finished file", done && z.title === "back" && z.urls === 0, [done, z]);
  },
};
const run = async k => { try { await S[k](); } catch (e) { ok(k + ": ran to the end", false, e.message.slice(0, 400)); } }, wipe = async () => { for (const c of b.contexts()) await c.close(); };
const saves = ["tap", "timing", "link", "old", "leave"], pick = Object.keys(S).filter(k => !only || k === only), quick = pick.filter(k => !saves.includes(k)), worker = async () => { for (let k; (k = quick.shift());) await run(k); };
await Promise.all([worker(), worker(), worker()]); await wipe();
for (const k of pick.filter(k => saves.includes(k))) { await run(k); await wipe(); }
await b.close(); console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
