// One page of a design, drawn once: the board, the list's thumbnails and the saved PNG all call drawPage.
// Never draw something for the board only; guides and handles are page elements on top of the canvas.
import { fontCss, fontId, ink, layText, lineHeight, needs, type Box, type Design, type Item, type Look, type Measure, type Note } from "./design";
import { light, ratio, rgb } from "./brands";
import { getAsset, keepFile, type Asset } from "./media";

export type Pic = HTMLImageElement;
export type Pics = (asset: string) => Pic | null;
let ruler: CanvasRenderingContext2D | null = null;
export const measure: Measure = (css, text) => { ruler = ruler || document.createElement("canvas").getContext("2d")!; ruler.font = css; return ruler.measureText(text).width; };
const clear = (hex: string, a: number) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };

/** Fills the canvas with page `i` and returns where each layer landed, in page pixels.
 *  `until` stops before a layer, for judging what is behind some words. */
export function drawPage(ctx: CanvasRenderingContext2D, d: Design, i: number, pics: Pics, until?: string): Box[] {
  const p = d.pages[i], k = ctx.canvas.width / d.w, boxes: Box[] = [];
  ctx.setTransform(k, 0, 0, ctx.canvas.height / d.h, 0, 0); ctx.globalAlpha = 1; ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = ink(p.bg, d.look, "bg"); ctx.fillRect(0, 0, d.w, d.h);
  for (const it of p.items) {
    if (it.id === until) break; if (it.hidden) continue;
    const laid = it.kind === "text" ? layText(measure, it, d.look, d.w, d.h) : null, b: Box = { id: it.id, x: laid?.x ?? it.x, y: laid?.y ?? it.y, w: laid?.w ?? it.w, h: laid?.h ?? it.h, rot: it.rot || 0 };
    boxes.push(b); ctx.save(); ctx.translate(b.x, b.y); ctx.rotate((b.rot * Math.PI) / 180); ctx.globalAlpha = it.o ?? 1;
    if (laid) { if (it.bg) { ctx.fillStyle = ink(it.bg, d.look); round(ctx, b.w, b.h, Math.min(laid.size * 0.3, b.h / 2)); ctx.fill(); } drawWords(ctx, it, d.look, laid); }
    else if (it.kind === "shape") drawShape(ctx, it, ink(it.color, d.look, "accent"));
    else { const pic = it.kind === "logo" ? d.look.logo && pics(d.look.logo) : it.asset && pics(it.asset); if (pic) drawPic(ctx, it, pic); }
    ctx.restore();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0); return boxes;
}
function round(ctx: CanvasRenderingContext2D, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(-w / 2 + r, -h / 2); ctx.arcTo(w / 2, -h / 2, w / 2, h / 2, r); ctx.arcTo(w / 2, h / 2, -w / 2, h / 2, r); ctx.arcTo(-w / 2, h / 2, -w / 2, -h / 2, r); ctx.arcTo(-w / 2, -h / 2, w / 2, -h / 2, r); ctx.closePath();
}
function drawWords(ctx: CanvasRenderingContext2D, it: Item, look: Look, l: ReturnType<typeof layText>) {
  const id = fontId(it.font, look), lh = l.size * lineHeight(id), al = it.align || "center", x = al === "left" ? -l.w / 2 + l.pad : al === "right" ? l.w / 2 - l.pad : 0;
  ctx.font = fontCss(id, l.size); ctx.textAlign = al; ctx.textBaseline = "middle"; ctx.fillStyle = ink(it.color, look);
  l.lines.forEach((t, i) => ctx.fillText(t, x, (i - (l.lines.length - 1) / 2) * lh));
}
function drawShape(ctx: CanvasRenderingContext2D, it: Item, color: string) {
  const { w, h } = it; ctx.fillStyle = color;
  if (it.shape === "circle") { ctx.beginPath(); ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill(); }
  else if (it.shape === "fade") { const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, clear(color, 0)); g.addColorStop(0.75, clear(color, 0.9)); g.addColorStop(1, clear(color, 1)); ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h); }
  else if (it.shape === "arrow") { const t = h * 0.16, a = Math.min(h / 2, w / 2); ctx.beginPath(); ctx.moveTo(-w / 2, -t); ctx.lineTo(w / 2 - a, -t); ctx.lineTo(w / 2 - a, -h / 2); ctx.lineTo(w / 2, 0); ctx.lineTo(w / 2 - a, h / 2); ctx.lineTo(w / 2 - a, t); ctx.lineTo(-w / 2, t); ctx.closePath(); ctx.fill(); }
  else { round(ctx, w, h, ((it.round || 0) * Math.min(w, h)) / 2); ctx.fill(); }
}
/** Pictures fill their box and are cropped; a logo is always shown whole. */
function drawPic(ctx: CanvasRenderingContext2D, it: Item, p: Pic) {
  const pw = p.naturalWidth, ph = p.naturalHeight, whole = it.kind === "logo", k = (whole ? Math.min : Math.max)(it.w / pw, it.h / ph), w = pw * k, h = ph * k;
  if (!whole) { round(ctx, it.w, it.h, ((it.round || 0) * Math.min(it.w, it.h)) / 2); ctx.clip(); }
  ctx.drawImage(p, -it.w / 2 + (it.w - w) * (whole ? 0.5 : it.fx ?? 0.5), -it.h / 2 + (it.h - h) * (whole ? 0.5 : it.fy ?? 0.5), w, h);
}

// --- fonts and pictures ----------------------------------------------------------------------
const used = (d: Design) => { const m = new Map<ReturnType<typeof fontId>, string>(); for (const i of d.pages.flatMap(p => p.items)) if (i.kind === "text") { const f = fontId(i.font, d.look), t = i.text || ""; m.set(f, (m.get(f) || "") + t + t.toUpperCase()); } return m; };
/** Loads the fonts a design uses. False when one couldn't be reached, so the page can say so. */
export async function readyFonts(d: Design): Promise<boolean> {
  const got = await Promise.all([...used(d)].map(([f, t]) => Promise.race([document.fonts.load(fontCss(f, 40), t || "A"), new Promise<FontFace[]>(ok => setTimeout(ok, 6000, []))]).then(l => l.length > 0, () => false)));
  return got.every(Boolean);
}
export async function decode(b: Blob): Promise<Pic> {
  const im = new Image(), url = URL.createObjectURL(b);
  try { im.src = url; await im.decode(); if (!im.naturalWidth) throw 0; return im; }
  catch { throw new Error("This device can't read that picture. Try a JPG or PNG."); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 0); }
}
const loaded = new Map<string, Pic>();
/** null means the picture is no longer on this device. When storage doesn't answer (iPhones do this) it throws instead, so nobody is told a picture is gone when it isn't. */
export async function loadPic(id: string): Promise<Pic | null> {
  if (loaded.has(id)) return loaded.get(id)!;
  let a: Asset | undefined; try { a = await getAsset(id); } catch { throw new Error("This device's picture storage didn't answer, so nothing was made. Close this and try again."); }
  let p: Pic | null = null; if (a) try { p = await decode(a.blob); } catch { /* unreadable */ } if (!p) return null;
  if (loaded.size > 40) loaded.delete(loaded.keys().next().value!);
  loaded.set(id, p); return p;
}
export const picIds = (d: Design) => [...new Set([...d.pages.flatMap(p => p.items.map(i => i.asset)), d.look.logo].filter((x): x is string => !!x))];
const png = (c: HTMLCanvasElement, type = "image/png", q?: number) => new Promise<Blob>((ok, no) => { try { c.toBlob(b => b ? ok(b) : no(new Error("This device ran out of memory for that picture. Try a smaller page.")), type, q); } catch (e) { no(e); } });
/** The Studio may only save pixels it is allowed to read. Browsers lock a canvas that held anyone else's. */
export const plainError = (e: unknown) => e instanceof DOMException && e.name === "SecurityError" ? "Part of this picture comes from a site that doesn't allow copies, so it can't be saved. Save it to your phone first, then add it from there." : e instanceof Error && e.message ? e.message : "That didn't work. Try again.";

/** Keeps a picture in this device's own storage (studio-media). Very large photos are made smaller first. */
export async function keepPicture(f: File): Promise<{ asset: Asset; pic: Pic }> {
  if (!f.type.startsWith("image/")) throw new Error("Pick a photo.");
  let p = await decode(f), file = f; const big = Math.max(p.naturalWidth, p.naturalHeight);
  const drawing = f.type === "image/svg+xml"; // turned into a plain picture now: some drawings can't be copied, and that has to be said here
  if (big > 2600 || drawing) {
    const c = document.createElement("canvas"), k = (drawing ? 1600 : 2600) / big; c.width = Math.round(p.naturalWidth * k); c.height = Math.round(p.naturalHeight * k); c.getContext("2d")!.drawImage(p, 0, 0, c.width, c.height);
    const see = /png|webp|svg|gif/.test(f.type), b = await png(c, see ? "image/png" : "image/jpeg", 0.93); file = new File([b], f.name, { type: b.type }); p = await decode(b);
  }
  const asset = await keepFile(file, "picture"); loaded.set(asset.id, p); return { asset, pic: p };
}
/** The frame a video is showing, at the video's own size. */
export async function frameOf(v: HTMLVideoElement, name: string): Promise<File> {
  if (!v.videoWidth || v.readyState < 2) throw new Error("The video isn't ready yet. Wait a moment and try again.");
  const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d")!.drawImage(v, 0, 0);
  return new File([await png(c, "image/jpeg", 0.95)], name, { type: "image/jpeg" });
}

// --- saving ----------------------------------------------------------------------------------
/** One page as a PNG at its full size. */
export async function pagePng(d: Design, i: number): Promise<Blob> {
  const held = new Map<string, Pic | null>(); for (const id of picIds({ ...d, pages: [{ ...d.pages[i], items: d.pages[i].items.filter(x => !x.hidden) }] })) held.set(id, await loadPic(id));
  const c = document.createElement("canvas"); c.width = d.w; c.height = d.h; const x = c.getContext("2d"); if (!x) throw new Error("This device ran out of memory for that picture. Try a smaller page.");
  drawPage(x, d, i, id => held.get(id) || null);
  try { return await png(c); } finally { c.width = c.height = 0; }
}

/** Words that are hard to read against what is really behind them: the page is drawn without them and its
 *  pixels are compared. The worst fifth counts, so half a word on a bright patch is still noticed. */
export function faint(d: Design, pics: Pics): Note[] {
  const out: Note[] = [], c = document.createElement("canvas"), k = Math.min(1, 240 / Math.max(d.w, d.h)); c.width = Math.round(d.w * k); c.height = Math.round(d.h * k);
  const x = c.getContext("2d", { willReadFrequently: true })!;
  d.pages.forEach((p, i) => p.items.forEach(it => {
    if (it.kind !== "text" || it.hidden || !it.text?.trim()) return;
    const l = layText(measure, it, d.look, d.w, d.h), o = it.o ?? 1, fg = rgb(ink(it.color, d.look)), id = fontId(it.font, d.look), lh = l.size * lineHeight(id), a = ((it.rot || 0) * Math.PI) / 180, seen: number[] = [];
    try {
      drawPage(x, d, i, pics, it.id); const px = x.getImageData(0, 0, c.width, c.height).data, back = it.bg ? rgb(ink(it.bg, d.look)) : null;
      l.lines.forEach((t, n) => { const w = measure(fontCss(id, l.size), t), al = it.align || "center", x0 = al === "left" ? -l.w / 2 + l.pad : al === "right" ? l.w / 2 - l.pad - w : -w / 2, y0 = (n - (l.lines.length - 1) / 2) * lh;
        for (let u = 0.02; u < 1; u += 0.06) for (const v of [-0.25, 0, 0.25]) { const lx = x0 + w * u, ly = y0 + l.size * v, X = Math.round((l.x + lx * Math.cos(a) - ly * Math.sin(a)) * k), Y = Math.round((l.y + lx * Math.sin(a) + ly * Math.cos(a)) * k);
          if (!w || X < 0 || Y < 0 || X >= c.width || Y >= c.height) continue; const q = (Y * c.width + X) * 4, mix = (f: number, b: number) => f * o + b * (1 - o), under = [px[q], px[q + 1], px[q + 2]].map((b, j) => back ? mix(back[j], b) : b), on = under.map((b, j) => mix(fg[j], b));
          seen.push(ratio(light(on[0], on[1], on[2]), light(under[0], under[1], under[2]))); } });
    } catch { return; }
    seen.sort((m, n) => m - n); const worst = seen[Math.floor(seen.length * 0.2)];
    if (worst !== undefined && worst < needs(l.size, d.w)) { const t = it.text.replace(/\s+/g, " ").trim(); out.push({ page: i, item: it.id, text: `\u201C${t.length > 24 ? t.slice(0, 23).trimEnd() + "\u2026" : t}\u201D is hard to read on what is behind it (${worst.toFixed(1)} to 1, needs ${needs(l.size, d.w)}).` }); }
  }));
  return out;
}
export const boxOf = (d: Design, it: Item): Box => { const l = it.kind === "text" ? layText(measure, it, d.look, d.w, d.h) : it; return { id: it.id, x: l.x, y: l.y, w: l.w, h: l.h, rot: it.rot || 0 }; };
