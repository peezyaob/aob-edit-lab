// Brand profiles: who a design is for. Pure logic, so it can be tested; brandStore.ts reads and saves.
// They live in one Lab document of their own, profile/brands {list, updatedAt}. Logos never go in it:
// they stay on the phone, like every other picture in the Studio.
export type FontId = "display" | "body" | "text" | "mono";
export type ColorKey = "bg" | "text" | "main" | "accent";
export type Palette = Record<ColorKey, string>;
export type Brand = {
  id: string; name: string; handle: string; colors: Partial<Palette>; fonts: { title?: FontId; body?: FontId };
  tone: string; use: string; avoid: string; audience: string; cta: string; disclaimers: string; updatedAt?: string;
};
/** Only the fonts the app already loads (app/index.html). */
export const FONTS: { id: FontId; name: string; css: string }[] = [
  { id: "display", name: "Barlow Condensed", css: '800 $px "Barlow Condensed", Impact, sans-serif' }, { id: "body", name: "DM Sans Bold", css: '700 $px "DM Sans", system-ui, sans-serif' },
  { id: "text", name: "DM Sans", css: '500 $px "DM Sans", system-ui, sans-serif' }, { id: "mono", name: "JetBrains Mono", css: '600 $px "JetBrains Mono", ui-monospace, monospace' },
];
export const COLORS: [ColorKey, string][] = [["bg", "Background"], ["text", "Words"], ["main", "Main"], ["accent", "Accent"]];
export const WORDS = ["name", "handle", "tone", "use", "avoid", "audience", "cta", "disclaimers"] as const;
/** What a design starts with when the brand has no colors yet. The screens say so. */
export const PLAIN: Palette = { bg: "#111111", text: "#FFFFFF", main: "#444444", accent: "#D9D9D9" };

export const blank = (id: string, name = ""): Brand => ({ id, name, handle: "", colors: {}, fonts: {}, tone: "", use: "", avoid: "", audience: "", cta: "", disclaimers: "" });
// Only what this repo already states (AGENTS.md brand section, the classic page's rewrite rules and the
// Lab's own team prompts). Everything else is empty until Peezy fills it in.
// AOB has no handle on purpose: Peezy asked for it to stay off the designs (2026-12-23).
export const SEEDS: Brand[] = [
  { ...blank("aob", "AOB Capital Group"), colors: { bg: "#191919", text: "#F3EBDD", main: "#6B2438", accent: "#B89A55" }, fonts: { title: "display", body: "body" },
    tone: "Plain, direct, street-level words and short sentences. Never promise a result.", avoid: "unlock, game-changer, elevate", audience: "Everyday people getting their credit and money right" },
  blank("born-peezy", "Born Peezy"),
];
export const isBuiltIn = (id: string) => SEEDS.some(b => b.id === id);

const str = (x: unknown, max = 20000) => typeof x === "string" ? x.slice(0, max) : "";
const obj = (x: unknown): Record<string, unknown> => x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {};
export const cleanHex = (x: unknown): string | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(x ?? "").trim()); if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map(c => c + c).join("") : m[1]; return "#" + h.toUpperCase();
};
function read(raw: Record<string, unknown>): Brand {
  const id = str(raw.id), seed = SEEDS.find(b => b.id === id) || blank(id), out: Brand = { ...seed, colors: { ...seed.colors }, fonts: { ...seed.fonts } };
  for (const k of WORDS) if (typeof raw[k] === "string") out[k] = str(raw[k]);
  if (!out.name.trim()) out.name = seed.name || "Unnamed brand";
  for (const [k] of COLORS) { const v = obj(raw.colors)[k]; if (v === "") delete out.colors[k]; else { const h = cleanHex(v); if (h) out.colors[k] = h; } }
  for (const k of ["title", "body"] as const) { const v = obj(raw.fonts)[k]; if (v === "") delete out.fonts[k]; else if (FONTS.some(f => f.id === v)) out.fonts[k] = v as FontId; }
  if (typeof raw.updatedAt === "string") out.updatedAt = raw.updatedAt;
  return out;
}
const rows = (doc: Record<string, unknown> | null): unknown[] => {
  if (!doc || doc.list == null) return [];
  if (!Array.isArray(doc.list)) throw new Error("The saved brands have a shape this page doesn't know, so nothing was changed.");
  return doc.list;
};
const idOf = (r: unknown) => str(obj(r).id);
export const savedIds = (doc: Record<string, unknown> | null): string[] => rows(doc).map(idOf).filter(Boolean);
/** The two built-in brands first, then Peezy's own, in the order they were added. */
export function readBrands(doc: Record<string, unknown> | null): Brand[] {
  const list = rows(doc).filter(idOf);
  return [...SEEDS.map(s => read(obj(list.find(r => idOf(r) === s.id) ?? { id: s.id }))), ...list.filter(r => !isBuiltIn(idOf(r))).map(r => read(obj(r)))];
}
export type Patch = Partial<Record<(typeof WORDS)[number], string>> & { colors?: Record<string, string>; fonts?: Record<string, string> };
/** Only what was typed here, so a change saved from another phone in the meantime is kept. */
export function changed(was: Brand, now: Brand): Patch {
  const p: Patch = {}, part = (a: Record<string, string | undefined>, b: Record<string, string | undefined>, keys: string[]) => { const o: Record<string, string> = {}; for (const k of keys) if ((a[k] || "") !== (b[k] || "")) o[k] = b[k] || ""; return o; };
  for (const k of WORDS) if (was[k] !== now[k]) p[k] = now[k];
  const c = part(was.colors, now.colors, COLORS.map(x => x[0])), f = part(was.fonts, now.fonts, ["title", "body"]);
  if (Object.keys(c).length) p.colors = c; if (Object.keys(f).length) p.fonts = f;
  return p;
}
/** The list to save: this brand's changes on top of what the Lab holds right now. Other rows, other fields of
 *  this row, and anything this page can't read stay exactly as they are. */
export function mergeBrand(doc: Record<string, unknown> | null, now: Brand, patch: Patch, at: string): unknown[] {
  const list = rows(doc), i = list.findIndex(r => idOf(r) === now.id), raw: Record<string, unknown> = i < 0 ? { ...(SEEDS.find(b => b.id === now.id) || now) } : obj(list[i]), { colors, fonts, ...words } = patch;
  const next = { ...raw, ...words, ...(colors ? { colors: { ...obj(raw.colors), ...colors } } : {}), ...(fonts ? { fonts: { ...obj(raw.fonts), ...fonts } } : {}), updatedAt: at };
  return i < 0 ? [...list, next] : list.map((r, k) => k === i ? next : r);
}
/** Changes on top of a brand, on screen. */
export const applied = (b: Brand, { colors, fonts, ...words }: Patch): Brand => ({ ...b, ...words, colors: { ...b.colors, ...colors }, fonts: { ...b.fonts, ...fonts } as Brand["fonts"] });
/** The list without a brand, plus its whole row and place, so Undo can put back exactly what was there. */
export type Taken = { row: unknown; at: number };
export function withoutBrand(doc: Record<string, unknown> | null, id: string): { list: unknown[]; taken: Taken | null } { const l = rows(doc), at = l.findIndex(r => idOf(r) === id); return { list: l.filter(r => idOf(r) !== id), taken: at < 0 ? null : { row: l[at], at } }; }
export function withBrandBack(doc: Record<string, unknown> | null, t: Taken): unknown[] { const l = rows(doc); return l.some(r => idOf(r) === idOf(t.row)) ? l : [...l.slice(0, t.at), t.row, ...l.slice(t.at)]; }

export function problems(b: Brand): string[] {
  const out: string[] = [];
  if (!b.name.trim()) out.push("Give the brand a name.");
  for (const [k, name] of COLORS) if (b.colors[k] && !cleanHex(b.colors[k])) out.push(`${name} color needs a code like #6B2438.`);
  return out;
}
export const wordList = (s: string) => s.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
export const lineList = (s: string) => s.split("\n").map(x => x.trim()).filter(Boolean);
export const paletteOf = (b: Brand): Palette => ({ ...PLAIN, ...Object.fromEntries(Object.entries(b.colors).flatMap(([k, v]) => { const h = cleanHex(v); return h ? [[k, h]] : []; })) });

// --- readable or not (WCAG contrast) ---------------------------------------------------------
export const rgb = (hex: string): [number, number, number] => { const n = parseInt((cleanHex(hex) || "#000000").slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const lin = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export const light = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
export const contrast = (a: string, b: string) => ratio(light(...rgb(a)), light(...rgb(b)));
