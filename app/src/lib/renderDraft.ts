// The frame, brightness and volume math of an edit. Pure, so it can be tested. compose.ts draws
// with it and player.ts plays and records with it, for the viewer and the export alike.
import {
  DIP, clipLen, sampleKeys, type Clip, type ClipFx, type EditDoc, type Ticks,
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
