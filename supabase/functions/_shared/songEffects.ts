// Music video effects and looks. Peezy picked these from samples on his own clips (2026-12-31): 27 of 39 effects, 4 of 7 looks. The rest he skipped: never add one back.
// An id here needs the same id in `FX` in scripts/director_songfx.py. Ids are saved in plans: never rename one.
import type { SongHeard, SongRow } from "./song.ts";

/** Where an effect can sit. `cut`: over a cut. `beat`: inside a bar. `shot`: a whole shot. `built`: the shots are laid for it. `all`: the whole video. */
type Place = "cut" | "beat" | "shot" | "built" | "all";
export const SONG_EFFECTS: { id: string; name: string; about: string; place: Place }[] = [
  { id: "flash", name: "White flash", about: "a quick white flash as a new shot lands", place: "cut" },
  { id: "buildflash", name: "Build-up flash", about: "light swells before a cut and bursts on it", place: "cut" },
  { id: "flicker", name: "Flicker", about: "the light flickers for a moment as a new shot lands", place: "cut" },
  { id: "blink", name: "Black blink", about: "a blink of black right before a cut", place: "cut" },
  { id: "slam", name: "Camera slam", about: "the camera throws itself around as a new shot lands", place: "cut" },
  { id: "whip", name: "Whip", about: "a fast sideways swipe from one shot to the next", place: "cut" },
  { id: "zoomthru", name: "Zoom through", about: "flies through one shot into the next", place: "cut" },
  { id: "leak", name: "Film burn", about: "warm light burns across a cut, soft enough for calm parts", place: "cut" },
  { id: "cutin", name: "Cutout jump-in", about: "the artist jumps into the picture just before their shot starts. Only where a take opens", place: "cut" },
  { id: "glitch", name: "Glitch", about: "the picture breaks up for a moment as a new shot lands", place: "cut" },
  { id: "punch", name: "Punch-in", about: "snaps closer on the snare and stays there to the end of the bar", place: "beat" },
  { id: "bwhit", name: "Black and white hit", about: "one beat of hard black and white on the snare", place: "beat" },
  { id: "shake", name: "Bass shake", about: "the picture shakes on every kick for two bars", place: "beat" },
  { id: "split", name: "Color split", about: "red and blue pull apart on beats 1 and 3 of a bar", place: "beat" },
  { id: "freeze", name: "Freeze frame", about: "the shot freezes in black and white for its last two beats", place: "beat" },
  { id: "bgspin", name: "Background spin", about: "the background spins behind the artist. Only on a take", place: "beat" },
  { id: "wordbehind", name: "Word behind the artist", about: "one huge word stands behind the artist for a bar. Only on a take. Give the word", place: "beat" },
  { id: "slow", name: "Slow motion", about: "one B-roll shot in deep slow motion. Only rolls filmed fast", place: "shot" },
  { id: "ramp", name: "Speed ramp", about: "a B-roll shot plays fast, slow, then fast. Only rolls filmed fast", place: "shot" },
  { id: "push", name: "Slow push in", about: "the camera creeps closer through one held shot", place: "shot" },
  { id: "shutter", name: "Slow shutter", about: "one dreamy, smeared B-roll shot", place: "shot" },
  { id: "tape", name: "Old camcorder", about: "one shot looks like an old home video", place: "shot" },
  { id: "hold", name: "Hold then drop", about: "one calm B-roll shot for the two bars before the drop, then a cut on every beat for two bars. Only at the drop", place: "built" },
  { id: "zoomchain", name: "Zoom chain", about: "four shots in two beats, each rushing into the next", place: "built" },
  { id: "panels", name: "Three panels", about: "three angles land side by side on the beat for a bar", place: "built" },
  { id: "grain", name: "Film grain", about: "real film texture over the whole video", place: "all" },
  { id: "bars", name: "Cinema bars", about: "black bars close in at the start and stay", place: "all" },
];
/** The Lab suggests one for each song and he can change it. `about` says which songs it suits. The cubes are made in scripts/director_songfx.py. */
export const SONG_LOOKS: { id: string; name: string; about: string }[] = [
  { id: "dark", name: "Dark and moody", about: "deep shadows, faces stay clear. For hard, street songs" },
  { id: "bright", name: "Clean and bright", about: "crisp and lifted. For upbeat songs and flexing" },
  { id: "cool", name: "Cold blue", about: "steel blue. For late nights, pain and cold songs" },
  { id: "film", name: "Faded film", about: "soft and old, with a little grain. For stories and throwbacks" },
];

export type Wanted = { effect: string; at: number; word: string; why: string };
/** One effect in the finished video, in seconds of the song. `at`: the cut it sits on. `hits`: the beats it strikes. */
export type SongFx = { id: string; start: number; end: number; at?: number; hits?: number[]; word?: string; why?: string; key?: string; /** He took it off after watching. */ off?: true };
/** Bright or broken pictures. Never two within two seconds of each other. */
const FLASHES = ["flash", "buildflash", "flicker", "blink", "cutin", "glitch", "freeze"];
/** Seconds before and after the cut. The same numbers are in scripts/director_songfx.py. */
const REACH: Record<string, [number, number]> = { flash: [0, 0.2], buildflash: [0.42, 0.2], flicker: [0, 0.2], blink: [0.135, 0], slam: [0, 0.4], whip: [0.17, 0.17], zoomthru: [0.16, 0.16], leak: [0.38, 0.38], cutin: [0.42, 0.13], glitch: [0, 0.3] };
/** Kinds in one video, besides the two that cover all of it, and how often one may come back. Few and well placed looks expensive. */
const MOST_KINDS = 5, MOST_OF_ONE = 6;
const placeOf = (id: string) => SONG_EFFECTS.find(e => e.id === id)?.place, r3 = (n: number) => Math.round(n * 1000) / 1000;
const nearest = <T>(l: T[], of: (x: T) => number, t: number): T | undefined => l.reduce<T | undefined>((x, y) => x === undefined || Math.abs(of(y) - t) < Math.abs(of(x) - t) ? y : x, undefined);

/** What the Director asked for that can be done, most important first. */
export function cleanWanted(v: unknown, seconds: number, said: string): Wanted[] {
  const known = ` ${said.toUpperCase().replace(/[^\p{L}\p{N}']+/gu, " ")} `;
  return (Array.isArray(v) ? v : []).slice(0, 60).flatMap(x => {
    const id = String(x?.effect || ""), at = Number(x?.at), word = String(x?.word || "").toUpperCase().replace(/[^\p{L}\p{N}']/gu, "").slice(0, 12);
    if (!placeOf(id) || !(at >= 0 && at < seconds)) return [];
    // The big word is one from the song, the artist or the title. The Lab never puts its own word on his video.
    if (id === "wordbehind" && (word.length < 2 || !known.includes(` ${word} `))) return [];
    return [{ effect: id, at, word: id === "wordbehind" ? word : "", why: typeof x.why === "string" ? x.why.replace(/\s+/g, " ").trim().slice(0, 160) : "" }];
  });
}
/** The bar a second is in, or starts within half a beat of: [its start, its middle, its end]. */
function barAt(h: SongHeard, t: number): [number, number, number] | null {
  const i = h.bars.filter(b => b <= t + 0.25).length - 1, a = h.bars[i], b = h.bars[i + 1]; if (a === undefined || b === undefined || b - a < 0.8) return null;
  return [a, nearest(h.beats.filter(x => x > a + 0.2 && x < b - 0.2), x => x, (a + b) / 2) ?? (a + b) / 2, b];
}
export type Built = { id: "hold" | "zoomchain" | "panels"; start: number; end: number; at?: number; why: string };
/** The effects that need their own shots, as stretches on the beat. `lay` builds them. */
export function builtFx(told: Wanted[], h: SongHeard, from: number, to: number, drop: number, quiet: number): Built[] {
  const out: Built[] = [];
  for (const w of told) {
    const bar = barAt(h, w.at); let b: Built | null = null;
    if (w.effect === "hold" && drop > from + 1) { const i = h.bars.findIndex(x => Math.abs(x - drop) < 0.3); if (i >= 2 && h.bars[i + 2] < to) b = { id: "hold", start: h.bars[i - 2], end: h.bars[i + 2], at: drop, why: w.why }; }
    else if (w.effect === "zoomchain" && bar) b = { id: "zoomchain", start: bar[1], end: bar[2], why: w.why };
    else if (w.effect === "panels" && bar) b = { id: "panels", start: bar[0], end: bar[2], why: w.why };
    // The bar on the drop stays one strong shot of the artist.
    if (b && b.start >= from - 0.01 && b.end <= to + 0.01 && (b.id === "hold" || b.start >= quiet - 0.01 && !(b.start < drop + 0.1 && b.end > drop + 0.1)) && !out.some(o => o.id === "hold" && b!.id === "hold" || b!.start < o.end + 0.3 && b!.end > o.start - 0.3) && out.filter(o => o.id === b!.id).length < 3) out.push(b);
  }
  return out;
}
/** Every effect of one video, placed on its shots. Slow motion and speed ramps change how their shot plays; no other row is touched, and never one with the song in it. */
export function placeFx(told: Wanted[], rows: SongRow[], built: SongFx[], h: SongHeard, from: number, to: number, quiet: number): SongFx[] {
  const all: SongFx[] = [], shots: SongFx[] = built.filter(b => b.id === "hold"), hits: SongFx[] = built.filter(b => b.id !== "hold"), most = Math.max(4, Math.round(h.bars.filter(b => b >= from && b < to).length / 5));
  const fast = (r: SongRow) => !r.sync && h.clips[r.clip].fps >= 48, over = (r: SongRow, l: SongFx[], room = 0) => l.some(e => e.start < r.end + room && e.end > r.start - room);
  for (const w of told) {
    const id = w.effect, place = placeOf(id), so = [...shots, ...hits], kinds = new Set(so.map(e => e.id)), why = w.why ? { why: w.why } : {};
    if (place === "all") { if (!all.some(e => e.id === id)) all.push({ id, start: from, end: to, ...why }); continue; }
    if (place === "built" || w.at < from - 0.5 || w.at > to || so.length >= most || !kinds.has(id) && kinds.size >= MOST_KINDS || so.filter(e => e.id === id).length >= MOST_OF_ONE) continue;
    let e: SongFx | null = null; const bar = barAt(h, w.at), on = rows.find(r => r.start <= w.at + 0.05 && r.end > w.at + 0.05);
    if (place === "cut") {
      const [before, after] = REACH[id], cuts = rows.flatMap((r, i) => i && !r.panels && !rows[i - 1].panels && r.end - r.start > after + 0.05 && rows[i - 1].end - rows[i - 1].start > before + 0.05 && (id !== "cutin" || r.sync) ? [r.start] : []), at = nearest(cuts, x => x, w.at);
      if (at !== undefined && Math.abs(at - w.at) < 1.5) e = { id, start: at - before, end: at + after, at };
    } else if (place === "shot") {
      const fits = rows.filter(r => r.end - r.start >= 1.1 && !r.panels && !over(r, shots) && (id === "slow" || id === "ramp" ? fast(r) : id === "shutter" ? !r.sync : true)), r = on && fits.includes(on) ? on : nearest(fits, r => r.start, w.at);
      if (r && Math.abs(r.start - w.at) < 4.5) {
        const need = r.end - r.start, left = h.clips[r.clip].seconds - r.from;
        if (id === "slow") r.speed = 0.4;
        if (id === "ramp") { if (left < need * 0.8) continue; r.speed = r3(Math.min(1.05, left / need)); }
        e = { id, start: r.start, end: r.end };
      }
    } else if (bar && bar[0] >= from - 0.01) {
      const [a, mid, b] = bar, beat = (b - a) / 4, row = rows.find(r => r.start <= a + 0.05 && r.end > a + 0.05), late = rows.find(r => r.start <= mid + 0.05 && r.end > mid + 0.05), take = row?.sync && !row.panels ? row : undefined;
      if (id === "punch" && late && !late.panels) e = { id, start: mid, end: Math.min(b, late.end) };
      if (id === "bwhit") e = { id, start: mid, end: mid + beat };
      if (id === "shake") e = { id, start: a, end: Math.min(to, b + (b - a)) };
      if (id === "split") e = { id, start: a, end: Math.min(b, mid + 0.4), hits: [a, mid] };
      if (id === "freeze") { const r = nearest(rows.filter(r => !r.panels && r.end - r.start >= beat * 2.9), r => r.end, b); if (r && Math.abs(r.end - b) < b - a) e = { id, start: r.end - beat * 2, end: r.end }; }
      if (id === "bgspin" && take) e = { id, start: a, end: Math.min(take.end, mid + 0.6), hits: [a, mid].filter(x => x < take.end - 0.3) };
      if (id === "wordbehind" && take && a >= quiet - 0.05 && Math.min(take.end, b) - a >= beat * 1.9) e = { id, start: a, end: Math.min(take.end, b), word: w.word };
      if (e && e.end - e.start < 0.25) e = null;
    }
    if (!e || e.start < from - 0.01 || e.end > to + 0.01) continue;
    const mine = place === "shot" ? shots : hits, near = (l: SongFx[], s: number) => l.some(o => o.start < e!.end + s && o.end > e!.start - s);
    if (near(mine, place === "shot" ? 0 : 0.3) || FLASHES.includes(id) && near(hits.filter(o => FLASHES.includes(o.id)), 2)) { continue; }
    mine.push({ ...e, ...why });
  }
  const tidy = (e: SongFx): SongFx => ({ ...e, start: r3(e.start), end: r3(e.end), ...(e.at !== undefined ? { at: r3(e.at) } : {}), ...(e.hits ? { hits: e.hits.map(r3) } : {}) }), by = (a: SongFx, b: SongFx) => a.start - b.start;
  return [...shots.sort(by), ...hits.sort(by), ...all].map((e, i) => ({ ...tidy(e), key: "e" + i })); // the order they are drawn in: a shot's own look first, what crosses a cut last
}
/** What he sees under the finished video, in playing order and in its own seconds. */
export const songPlaced = (fx: SongFx[] | undefined, from: number) => (fx || []).filter(e => placeOf(e.id)).map(e => ({ key: e.key || "", kind: "effect" as const, name: SONG_EFFECTS.find(x => x.id === e.id)!.name, at: Math.max(0, r3((e.at ?? e.start) - from)), why: e.why || "", off: e.off === true })).sort((a, b) => a.at - b.at);
/** The same effects with exactly these taken off. */
export const songOff = (fx: SongFx[] | undefined, keys: string[]): SongFx[] => (fx || []).map(({ off: _, ...e }) => ({ ...e, ...(keys.includes(e.key || "") ? { off: true as const } : {}) }));
