// The 50 sound effects for his videos. Each one is made here with math, not recorded: no files, no download, no license, no cost.
// The same id always makes the same samples, so an edit that uses one can never lose it. Never rename an id, and never change
// how an existing one sounds: edits he already made would change with it. Add a new one instead.
export type SoundGroup = "whoosh" | "hit" | "build" | "click" | "win" | "alert" | "film" | "room";
export const SOUND_GROUPS: [SoundGroup, string][] = [["whoosh", "Whooshes"], ["hit", "Hits"], ["build", "Builds"], ["click", "Clicks and pops"], ["win", "Wins and money"], ["alert", "Phone and alerts"], ["film", "Camera and film"], ["room", "Backgrounds"]];
export type SoundFx = { id: string; name: string; group: SoundGroup; use: string; secs: number; make: (n: number) => Wave };
export const RATE = 44100, SOUND_ID = "sfx:";
export type Wave = [left: Float32Array, right: Float32Array];
type Mono = Float32Array; type Curve = (t: number) => number;

// ---- Small tools ----
const TAU = Math.PI * 2, exp = Math.exp, sin = Math.sin, clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** The same "random" numbers every time. */
const dice = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const make = (n: number, f: (t: number, i: number) => number): Mono => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = f(i / RATE, i); return a; };
const hiss = (n: number, seed: number) => { const r = dice(seed); return make(n, () => r() * 2 - 1); };
const mix = (n: number, ...l: [Mono, number][]): Mono => make(n, (_, i) => { let v = 0; for (const [a, g] of l) if (i < a.length) v += a[i] * g; return v; });
const shape = (a: Mono, env: Curve): Mono => a.map((v, i) => v * env(i / RATE));
/** Puts a short sound into a longer one at a time. */
function put(into: Mono, a: Mono, at: number, g = 1) { const s = Math.round(at * RATE); for (let i = 0; i < a.length && s + i < into.length; i++) if (s + i >= 0) into[s + i] += a[i] * g; return into; }
/** Rises to 1 at `a` seconds, then falls away with half-life-like speed `d`. */
const hit = (a: number, d: number): Curve => t => t < a ? t / a : exp(-(t - a) / d);
/** A smooth hill between 0 and `len` with its top at `top` (0 to 1). */
const hill = (len: number, top: number, sharp = 2): Curve => t => { const p = clamp(t / len); return Math.pow(p < top ? sin((p / top) * Math.PI / 2) : Math.cos(((p - top) / (1 - top)) * Math.PI / 2), sharp); };
const slide = (a: number, b: number, len: number, k = 1): Curve => t => a * Math.pow(b / a, Math.pow(clamp(t / len), k));
/** A tone whose pitch can move. `parts`: [times the pitch, loudness]. */
function tone(n: number, f: number | Curve, parts: [number, number][] = [[1, 1]]): Mono {
  const at = typeof f === "number" ? () => f : f, ph = parts.map(() => 0);
  return make(n, t => { const h = at(t); let v = 0; parts.forEach(([m, g], k) => { ph[k] += (TAU * h * m) / RATE; if (h * m < RATE * 0.45) v += sin(ph[k]) * g; }); return v; });
}
/** Filter that can move while it plays: keeps what is below (low), around (band) or above (high) a pitch. */
function pass(a: Mono, kind: "low" | "band" | "high", f: number | Curve, q = 0.7): Mono {
  const at = typeof f === "number" ? () => f : f, k = 1 / q; let s1 = 0, s2 = 0, g = 0, h = 0;
  return a.map((x, i) => {
    if (i % 16 === 0) { g = Math.tan(Math.PI * clamp(at(i / RATE), 20, RATE * 0.45) / RATE); h = 1 / (1 + g * (g + k)); }
    const v3 = x - s2, v1 = h * (s1 + g * v3), v2 = s2 + g * v1; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    return kind === "low" ? v2 : kind === "band" ? v1 * k : x - k * v1 - v2;
  });
}
const warm = (a: Mono, drive: number): Mono => a.map(v => Math.tanh(v * drive));
/** Struck metal or glass: each part rings and dies on its own. [pitch, loudness, seconds]. */
const ring = (n: number, parts: [number, number, number][], strike = 0.001): Mono => make(n, t => { let v = 0; for (const [f, g, d] of parts) v += sin(TAU * f * t) * g * exp(-t / d); return v * Math.min(1, t / strike); });
/** A room around the sound. A little different in each ear. */
function room(a: Mono, wet: number, size = 1, bright = 0.35): Wave {
  const ear = (off: number) => {
    const out = new Float32Array(a.length);
    for (const [ms, fb] of [[29.7, 0.79], [37.1, 0.77], [41.1, 0.75], [43.7, 0.73], [53.3, 0.71]]) { const len = Math.round(((ms * size + off) / 1000) * RATE), b = new Float32Array(len); let low = 0; for (let i = 0, p = 0; i < a.length; i++, p = (p + 1) % len) { const v = b[p]; low += (v - low) * bright; b[p] = a[i] * 0.3 + low * fb; out[i] += v; } }
    for (const ms of [5, 1.7]) { const len = Math.round(((ms + off / 9) / 1000) * RATE), b = new Float32Array(len); for (let i = 0, p = 0; i < a.length; i++, p = (p + 1) % len) { const v = b[p], x = out[i]; out[i] = v - x * 0.7; b[p] = x + out[i] * 0.7; } }
    return out.map((v, i) => a[i] + v * wet);
  };
  return [ear(0), ear(1.3)];
}
const flat = (a: Mono): Wave => [a, a];
/** Moves across the picture, from one ear to the other. -1 is left, 1 is right. */
const across = (a: Mono, from: number, to: number): Wave => { const at = (i: number) => (clamp(from + ((to - from) * i) / a.length, -1, 1) + 1) * Math.PI / 4; return [a.map((v, i) => v * Math.cos(at(i)) * 1.3), a.map((v, i) => v * sin(at(i)) * 1.3)]; };
/** Two different takes, one in each ear, so air and rooms sound wide. */
const wide = (f: (seed: number) => Mono, seed: number): Wave => [f(seed), f(seed + 77)];
const back = ([l, r]: Wave): Wave => [l.slice().reverse(), r.slice().reverse()];
const both = (n: number, ...l: [Wave, number][]): Wave => [mix(n, ...l.map(([w, g]): [Mono, number] => [w[0], g])), mix(n, ...l.map(([w, g]): [Mono, number] => [w[1], g]))];

// ---- Sounds used in more than one place ----
const air = (n: number, seed: number, f: Curve, env: Curve, q = 0.9) => shape(mix(n, [pass(hiss(n, seed), "band", f, q), 1], [pass(hiss(n, seed + 1), "low", t => f(t) * 0.5, 0.7), 0.35]), env);
// Overtones on purpose: a phone speaker can't play the deepest part, so without them he would hear nothing.
const boom = (n: number, from: number, to: number, drop: number, d: number, drive = 1.6) => warm(shape(tone(n, t => to + (from - to) * exp(-t / drop), [[1, 1], [2, 0.3], [3, 0.16]]), hit(0.002, d)), drive);
const tick = (n: number, seed: number, f: number, d: number, q = 1.4) => shape(pass(hiss(n, seed), "band", f, q), hit(0.0004, d));
const clap = (n: number, seed: number) => shape(pass(hiss(n, seed), "band", 1500, 0.9), t => (t < 0.03 ? exp(-(t % 0.0105) / 0.004) : exp(-(t - 0.03) / 0.07)) * Math.min(1, t / 0.0005));
const bell = (n: number, f: number, d: number) => ring(n, [[f, 1, d], [f * 2.001, 0.5, d * 0.7], [f * 2.99, 0.22, d * 0.45], [f * 4.16, 0.14, d * 0.28], [f * 5.43, 0.08, d * 0.16]]);
const chime = (n: number, f: number, d: number) => ring(n, [[f, 1, d], [f * 2, 0.28, d * 0.6], [f * 3, 0.1, d * 0.3]], 0.004);
const coin = (n: number, f: number) => ring(n, [[f, 0.8, 0.16], [f * 1.504, 0.7, 0.13], [f * 2.31, 0.45, 0.09], [f * 3.07, 0.3, 0.05]], 0.0004);
const key = (seed: number, f = 2600) => { const n = 3400, a = new Float32Array(n); put(a, tick(n, seed, f, 0.006), 0); put(a, tick(n, seed + 3, f * 0.35, 0.012, 1.1), 0.002, 0.9); put(a, tick(1800, seed + 5, f * 1.4, 0.004), 0.034, 0.35); return a; };
const blip = (n: number, f: number, d: number) => shape(tone(n, f, [[1, 1], [2, 0.18], [3, 0.08]]), hit(0.003, d));
const run = (n: number, f: (a: Mono) => void) => { const a = new Float32Array(n); f(a); return a; };

type Row = [id: string, name: string, secs: number, use: string, make: (n: number) => Wave];
const WHOOSH: Row[] = [
  ["fast-whoosh", "Fast whoosh", 0.45, "punch-in zooms and quick slides", n => across(air(n, 11, slide(500, 5200, 0.4, 0.8), hill(0.44, 0.45, 2.2)), -0.7, 0.7)],
  ["soft-whoosh", "Soft whoosh", 0.9, "slower slides and B-roll cuts", n => wide(s => air(n, s, t => 420 + 1500 * hill(0.9, 0.5)(t), hill(0.88, 0.48, 2), 0.6), 21)],
  ["deep-whoosh", "Deep whoosh", 1.2, "a new section", n => { const w = wide(s => air(n, s, t => 120 + 620 * hill(1.15, 0.45)(t), hill(1.18, 0.45, 1.8), 0.8), 31), low = shape(tone(n, slide(48, 70, 1.1)), hill(1.15, 0.5, 2)); return both(n, [w, 1], [flat(low), 0.45]); }],
  ["light-swish", "Light swish", 0.28, "a caption that needs a push", n => across(shape(pass(hiss(n, 41), "band", slide(3200, 8200, 0.25), 1), hill(0.27, 0.4, 2)), -0.4, 0.5)],
  ["whip-pan", "Whip pan", 0.38, "a whip cut to another place", n => across(warm(air(n, 51, t => 700 + 5200 * Math.pow(hill(0.36, 0.62)(t), 1.5), hill(0.37, 0.62, 3), 1.3), 1.8), 0.9, -0.9)],
  ["double-swish", "Double swish", 0.55, "two fast cuts in a row", n => { const one = air(12000, 61, slide(900, 5600, 0.22), hill(0.24, 0.45, 2.2)), a = run(n, x => put(x, one, 0)), b = run(n, x => put(x, one, 0.25, 0.9)); return both(n, [across(a, -0.8, 0.4), 1], [across(b, 0.8, -0.6), 1]); }],
  ["air-rush", "Air rush", 1.6, "a drone shot or a long slide", n => wide(s => air(n, s, t => 260 + 2600 * Math.pow(hill(1.6, 0.68)(t), 2), hill(1.58, 0.68, 1.7), 0.7), 71)],
];
const HIT: Row[] = [
  ["sub-boom", "Sub boom", 1.6, "the hook title hitting", n => flat(mix(n, [boom(n, 130, 41, 0.05, 0.42, 1.8), 1], [tick(n, 81, 900, 0.008), 0.35]))],
  ["cinematic-hit", "Cinematic hit", 2.6, "the first frame or a big reveal", n => { const body = mix(n, [boom(n, 170, 46, 0.045, 0.5, 2.2), 1], [shape(pass(hiss(n, 91), "low", slide(2600, 160, 0.7), 0.8), hit(0.001, 0.16)), 0.8], [ring(n, [[92, 0.5, 0.9], [139, 0.35, 0.7], [207, 0.25, 0.5]]), 0.5]); return room(body, 0.5, 1.7, 0.28); }],
  ["knock", "Knock", 0.28, "a number landing", n => room(mix(n, [ring(n, [[215, 1, 0.035], [430, 0.45, 0.02], [742, 0.28, 0.012]]), 1], [tick(n, 101, 1300, 0.005), 0.5]), 0.12, 0.35)],
  ["heavy-punch", "Heavy punch", 0.5, "one hard word", n => flat(warm(mix(n, [boom(n, 210, 58, 0.022, 0.09, 1.8), 1], [shape(pass(hiss(n, 111), "band", 900, 0.6), hit(0.0006, 0.035)), 0.9]), 1.4))],
  ["stomp-clap", "Stomp and clap", 0.95, "a beat under two words", n => { const a = run(n, x => { put(x, boom(16000, 120, 52, 0.02, 0.09), 0); put(x, clap(12000, 121), 0.45, 1.1); }); return room(a, 0.3, 0.9); }],
  ["vault-door", "Vault door", 1.9, "locking in a point", n => { const clunk = (s: number, f: number) => mix(26000, [ring(26000, [[f, 1, 0.12], [f * 1.63, 0.6, 0.2], [f * 2.41, 0.4, 0.14], [f * 3.9, 0.25, 0.08]]), 0.7], [tick(26000, s, 1500, 0.01), 0.7], [boom(26000, 110, 55, 0.02, 0.09), 0.9]); const a = run(n, x => { put(x, clunk(131, 190), 0, 0.55); put(x, shape(pass(hiss(20000, 133), "band", 420, 2), hill(0.44, 0.5)), 0.12, 0.35); put(x, clunk(135, 128), 0.6, 1); }); return room(a, 0.38, 1.4, 0.3); }],
  ["glass-tap", "Glass tap", 0.6, "a clean cut to something nice", n => room(ring(n, [[2093, 1, 0.12], [4310, 0.55, 0.07], [6890, 0.3, 0.035], [9120, 0.15, 0.02]], 0.0005), 0.2, 0.7, 0.6)],
];
const BUILD: Row[] = [
  ["short-riser", "Short riser", 1, "one second before a moment", n => { const up = (t: number) => Math.pow(clamp(t / 0.98), 2.2) * (t > 0.98 ? 0 : 1); return both(n, [wide(s => shape(pass(hiss(n, s), "band", slide(500, 7600, 1), 1.1), up), 141), 1], [flat(shape(tone(n, slide(180, 760, 1), [[1, 1], [1.008, 0.8], [2, 0.3]]), up)), 0.28]); }],
  ["long-riser", "Long riser", 2.2, "two seconds of build in the hook", n => { const up = (t: number) => Math.pow(clamp(t / 2.17), 2.4) * (t > 2.17 ? 0 : 1), shake = (t: number) => 0.75 + 0.25 * sin(TAU * (5 * t + 3.2 * t * t)); return both(n, [wide(s => shape(pass(hiss(n, s), "band", slide(300, 8200, 2.2), 1), up), 151), 1], [flat(shape(tone(n, slide(110, 660, 2.2), [[1, 1], [1.006, 0.8], [1.5, 0.4], [2, 0.3]]), t => up(t) * shake(t))), 0.32]); }],
  ["reverse-swell", "Reverse swell", 1.3, "right before a cut", n => back(room(mix(n, [ring(n, [[330, 0.6, 0.5], [495, 0.5, 0.45], [660, 0.4, 0.4], [990, 0.25, 0.3]]), 0.7], [shape(pass(hiss(n, 161), "high", 2600, 0.7), hit(0.001, 0.3)), 0.5]), 0.6, 1.6, 0.5))],
  ["heartbeat", "Heartbeat", 1.8, "tension before the answer", n => { const thud = (f: number) => boom(14000, f * 1.6, f, 0.02, 0.075, 1.5), a = run(n, x => { for (const t of [0, 0.9]) { put(x, thud(52), t); put(x, thud(46), t + 0.27, 0.7); } }); return flat(a); }],
  ["drum-roll", "Drum roll", 1.8, "right before a number", n => { const r = dice(171), a = run(n, x => { for (let t = 0, k = 0; t < 1.5; t += 0.034 + r() * 0.004, k++) put(x, mix(5000, [tick(5000, 180 + (k % 9), 2100, 0.022, 0.6), 1], [ring(5000, [[185, 0.6, 0.03]]), 0.8]), t, 0.25 + 0.6 * Math.pow(t / 1.5, 1.6) * (0.9 + r() * 0.2)); put(x, mix(13000, [tick(13000, 199, 2400, 0.09, 0.5), 1], [boom(13000, 160, 70, 0.02, 0.09), 0.8]), 1.53, 1.3); }); return room(a, 0.25, 1); }],
  ["power-down", "Power down", 1.3, "a plan falling apart", n => flat(pass(shape(tone(n, slide(520, 42, 1.25, 0.8), [[1, 1], [2, 0.5], [3, 0.34], [4, 0.2], [5, 0.14]]), t => Math.min(1, t / 0.01) * Math.pow(1 - clamp(t / 1.28), 0.7)), "low", slide(4200, 260, 1.2), 0.9))],
];
const CLICK: Row[] = [
  ["bright-pop", "Bright pop", 0.16, "a key word or icon", n => flat(shape(tone(n, t => 520 + 900 * (1 - exp(-t / 0.018)), [[1, 1], [2, 0.2]]), hit(0.0015, 0.028)))],
  ["soft-pop", "Soft pop", 0.18, "labels and bubbles", n => flat(shape(tone(n, t => 260 + 330 * (1 - exp(-t / 0.022))), hit(0.003, 0.032)))],
  ["click", "Click", 0.09, "check marks, buttons and lists", n => flat(run(n, x => { put(x, tick(n, 211, 3400, 0.003, 1.8), 0); put(x, tick(n, 213, 2100, 0.004, 1.8), 0.026, 0.55); }))],
  ["key-tap", "Key tap", 0.12, "typing on screen", n => flat(run(n, x => { put(x, key(221), 0); }))],
  ["typing", "Typing", 1.5, "a line being typed out", n => { const r = dice(231), l = new Float32Array(n), rr = new Float32Array(n); for (let t = 0.02, k = 0; t < 1.36; t += 0.075 + r() * 0.075, k++) { const p = r(), g = 0.6 + r() * 0.4, one = key(240 + k * 7, 2100 + r() * 1100); put(l, one, t, g * (1 - p * 0.5)); put(rr, one, t, g * (0.5 + p * 0.5)); } return [l, rr]; }],
  ["switch", "Light switch", 0.22, "before and after", n => room(run(n, x => { put(x, mix(5000, [tick(5000, 251, 1900, 0.005), 1], [ring(5000, [[340, 0.7, 0.014], [910, 0.4, 0.008]]), 0.9]), 0); put(x, tick(4000, 253, 2800, 0.004), 0.055, 0.5); }), 0.1, 0.3)],
  ["clock-ticks", "Clock ticking", 2, "time running out", n => room(run(n, x => { for (let k = 0; k < 4; k++) put(x, mix(4000, [tick(4000, 261 + (k % 2), k % 2 ? 2300 : 3000, 0.004, 2.4), 1], [ring(4000, [[k % 2 ? 1150 : 1480, 0.7, 0.012], [k % 2 ? 2710 : 3320, 0.35, 0.007]]), 0.7]), k * 0.5); }), 0.12, 0.5)],
];
const WIN: Row[] = [
  ["ding", "Ding", 1.3, "a win", n => room(bell(n, 1318.5, 0.36), 0.15, 0.9, 0.6)],
  ["cha-ching", "Cha-ching", 1.3, "money saved or money in", n => { const a = run(n, x => { put(x, tick(3000, 271, 2600, 0.008), 0, 0.8); put(x, mix(9000, [tick(9000, 273, 1200, 0.018), 0.8], [ring(9000, [[260, 0.6, 0.03]]), 0.8]), 0.055, 0.7); put(x, bell(50000, 2093, 0.3), 0.17, 0.75); put(x, bell(50000, 2637, 0.34), 0.25, 0.75); for (let k = 0; k < 5; k++) put(x, coin(12000, 3100 + (k * 617) % 1500), 0.3 + k * 0.047, 0.16); }); return room(a, 0.16, 0.8, 0.6); }],
  ["coin-drop", "Coin drop", 1, "a small amount of money", n => room(run(n, x => { let t = 0, gap = 0.21, g = 1; for (let k = 0; k < 9; k++) { put(x, coin(16000, 2850 + (k % 3) * 60), t, g); t += gap; gap *= 0.68; g *= 0.74; } }), 0.15, 0.7, 0.6)],
  ["cash-count", "Counting cash", 1.2, "stacks and savings", n => { const r = dice(281); return wide(s => run(n, x => { for (let t = 0, k = 0; t < 1.1; t += 0.052 + r() * 0.006, k++) put(x, shape(pass(hiss(2600, s + k), "band", slide(2400, 5200, 0.05), 0.8), hill(0.055, 0.25, 1.6)), t, 0.75 + r() * 0.25); }), 290); }],
  ["level-up", "Level up", 1.2, "a step done or a goal hit", n => room(run(n, x => [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => put(x, chime(40000, f, k === 3 ? 0.34 : 0.14), k * 0.095, k === 3 ? 1 : 0.8))), 0.22, 1, 0.55)],
  ["sparkle", "Sparkle", 1.5, "something clean, new or shiny", n => { const r = dice(301), side = () => run(n, x => { for (let k = 0; k < 15; k++) put(x, ring(26000, [[[2093, 2637, 3136, 3951, 4186, 5274][Math.floor(r() * 6)], 1, 0.12 + r() * 0.12]], 0.002), Math.pow(k / 15, 1.1) * 0.95 + r() * 0.03, (0.35 + r() * 0.4) * (1 - k / 22)); }); return [side(), side()].map(a => room(a, 0.3, 1.2, 0.7)[0]) as Wave; }],
];
const ALERT: Row[] = [
  ["message-in", "Message in", 0.6, "a text popping up", n => room(run(n, x => { put(x, chime(20000, 1174.7, 0.08), 0, 0.85); put(x, chime(24000, 1568, 0.14), 0.09); }), 0.12, 0.6, 0.6)],
  ["message-sent", "Message sent", 0.42, "a text going out", n => flat(mix(n, [shape(tone(n, slide(420, 1250, 0.22)), hill(0.26, 0.3, 1.6)), 1], [shape(pass(hiss(n, 311), "band", slide(1800, 6400, 0.3), 1), hill(0.38, 0.45, 2)), 0.5]))],
  ["phone-buzz", "Phone buzz", 1, "a call or alert on the desk", n => flat(pass(warm(shape(tone(n, 158, [[1, 1], [2, 0.6], [3, 0.5], [5, 0.3], [7, 0.16]]), t => { const u = t < 0.4 ? t : t - 0.52; return u >= 0 && u < 0.4 ? Math.min(1, u / 0.02, (0.4 - u) / 0.03) * (0.85 + 0.15 * sin(TAU * 27 * t)) : 0; }), 1.7), "low", 2200))],
  ["deny-buzz", "Deny buzz", 0.62, "a denial or a mistake", n => flat(pass(warm(shape(tone(n, 116.5, [[1, 1], [1.06, 0.8], [2, 0.55], [3, 0.5], [4, 0.3], [5, 0.3], [7, 0.2]]), t => Math.min(1, t / 0.006, Math.max(0, 0.58 - t) / 0.03)), 1.8), "low", 2600))],
  ["countdown", "Three beeps", 2, "three, two, one", n => flat(run(n, x => { for (let k = 0; k < 3; k++) put(x, shape(tone(8000, 880), t => Math.min(1, t / 0.004, Math.max(0, 0.13 - t) / 0.02)), k * 0.5, 0.8); put(x, shape(tone(18000, 1760), t => Math.min(1, t / 0.004, Math.max(0, 0.38 - t) / 0.06)), 1.5); }))],
  ["two-down", "Wrong answer", 0.7, "a myth or a bad move", n => flat(run(n, x => { put(x, blip(16000, 311.1, 0.11), 0); put(x, blip(20000, 233.1, 0.16), 0.17); }))],
];
const FILM: Row[] = [
  ["shutter", "Camera shutter", 0.32, "a freeze frame or a photo", n => room(run(n, x => { put(x, tick(6000, 321, 3100, 0.009, 0.8), 0); put(x, ring(6000, [[620, 0.5, 0.012], [1430, 0.4, 0.008]]), 0); put(x, shape(pass(hiss(4000, 323), "band", 4200, 1), hill(0.07, 0.5)), 0.03, 0.18); put(x, tick(6000, 325, 2200, 0.013, 0.8), 0.1, 0.9); }), 0.1, 0.4)],
  ["record-scratch", "Record scratch", 0.55, "stop, that's wrong", n => { const speed = (t: number) => t < 0.13 ? 1 + 2.4 * sin((t / 0.13) * Math.PI) : t < 0.3 ? 1.1 + 2.9 * sin(((t - 0.13) / 0.17) * Math.PI) : 0.5 + 2.2 * sin(clamp((t - 0.3) / 0.22) * Math.PI); const env = (t: number) => Math.min(1, t / 0.004) * clamp((0.53 - t) / 0.06) * (Math.abs(t - 0.13) < 0.008 || Math.abs(t - 0.3) < 0.01 ? 0.25 : 1); return flat(warm(shape(mix(n, [pass(hiss(n, 331), "band", t => 650 * speed(t), 3.2), 1.4], [tone(n, t => 210 * speed(t), [[1, 0.5], [2, 0.4], [3, 0.35], [5, 0.2]]), 0.55]), env), 1.6)); }],
  ["projector", "Film projector", 3, "an old memory", n => { const r = dice(341), a = run(n, x => { for (let t = 0, k = 0; t < 2.95; t += 1 / 18, k++) put(x, mix(2200, [tick(2200, 350 + (k % 7), 1700 + (k % 2) * 500, 0.006, 1), 1], [ring(2200, [[290, 0.5, 0.012]]), 0.6]), t + r() * 0.002, 0.7 + r() * 0.3); }); return flat(shape(mix(n, [a, 1], [pass(hiss(n, 361), "band", 520, 0.6), 0.14]), t => Math.min(1, t / 0.15, (3 - t) / 0.3))); }],
  ["tape-rewind", "Tape rewind", 1.2, "let's go back", n => flat(shape(mix(n, [tone(n, t => 900 + 2300 * Math.pow(clamp(t / 1.1), 0.7) + 170 * sin(TAU * 17 * t), [[1, 0.6], [1.51, 0.4], [2.02, 0.25]]), 0.6], [pass(hiss(n, 371), "band", slide(1500, 5200, 1.1), 1.2), 0.8]), t => Math.min(1, t / 0.03, Math.max(0, 1.16 - t) / 0.03) * (0.72 + 0.28 * sin(TAU * 24 * t)))) ],
  ["static-burst", "Static burst", 0.4, "a glitch or a bad signal", n => { const r = dice(381); let on = 1, left = 0; const gate = make(n, () => { if (--left < 0) { left = 200 + r() * 1500; on = r() > 0.28 ? 0.5 + r() * 0.5 : 0; } return on; }); const w = wide(s => mix(n, [pass(hiss(n, s), "high", 900, 0.7), 0.8], [tone(n, 118, [[1, 0.5], [3, 0.4], [9, 0.3], [17, 0.25]]), 0.4]), 383); return w.map(a => a.map((v, i) => v * gate[i] * Math.min(1, (n - i) / 900))) as Wave; }],
  ["page-turn", "Page turn", 0.6, "the next point or a letter", n => across(shape(mix(n, [pass(hiss(n, 391), "band", t => 2300 + 2600 * hill(0.56, 0.55)(t), 0.8), 1], [pass(hiss(n, 393), "band", 900, 0.9), 0.4]), t => (0.55 * hill(0.3, 0.6)(t) + hill(0.56, 0.62, 3)(t)) * (0.75 + 0.25 * sin(TAU * 31 * t + 3 * sin(TAU * 7 * t)))), 0.6, -0.5)],
];
const slow = (rate: number, seed: number): Curve => { const r = dice(seed), v = Array.from({ length: 40 }, r); return t => { const p = t * rate, i = Math.floor(p), k = (1 - Math.cos((p - i) * Math.PI)) / 2; return v[i % 40] * (1 - k) + v[(i + 1) % 40] * k; }; };
const edges = (len: number): Curve => t => Math.min(1, t / 0.6, Math.max(0, len - t) / 0.8);
const ROOM: Row[] = [
  ["vinyl", "Vinyl crackle", 8, "a quiet story", n => { const r = dice(401), side = (s: number) => run(n, x => { for (let t = 0; t < 8; t += 0.008 + Math.pow(r(), 2) * 0.13) put(x, tick(500, s + Math.floor(r() * 40), 1800 + r() * 3600, 0.0006 + r() * 0.0012, 1), t, r() < 0.05 ? 0.6 : 0.12 + r() * 0.3); }); return [side(410), side(510)].map((a, k) => shape(mix(n, [a, 1], [pass(hiss(n, 601 + k), "band", 1100, 0.4), 0.018]), edges(8))) as Wave; }],
  ["rain", "Rain", 8, "a heavy moment", n => { const r = dice(611); return wide(s => shape(run(n, x => { const bed = mix(n, [pass(pass(hiss(n, s), "high", 900, 0.6), "low", 7800, 0.6), 0.5], [pass(hiss(n, s + 1), "low", 420, 0.6), 0.4]); put(x, bed, 0); for (let t = 0; t < 8; t += 0.004 + r() * 0.03) put(x, tick(700, s + Math.floor(r() * 50), 1400 + r() * 4200, 0.0015 + r() * 0.003, 1.6), t, 0.15 + r() * r() * 0.8); }), edges(8)), 620); }],
  ["night-city", "City at night", 8, "a street or a rooftop", n => { const gust = slow(0.45, 631), far = slow(0.3, 633); return wide(s => shape(mix(n, [pass(hiss(n, s), "low", t => 170 + 130 * gust(t), 0.8), 3], [shape(pass(hiss(n, s + 1), "band", t => 520 + 500 * far(t), 0.7), t => far(t) * far(t)), 0.5], [tone(n, 60, [[1, 0.12], [2, 0.08], [3, 0.03]]), 0.6]), edges(8)), 640); }],
  ["wind", "Wind", 8, "an empty place", n => { const g = slow(0.7, 651); return wide(s => shape(mix(n, [pass(hiss(n, s), "band", t => 260 + 620 * g(t), 2.6), 1], [pass(hiss(n, s + 1), "low", 240, 0.7), 0.7]), t => edges(8)(t) * (0.35 + 0.65 * g(t))), 660); }],
  ["warm-room", "Quiet room", 8, "under your voice so cuts don't go dead", n => wide(s => shape(mix(n, [pass(hiss(n, s), "low", 480, 0.6), 1], [pass(hiss(n, s + 1), "band", 2600, 0.4), 0.05]), edges(8)), 670)],
];
const build = (group: SoundGroup, rows: Row[]): SoundFx[] => rows.map(([id, name, secs, use, make]) => ({ id, name, group, use, secs, make }));
export const SOUND_FX: SoundFx[] = [...build("whoosh", WHOOSH), ...build("hit", HIT), ...build("build", BUILD), ...build("click", CLICK), ...build("win", WIN), ...build("alert", ALERT), ...build("film", FILM), ...build("room", ROOM)];
const BY = new Map(SOUND_FX.map(f => [f.id, f]));
export const soundFx = (id?: string) => id ? BY.get(id.startsWith(SOUND_ID) ? id.slice(SOUND_ID.length) : id) : undefined;
export const isRoom = (f: SoundFx) => f.group === "room";
/** How loud it starts on a video: under his voice, never over it. */
export const startGain = (f: SoundFx) => isRoom(f) ? 0.35 : 0.7;

/** The finished samples: every sound about as loud as the next (measured without the deepest bass, which ears and phones barely catch), no clicks at either end. */
export function render(f: SoundFx): Wave {
  const n = Math.round(f.secs * RATE), w = f.make(n).map(a => { let x = 0, y = 0; return a.map(v => { y = v - x + 0.9985 * y; x = v; return y; }); }) as Wave, win = Math.round(RATE * 0.05);
  let peak = 1e-9, loud = 1e-9; for (const a of w) { const e = pass(a, "high", 200, 0.6); let s = 0; for (let i = 0; i < n; i++) { peak = Math.max(peak, Math.abs(a[i])); s += e[i] * e[i]; if (i >= win) s -= e[i - win] * e[i - win]; if (i >= win - 1 || i === n - 1) loud = Math.max(loud, s / win); } }
  const g = Math.min(0.89 / peak, (isRoom(f) ? 0.09 : 0.26) / Math.sqrt(loud)), a = Math.round(RATE * 0.0005), z = Math.round(RATE * 0.012);
  return w.map(x => x.map((v, i) => v * g * Math.min(1, i / a, (n - 1 - i) / z))) as Wave;
}
/** The same sound as a .wav file, 16 bit stereo. */
export function wav(f: SoundFx): Blob {
  const [l, r] = render(f), b = new ArrayBuffer(44 + l.length * 4), d = new DataView(b), s = (at: number, x: string) => { for (let i = 0; i < x.length; i++) d.setUint8(at + i, x.charCodeAt(i)); };
  s(0, "RIFF"); d.setUint32(4, 36 + l.length * 4, true); s(8, "WAVEfmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 2, true); d.setUint32(24, RATE, true); d.setUint32(28, RATE * 4, true); d.setUint16(32, 4, true); d.setUint16(34, 16, true); s(36, "data"); d.setUint32(40, l.length * 4, true);
  for (let i = 0; i < l.length; i++) { d.setInt16(44 + i * 4, Math.round(clamp(l[i], -1, 1) * 32767), true); d.setInt16(46 + i * 4, Math.round(clamp(r[i], -1, 1) * 32767), true); }
  return new Blob([b], { type: "audio/wav" });
}
