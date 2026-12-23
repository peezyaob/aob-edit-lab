// Saves real edits in Chromium and measures the files with ffmpeg. Run: node tests/browser/export.mjs
// Needs: `npx vite --port 5199` (or LAB_PORT), ffmpeg, and app/dev/clip.webm + beat.wav from tests/browser/make-media.sh.
// Chromium here records WebM. An iPhone records MP4, which this can't cover.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const dir = mkdtempSync(join(tmpdir(), "edit-")), only = process.argv[2];
const px = (f, t, x = 0.5, y = 0.2) => [...execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", f, "-frames:v", "1", "-vf", `crop=8:8:iw*${x}:ih*${y},scale=1:1`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])];
const pcm = (f, a, d) => { const b = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-ss", String(a), "-t", String(d), "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], { maxBuffer: 1e9 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const level = (s, hz) => { let a = 0, b = 0; for (let i = 0; i < s.length; i++) { a += s[i] * Math.cos((2 * Math.PI * hz * i) / 8000); b += s[i] * Math.sin((2 * Math.PI * hz * i) / 8000); } return (2 * Math.hypot(a, b)) / s.length; };
const span = f => Number(execFileSync("ffmpeg", ["-v", "quiet", "-i", f, "-f", "null", "-progress", "pipe:1", "/dev/null"]).toString().match(/out_time_us=(\d+)/g).pop().split("=")[1]) / 1e6;
const near = (c, w, tol = 32) => c.every((v, i) => Math.abs(v - w[i]) <= tol);
const RED = [192, 48, 48], GREEN = [48, 160, 64], BLUE = [48, 64, 192];
let bad = 0; const ok = (name, pass, got) => { console.log(`${pass ? "ok  " : "FAIL"} ${name}${pass ? "" : "  got " + JSON.stringify(got)}`); if (!pass) bad++; };

// Each case builds an edit in the page, saves it, then checks the file.
const CASES = {
  async cuts(f) { // red 1-3, blue 9-11, green 5-6: reordered and trimmed
    ok("cuts: length 5 s", Math.abs(span(f) - 5) < 0.25, span(f));
    ok("cuts: red, blue, green in the new order", near(px(f, 1), RED) && near(px(f, 3), BLUE) && near(px(f, 4.5), GREEN), [px(f, 1), px(f, 3), px(f, 4.5)]);
        ok("cuts: each clip keeps its own sound", level(pcm(f, 0.5, 1), 300) > 0.05 && level(pcm(f, 2.5, 1), 900) > 0.05 && level(pcm(f, 4.3, 0.5), 600) > 0.05 && level(pcm(f, 2.5, 1), 300) < 0.02);
    const seen = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-vf", "fps=100,crop=8:8:iw/2:ih/5,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]); let look = 0; while (seen[look * 3] > 120) look++;
    let hear = 1.7; while (hear < 2.4 && level(pcm(f, hear, 0.02), 900) < level(pcm(f, hear, 0.02), 300)) hear += 0.01;
    const lead = look / 100 - 2; ok(`cuts: a still lead-in of at most 0.2 s before the edit starts (${lead.toFixed(2)} s)`, lead > -0.04 && lead <= 0.2, lead);
    ok(`cuts: picture and sound change together (within 50 ms; ${Math.round((hear - look / 100) * 1000)} ms)`, Math.abs(hear - look / 100) < 0.05, [look / 100, hear]);
    const gap = pcm(f, 1.7, 0.6); let run = 0, worst = 0; for (const v of gap) { run = Math.abs(v) < 0.002 ? run + 1 : 0; worst = Math.max(worst, run); } ok("cuts: no hole in the sound at the cut (under 40 ms)", worst / 8 < 40, worst / 8);
  },
  async speed(f) { ok("speed: 4 s at 2x lasts 2 s, then normal speed", Math.abs(span(f) - 4) < 0.25 && near(px(f, 1), RED) && near(px(f, 3), GREEN), [span(f), px(f, 1), px(f, 3)]);
    ok("speed: the voice keeps its pitch", level(pcm(f, 0.6, 1), 300) > 0.03, level(pcm(f, 0.6, 1), 300)); },
  async layers(f) {
    ok("layers: B-roll covers the footage only while it's on", near(px(f, 0.5), RED) && near(px(f, 1.5), [240, 200, 40]) && near(px(f, 2.6), RED), [px(f, 0.5), px(f, 1.5), px(f, 2.6)]);
    ok("layers: accent line drawn at its place", near(px(f, 3.2, 0.5, 0.8), [227, 38, 97]) && near(px(f, 2.6, 0.5, 0.8), RED), px(f, 3.2, 0.5, 0.8));
    ok("layers: hidden layer stays out", near(px(f, 3.2, 0.5, 0.9), RED), px(f, 3.2, 0.5, 0.9));
    const g = px(f, 3.8, 0.5, 0.2); ok("layers: black and white effect is in the file", Math.max(...g) - Math.min(...g) < 12, g);
    ok("layers: keyframed box moved left to right", near(px(f, 2.3, 0.2, 0.6), [255, 248, 237]) && !near(px(f, 2.3, 0.8, 0.6), [255, 248, 237]) && near(px(f, 3.4, 0.8, 0.6), [255, 248, 237], 60), [px(f, 2.3, 0.2, 0.6), px(f, 3.4, 0.8, 0.6)]);
  },
  async sound(f) {
    ok("sound: muted footage is silent, music plays on", level(pcm(f, 1, 2), 300) < 0.004 && level(pcm(f, 0.4, 3), 110) > 0.01, [level(pcm(f, 1, 2), 300), level(pcm(f, 0.4, 3), 110)]);
    const quiet = pcm(f, 3, 1), loud = pcm(f, 0.5, 1), top = s => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0); ok("sound: music dips under speech", top(quiet) < top(loud) * 0.5, [top(quiet), top(loud)]);
    const s = pcm(f, 0, 6), hits = []; for (let i = 0; i < s.length - 80; i += 40) { let e = 0; for (let j = i; j < i + 80; j++) e = Math.max(e, Math.abs(s[j])); if (e > 0.02 && (!hits.length || i / 8000 - hits[hits.length - 1] > 0.3)) hits.push(i / 8000); }
    ok("sound: the very start isn't clipped (first beat in the first 0.12 s, second half a second later)", hits[0] < 0.12 && Math.abs(hits[1] - hits[0] - 0.5) < 0.04, hits.slice(0, 3));
    const gaps = hits.slice(1).map((h, i) => h - hits[i]); ok("sound: beat stays steady across cuts", gaps.length >= 9 && gaps.every(g => Math.abs(g - 0.5) < 0.03), gaps);
  },
  async fade(f) { const top = (a, d) => pcm(f, a, d).reduce((m, v) => Math.max(m, Math.abs(v)), 0), mid = top(1.4, 0.4), end = top(2.4, 0.4); ok("fade: music added before a trim still fades out at the end", mid > 0.1 && end < mid * 0.65, [mid, end]);
    ok("fade: the progress bar reaches the far side", near(px(f, 2.9, 0.8, 0.5), [255, 248, 237]) && !near(px(f, 1, 0.8, 0.5), [255, 248, 237]), [px(f, 2.9, 0.8, 0.5), px(f, 1, 0.8, 0.5)]); },
  async color(f) { const c = px(f, 1); ok("color: exposure up brightens the file", c[0] > 225 && c[1] > 70, c); const m = px(f, 3); ok("color: mono clip is gray", Math.max(...m) - Math.min(...m) < 12, m);
    const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim().split(",").map(Number); ok("color: square canvas saved square", w === 1080 && h === 1080, [w, h]); },
  async captions(f) { ok("captions: unstyled captions are not drawn twice", near(px(f, 1, 0.5, 0.72), RED), px(f, 1, 0.5, 0.72)); },
  async styled(f) { const c = px(f, 1, 0.12, 0.72); ok("captions: styled captions are in the file", !near(c, RED), c); },
};
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  // Recording runs in real time, so only two at once: more would starve each other.
  const queue = Object.keys(CASES).filter(c => !only || c === only), worker = async () => { for (let n; (n = queue.shift());) await run(n); };
  const run = async name => {
    const slow = setTimeout(() => { console.log('FAIL ' + name + ': took over 25 s'); process.exit(1); }, 25000), p = await (await b.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 } })).newPage();
    p.on("pageerror", e => ok(name + ": page error " + e.message, false));
    await p.goto(`http://localhost:${process.env.LAB_PORT || 5199}/dev/editor.html`); await p.waitForFunction(() => window.lab);
    const r = await p.evaluate(async name => {
      const { model: m, layers: L, saveVideo, keepFile, url } = window.lab, T = m.ticks, S = 120000;
      let d = m.createDoc({ videoId: "v", versionIndex: 0, renderId: "x", base: { kind: "render", url, duration: T(12), fps: 30, label: "t" }, captions: name === "sound" ? [{ start: 2.5, end: 4.5, text: "talk" }] : [{ start: 0, end: 3, text: "Hello there my friend this is a test" }] });
      const clip = (a, b, x = {}) => ({ id: m.newId(), in: T(a), out: T(b), ...x }), lay = l => { const r = L.addLayer(d, l); if (r.error) throw new Error(r.error); d = r.doc; return r.id; };
      if (name === "cuts") d = { ...d, clips: [clip(1, 3), clip(9, 11), clip(5, 6)] };
      if (name === "speed") d = { ...d, clips: [clip(0, 4, { speed: 2 }), clip(5, 7)] };
      if (name === "layers") {
        d = { ...d, clips: [clip(0, 4)], captions: [] };
        const c = document.createElement("canvas"); c.width = c.height = 200; const x = c.getContext("2d"); x.fillStyle = "rgb(240,200,40)"; x.fillRect(0, 0, 200, 200);
        const a = await keepFile(new File([await new Promise(r => c.toBlob(r))], "b.png", { type: "image/png" }), "picture");
        lay({ kind: "broll", media: a.id, still: true, x: .5, y: .5, s: 1, start: T(1), end: T(2) });
        lay({ kind: "graphic", shape: "bar", color: "#E32661", x: .5, y: .8, start: T(3), end: T(3.5), s: 3 });
        lay({ kind: "graphic", shape: "bar", color: "#E32661", x: .5, y: .9, start: T(3), end: T(3.5), hidden: true, s: 3 });
        lay({ kind: "graphic", shape: "bar", color: "#FFF8ED", x: .2, y: .6, start: T(2.1), end: T(3.5), keys: [{ t: 0, s: .5, x: .2, y: .6, o: 1 }, { t: T(.3), s: .5, x: .2, y: .6, o: 1 }, { t: T(1.2), s: .5, x: .8, y: .6, o: 1 }] });
        d.layers[d.layers.length - 1].keys.forEach(k => k.s = 1.2);
        lay({ kind: "effect", effect: "mono", amount: 1, start: T(3.5), end: T(4) });
      }
      if (name === "sound") {
        d = { ...d, clips: [clip(0, 1.7), clip(5, 7.1), clip(9, 11.2)].map(c => ({ ...c, fx: { mute: true } })), captions: [{ id: "q", start: T(5.7), end: T(7.1), text: "talk" }, { id: "q2", start: T(9), end: T(9.6), text: "talk" }] };
        const a = await keepFile(new File([await (await fetch("/dev/beat.wav")).blob()], "beat.wav", { type: "audio/wav" }), "sound");
        lay({ kind: "music", media: a.id, mediaLen: T(12), start: 0, end: T(6), gain: 1, duck: 0.8 });
      }
      if (name === "fade") {
        d = { ...d, clips: [clip(0, 3, { fx: { mute: true } })], captions: [] }; const a = await keepFile(new File([await (await fetch("/dev/beat.wav")).blob()], "beat.wav", { type: "audio/wav" }), "sound");
        lay({ kind: "music", media: a.id, mediaLen: T(12), start: 0, end: T(12), gain: 1, fadeOut: T(1) }); lay({ kind: "graphic", shape: "progress", color: "#FFF8ED", x: .5, y: .5, s: 1, start: 0, end: T(12) });
      }
      if (name === "color") d = { ...d, canvas: "1:1", captions: [], clips: [clip(0, 2, { fx: { color: { exposure: .5 } } }), clip(5, 7, { fx: { look: "mono", amount: 1 } })] };
      if (name === "captions") d = { ...d, clips: [clip(0, 2)] };
      if (name === "styled") d = { ...d, clips: [clip(0, 2)], capStyle: { ...m.CAP_DEFAULT, words: true } };
      try { const out = await saveVideo(d, () => {}, { stop: false }), buf = new Uint8Array(await out.blob.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 30000) s += String.fromCharCode(...buf.subarray(i, i + 30000)); return { b64: btoa(s), notes: out.notes }; }
      catch (e) { return { error: e.message }; }
    }, name);
    if (r.error) { ok(name + ": saved", false, r.error); return; }
    if (r.notes.length) console.log("note", name, r.notes[0]);
    const f = join(dir, name + ".webm"); writeFileSync(f, Buffer.from(r.b64, "base64")); clearTimeout(slow); await CASES[name](f); await p.context().close();
  };
  await Promise.all([worker(), worker()]);
} finally { await b.close(); }
console.log(bad ? `${bad} failed` : "all passed", dir); process.exit(bad ? 1 : 0);
