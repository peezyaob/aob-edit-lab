// Saves real edits in Chromium and measures the files with ffmpeg. Run: node tests/browser/export.mjs
// Needs: `npx vite --port 5199` (or LAB_PORT), ffmpeg, and app/dev/clip.webm + beat.wav from tests/browser/make-media.sh.
// Chromium here records WebM. An iPhone records MP4, which this can't cover.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
const YELLOW = [200, 180, 40], PURPLE = [130, 40, 160];
// A second file with its own colors, sound and shape, so using the wrong file can't pass by accident.
const take = join(dir, "take.webm"); execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=0xC8B428:s=480x360:r=30:d=3", "-f", "lavfi", "-i", "color=0x8228A0:s=480x360:r=30:d=3", "-f", "lavfi", "-i", "sine=f=1200:d=6", "-filter_complex", "[0][1]concat=n=2:v=1:a=0,format=yuv420p[v]", "-map", "[v]", "-map", "2:a", "-c:v", "libvpx", "-g", "15", "-b:v", "1M", "-c:a", "libopus", take]);
const TAKE = readFileSync(take).toString("base64");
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
    ok("sound: the very start isn't clipped (first beat within the 0.2 s still lead-in, like the picture, second half a second later)", hits[0] < 0.2 && Math.abs(hits[1] - hits[0] - 0.5) < 0.04, hits.slice(0, 3));
    const gaps = hits.slice(1).map((h, i) => h - hits[i]); ok("sound: beat stays steady across cuts", gaps.length >= 9 && gaps.every(g => Math.abs(g - 0.5) < 0.03), gaps);
  },
  async fade(f) { const top = (a, d) => pcm(f, a, d).reduce((m, v) => Math.max(m, Math.abs(v)), 0), mid = top(1.4, 0.4), end = top(2.4, 0.4); ok("fade: music added before a trim still fades out at the end", mid > 0.1 && end < mid * 0.65, [mid, end]);
    ok("fade: the progress bar reaches the far side", near(px(f, 2.9, 0.8, 0.5), [255, 248, 237]) && !near(px(f, 1, 0.8, 0.5), [255, 248, 237]), [px(f, 2.9, 0.8, 0.5), px(f, 1, 0.8, 0.5)]); },
  async color(f) { const c = px(f, 1); ok("color: exposure up brightens the file", c[0] > 225 && c[1] > 70, c); const m = px(f, 3); ok("color: mono clip is gray", Math.max(...m) - Math.min(...m) < 12, m);
    const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim().split(",").map(Number); ok("color: square canvas saved square", w === 1080 && h === 1080, [w, h]); },
  async grade(f, want) { // curve on red, balance on green, a color file at full and half strength on blue
    for (const [i, n] of ["tone curve", "midtone balance", "LUT at full strength", "LUT at half strength"].entries()) { const c = px(f, 0.75 + i); ok(`grade: ${n} is in the file`, near(c, want[i], 20), [c, want[i]]); }
    ok("grade: those four differ from the ungraded colors", !near(want[0], RED, 40) && !near(want[1], GREEN, 40) && !near(want[2], BLUE, 40) && !near(want[3], want[2], 40), want);
  },
  async song(f) { // main file 0-2, added file 1-2 and 4-5, then 2 s of song over nothing
    ok("song: the file is as long as the song", Math.abs(span(f) - 6) < 0.25, span(f));
    ok("song: each clip shows its own file", near(px(f, 1), RED) && near(px(f, 2.5), YELLOW) && near(px(f, 3.5), PURPLE), [px(f, 1), px(f, 2.5), px(f, 3.5)]);
    ok("song: black after the footage ends", near(px(f, 5), [0, 0, 0], 8), px(f, 5));
    ok("song: each clip has its own sound, and none after the footage", level(pcm(f, 0.5, 1), 300) > 0.03 && level(pcm(f, 2.3, 0.5), 1200) > 0.03 && level(pcm(f, 2.3, 0.5), 300) < 0.01 && level(pcm(f, 4.4, 1.4), 1200) < 0.01, [level(pcm(f, 0.5, 1), 300), level(pcm(f, 2.3, 0.5), 1200), level(pcm(f, 4.4, 1.4), 1200)]);
    ok("song: it plays to its end", level(pcm(f, 4.5, 1.3), 110) > 0.01, level(pcm(f, 4.5, 1.3), 110));
  },
  async ahead(f) { // red 2-4, blue 9-12, red 2-4 with footage that runs a little ahead: green follows red in the file, and must never flash by
    const v = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-vsync", "0", "-vf", "crop=8:8:iw/2:ih/5,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]); let green = 0; for (let k = 0; k + 2 < v.length; k += 3) if (near([...v.subarray(k, k + 3)], GREEN)) green++;
    ok("ahead: no frame from past a cut or past the end gets in", v.length > 300 && green === 0, [v.length / 3, green]); ok("ahead: and the length holds", Math.abs(span(f) - 7) < 0.3, span(f));
  },
  async beats(f, want) { // one cut a second over a muted song, one take lined up 3 s in
    ok("beats: the file is as long as the song", Math.abs(span(f) - 6) < 0.25, span(f));
    const seen = want.map((w, i) => px(f, w.at + 0.5)); ok(`beats: all ${want.length} pieces show the right moment of the right file`, want.length === 6 && want.every((w, i) => near(seen[i], w.color)), [want, seen]);
    ok("beats: the clips are silent", level(pcm(f, 0.2, 5.5), 300) < 0.004 && level(pcm(f, 0.2, 5.5), 1200) < 0.004 && level(pcm(f, 0.2, 5.5), 600) < 0.004);
    const s = pcm(f, 0, 6), hits = []; for (let i = 0; i < s.length - 80; i += 40) { let e = 0; for (let j = i; j < i + 80; j++) e = Math.max(e, Math.abs(s[j])); if (e > 0.02 && (!hits.length || i / 8000 - hits[hits.length - 1] > 0.3)) hits.push(i / 8000); }
    const gaps = hits.slice(1).map((h, i) => h - hits[i]); ok("beats: the song never skips across the cuts", hits.length >= 11 && gaps.every(g => Math.abs(g - 0.5) < 0.03), gaps);
    // Chromium's recorder writes scheduled music about 100 ms ahead of the canvas. The save measures that first and holds the music back by as much.
    const v = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-vf", "fps=100,crop=8:8:iw/2:ih/5,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]), late = []; for (let k = 1; k < v.length / 3; k++) if ([0, 1, 2].reduce((n, c) => n + Math.abs(v[k * 3 + c] - v[k * 3 - 3 + c]), 0) > 60) late.push(k / 100 - hits.reduce((n, h) => Math.abs(h - k / 100) < Math.abs(n - k / 100) ? h : n, 9));
    console.log(`note beats: the picture lands ${Math.round(late.reduce((n, x) => n + x, 0) / late.length * 1000)} ms after the beat in this recording`);
    const end = v.subarray(v.length - v.length % 3 - 3); ok("beats: the file ends on its last piece, not on footage past the cut", near([...end], want[want.length - 1].color), [...end]);
    ok("beats: every cut sits the same distance from its beat and lands on it (within 60 ms)", late.length >= 3 && Math.max(...late) - Math.min(...late) < 0.06 && Math.max(...late.map(Math.abs)) < 0.06, late);
  },
  async captions(f) { ok("captions: unstyled captions are not drawn twice", near(px(f, 1, 0.5, 0.72), RED), px(f, 1, 0.5, 0.72)); },
  async styled(f) { const c = px(f, 1, 0.12, 0.72); ok("captions: styled captions are in the file", !near(c, RED), c); },
  async dissolve(f) { // red 1-3 made gray, one second into green, then 0.4 s into a second file at 2x
    ok("dissolve: the length doesn't change (5 s)", Math.abs(span(f) - 5) < 0.25, span(f));
    const v = frames(f), at = t => v.reduce((n, x) => Math.abs(x.t - t) < Math.abs(n.t - t) ? x : n).c, A = at(1), B = at(3.2), C = at(4.75);
    ok("dissolve: each clip is clean outside it, with its own color", Math.max(...A) - Math.min(...A) < 12 && near(B, GREEN) && near(C, PURPLE), [A, B, C]);
    const one = mix(v, A, B, 1.2, 2.9), two = mix(v, B, C, 3.5, 4.7);
    ok(`dissolve: it takes the second it was given (${one.len.toFixed(2)} s) and sits on the cut (${one.mid.toFixed(2)} s)`, Math.abs(one.len - 1) < 0.15 && one.mid > 1.93 && one.mid < 2.25 && one.fit < 0.06, one);
    ok(`dissolve: into another file at 2x too (${two.len.toFixed(2)} s at ${two.mid.toFixed(2)} s)`, Math.abs(two.len - 0.4) < 0.12 && Math.abs(two.mid - one.mid - 2) < 0.08, two);
    ok("dissolve: halfway, the picture is an even mix of both", one.half < 14, one.half);
    const l = (t, hz) => level(pcm(f, one.mid + t - 0.05, 0.1), hz), full = [l(-0.9, 300), l(0.9, 600)];
    ok("dissolve: the sound crosses over", full[0] > 0.05 && full[1] > 0.05 && [l(0, 300) / full[0], l(0, 600) / full[1]].every(x => x > 0.5 && x < 0.9) && l(-0.35, 300) > l(-0.35, 600) * 2 && l(0.35, 600) > l(0.35, 300) * 2, [full, l(0, 300), l(0, 600), l(-0.35, 600), l(0.35, 300)]);
    ok("dissolve: neither sound is left behind", l(0.8, 300) < 0.004 && l(-0.8, 600) < 0.004, [l(0.8, 300), l(-0.8, 600)]);
  },
  async ramp(f) { // 0-10 s: 1x to 2 s, rising to 2x at 6 s, then 2x. Worked out by hand, not with the app's own code.
    const up = s => 2 + Math.log(1 + (s - 2) / 4) * 4, green = up(4), blue = up(6) + 1, total = up(6) + 2, v = shades(f), first = c => v.findIndex(x => near(x, c, 24)) / 50;
    ok(`ramp: the length is ${total.toFixed(2)} s`, Math.abs(span(f) - total) < 0.25, span(f));
    const g = first(GREEN), l = first(BLUE); ok(`ramp: green starts at ${green.toFixed(2)} s, after the still lead-in`, g - green > -0.05 && g - green <= 0.22, g);
    ok(`ramp: blue follows ${(blue - green).toFixed(2)} s later`, Math.abs(l - g - (blue - green)) < 0.06, l - g);
    const lead = g - green, s = (a, b, hz) => { let n = 0, sum = 0; for (let t = a; t < b - 0.1; t += 0.1, n++) sum += level(pcm(f, t + lead, 0.1), hz); return sum / n; };
    ok("ramp: its sound plays where the speed holds, at its own pitch", s(0.4, 1.8, 300) > 0.05 && s(5, 5.6, 600) > 0.03, [s(0.4, 1.8, 300), s(5, 5.6, 600)]);
    const quiet = pcm(f, 2.1 + lead, up(6) - 2.2).reduce((m, x) => Math.max(m, Math.abs(x)), 0); ok("ramp: and is silent while the speed changes", quiet < 0.01, quiet);
  },
  async auto(f, want) { // suggestions added as layers: big word on, one zoom on, one turned off
    ok("auto: it found the number, the opening and the cut", want.what.join() === "Zoom,Big word: 500,Zoom", want.what);
    const gold = (a, y0, y1) => { const b = execFileSync("ffmpeg", ["-v", "error", "-ss", String(a), "-i", f, "-frames:v", "1", "-vf", `scale=270:480,crop=270:${Math.round((y1 - y0) * 480)}:0:${Math.round(y0 * 480)}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]); let n = 0; for (let i = 0; i < b.length; i += 3) if (Math.abs(b[i] - 232) < 30 && Math.abs(b[i + 1] - 197) < 30 && Math.abs(b[i + 2] - 129) < 40) n++; return n; };
    const mid = want.at + 0.6; ok("auto: the big word is in the file, only while it's on", gold(mid, 0.05, want.band[0]) > 150 && gold(want.at + 1.5, 0.05, want.band[0]) < 20, [gold(mid, 0.05, want.band[0]), gold(want.at + 1.5, 0.05, want.band[0])]);
    const on = gold(mid, ...want.band), before = gold(want.at - 0.4, ...want.band); ok("auto: and never on the captions (the same gold there as without it: their own edge line)", Math.abs(on - before) <= 6, [on, before]);
    const tall = t => { const b = execFileSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", f, "-frames:v", "1", "-vf", "scale=540:960,crop=540:200:0:360", "-f", "rawvideo", "-pix_fmt", "gray", "-"]); let n = 0; for (let y = 0; y < 200; y++) { let k = 0; for (let x = 0; x < 540; x++) if (b[y * 540 + x] > 215) k++; if (k > 20) n++; } return n; };
    ok("auto: the zoom at the cut makes the picture bigger by what it said", Math.abs(tall(want.zoom) / tall(want.plain) - want.grow) < 0.05, [tall(want.zoom), tall(want.plain), want.grow]);
    ok("auto: the zoom that was turned off isn't there", Math.abs(tall(0.4) / tall(want.plain) - 1) < 0.04, [tall(0.4), tall(want.plain)]);
  },
};
/** The color of one spot in every frame, at the frame's own time. */
const frames = f => { const b = execFileSync("ffmpeg", ["-v", "quiet", "-i", f, "-vf", "crop=8:8:iw/2:ih/5,scale=1:1", "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]), t = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "frame=pts_time", "-of", "csv=p=0", f]).toString().trim().split("\n").map(parseFloat); return t.map((t, i) => ({ t, c: [...b.subarray(i * 3, i * 3 + 3)] })); };
/** The straight line from A to B through the frames in between: how long it takes, its middle, how far frames stray from it, and how far the most even frame is from a true mix. */
const mix = (v, A, B, from, to) => {
  const d = B.map((x, i) => x - A[i]), n = d.reduce((s, x) => s + x * x, 0), s = v.filter(x => x.t > from && x.t < to).map(x => ({ t: x.t, c: x.c, p: x.c.reduce((s, y, i) => s + (y - A[i]) * d[i], 0) / n })).filter(x => x.p > 0.06 && x.p < 0.94);
  const mt = s.reduce((n, x) => n + x.t, 0) / s.length, mp = s.reduce((n, x) => n + x.p, 0) / s.length, k = s.reduce((n, x) => n + (x.t - mt) * (x.p - mp), 0) / s.reduce((n, x) => n + (x.t - mt) ** 2, 0), h = s.reduce((n, x) => Math.abs(x.p - 0.5) < Math.abs(n.p - 0.5) ? x : n);
  return { len: 1 / k, mid: mt + (0.5 - mp) / k, frames: s.length, fit: Math.max(...s.map(x => Math.abs(x.p - mp - k * (x.t - mt)))), half: Math.max(...h.c.map((x, i) => Math.abs(x - A[i] - d[i] * h.p))) };
};
/** The color of one spot, 50 times a second. */
const shades = f => { const b = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-vf", "fps=50,crop=8:8:iw/2:ih/5,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]); return Array.from({ length: Math.floor(b.length / 3) }, (_, i) => [...b.subarray(i * 3, i * 3 + 3)]); };
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  // Recording runs in real time, so only two at once: more would starve each other.
  const queue = Object.keys(CASES).filter(c => !only || c === only), worker = async () => { for (let n; (n = queue.shift());) await run(n); };
  const run = async name => {
    const slow = setTimeout(() => { console.log('FAIL ' + name + ': took over 25 s'); process.exit(1); }, 25000), p = await (await b.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 } })).newPage();
    p.on("request", q => { if (!/^(blob:|data:|http:\/\/localhost)/.test(q.url())) ok(name + ": asked the internet for " + q.url(), false); });
    p.on("pageerror", e => ok(name + ": page error " + e.message, false));
    await p.goto(`http://localhost:${process.env.LAB_PORT || 5199}/dev/editor.html`); await p.waitForFunction(() => window.lab);
    const r = await p.evaluate(async arg => {
      const { name, take } = arg, { model: m, layers: L, song: G, color: C, saveVideo, keepFile, keepCube, url } = window.lab, T = m.ticks, S = 120000;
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
      let want; const must = r => { if (r.error) throw new Error(r.error); return r.doc; };
      if (name === "grade") {
        const lines = ["LUT_3D_SIZE 17"]; for (let b = 0; b < 17; b++) for (let g = 0; g < 17; g++) for (let r = 0; r < 17; r++) lines.push(`${b / 16} ${g / 16} ${r / 16}`); // red and blue trade places
        const a = await keepCube(new File([lines.join("\n")], "swap.cube")), curve = { m: [0, .5, .7, .8, 1] }, tone = { m: { x: .9, l: .2 } }, lut = { id: a.id, name: a.name };
        d = { ...d, captions: [], clips: [clip(0, 1, { fx: { curve } }), clip(5, 6, { fx: { tone } }), clip(9, 10, { fx: { lut } }), clip(10, 11, { fx: { lut, lutAmount: .5 } })].map(c => ({ ...c, out: c.in + T(1) })) };
        const v = document.createElement("video"), k = document.createElement("canvas").getContext("2d"), seen = []; v.muted = true; v.src = url; await new Promise(r => { v.onloadeddata = r; }); // the colors as this browser decodes them
        for (const at of [0.5, 5.5, 9.5]) { v.currentTime = at; await new Promise(r => { v.onseeked = r; }); k.drawImage(v, 0, 0, 300, 150); seen.push([...k.getImageData(150, 30, 1, 1).data].slice(0, 3)); }
        const [red, green, blue] = seen, t = C.curveTable(curve), z = C.toneShift(tone.m), q = (.2126 * green[0] + .7152 * green[1] + .0722 * green[2]) / 255, st = (a, b, v) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); }, w = 1 - (1 - st(0, .5, q)) - st(.5, 1, q);
        want = [red.map((v, i) => t[v * 4 + i]), green.map((v, i) => Math.max(0, Math.min(255, v + z[i] * w * 255))), [...blue].reverse(), [...blue].reverse().map((v, i) => (v + blue[i]) / 2)];
      }
      if (name === "song" || name === "beats") {
        const a = await keepFile(new File([Uint8Array.from(atob(take), c => c.charCodeAt(0))], "take.webm", { type: "video/webm" }), "picture"), s = await keepFile(new File([await (await fetch("/dev/beat.wav")).blob()], "beat.wav", { type: "audio/wav" }), "sound");
        const mine = { media: a.id, mediaLen: T(a.seconds), name: a.name };
        d = { ...d, captions: [], clips: name === "song" ? [clip(0, 2), clip(1, 2, mine), clip(4, 5, mine)] : [clip(0, 4), clip(0, 5.9, mine)] };
        const id = lay({ kind: "music", media: s.id, mediaLen: T(s.seconds), start: 0, end: T(4), gain: 1 }); d = must(G.setMaster(d, id)); d = must(G.trimSong(d, 0, T(6)));
        if (name === "beats") {
          d = must(L.setBeats(d, Array.from({ length: 12 }, (_, i) => T(i / 2)))); d = must(m.setFx(d, "all", { mute: true })); d = must(G.setSync(d, a.id, T(3))); d = must(G.cutOnBeats(d, ["", a.id], 2)); let at = 0;
          want = d.clips.map(c => { const from = c.in / S, w = { at, color: c.media ? (from >= 3 ? [130, 40, 160] : [200, 180, 40]) : from >= 8 ? [48, 64, 192] : from >= 4 ? [48, 160, 64] : [192, 48, 48], in: from }; at += m.clipLen(c) / S; return w; });
        }
      }
      if (name === "ahead") {
        d = { ...d, captions: [], clips: [clip(2, 4), clip(9, 12), clip(2, 4)] }; const P = HTMLMediaElement.prototype, rate = Object.getOwnPropertyDescriptor(P, "playbackRate");
        Object.defineProperty(P, "playbackRate", { ...rate, set(x) { rate.set.call(this, x * 1.07); } });
      }
      if (name === "dissolve") {
        const a = await keepFile(new File([Uint8Array.from(atob(take), c => c.charCodeAt(0))], "take.webm", { type: "video/webm" }), "picture"), mine = { media: a.id, mediaLen: T(a.seconds), name: a.name, speed: 2 };
        d = { ...d, captions: [], clips: [clip(1, 3, { fx: { look: "mono", amount: 1 } }), clip(5, 7), clip(3.7, 5.7, mine)] }; d = must(m.setDissolve(d, d.clips[1].id, T(1))); d = must(m.setDissolve(d, d.clips[2].id, T(0.4)));
      }
      if (name === "ramp") { d = { ...d, captions: [], clips: [clip(0, 10)] }; d = must(m.setRamp(d, [d.clips[0].id], [{ t: T(2), v: 1 }, { t: T(6), v: 2 }])); }
      if (name === "auto") {
        const A = window.lab.auto; d = { ...d, base: { ...d.base, kind: "source" }, capStyle: m.CAP_DEFAULT, captions: [{ id: "q", start: T(0), end: T(3), text: "They charged me 500 dollars" }], clips: [clip(0, 4), clip(5, 7)] };
        const list = A.suggest(d, { ratio: 540 / 960 }); list[0].on = false; const z = list[2], w = list[1], S2 = t => t / S; d = must(A.addIdeas(d, list, 1));
        want = { what: list.map(i => i.what), at: S2(w.start), band: A.captionBand(d, 540 / 960), zoom: S2(z.start + z.len / 2), plain: 5.6, grow: 1 + 0.5 * z.layer.amount };
      }
      try { const out = await saveVideo(d, () => {}, { stop: false }), buf = new Uint8Array(await out.blob.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 30000) s += String.fromCharCode(...buf.subarray(i, i + 30000)); return { b64: btoa(s), notes: out.notes, want }; }
      catch (e) { return { error: e.message }; }
    }, { name, take: TAKE });
    if (r.error) { ok(name + ": saved", false, r.error); return; }
    if (r.notes.length) console.log("note", name, r.notes[0]);
    const f = join(dir, name + ".webm"); writeFileSync(f, Buffer.from(r.b64, "base64")); clearTimeout(slow); await CASES[name](f, r.want); await p.context().close();
  };
  await Promise.all([worker(), worker()]);
} finally { await b.close(); }
console.log(bad ? `${bad} failed` : "all passed", dir); process.exit(bad ? 1 : 0);
