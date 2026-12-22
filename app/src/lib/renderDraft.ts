// Batch 3 export: renders the draft in this browser by playing each clip and recording a canvas
// plus the processed sound. Nothing is uploaded. Timing follows the browser's playback, so the
// result is labelled approximate. The same frame math drives the editor preview.
import {
  TB, DIP, CAP_DEFAULT, clipLen, mapCues, sampleKeys, sec, totalLen, type Clip, type ClipFx, type EditDoc, type Ticks,
} from "./editModel.ts";

export type Frame = { s: number; x: number; y: number; o: number; filter: string; fill: boolean; fx: number; fy: number };

export function lookFilter(fx?: ClipFx): string {
  const a = fx?.amount ?? 1;
  if (fx?.look === "mono") return `grayscale(${a})`;
  if (fx?.look === "grade") return `contrast(${(1 + 0.12 * a).toFixed(3)}) saturate(${(1 + 0.18 * a).toFixed(3)}) sepia(${(0.08 * a).toFixed(3)})`;
  return "none";
}
export function frameAt(c: Clip, src: Ticks): Frame {
  const k = sampleKeys(c.fx, src);
  return { ...k, filter: lookFilter(c.fx), fill: c.fx?.fit !== "fit", fx: c.fx?.focalX ?? 0.5, fy: c.fx?.focalY ?? 0.5 };
}
/** Brightness for a dip to black around cuts (0 = black). */
export function dipLevel(d: EditDoc, index: number, offset: Ticks): number {
  const c = d.clips[index], half = DIP / 2;
  let v = 1;
  if (c.into === "dip" && index > 0 && offset < half) v = Math.min(v, offset / half);
  const next = d.clips[index + 1];
  if (next?.into === "dip" && clipLen(c) - offset < half) v = Math.min(v, (clipLen(c) - offset) / half);
  return Math.max(0, v);
}
/** Clip volume at an offset into the clip, with fades and mute. */
export function gainAt(c: Clip, offset: Ticks): number {
  const f = c.fx; if (f?.mute) return 0;
  let g = f?.gain ?? 1;
  if (f?.fadeIn && offset < f.fadeIn) g *= offset / f.fadeIn;
  const left = clipLen(c) - offset;
  if (f?.fadeOut && left < f.fadeOut) g *= left / f.fadeOut;
  return Math.max(0, g);
}

export function pickMime(): string {
  for (const m of ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"])
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

function drawFrame(ctx: CanvasRenderingContext2D, v: HTMLVideoElement, f: Frame, dim: number) {
  const W = ctx.canvas.width, H = ctx.canvas.height, vw = v.videoWidth || W, vh = v.videoHeight || H;
  ctx.save();
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  const base = f.fill ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh);
  const dw = vw * base * f.s, dh = vh * base * f.s;
  // focal point stays put when filling; offsets are a fraction of the frame
  const dx = (W - dw) * (f.fill ? f.fx : 0.5) + f.x * W, dy = (H - dh) * (f.fill ? f.fy : 0.5) + f.y * H;
  ctx.globalAlpha = f.o * dim;
  ctx.filter = f.filter;
  ctx.drawImage(v, dx, dy, dw, dh);
  ctx.restore();
}

export function wrapLines(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean), out: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? cur + " " + w : w;
    if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t;
  }
  if (cur) out.push(cur);
  if (out.length <= lines) return out;
  const head = out.slice(0, lines - 1);
  return [...head, out.slice(lines - 1).join(" ")]; // never drop words: the last line holds the rest
}

function drawCaption(ctx: CanvasRenderingContext2D, d: EditDoc, t: Ticks) {
  const st = d.capStyle || CAP_DEFAULT;
  const q = mapCues(d).find(c => t >= c.start && t < c.end);
  if (!q) return;
  const W = ctx.canvas.width, H = ctx.canvas.height, size = Math.round(W * 0.058 * st.size);
  ctx.save();
  ctx.font = `700 ${size}px "DM Sans", system-ui, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const lines = wrapLines(ctx, q.text, W * 0.82, st.lines);
  const lh = size * 1.2, top = H * st.anchor - (lines.length * lh) / 2;
  if (st.bg) {
    const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + size;
    ctx.fillStyle = "rgba(14,14,14,.78)"; ctx.fillRect(W / 2 - w / 2, top - size * 0.3, w, lines.length * lh + size * 0.6);
    ctx.fillStyle = st.emphasis; ctx.fillRect(W / 2 - w / 2, top - size * 0.3, size * 0.18, lines.length * lh + size * 0.6);
  }
  lines.forEach((l, i) => {
    const y = top + lh * (i + 0.5);
    if (!st.bg) { ctx.lineWidth = size * 0.14; ctx.strokeStyle = "#000"; ctx.strokeText(l, W / 2, y); }
    ctx.fillStyle = "#fff"; ctx.fillText(l, W / 2, y);
  });
  ctx.restore();
}

const once = (el: HTMLElement, ev: string) => new Promise<void>(r => el.addEventListener(ev, () => r(), { once: true }));

export async function renderDraft(d: EditDoc, onProgress: (p: number) => void, signal: { stop: boolean }): Promise<{ blob: Blob; mime: string }> {
  const mime = pickMime();
  if (!mime) throw new Error("This browser can't record video. Try Chrome or Safari on a newer phone.");
  const v = document.createElement("video");
  v.crossOrigin = "anonymous"; v.playsInline = true; v.preload = "auto"; v.src = d.base.url;
  await Promise.race([once(v, "loadedmetadata"), new Promise((_, no) => setTimeout(() => no(new Error("The video didn't load.")), 20000))]);
  const W = v.videoWidth >= v.videoHeight ? 1920 : 1080, H = v.videoWidth >= v.videoHeight ? 1080 : 1920;
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const ac = new AudioContext();
  const src = ac.createMediaElementSource(v), gain = ac.createGain(), dest = ac.createMediaStreamDestination();
  src.connect(gain).connect(dest);
  const stream = new MediaStream([...canvas.captureStream(d.base.fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const total = totalLen(d);
  let seq = 0;
  rec.start(); rec.pause();
  try {
    for (let i = 0; i < d.clips.length; i++) {
      const c = d.clips[i];
      v.currentTime = sec(c.in); await once(v, "seeked");
      await v.play(); if (rec.state === "paused") rec.resume();
      await new Promise<void>((done, fail) => {
        let finished = false;
        const finish = () => { if (finished) return; finished = true; v.pause(); v.removeEventListener("ended", finish); done(); };
        // The last frame of a file fires no further frame callback, so "ended" also closes the clip.
        v.addEventListener("ended", finish);
        const tick = () => {
          if (finished) return;
          if (signal.stop) { fail(new Error("Export stopped.")); return; }
          const now = Math.round(v.currentTime * TB), off = Math.min(clipLen(c), Math.max(0, now - c.in));
          gain.gain.value = gainAt(c, off);
          drawFrame(ctx, v, frameAt(c, now), dipLevel(d, i, off));
          drawCaption(ctx, d, seq + off);
          onProgress(Math.min(1, (seq + off) / total));
          if (now >= c.out - Math.round(TB / d.base.fps / 2) || v.ended) { finish(); return; }
          if ("requestVideoFrameCallback" in v) (v as any).requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
        };
        tick();
      });
      rec.pause();
      seq += clipLen(c);
    }
    rec.resume();
    const stopped = once(rec as unknown as HTMLElement, "stop");
    rec.stop(); await stopped;
  } finally {
    v.pause(); v.removeAttribute("src"); void ac.close();
  }
  onProgress(1);
  return { blob: new Blob(chunks, { type: mime.split(";")[0] }), mime };
}
