import { looks, performerPrompt } from "../_shared/performer.ts";
// Exact recipes for the three versions (owner, 2026-12-22: "I want each of the 3 versions to be very unique
// and different from each other"). Each version starts from one role. Since 2026-12-24 (owner: "not limited to just a few
// styles or effects") any version may use any look, caption style, pace, camera and transition; keepApart() only makes
// sure no two versions end up with the same look and captions. The renderer
// (scripts/director_recipe.py) follows these values exactly; the sentences in the plan are for people.

export const ROLES = ["clean", "hype", "cinematic"] as const;
export type Role = typeof ROLES[number];
export const ROLE_NAMES: Record<Role, string> = { clean: "Clean & premium", hype: "Hype", cinematic: "Cinematic" };

export const CHOICES = {
  look: ["natural", "warm", "punchy", "cool", "film", "mono"],
  frame: ["full", "border", "letterbox"],
  captions: ["lower-clean", "word-pop", "top-box", "film-subtitle", "none"],
  captionSize: ["small", "medium", "large"],
  captionColor: ["white", "cream", "gold"],
  pace: ["calm", "steady", "fast"],
  camera: ["steady", "drift", "punch", "handheld"],
  transition: ["cut", "fade", "flash", "whip", "black"],
} as const;
export type Recipe = { [K in keyof typeof CHOICES]: typeof CHOICES[K][number] };

// Where each role starts. The first value is used when the Director gives none.
export const ALLOWED: Record<Role, { [K in keyof Recipe]: readonly Recipe[K][] }> = {
  clean: { look: ["natural", "warm"], frame: ["border", "full"], captions: ["lower-clean", "top-box"], captionSize: ["small", "medium"],
    captionColor: ["cream", "white"], pace: ["steady"], camera: ["drift", "steady"], transition: ["cut", "fade"] },
  hype: { look: ["punchy", "cool"], frame: ["full"], captions: ["word-pop"], captionSize: ["large", "medium"],
    captionColor: ["gold", "white"], pace: ["fast"], camera: ["punch", "handheld"], transition: ["flash", "whip", "cut"] },
  cinematic: { look: ["film", "mono"], frame: ["letterbox"], captions: ["film-subtitle"], captionSize: ["medium", "small"],
    captionColor: ["cream", "white"], pace: ["calm"], camera: ["handheld", "drift"], transition: ["black", "fade"] },
};

export const EDIT_TYPES = ["punch-in", "hard-punch", "mono"] as const;
export const ANIMATION_TYPES = ["flash", "shake", "word-pop", "gold-sweep"] as const;

const pick = <T extends string>(value: unknown, allowed: readonly T[], other: T): T =>
  (allowed as readonly string[]).includes(String(value)) ? String(value) as T : other;

/** The Director's own choices, any the renderer knows; the role fills the gaps. */
export function roleRecipe(role: Role, raw: any): Recipe {
  const a = ALLOWED[role];
  const r = raw && typeof raw === "object" ? raw : {};
  const get = <K extends keyof Recipe>(k: K): Recipe[K] => pick(r[k], CHOICES[k] as unknown as readonly Recipe[K][], a[k][0]);
  return {
    look: get("look"), frame: get("frame"), captions: get("captions"), captionSize: get("captionSize"),
    captionColor: get("captionColor"), pace: get("pace"), camera: get("camera"), transition: get("transition"),
  };
}

/** No two versions with the same look and the same captions: the later one goes back to its role's start, or the nearest free pair. */
export function keepApart(list: Recipe[], roles: readonly Role[]): Recipe[] {
  const taken = new Set<string>(), key = (look: string, captions: string) => look + "/" + captions;
  return list.map((r, i) => {
    const a = ALLOWED[roles[i]];
    const tries: [Recipe["look"], Recipe["captions"]][] = [[r.look, r.captions], [a.look[0], r.captions], [r.look, a.captions[0]], [a.look[0], a.captions[0]],
      ...CHOICES.look.map((look): [Recipe["look"], Recipe["captions"]] => [look, r.captions])];
    const [look, captions] = tries.find(([l, c]) => !taken.has(key(l, c))) || tries[0];
    taken.add(key(look, captions));
    return { ...r, look, captions };
  });
}

/** The first recipe for a client's commercial. The renderer's cream, gold and burgundy are AOB's colors, so it starts with white captions,
 *  no burgundy box behind them and no cream border. */
export const clientRecipe = (r: Recipe): Recipe => ({ ...r, captionColor: "white", captions: r.captions === "top-box" ? "lower-clean" : r.captions, frame: r.frame === "border" ? "full" : r.frame });
/** The animations the Director may add to a client's commercial by itself: never the sweep in AOB's gold. Peezy can still pick one. */
export const clientAnimations = <T extends { type?: string }>(list: T[]): T[] => list.filter((x) => x?.type !== "gold-sweep");

/** A recipe after his own change request: any value is allowed, otherwise the current one stays. */
export function anyRecipe(current: Recipe, raw: any): Recipe {
  const r = raw && typeof raw === "object" ? raw : {};
  const out: any = { ...current };
  for (const key of Object.keys(CHOICES) as (keyof Recipe)[]) {
    if ((CHOICES[key] as readonly string[]).includes(String(r[key]))) out[key] = String(r[key]);
  }
  return out as Recipe;
}

/** Give every version a different role: the Director's own when it is free, otherwise the next unused one. */
export function assignRoles(raw: unknown[]): Role[] {
  const used = new Set<Role>();
  const wanted = raw.map((x) => (ROLES as readonly string[]).includes(String(x)) ? String(x) as Role : null);
  const out: (Role | null)[] = wanted.map((r) => {
    if (r && !used.has(r)) { used.add(r); return r; }
    return null;
  });
  return out.map((r) => {
    if (r) return r;
    const free = ROLES.find((x) => !used.has(x))!;
    used.add(free);
    return free;
  });
}

const num = (v: unknown) => Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : NaN;
const words = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Timed edits: zoom-ins and black-and-white moments, inside the clip, never in the first second. */
export function cleanEdits(raw: unknown, clipEnd: number) {
  const end = clipEnd > 0 ? clipEnd : 3600;
  return (Array.isArray(raw) ? raw : []).slice(0, 30)
    .map((e: any) => ({ at: num(e?.at), until: num(e?.until), type: String(e?.type || ""), why: words(e?.why, 120) }))
    .filter((e) => (EDIT_TYPES as readonly string[]).includes(e.type) && e.at >= 1 && e.until > e.at &&
      e.until - e.at >= 0.4 && e.until - e.at <= 8 && e.until <= end + 0.5)
    .sort((a, b) => a.at - b.at)
    .filter((e, i, all) => !all.slice(0, i).some((p) => p.until > e.at))
    .slice(0, 12);
}

/** Timed animations: flashes, shakes, a big word popping on screen, a gold line sweeping across. */
export function cleanAnimations(raw: unknown, clipEnd: number, transcript: string) {
  const end = clipEnd > 0 ? clipEnd : 3600;
  const said = transcript.toLowerCase();
  return (Array.isArray(raw) ? raw : []).slice(0, 30)
    .map((e: any) => {
      const type = String(e?.type || "");
      const at = num(e?.at);
      const short = type === "flash" ? 0.12 : type === "gold-sweep" ? 0.7 : 1;
      const until = Number.isFinite(num(e?.until)) && num(e?.until) > at ? num(e?.until) : Math.round((at + short) * 100) / 100;
      return { at, until, type, text: type === "word-pop" ? words(e?.text, 24) : "", why: words(e?.why, 120) };
    })
    .filter((e) => (ANIMATION_TYPES as readonly string[]).includes(e.type) && e.at >= 0.3 && e.until <= end + 0.5 &&
      e.until - e.at <= (e.type === "shake" ? 1.2 : 3))
    // A popped word must be something actually said (or nothing is shown).
    .filter((e) => e.type !== "word-pop" || (e.text && said.includes(e.text.toLowerCase())))
    .sort((a, b) => a.at - b.at)
    .slice(0, 16);
}

/** How many graphics one version may choose, and how many times they may appear. */
export const VISUALS_MAX = 8, MOMENTS_MAX = 12;
/** The longest the renderer keeps some graphics on, in seconds: those that hide the picture, and the short reel effects (COVERS and REEL in scripts/director_visuals.py). */
export const LONGEST: Record<string, number> = { statement: 4, equation: 4, beforeafter: 4, stickerpop: 4, vertigo: 4, polaroid: 4, glitchcut: 1, vhsrewind: 2, storydeck: 4, slider: 4 };
const plain = (v: unknown) => String(v ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}'$%]+/gu, " ").trim();
/** The words, when every one of them was really said; otherwise nothing. */
export function saidOnly(text: unknown, said: Set<string>, max: number): string {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t && t.length <= max && plain(t) && plain(t).split(" ").every((w) => said.has(w)) ? t : "";
}
/** Timed graphics: only chosen ones, after the hook, inside the clip, one on screen at a time, with words that were said. */
/** `planned`: words the script put on the screen for a line that was said. They may be used too, but only as written. */
export function cleanMoments(raw: unknown, visuals: string[], clipEnd: number, transcript: string, planned: string[] = []) {
  const allowed = new Set(visuals.map(String)), said = new Set(plain(transcript).split(" ")), limit = clipEnd > 0 ? clipEnd + 0.5 : 3600;
  const out: { at: number; until: number; visual: string; why: string; text?: string; items?: string[] }[] = [];
  const list = (Array.isArray(raw) ? raw : []).slice(0, 40).map((m: any) => {
    const wrote = planned.find((p) => plain(p) && plain(p) === plain(m?.text)), text = wrote || saidOnly(m?.text, said, 60), items = (Array.isArray(m?.items) ? m.items : []).slice(0, 3).map((x: unknown) => saidOnly(x, said, 28)).filter(Boolean);
    return { at: num(m?.at), until: num(m?.until), visual: String(m?.visual || ""), why: String(m?.why || "").slice(0, 120), ...(text ? { text } : {}), ...(items.length ? { items } : {}) };
  }).filter((m) => allowed.has(m.visual) && m.at >= 1.5 && m.until - m.at >= 1 && m.until - m.at <= 8 && m.until <= limit).sort((a, b) => a.at - b.at)
    .map((m) => m.until - m.at > (LONGEST[m.visual] ?? 8) ? { ...m, until: num(m.at + LONGEST[m.visual]) } : m);
  for (const m of list) if (out.length < MOMENTS_MAX && (!out.length || out[out.length - 1].until <= m.at)) out.push(m);
  return out;
}

/** Higgsfield AI clip ideas: a prompt only. Nothing is made or spent until he asks for it and approves the price. */
export function cleanHiggsfield(raw: unknown, clipEnd: number) {
  const end = clipEnd > 0 ? clipEnd : 3600;
  return (Array.isArray(raw) ? raw : []).slice(0, 4)
    .map((h: any) => ({
      idea: words(h?.idea, 80), prompt: performerPrompt(words(h?.idea, 80)),
      at: Math.max(0, num(h?.at) || 0), seconds: Math.max(3, Math.min(10, Math.round(Number(h?.seconds) || 5))),
      why: words(h?.why, 160),
    }))
    .filter((h) => h.idea.length >= 3 && h.prompt.length >= 20 && h.at <= end)
    .slice(0, 2);
}

/** What the renderer and the app read for one version, from what the Director wrote. */
export function structured(role: Role, v: any, clipEnd: number, transcript: string) {
  return {
    archetype: role,
    recipe: roleRecipe(role, v?.recipe),
    edits: cleanEdits(v?.edits, clipEnd),
    animations: cleanAnimations(v?.animations, clipEnd, transcript),
    higgsfield: cleanHiggsfield(v?.higgsfield, clipEnd),
  };
}

export const RECIPE_PROMPT = `THREE STARTING POINTS. Each version starts from a different one, in any order (version 1 is still the best fit). They set the mood, not a limit: any version may use any setting, graphic, edit or animation when that moment calls for it.
- "clean" (Clean & premium): calm and expensive. Usually natural or warm color, smaller captions, steady pacing.
- "hype": loud and kinetic. Usually punchy color, one big word at a time, fast pacing with pauses cut.
- "cinematic": moody and slow. Usually film or black-and-white color, film subtitles, pacing that keeps pauses.
For each version also return:
- "archetype": "clean" | "hype" | "cinematic".
- "recipe": the exact settings the renderer follows. Only these values exist, and every version may use any of them: ${JSON.stringify(CHOICES)}. No two versions may share both look and captions.
- "edits": timed cuts and zooms [{"at":seconds,"until":seconds,"type":"punch-in|hard-punch|mono","why":"what happens then"}], never in the first second, never overlapping. Use as many as the delivery earns: many for fast emphatic speech, few for calm speech.
- "animations": timed motion [{"at":seconds,"until":seconds,"type":"flash|shake|word-pop|gold-sweep","text":"for word-pop only: a word actually said","why":"..."}]. Mix types; put each on a real beat, never on a timer.
- "higgsfield": Only if you clearly see the original performer at that time, suggest up to two edits of THAT performer. Choose idea verbatim from ${looks.join(", ")}. Format [{"idea":"Slow push-in","at":0,"seconds":5,"why":"Explain the visual cue"}]. Keep the same person visible throughout, preserve voice, appearance and timing. No additional people, stock shots, cutaways, clients, documents, logos or results. Return [] if unclear. No generation or spending.
Without a transcript, place timed edits and animations from the duration and frames only, and keep them few; they are re-timed to the real words later.`;
