import { parseCube } from "../lib/color.ts";

// Looks as 3D color tables: read, try, mix and copy them. Pure and in the browser, so none of it costs anything.
export const SIZE = 33;
/** SIZE³ colors, red changing fastest, 0 to 1. */
export type Table = Float32Array;
type RGB = [number, number, number];
const clamp = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v, luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Reads one color from a table of any size, the way the render worker does (tetrahedral). */
export function sample(t: ArrayLike<number>, r: number, g: number, b: number, size = SIZE): RGB {
  const n = size - 1, x = clamp(r) * n, y = clamp(g) * n, z = clamp(b) * n, i = Math.min(n - 1, x | 0), j = Math.min(n - 1, y | 0), k = Math.min(n - 1, z | 0), dx = x - i, dy = y - j, dz = z - k;
  const at = (a: number, c: number, d: number) => (i + a + (j + c) * size + (k + d) * size * size) * 3;
  const [p, q, w1, w2, w3] = dx > dy ? dy > dz ? [at(1, 0, 0), at(1, 1, 0), dx, dy, dz] : dx > dz ? [at(1, 0, 0), at(1, 0, 1), dx, dz, dy] : [at(0, 0, 1), at(1, 0, 1), dz, dx, dy]
    : dz > dy ? [at(0, 0, 1), at(0, 1, 1), dz, dy, dx] : dz > dx ? [at(0, 1, 0), at(0, 1, 1), dy, dz, dx] : [at(0, 1, 0), at(1, 1, 0), dy, dx, dz];
  const o = at(0, 0, 0), e = at(1, 1, 1);
  return [0, 1, 2].map(c => t[o + c] * (1 - w1) + t[p + c] * (w1 - w2) + t[q + c] * (w2 - w3) + t[e + c] * w3) as RGB;
}
/** A table from any color rule. */
export function build(f: (r: number, g: number, b: number) => ArrayLike<number>): Table {
  const out = new Float32Array(SIZE ** 3 * 3), n = SIZE - 1; let i = 0;
  for (let b = 0; b < SIZE; b++) for (let g = 0; g < SIZE; g++) for (let r = 0; r < SIZE; r++) { const v = f(r / n, g / n, b / n); for (let c = 0; c < 3; c++) out[i++] = clamp(v[c]); }
  return out;
}
/** A .cube file as our own size. */
export function readCube(text: string): { title: string; table: Table } | { error: string } {
  const c = parseCube(text); if ("error" in c) return c;
  const full = new Float32Array(c.size ** 3 * 3); let i = 0;
  for (const line of text.split(/\r\n|\r|\n/)) { const s = line.trim(); if (/^[-+.\d]/.test(s)) for (const v of s.split(/\s+/)) full[i++] = Number(v); }
  const to = (v: number, k: number) => (v - c.min[k]) / (c.max[k] - c.min[k]);
  return { title: c.title, table: build((r, g, b) => sample(full, to(r, 0), to(g, 1), to(b, 2), c.size)) };
}
export function cubeText(t: Table, title: string): string {
  const l = [`TITLE "${title.replace(/["\r\n]/g, "")}"`, `LUT_3D_SIZE ${SIZE}`];
  for (let i = 0; i < t.length; i += 3) l.push(`${t[i].toFixed(6)} ${t[i + 1].toFixed(6)} ${t[i + 2].toFixed(6)}`);
  return l.join("\n") + "\n";
}
/** 16-bit steps as text, for the database. */
export function pack(t: Table): string {
  const b = new Uint8Array(t.length * 2); t.forEach((v, i) => { const n = Math.round(clamp(v) * 65535); b[i * 2] = n & 255; b[i * 2 + 1] = n >> 8; });
  let s = ""; for (let i = 0; i < b.length; i += 8190) s += String.fromCharCode(...b.subarray(i, i + 8190)); return btoa(s);
}
export function unpack(data: unknown): Table | null {
  if (typeof data !== "string") return null;
  let s: string; try { s = atob(data); } catch { return null; } if (s.length !== SIZE ** 3 * 6) return null;
  const t = new Float32Array(SIZE ** 3 * 3); for (let i = 0; i < t.length; i++) t[i] = (s.charCodeAt(i * 2) | s.charCodeAt(i * 2 + 1) << 8) / 65535; return t;
}
/** A guess: files made for flat log footage pull the middle grays far apart. He can change it. */
export function madeForLog(t: Table, name = ""): boolean {
  if (/\b(d|s|v|c|f|n)?-?log(\d|\s*m)?\b/i.test(name.replace(/_/g, " "))) return true;
  const l = (v: number) => luma(...sample(t, v, v, v)); return (l(0.65) - l(0.35)) / 0.3 > 1.5;
}

export type Side = { table: Table; log: boolean };
/** Two looks in one. Same kind: part way between them. One for log and one normal: the log one first, then the other at that strength. */
export function mix(a: Side, b: Side, part: number): Side {
  if (a.log === b.log) return { log: a.log, table: a.table.map((v, i) => v + (b.table[i] - v) * part) };
  const [log, look, much] = a.log ? [a.table, b.table, part] : [b.table, a.table, 1 - part];
  return { log: true, table: build((r, g, b) => { const v = sample(log, r, g, b), w = sample(look, ...v); return v.map((x, i) => x + (w[i] - x) * much); }) };
}
export const faded = (t: Table, part: number): Table => { const n = SIZE - 1; return build((r, g, b) => { const i = (Math.round(r * n) + Math.round(g * n) * SIZE + Math.round(b * n) * SIZE * SIZE) * 3; return [r, g, b].map((v, c) => v + (t[i + c] - v) * part); }); };

/** Reusable creative adjustment controls. A saved look is a color-only 3D LUT,
 * not an exposure fix for every scene or a spatial effect. */
export const GRADE_CONTROLS = [
  { key: "exposure", label: "Brightness", min: -1, max: 1, step: 0.05 },
  { key: "contrast", label: "Contrast", min: -1, max: 1, step: 0.05 },
  { key: "saturation", label: "Saturation", min: -1, max: 1, step: 0.05 },
  { key: "warmth", label: "Warmth", min: -1, max: 1, step: 0.05 },
  { key: "tint", label: "Tint", min: -1, max: 1, step: 0.05 },
  { key: "shadows", label: "Shadows", min: -1, max: 1, step: 0.05 },
  { key: "highlights", label: "Highlights", min: -1, max: 1, step: 0.05 },
  { key: "fade", label: "Fade blacks", min: 0, max: 1, step: 0.05 },
] as const;
export type GradeSettings = Record<typeof GRADE_CONTROLS[number]["key"], number>;
export const blankGrade = (): GradeSettings => ({ exposure: 0, contrast: 0, saturation: 0, warmth: 0, tint: 0, shadows: 0, highlights: 0, fade: 0 });

/** Adjust a neutral Rec.709 starting point or put a new creative grade over a saved
 * look. In the latter case preserve its input profile; strength never weakens an
 * existing log-to-display transform. The 33³ table is the preview and export. */
export function manualGrade(settings: GradeSettings, strength = 1, base?: Side): Side {
  const a = Object.fromEntries(GRADE_CONTROLS.map(({ key, min, max }) => [key,
    Number.isFinite(settings[key]) ? Math.min(max, Math.max(min, settings[key])) : 0])) as GradeSettings;
  const amount = Number.isFinite(strength) ? clamp(strength) : 1;
  const smooth = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };
  return { log: base?.log === true, table: build((r, g, b) => {
    const original: RGB = base ? sample(base.table, r, g, b) : [r, g, b];
    const bright = original.map(v => v * 2 ** a.exposure);
    const y = luma(bright[0], bright[1], bright[2]), shadow = 1 - smooth(y / 0.6), light = smooth((y - 0.4) / 0.6);
    const balance = [0.1 * a.warmth + 0.055 * a.tint, -0.07 * a.tint, -0.1 * a.warmth + 0.055 * a.tint];
    const shifted = bright.map((v, i) => {
      const tone = 0.28 * (a.shadows * shadow * (a.shadows > 0 ? 1 - clamp(v) : clamp(v))
        + a.highlights * light * (a.highlights > 0 ? 1 - clamp(v) : clamp(v)));
      return (v + tone + balance[i] - 0.5) * (1 + 0.65 * a.contrast) + 0.5;
    });
    const l = luma(shifted[0], shifted[1], shifted[2]);
    return shifted.map((v, i) => {
      const sat = l + (v - l) * (1 + a.saturation);
      const faded = clamp(sat) * (1 - 0.12 * a.fade) + 0.12 * a.fade;
      return original[i] + (faded - original[i]) * amount;
    });
  }) };
}

/** Changes a picture's pixels in place, through each table in turn. */
export function paint(px: Uint8ClampedArray, tables: Table[]) {
  for (let i = 0; i < px.length; i += 4) { let v: RGB = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255]; for (const t of tables) v = sample(t, ...v); px[i] = v[0] * 255 + 0.5; px[i + 1] = v[1] * 255 + 0.5; px[i + 2] = v[2] * 255 + 0.5; }
}
/** Flat log footage never reaches black. Same rule as the render worker (scripts/director_color.py). */
export const BLACK = 0.04;
export function looksLog(px: ArrayLike<number>): boolean {
  const count = new Uint32Array(256); let n = 0; for (let i = 0; i < px.length; i += 4, n++) count[Math.round(luma(px[i], px[i + 1], px[i + 2]))]++;
  let seen = 0; for (let v = 0; v < 256; v++) { seen += count[v]; if (seen >= n * 0.005) return v / 255 >= BLACK; } return false;
}

// --- copying the look of a picture ------------------------------------------------------------------
const lin = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, gam = (v: number) => v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
function lab(r0: number, g0: number, b0: number): RGB {
  const r = lin(r0), g = lin(g0), b = lin(b0), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function rgb(L: number, a: number, b: number): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(v => gam(Math.max(0, v))) as RGB;
}
/** What an ordinary, ungraded picture measures: brightness at five points, and how strong its colors are. */
const PLAIN = { light: [0.2, 0.38, 0.56, 0.74, 0.92], color: 0.075 }, AT = [0.05, 0.25, 0.5, 0.75, 0.95];
export type Look = { light: number[]; color: number; tint: [number, number][] };
/** Measures the look of one or more pictures: contrast, color strength, and the tint of the shadows, middle and highlights. */
export function measure(pictures: ArrayLike<number>[]): Look {
  const all: RGB[] = [];
  for (const px of pictures) for (let i = 0, step = Math.max(1, Math.floor(px.length / 4 / 20000)) * 4; i < px.length; i += step) { const v = lab(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255); if (v[0] > 0.03) all.push(v); } // black bars tell nothing
  if (!all.length) return { light: PLAIN.light, color: 0, tint: [[0, 0], [0, 0], [0, 0]] };
  const L = all.map(v => v[0]).sort((a, b) => a - b), C = all.map(v => Math.hypot(v[1], v[2])).sort((a, b) => a - b), q = (l: number[], p: number) => l[Math.min(l.length - 1, Math.floor(p * l.length))];
  const cuts = [-1, q(L, 0.33), q(L, 0.67), 9];
  // Nearly gray things show the tint best: a red wall is a red wall, not a red grade.
  const tint = [0, 1, 2].map(z => { let a = 0, b = 0, n = 0.02; for (const v of all) if (v[0] > cuts[z] && v[0] <= cuts[z + 1]) { const w = Math.exp(-((Math.hypot(v[1], v[2]) / 0.07) ** 2)); a += v[1] * w; b += v[2] * w; n += w; } return [a / n, b / n] as [number, number]; });
  return { light: AT.map(p => q(L, p)), color: q(C, 0.6), tint };
}
/** A look with the same contrast, color strength and tint as what was measured. It gets close; it can't know the light on that set. */
export function design(look: Look): Table {
  const xs = [0, ...PLAIN.light, 1], ys = [0, ...PLAIN.light.map((v, i) => v + Math.max(-0.16, Math.min(0.16, (look.light[i] - v) * 0.6))), 1];
  for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + 0.02); const top = ys[ys.length - 1];
  const light = (v: number) => { const i = Math.max(1, xs.findIndex(x => x >= Math.min(1, v))); return (ys[i - 1] + (ys[i] - ys[i - 1]) * (Math.min(1, v) - xs[i - 1]) / (xs[i] - xs[i - 1])) / top; };
  const strong = look.color < 0.008 ? 0 : Math.max(0.55, Math.min(1.35, 1 + (look.color / PLAIN.color - 1) * 0.6)), hold = (v: number) => Math.max(-0.05, Math.min(0.05, v * 0.85));
  return build((r, g, b) => {
    const [L, a, c] = lab(r, g, b), low = Math.max(0, 1 - L / 0.55), high = Math.max(0, (L - 0.5) / 0.5), mid = 1 - low - high, ends = Math.min(1, L / 0.15, (1.02 - L) / 0.12); // pure black and white stay clean
    const t = (i: 0 | 1) => strong && ends * (hold(look.tint[0][i]) * low + hold(look.tint[1][i]) * mid + hold(look.tint[2][i]) * high);
    return rgb(light(L), a * strong + t(0), c * strong + t(1));
  });
}

