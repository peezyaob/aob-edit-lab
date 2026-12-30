// The render worker's hand for the Director's sounds and effects. It runs the editor's own files (app/src/lib/soundfx.ts and reelfx.ts),
// so a finished video looks and sounds the way the editor does. Nothing is drawn or made here twice.
//   node draw.ts sounds DIR id id ...   writes DIR/id.wav for each
//   node draw.ts box JOB                says where words or a graphic would sit: {"y":0.36,"box":[top,low]} or {"y":null}
//   node draw.ts frames JOB             pictures in on stdin (RGBA), the same pictures with the effect on stdout. JOB.clear: nothing comes in, the effect alone goes out
import { writeFileSync, readSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Job = { effect: string; W: number; H: number; fps: number; n: number; secs: number; text?: string; x?: number; y?: number; clear?: boolean; keepOff?: [number, number][] };
const [, , what, ...rest] = process.argv;

if (what === "sounds") {
  const { soundFx, wav } = await import("../../app/src/lib/soundfx.ts"), [dir, ...ids] = rest;
  for (const id of ids) { const f = soundFx(id); if (!f) throw new Error("No sound called " + id); writeFileSync(`${dir}/${f.id}.wav`, Buffer.from(await wav(f).arrayBuffer())); }
} else {
  const { createCanvas, GlobalFonts, ImageData } = await import("@napi-rs/canvas"), fonts = fileURLToPath(new URL("../../scripts/fonts/", import.meta.url));
  for (const [file, name] of [["BarlowCondensed-ExtraBold.ttf", "Barlow Condensed"], ["DMSans.ttf", "DM Sans"], ["JetBrainsMono.ttf", "JetBrains Mono"]]) if (!GlobalFonts.registerFromPath(fonts + file, name)) throw new Error("A font is missing: " + file);
  (globalThis as any).document = { createElement: () => createCanvas(1, 1) };
  const { drawReelFx, reelFx } = await import("../../app/src/lib/reelfx.ts"), { TB } = await import("../../app/src/lib/editModel.ts");
  const job: Job = JSON.parse(rest[0]), { W, H } = job, f = reelFx(job.effect); if (!f) throw new Error("No effect called " + job.effect);
  const ctx = createCanvas(W, H).getContext("2d") as any, layer = (y?: number): any => ({ kind: "effect", effect: f.id, start: 0, end: Math.round(job.secs * TB), ...(job.text ? { text: job.text } : {}), ...(job.x === undefined ? {} : { x: job.x }), ...(y === undefined ? {} : { y }) });
  const draw = (s: number, y?: number) => drawReelFx(ctx, layer(y), Math.round(s * TB), { markers: [] });
  if (what === "box") {
    // The first height at which it stays off his face and the captions, trying its usual one first.
    let found: { y: number | null; box?: [number, number] } = { y: null };
    for (const y of [f.at?.[1] ?? 0.36, 0.24, 0.18, 0.3, 0.58, 0.64, 0.5]) {
      ctx.clearRect(0, 0, W, H); const b = draw(job.secs / 2, y); if (!b) { found = { y, box: [0, H] }; break; } // a full card
      const top = b.y * H, low = top + b.h * H;
      if (top >= H * 0.07 && low <= H * 0.86 && !(job.keepOff || []).some(([a, z]) => top < z && low > a)) { found = { y, box: [Math.round(top), Math.round(low)] }; break; }
    }
    console.log(JSON.stringify(found));
  } else {
    const size = W * H * 4, pic = Buffer.alloc(size); let had = false;
    for (let i = 0; i < job.n; i++) {
      if (!job.clear) { let got = 0; while (got < size) { const n = readSync(0, pic, got, size - got, null); if (!n) break; got += n; } if (got === size) had = true; else if (!had) throw new Error("No picture came in"); // past the end the last picture stays
        ctx.putImageData(new ImageData(new Uint8ClampedArray(pic.buffer, pic.byteOffset, size), W, H), 0, 0); }
      else ctx.clearRect(0, 0, W, H);
      draw(i / job.fps, job.y);
      const out = ctx.getImageData(0, 0, W, H).data; let sent = 0; while (sent < size) sent += writeSync(1, out, sent, size - sent);
    }
  }
}
