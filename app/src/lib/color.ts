// Color settings beyond the sliders: curves, balance, .cube files, ready-made looks. Pure, so it can be
// tested. The one grader in compose.ts applies all of it, for the preview and the saved file alike.
import { COLOR_KEYS, type ClipFx, type Curves, type Tone } from "./editModel.ts";

export const COLOR_FX = ["look", "amount", "color", "curve", "tone", "lut", "lutAmount"] as const;
export type ColorFx = Pick<ClipFx, typeof COLOR_FX[number]>;
/** Just the color part of a clip's settings, with every field named so applying it also clears old ones. */
export const colorOf = (fx?: ClipFx): ColorFx => Object.fromEntries(COLOR_FX.map(k => [k, fx?.[k] === undefined ? undefined : structuredClone(fx[k])]));
export const FLAT: readonly number[] = [0, 0.25, 0.5, 0.75, 1];
const bent = (p?: number[]) => !!p && p.some((v, i) => Math.abs(v - FLAT[i]) > 0.002);
export const hasCurve = (c?: Curves) => !!c && (bent(c.m) || bent(c.r) || bent(c.g) || bent(c.b));
export const hasTone = (t?: ClipFx["tone"]) => !!t && [t.s, t.m, t.h].some(z => z && (z.x || z.y || z.l));
export const hasLut = (fx?: ClipFx) => !!fx?.lut && (fx.lutAmount ?? 1) > 0;
export const hasColor = (fx?: ClipFx) => (!!fx?.look && fx.look !== "original" && (fx.amount ?? 1) > 0) || COLOR_KEYS.some(k => fx?.color?.[k]) || hasCurve(fx?.curve) || hasTone(fx?.tone) || hasLut(fx);

// --- curves --------------------------------------------------------------------------------
/** A smooth curve through five evenly spaced points that never overshoots between them. */
export function curveAt(p: readonly number[], x: number): number {
  const n = p.length - 1, d = p.slice(1).map((v, i) => (v - p[i]) * n), m = p.map((_, i) => i === 0 ? d[0] : i === n ? d[n - 1] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  const at = Math.max(0, Math.min(1, x)) * n, i = Math.min(n - 1, Math.floor(at)), t = at - i, h = 1 / n, a = t * t * (3 - 2 * t);
  return Math.max(0, Math.min(1, p[i] * (1 - a) + p[i + 1] * a + h * m[i] * t * (1 - t) * (1 - t) - h * m[i + 1] * t * t * (1 - t)));
}
/** 256 steps of red, green and blue: the main curve first, then each color's own. */
export function curveTable(c: Curves): Uint8Array {
  const out = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) { const v = curveAt(c.m || FLAT, i / 255); [c.r, c.g, c.b].forEach((p, k) => { out[i * 4 + k] = Math.round(curveAt(p || FLAT, v) * 255); }); out[i * 4 + 3] = 255; }
  return out;
}

// --- shadow, midtone and highlight balance ---------------------------------------------------
/** What a zone adds to red, green and blue. x and y sit on a color wheel: right is red, a third of a turn on is green. */
export function toneShift(z?: Tone): [number, number, number] {
  if (!z) return [0, 0, 0];
  const x = z.x || 0, y = z.y || 0, l = z.l || 0, k = 0.3;
  return [x, -0.5 * x + 0.866 * y, -0.5 * x - 0.866 * y].map(v => v * k + l * k) as [number, number, number];
}

// --- .cube files -----------------------------------------------------------------------------
export type Cube = { title: string; size: number; min: number[]; max: number[]; data: Uint8Array }; // data: r, g, b, 255 with red changing fastest
export const LUT_MAX = 12e6;
export function parseCube(text: string): Cube | { error: string } {
  let size = 0, title = "", min = [0, 0, 0], max = [1, 1, 1], n = 0, data: Uint8Array | null = null;
  const three = (s: string[]) => s.length === 3 && s.every(v => v !== "" && Number.isFinite(Number(v))) ? s.map(Number) : null;
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(); if (!line || line[0] === "#") continue;
    const part = line.split(/\s+/), key = part[0].toUpperCase(), rest = part.slice(1);
    if (key === "TITLE") { title = line.slice(5).trim().replace(/^"|"$/g, ""); continue; }
    if (key === "LUT_1D_SIZE") return { error: "That is a 1D .cube file. Only 3D ones work here." };
    if (key === "LUT_3D_SIZE") {
      size = Number(rest[0]); if (data || !Number.isInteger(size) || size < 2 || size > 65) return { error: "That .cube file has a size this editor can't use. It takes 2 to 65." };
      data = new Uint8Array(size ** 3 * 4); continue;
    }
    if (key === "DOMAIN_MIN" || key === "DOMAIN_MAX") { const v = three(rest); if (!v) return { error: `Line ${i + 1} of that .cube file can't be read.` }; if (key === "DOMAIN_MIN") min = v; else max = v; continue; }
    if (key === "LUT_3D_INPUT_RANGE") { const a = Number(rest[0]), b = Number(rest[1]); if (rest.length < 2 || !Number.isFinite(a) || !Number.isFinite(b)) return { error: `Line ${i + 1} of that .cube file can't be read.` }; min = [a, a, a]; max = [b, b, b]; continue; }
    if (/^[A-Z_]/.test(key) && !/^(NAN|INF)/.test(key)) continue; // a note from the program that made it
    const v = three(part); if (!v) return { error: `Line ${i + 1} of that .cube file can't be read.` };
    if (!data) return { error: "That isn't a 3D .cube file: its size is missing." };
    if (n >= size ** 3) return { error: `That .cube file has more colors than its size of ${size} allows.` };
    v.forEach((x, k) => { data![n * 4 + k] = Math.round(Math.max(0, Math.min(1, x)) * 255); }); data[n * 4 + 3] = 255; n++;
  }
  if (!data) return { error: "That isn't a 3D .cube file: its size is missing." };
  if (n !== size ** 3) return { error: `That .cube file is cut short: ${n} of ${size ** 3} colors.` };
  if (max.some((v, i) => v <= min[i])) return { error: "That .cube file has a color range that can't be used." };
  return { title, size, min, max, data };
}

// --- ready-made looks ------------------------------------------------------------------------
export const PRESETS: { id: string; label: string; fx: ColorFx }[] = [
  { id: "bright", label: "Clean and bright", fx: { color: { exposure: 0.14, contrast: 0.06, shadows: 0.24, highlights: -0.12 } } },
  { id: "warm", label: "Warm skin", fx: { color: { temp: 0.2, saturation: 0.06, shadows: 0.08 }, tone: { h: { x: 0.18, y: 0.12 } } } },
  { id: "cool", label: "Cool night", fx: { color: { exposure: -0.12, contrast: 0.14, temp: -0.24 }, tone: { s: { x: -0.2, y: -0.34 } } } },
  { id: "faded", label: "Faded film", fx: { color: { saturation: -0.22 }, curve: { m: [0.1, 0.3, 0.52, 0.74, 0.93] }, tone: { h: { x: 0.14, y: 0.08 } } } },
  { id: "rich", label: "Dark and rich", fx: { color: { exposure: -0.1, saturation: 0.14 }, curve: { m: [0, 0.18, 0.48, 0.78, 1] } } },
  { id: "teal", label: "Gold light, teal shadows", fx: { color: { contrast: 0.1 }, tone: { s: { x: -0.4, y: -0.06 }, h: { x: 0.34, y: 0.24 } } } },
  { id: "bw", label: "Strong black and white", fx: { look: "mono", amount: 1, curve: { m: [0, 0.16, 0.5, 0.84, 1] } } },
];

// --- scopes: measured from a frame's own pixels ------------------------------------------------
export const BINS = 64;
/** How many pixels sit at each brightness, for red, green and blue. */
export function histogram(px: ArrayLike<number>): { r: number[]; g: number[]; b: number[] } {
  const r = Array(BINS).fill(0), g = Array(BINS).fill(0), b = Array(BINS).fill(0);
  for (let i = 0; i < px.length; i += 4) { r[px[i] >> 2]++; g[px[i + 1] >> 2]++; b[px[i + 2] >> 2]++; }
  return { r, g, b };
}
/** Brightness left to right across the frame: counts by [column + row * cols], row 0 is white. */
export function waveform(px: ArrayLike<number>, w: number, h: number, cols: number, rows: number): Uint32Array {
  const out = new Uint32Array(cols * rows);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, v = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
    out[Math.min(cols - 1, Math.floor((x * cols) / w)) + Math.min(rows - 1, Math.floor((1 - v) * rows)) * cols]++;
  }
  return out;
}

// --- looks and a copied color, kept on this device ----------------------------------------------
export type Look = { id: string; name: string; fx: ColorFx };
const LOOKS_AT = "studio.color.looks.v1", COPY_AT = "studio.color.copied";
function read<T>(key: string, none: T): T { try { return JSON.parse(localStorage.getItem(key) || "") ?? none; } catch { return none; } }
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };
export const savedLooks = (): Look[] => { const l = read<Look[]>(LOOKS_AT, []); return Array.isArray(l) ? l.filter(x => x && x.id && x.name && x.fx && typeof x.fx === "object") : []; };
export const LOOKS_MOST = 40;
export const keepLooks = (l: Look[]) => write(LOOKS_AT, l.slice(0, LOOKS_MOST));
// For any screen that lists the saved looks. Each reads the list again first, so a look saved elsewhere isn't lost.
/** Give a look another name. Returns why it couldn't, or "". */
export function renameLook(id: string, name: string): string {
  const to = name.trim().slice(0, 40), list = savedLooks(); if (!to) return "Type a name first.";
  if (!list.some(l => l.id === id)) return "That look is no longer saved on this device.";
  return keepLooks(list.map(l => l.id === id ? { ...l, name: to } : l)) ? "" : NO_ROOM;
}
/** Delete a look. Clips that use it keep their color. Returns why it couldn't, or "". */
export const dropLook = (id: string): string => keepLooks(savedLooks().filter(l => l.id !== id)) ? "" : NO_ROOM;
const NO_ROOM = "This device's storage is full, so that change wasn't saved.";
/** What a look is made of, in plain words. */
export function lookParts(fx: ColorFx): string[] {
  return [fx.look === "mono" ? "Black and white" : fx.look === "grade" ? "House grade" : "", COLOR_KEYS.some(k => fx.color?.[k]) ? "Sliders" : "", hasCurve(fx.curve) ? "Curve" : "", hasTone(fx.tone) ? "Balance" : "", hasLut(fx) ? `LUT: ${fx.lut!.name}` : ""].filter(Boolean);
}
export const copyColor = (fx?: ClipFx) => write(COPY_AT, colorOf(fx));
export const copiedColor = () => { const c = read<ColorFx | null>(COPY_AT, null); return c && typeof c === "object" ? colorOf(c) : null; };
