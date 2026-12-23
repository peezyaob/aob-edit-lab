// Design studio: the document, its templates and every rule that isn't drawing. Pure, so it can be tested.
// Sizes and positions are in page pixels, so the exported file needs no conversion.
import { FONTS, PLAIN, lineList, paletteOf, wordList, type Brand, type ColorKey, type FontId, type Palette } from "./brands.ts";

export type Ink = `@${ColorKey}` | string;            // "@main" follows the brand, "#112233" stays put
export type FontPick = "@title" | "@body" | FontId;
export type ShapeKind = "box" | "circle" | "line" | "arrow" | "fade";
export type Item = {
  id: string; kind: "text" | "pic" | "shape" | "logo"; x: number; y: number; w: number; h: number; // x, y = the middle
  rot?: number; o?: number; hidden?: boolean; locked?: boolean; parked?: boolean; // parked = a handle hidden because the brand has none
  text?: string; font?: FontPick; size?: number; align?: "left" | "center" | "right"; caps?: boolean; bg?: Ink; starter?: boolean;
  color?: Ink; shape?: ShapeKind; round?: number; asset?: string; fx?: number; fy?: number;
};
export type Page = { id: string; bg: Ink; items: Item[] };
export type Look = { brand: string; name: string; handle: string; palette: Palette; title: FontId; body: FontId; logo?: string; plain?: boolean };
export type Kind = "thumbnail" | "cover" | "carousel" | "quote" | "ad" | "free";
export type Design = { v: 1; id: string; name: string; kind: Kind; w: number; h: number; look: Look; pages: Page[]; made: number; at: number; from?: { video: string; kind: "cover" | "quote" | "story" } }; // from: the campaign piece it was started for

export const FORMATS: { id: string; name: string; w: number; h: number }[] = [
  { id: "9:16", name: "Reel or Story", w: 1080, h: 1920 }, { id: "4:5", name: "Post, tall", w: 1080, h: 1350 }, { id: "3:4", name: "Post, 3:4", w: 1080, h: 1440 },
  { id: "1:1", name: "Square", w: 1080, h: 1080 }, { id: "16:9", name: "YouTube", w: 1280, h: 720 },
];
export const KINDS: { id: Kind; name: string; icon: string; w: number; h: number }[] = [
  { id: "cover", name: "Reel cover", icon: "video", w: 1080, h: 1920 }, { id: "thumbnail", name: "Thumbnail", icon: "image", w: 1280, h: 720 }, { id: "carousel", name: "Carousel", icon: "carousel", w: 1080, h: 1350 },
  { id: "quote", name: "Quote post", icon: "text", w: 1080, h: 1350 }, { id: "ad", name: "Simple ad", icon: "marker", w: 1080, h: 1350 }, { id: "free", name: "Free canvas", icon: "canvas", w: 1080, h: 1080 },
];
export const MAX_PAGES = 20, MIN_SIDE = 200, MAX_SIDE = 4000, MAX_AREA = 12e6; // phones refuse much larger canvases
export const sizeProblem = (w: number, h: number) => !(w >= MIN_SIDE && h >= MIN_SIDE) ? `Each side needs at least ${MIN_SIDE} pixels.` : w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_AREA ? "That is too big for a phone to save. Try 4000 by 3000 or less." : "";
export const newKey = () => crypto.randomUUID().slice(0, 12);

export const lookOf = (b: Brand, logo?: string): Look => ({ brand: b.id, name: b.name, handle: b.handle, palette: paletteOf(b), title: b.fonts.title || "display", body: b.fonts.body || "body", ...(logo ? { logo } : {}), ...(Object.values(b.colors).some(Boolean) ? {} : { plain: true }) });
export const ink = (c: Ink | undefined, l: Look, or: ColorKey = "text"): string => !c ? l.palette[or] : c[0] === "@" ? l.palette[c.slice(1) as ColorKey] || PLAIN[or] : c;
export const fontId = (f: FontPick | undefined, l: Look): FontId => f === "@title" || !f ? l.title : f === "@body" ? l.body : f;
export const fontCss = (id: FontId, size: number) => (FONTS.find(f => f.id === id) || FONTS[0]).css.replace("$", String(size));
export const lineHeight = (id: FontId) => id === "display" ? 1.02 : 1.25;

// --- text that stays inside its page ---------------------------------------------------------
export type Measure = (css: string, text: string) => number;
/** The upright box around something turned by `rot` degrees. */
export const spread = (w: number, h: number, rot = 0): [number, number] => { const a = (rot * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)); return [w * c + h * s, w * s + h * c]; };
const within = (v: number, size: number, max: number) => size >= max ? max / 2 : Math.min(max - size / 2, Math.max(size / 2, v));
export type Laid = { x: number; y: number; w: number; h: number; size: number; pad: number; wide: number; lines: string[] };
/** Wraps the words, makes them smaller until they fit, then moves the box fully onto the page. */
export function layText(m: Measure, it: Item, look: Look, W: number, H: number): Laid {
  const id = fontId(it.font, look), rot = it.rot || 0, words = it.caps ? (it.text || "").toUpperCase() : it.text || "";
  let w = Math.min(it.w, W), size = it.size || 60, lines: string[] = [], h = 0, pad = 0, widest = 0;
  while (w > 8 && over(spread(w, 0, rot), W, H)) w *= 0.97;
  for (let i = 0; i < 240; i++) {
    const css = fontCss(id, size); pad = it.bg ? size * 0.35 : 0; lines = []; widest = 0;
    for (const row of words.split("\n")) {
      let cur = "";
      for (const word of row.split(/\s+/).filter(Boolean)) { const t = cur ? cur + " " + word : word; if (cur && m(css, t) > w - 2 * pad) { lines.push(cur); cur = word; } else cur = t; }
      lines.push(cur);
    }
    for (const l of lines) widest = Math.max(widest, m(css, l));
    const lh = lineHeight(id); h = ((lines.length - 1) * lh + Math.max(lh, 1.25)) * size + 2 * pad; // room for tails like g and y
    if (widest <= w - 2 * pad + 0.5 && !over(spread(w, h, rot), W, H)) break;
    size *= 0.95;
  }
  const [bw, bh] = spread(w, h, rot);
  return { x: within(it.x, bw, W), y: within(it.y, bh, H), w, h, size, pad, wide: widest, lines };
}
const over = ([w, h]: [number, number], W: number, H: number) => w > W + 0.5 || h > H + 0.5;

// --- moving, scaling and turning -------------------------------------------------------------
export type Box = { id: string; x: number; y: number; w: number; h: number; rot: number };
export const inside = (b: Box, x: number, y: number, slack = 0) => { const a = (-b.rot * Math.PI) / 180, dx = x - b.x, dy = y - b.y, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) <= b.w / 2 + slack && Math.abs(v) <= b.h / 2 + slack; };
export const marginOf = (w: number, h: number) => Math.round(Math.min(w, h) * 0.06);
/** Pulls a box to the middle, the edges and the margins, and says which lines it caught. */
export function snap(b: Box, W: number, H: number, tol: number): { x: number; y: number; gx: number | null; gy: number | null } {
  const [bw, bh] = spread(b.w, b.h, b.rot), m = marginOf(W, H);
  const one = (v: number, size: number, max: number) => {
    let best = tol, to = v, line: number | null = null;
    for (const g of [0, m, max / 2, max - m, max]) for (const edge of [0, -size / 2, size / 2]) { const d = Math.abs(v + edge - g); if (d < best && (edge === 0) === (g === max / 2)) { best = d; to = g - edge; line = g; } }
    return [to, line] as const;
  };
  const [x, gx] = one(b.x, bw, W), [y, gy] = one(b.y, bh, H);
  return { x, y, gx, gy };
}
export const snapTurn = (deg: number) => { const d = ((((deg + 180) % 360) + 360) % 360) - 180, near = Math.round(d / 45) * 45; return Math.abs(d - near) < 4 ? (near === -180 ? 180 : near) : Math.round(d * 10) / 10; };
export function scaled(it: Item, k: number, W: number, H: number): Item {
  const top = (4 * Math.max(W, H)) / Math.max(it.w, it.h), low = 24 / Math.max(it.w, it.h), s = Math.min(top, Math.max(low, k));
  return { ...it, w: it.w * s, h: it.h * s, ...(it.kind === "text" ? { size: (it.size || 60) * s } : {}) };
}
/** Pictures and shapes may hang over the edge, but their middle stays on the page so they can't get lost. */
export const settle = (it: Item, W: number, H: number): Item => ({ ...it, x: Math.min(W, Math.max(0, it.x)), y: Math.min(H, Math.max(0, it.y)) });

// --- changes to a design (each returns a new one) ---------------------------------------------
export const withPage = (d: Design, page: string, f: (p: Page) => Page): Design => ({ ...d, pages: d.pages.map(p => p.id === page ? f(p) : p) });
export const withItem = (d: Design, page: string, id: string, f: (i: Item) => Item): Design => withPage(d, page, p => ({ ...p, items: p.items.map(i => i.id === id ? settle(f(i), d.w, d.h) : i) }));
export const addItem = (d: Design, page: string, it: Item) => withPage(d, page, p => ({ ...p, items: [...p.items, it] }));
export const dropItem = (d: Design, page: string, id: string) => withPage(d, page, p => ({ ...p, items: p.items.filter(i => i.id !== id) }));
export function copyItem(d: Design, page: string, id: string, key = newKey()): Design {
  const off = marginOf(d.w, d.h) * 0.6;
  return withPage(d, page, p => { const i = p.items.findIndex(x => x.id === id); if (i < 0) return p; const c = settle({ ...p.items[i], id: key, locked: false, x: p.items[i].x + off, y: p.items[i].y + off }, d.w, d.h); return { ...p, items: [...p.items.slice(0, i + 1), c, ...p.items.slice(i + 1)] }; });
}
/** by: +1 one step forward, -1 one step back, +/-Infinity all the way. */
export const orderItem = (d: Design, page: string, id: string, by: number): Design => withPage(d, page, p => {
  const i = p.items.findIndex(x => x.id === id), to = Math.max(0, Math.min(p.items.length - 1, i + by)); if (i < 0 || to === i) return p;
  const items = p.items.slice(), [it] = items.splice(i, 1); items.splice(to, 0, it); return { ...p, items };
});
export const freshPage = (p: Page): Page => ({ ...p, id: newKey(), items: p.items.map(i => ({ ...i, id: newKey() })) });
export const addPage = (d: Design, at: number, page: Page): Design => d.pages.length >= MAX_PAGES ? d : { ...d, pages: [...d.pages.slice(0, at), page, ...d.pages.slice(at)] };
export const dropPage = (d: Design, id: string): Design => d.pages.length < 2 ? d : { ...d, pages: d.pages.filter(p => p.id !== id) };
export function movePage(d: Design, id: string, by: number): Design { const i = d.pages.findIndex(p => p.id === id), to = i + by; if (i < 0 || to < 0 || to >= d.pages.length) return d; const pages = d.pages.slice(), [p] = pages.splice(i, 1); pages.splice(to, 0, p); return { ...d, pages }; }
export const copyDesign = (d: Design, now: number): Design => ({ ...d, id: newKey(), name: (d.name + " copy").slice(0, 60), pages: d.pages.map(freshPage), made: now, at: now });
/** Same design on another page size. What filled a side still fills it, what touched an edge still touches it, and everything else keeps its shape. */
export function resize(d: Design, w: number, h: number): Design {
  const kx = w / d.w, ky = h / d.h, k = Math.min(kx, ky);
  return { ...d, w, h, pages: d.pages.map(p => ({ ...p, items: p.items.map(i => {
    const flat = !i.rot && i.kind !== "logo", W = flat && i.w >= d.w * 0.98, H = flat && i.kind !== "text" && i.h >= d.h * 0.98;
    const nw = i.w * (W || (i.kind === "text" && flat) ? kx : k);
    const nh = i.h * (H ? ky : k), side = (v: number, size: number, max: number, to: number, now: number) => !flat || i.kind === "text" ? (v / max) * to : v + size / 2 > max * 0.99 ? to - now / 2 : v - size / 2 < max * 0.01 ? now / 2 : (v / max) * to;
    return { ...i, x: side(i.x, i.w, d.w, w, nw), y: side(i.y, i.h, d.h, h, nh), w: nw, h: nh, ...(i.kind === "text" ? { size: (i.size || 60) * k } : {}) };
  }) })) };
}

// --- templates -------------------------------------------------------------------------------
const words = (W: number, H: number, text: string, x: number, y: number, w: number, size: number, more: Partial<Item> = {}): Item => ({ id: newKey(), kind: "text", text, x: W * x, y: H * y, w: W * w, h: 0, size: W * size, font: "@title", color: "@text", align: "center", ...more });
const shape = (W: number, H: number, s: ShapeKind, x: number, y: number, w: number, h: number, color: Ink, more: Partial<Item> = {}): Item => ({ id: newKey(), kind: "shape", shape: s, x: W * x, y: H * y, w: W * w, h: H * h, color, ...more });
const spot = (W: number, H: number, x = 0.5, y = 0.5, w = 1, h = 1, more: Partial<Item> = {}): Item => ({ id: newKey(), kind: "pic", x: W * x, y: H * y, w: W * w, h: H * h, ...more });
const page = (bg: Ink, items: (Item | null)[]): Page => ({ id: newKey(), bg, items: items.filter((i): i is Item => !!i) });
export type Template = { id: string; name: string; kind: Kind; make: (W: number, H: number, l: Look, b?: Brand) => Page[] };
// "starter" words are there to be replaced; the check list names any that are still on the page.
const S = { starter: true }, BODY = { font: "@body" as const }, CAPS = { caps: true }, LEFT = { align: "left" as const };
/** The brand's logo when this device has one, else its handle, else nothing. */
const sign = (W: number, H: number, l: Look, x: number, y: number, w: number, more: Partial<Item> = {}): Item | null => l.logo ? { id: newKey(), kind: "logo", x: W * x, y: H * y, w: W * w, h: W * w * 0.4 } : l.handle ? words(W, H, l.handle, x, y, Math.max(0.5, w), Math.min(0.034, (H / W) * 0.04), { ...BODY, ...more }) : null;
const ask = (b?: Brand): [string, Partial<Item>] => b?.cta.trim() ? [b.cta.trim(), {}] : ["Your call to action", S];
export const TEMPLATES: Template[] = [
  { id: "cover-photo", name: "Photo and headline", kind: "cover", make: (W, H, l) => [page("@bg", [spot(W, H), shape(W, H, "fade", 0.5, 0.62, 1, 0.76, "@bg"), words(W, H, "Your headline", 0.5, 0.59, 0.7, 0.15, { ...CAPS, ...S }), shape(W, H, "box", 0.5, 0.705, 0.2, 0.006, "@accent"), sign(W, H, l, 0.5, 0.74, 0.24)])] },
  { id: "cover-words", name: "Words only", kind: "cover", make: (W, H, l) => [page("@main", [words(W, H, "Your headline", 0.5, 0.46, 0.7, 0.18, { ...CAPS, ...S }), shape(W, H, "box", 0.5, 0.6, 0.2, 0.006, "@accent"), sign(W, H, l, 0.5, 0.65, 0.24)])] },
  { id: "thumb-side", name: "Photo beside words", kind: "thumbnail", make: (W, H, l) => [page("@bg", [spot(W, H, 0.73, 0.5, 0.54, 1), shape(W, H, "box", 0.46, 0.5, 0.012, 1, "@accent"), words(W, H, "Your headline", 0.235, 0.44, 0.39, 0.095, { ...CAPS, ...LEFT, ...S }), sign(W, H, l, l.logo ? 0.12 : 0.29, 0.88, 0.14, LEFT)])] },
  { id: "thumb-full", name: "Full photo", kind: "thumbnail", make: (W, H) => [page("@bg", [spot(W, H), shape(W, H, "fade", 0.5, 0.6, 1, 0.8, "@bg"), words(W, H, "Your headline", 0.46, 0.76, 0.84, 0.1, { ...CAPS, ...LEFT, ...S })])] },
  { id: "car-steps", name: "Cover, three points, close", kind: "carousel", make: (W, H, l, b) => { const [t, m] = ask(b); return [
    page("@main", [words(W, H, "What this is about", 0.5, 0.45, 0.84, 0.16, { ...CAPS, ...S }), shape(W, H, "box", 0.5, 0.66, 0.2, 0.008, "@accent"), sign(W, H, l, 0.5, 0.9, 0.22)]),
    ...[1, 2, 3].map(n => page("@bg", [words(W, H, String(n), 0.19, 0.15, 0.26, 0.2, { color: "@accent", ...LEFT }), words(W, H, "Point " + n, 0.5, 0.36, 0.88, 0.11, { ...CAPS, ...LEFT, ...S }), words(W, H, "One or two short sentences that explain it.", 0.5, 0.58, 0.88, 0.052, { ...BODY, ...LEFT, ...S })])),
    page("@main", [words(W, H, t, 0.5, 0.45, 0.84, 0.13, { ...CAPS, ...m }), sign(W, H, l, 0.5, 0.9, 0.22)])]; } },
  { id: "car-photo", name: "Photo on every page", kind: "carousel", make: (W, H) => [1, 2, 3].map(() => page("@bg", [spot(W, H, 0.5, 0.34, 1, 0.68), words(W, H, "Your headline", 0.5, 0.78, 0.88, 0.09, { ...CAPS, ...LEFT, ...S }), words(W, H, "One short sentence.", 0.5, 0.91, 0.88, 0.044, { ...BODY, ...LEFT, ...S })])) },
  { id: "quote-plain", name: "Quote on a color", kind: "quote", make: (W, H, l) => [page("@bg", [words(W, H, "\u201C", 0.5, 0.19, 0.3, 0.34, { color: "@accent" }), words(W, H, "Type the quote here", 0.5, 0.48, 0.82, 0.1, S), words(W, H, "Who said it", 0.5, 0.74, 0.7, 0.04, { ...BODY, ...S }), sign(W, H, l, 0.5, 0.9, 0.2)])] },
  { id: "quote-photo", name: "Quote on a photo", kind: "quote", make: (W, H, l) => [page("@bg", [spot(W, H), shape(W, H, "box", 0.5, 0.5, 1, 1, "@bg", { o: 0.65 }), words(W, H, "Type the quote here", 0.5, 0.48, 0.82, 0.1, S), words(W, H, "Who said it", 0.5, 0.74, 0.7, 0.04, { ...BODY, ...S }), sign(W, H, l, 0.5, 0.9, 0.2)])] },
  { id: "ad-photo", name: "Photo, offer, button", kind: "ad", make: (W, H, l, b) => { const [t, m] = ask(b); return [page("@bg", [spot(W, H, 0.5, 0.29, 1, 0.58), words(W, H, "Your offer", 0.5, 0.68, 0.88, 0.11, { ...CAPS, ...S }), words(W, H, t, 0.5, 0.82, 0.7, 0.05, { ...BODY, bg: "@main", ...m }), sign(W, H, l, 0.5, 0.925, 0.2)])]; } },
  { id: "ad-words", name: "Words and button", kind: "ad", make: (W, H, l, b) => { const [t, m] = ask(b); return [page("@main", [words(W, H, "Your offer", 0.5, 0.34, 0.86, 0.17, { ...CAPS, ...S }), words(W, H, "Who it is for and what they get.", 0.5, 0.58, 0.8, 0.052, { ...BODY, ...S }), words(W, H, t, 0.5, 0.76, 0.7, 0.05, { ...BODY, bg: "@bg", ...m }), sign(W, H, l, 0.5, 0.91, 0.2)])]; } },
];
export const blankPage = (): Page => page("@bg", []);
export function make(kind: Kind, look: Look, now: number, o: { template?: string; brand?: Brand; w?: number; h?: number } = {}): Design {
  const k = KINDS.find(x => x.id === kind) || KINDS[0], w = o.w || k.w, h = o.h || k.h, t = TEMPLATES.find(x => x.id === o.template && x.kind === kind);
  const d: Design = { v: 1, id: newKey(), name: k.name, kind, w: k.w, h: k.h, look, pages: t ? t.make(k.w, k.h, look, o.brand) : [blankPage()], made: now, at: now };
  return w === k.w && h === k.h ? d : resize(d, w, h);
}
/** A design that starts with a line brought from somewhere else (a campaign): it takes the place of the main starter words. */
export function makeWith(kind: "cover" | "quote" | "story", text: string, look: Look, now: number, m: Measure, brand?: Brand): Design {
  const d = make(kind === "quote" ? "quote" : "cover", look, now, { template: kind === "quote" ? "quote-plain" : "cover-words", brand }), t = text.trim();
  const main = d.pages[0].items.filter(i => i.starter).sort((a, b) => (b.size || 0) - (a.size || 0))[0];
  if (t && main) {
    // Long lines shrink until they clear whatever sits above and below them.
    const it: Item = { ...main, text: t.slice(0, 400), starter: undefined }, gap = d.h * 0.02, ends = d.pages[0].items.filter(i => i !== main).map(i => { const l = i.kind === "text" ? layText(m, i, d.look, d.w, d.h) : i; return [l.y - l.h / 2, l.y + l.h / 2]; });
    const edge = kind === "cover" ? gridCrop(d.w, d.h).y + gap : marginOf(d.w, d.h), top = Math.max(edge, ...ends.filter(e => e[1] <= main.y).map(e => e[1] + gap)), low = Math.min(d.h, ...ends.filter(e => e[0] >= main.y).map(e => e[0] - gap));
    for (let n = 0; n < 60; n++) { const l = layText(m, it, d.look, d.w, d.h); if (l.h <= low - top) { it.y = Math.min(low - l.h / 2, Math.max(top + l.h / 2, main.y)); break; } it.size = l.size * 0.95; }
    d.pages[0].items = d.pages[0].items.map(i => i === main ? it : i);
  }
  return kind === "story" ? { ...d, name: "Story" } : d;
}
/** New words go in the first clear space under what is on the page, else above it, else in the middle. */
export function newText(d: Design, big: boolean, m?: Measure, on: Item[] = []): Item {
  const it = starter(d, big); if (!m) return it;
  const gap = d.h * 0.02, h = layText(m, it, d.look, d.w, d.h).h / 2, edge = marginOf(d.w, d.h), top = tall(d.w, d.h) ? d.h * 0.11 : edge, low = tall(d.w, d.h) ? d.h * 0.8 : d.h - edge, rows = taken(d, m, on).filter(b => Math.abs(b.x - it.x) < (b.w + it.w) / 2);
  const free = (y: number) => y - h >= top && y + h <= low && !rows.some(b => Math.abs(b.y - y) < b.h / 2 + h);
  const under = rows.map(b => b.y + b.h / 2 + gap + h).sort((a, b) => a - b), over = rows.map(b => b.y - b.h / 2 - gap - h).sort((a, b) => b - a);
  return { ...it, y: [it.y, ...under, ...over].find(free) ?? it.y };
}
/** Where the words and the logo on a page sit. */
const taken = (d: Design, m: Measure, on: Item[]) => on.filter(i => !i.hidden && (i.kind === "logo" || (i.kind === "text" && i.text?.trim()))).map(i => { const l = i.kind === "text" ? seen(m, i, d) : i, [w, h] = spread(l.w, l.h, i.rot); return { x: l.x, y: l.y, w, h }; });
const starter = (d: Design, big: boolean): Item => words(d.w, d.h, big ? "Your headline" : "Your words", 0.5, 0.5, 0.8, Math.min(big ? 0.13 : 0.055, ((d.h / d.w) * (big ? 0.2 : 0.09))), { ...(big ? {} : BODY), ...S });
export const newShape = (d: Design, s: ShapeKind): Item => { const u = Math.min(d.w, d.h); return { id: newKey(), kind: "shape", shape: s, x: d.w / 2, y: s === "fade" ? d.h * 0.7 : d.h / 2, w: s === "fade" ? d.w : u * 0.5, h: s === "fade" ? d.h * 0.6 : s === "line" ? u * 0.012 : s === "arrow" ? u * 0.2 : u * 0.5, color: s === "fade" ? "@bg" : "@accent" }; };
/** A picture dropped in the middle at its own shape. */
export const newPic = (d: Design, asset: string, ratio: number): Item => { const w = Math.min(d.w * 0.7, d.h * 0.7 * ratio); return { id: newKey(), kind: "pic", asset, x: d.w / 2, y: d.h / 2, w, h: w / ratio }; };

// --- guides and checks -----------------------------------------------------------------------
export type Zone = { x: number; y: number; w: number; h: number; why: string };
const tall = (w: number, h: number) => h / w > 1.6, wide = (w: number, h: number) => w / h > 1.5;
/** Where the apps put their own buttons. The 9:16 numbers match the editor's safe zones. */
export function covered(w: number, h: number): Zone[] {
  if (tall(w, h)) return [{ x: 0, y: 0, w, h: h * 0.11, why: "the top bar" }, { x: 0, y: h * 0.8, w, h: h * 0.2, why: "the caption" }, { x: w * 0.86, y: h * 0.5, w: w * 0.14, h: h * 0.3, why: "the like and share buttons" }];
  return wide(w, h) ? [{ x: w * 0.86, y: h * 0.86, w: w * 0.14, h: h * 0.14, why: "the video length" }] : [];
}
/** The part of a page the Instagram profile grid shows: the middle, at 3:4. */
export function gridCrop(w: number, h: number): { x: number; y: number; w: number; h: number } {
  const cw = Math.min(w, h * 0.75), ch = cw / 0.75; return { x: (w - cw) / 2, y: (h - ch) / 2, w: cw, h: ch };
}
export type Note = { page: number; item?: string; text: string; add?: string };
const short = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > 24 ? t.slice(0, 23).trimEnd() + "\u2026" : t; };
const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const has = (text: string, word: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(text);
/** Where the letters are, not the box they may fill: a short line in a wide box covers little. */
function seen(m: Measure, it: Item, d: Design) {
  const l = layText(m, it, d.look, d.w, d.h); if (it.bg) return l;
  const a = ((it.rot || 0) * Math.PI) / 180, off = it.align === "left" ? (l.wide - l.w) / 2 : it.align === "right" ? (l.w - l.wide) / 2 : 0;
  return { ...l, w: l.wide, x: l.x + off * Math.cos(a), y: l.y + off * Math.sin(a) };
}
/** Things to look at before saving. None of them stop a save. */
export function review(d: Design, m: Measure, b?: Brand, gone: (asset: string) => boolean = () => false): Note[] {
  const out: Note[] = [], all: string[] = [], zones = covered(d.w, d.h), g = gridCrop(d.w, d.h);
  d.pages.forEach((p, i) => p.items.forEach(it => {
    if (it.hidden) return; const at = { page: i, item: it.id };
    if (it.kind === "pic" && !it.asset) out.push({ ...at, text: "A picture spot is empty. It saves as nothing." });
    if ((it.kind === "pic" && it.asset && gone(it.asset)) || (it.kind === "logo" && d.look.logo && gone(d.look.logo))) out.push({ ...at, text: "A picture is no longer on this device. It saves as nothing." });
    if (it.kind === "logo" && !d.look.logo) out.push({ ...at, text: `${d.look.name} has no logo on this device, so that layer is empty.` });
    if (it.kind !== "text" || !it.text?.trim()) return;
    const t = plain(it.text), l = seen(m, it, d), [bw, bh] = spread(l.w, l.h, it.rot), name = `\u201C${short(it.text)}\u201D`; all.push(t);
    if (it.starter) out.push({ ...at, text: `${name} is still the starter text.` });
    for (const w of b ? wordList(b.avoid) : []) if (has(t, plain(w))) out.push({ ...at, text: `\u201C${w}\u201D is on ${b!.name}'s list of words to avoid.` });
    if ((l.size * 390) / d.w < 9) out.push({ ...at, text: `${name} is too small to read on a phone.` });
    const hit = zones.find(z => l.x - bw / 2 < z.x + z.w - 1 && l.x + bw / 2 > z.x + 1 && l.y - bh / 2 < z.y + z.h - 1 && l.y + bh / 2 > z.y + 1);
    if (hit) out.push({ ...at, text: `${name} may sit under ${hit.why}.` });
    else if (d.kind === "cover" && (l.y - bh / 2 < g.y - 1 || l.y + bh / 2 > g.y + g.h + 1 || l.x - bw / 2 < g.x - 1 || l.x + bw / 2 > g.x + g.w + 1)) out.push({ ...at, text: `${name} is cut off in the profile grid.` });
  }));
  for (const x of b ? lineList(b.disclaimers) : []) if (!all.some(t => t.includes(plain(x)))) out.push({ page: d.pages.length - 1, text: `${b!.name} needs this line: \u201C${x}\u201D`, add: x });
  return out;
}
/** A required line near the bottom, moved up until it isn't on top of other words. */
export function disclaimer(d: Design, text: string, m: Measure, on: Item[] = []): Item {
  const it = words(d.w, d.h, text, 0.5, tall(d.w, d.h) ? 0.77 : 0.965, tall(d.w, d.h) ? 0.7 : 0.9, Math.min(0.026, (d.h / d.w) * 0.034), BODY), gap = d.h * 0.006;
  const boxes = taken(d, m, on);
  for (let y = it.y, n = 0; n < 60; n++) { const l = layText(m, { ...it, y }, d.look, d.w, d.h), hit = boxes.find(b => Math.abs(b.x - l.x) < (b.w + l.w) / 2 && Math.abs(b.y - l.y) < (b.h + l.h) / 2); if (!hit) return { ...it, y: l.y }; y = hit.y - hit.h / 2 - l.h / 2 - gap; if (y < l.h / 2) break; }
  return it;
}
/** Big words need 3 to 1, small words 4.5 to 1, judged at the size a phone shows them. */
export const needs = (size: number, W: number) => (size * 390) / W >= 18.5 ? 3 : 4.5;

// --- what comes back from storage ------------------------------------------------------------
export function open(raw: string | null): Design | null {
  try {
    const d = JSON.parse(raw || "null") as Design;
    if (!d || d.v !== 1 || !d.id || !Array.isArray(d.pages) || !d.pages.length || sizeProblem(d.w, d.h) || !d.look?.palette) return null;
    if (!d.pages.every(p => p.id && Array.isArray(p.items) && p.items.every(i => i.id && [i.x, i.y, i.w, i.h].every(Number.isFinite) && (i.text === undefined || typeof i.text === "string")))) return null;
    return { ...d, name: typeof d.name === "string" && d.name ? d.name : "Design", at: +d.at || 0, look: { ...d.look, name: String(d.look.name || ""), handle: String(d.look.handle || "") } };
  } catch { return null; }
}
export const fileName = (d: Design, i: number) => `${(d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "design").slice(0, 50)}${d.pages.length > 1 ? "-" + String(i + 1).padStart(2, "0") : ""}.png`;
/** Another brand, or the same one after a change. Colors and fonts follow by themselves; a layer that is
 *  exactly the old handle gets the new one. It is hidden while the brand has none, and comes back with one that does. */
export function rebrand(d: Design, look: Look): Design {
  const old = d.look.handle, mine = (i: Item) => i.kind === "text" && !!old && old !== look.handle && i.text === old;
  return { ...d, look, pages: d.pages.map(p => ({ ...p, items: p.items.map(i => mine(i) || (i.parked && i.hidden) ? look.handle ? { ...i, text: look.handle, ...(i.parked ? { hidden: false, parked: false } : {}) } : i.hidden ? i : { ...i, hidden: true, parked: true } : i) })) };
}
