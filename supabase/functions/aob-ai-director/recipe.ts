import { looks, performerPrompt } from "../_shared/performer.ts";
// Exact recipes for the three versions (owner, 2026-12-22: "I want each of the 3 versions to be very unique
// and different from each other"). Each version has one fixed role, and each role may only use its own looks,
// caption styles and pacing, so no two versions can come out alike. The renderer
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

// What each role may choose. Looks, caption styles and pace never overlap between roles.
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

const pick = <T extends string>(value: unknown, allowed: readonly T[]): T =>
  (allowed as readonly string[]).includes(String(value)) ? String(value) as T : allowed[0];

/** The role's own recipe, keeping only the Director's choices that role allows. */
export function roleRecipe(role: Role, raw: any): Recipe {
  const a = ALLOWED[role];
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    look: pick(r.look, a.look), frame: pick(r.frame, a.frame), captions: pick(r.captions, a.captions),
    captionSize: pick(r.captionSize, a.captionSize), captionColor: pick(r.captionColor, a.captionColor),
    pace: pick(r.pace, a.pace), camera: pick(r.camera, a.camera), transition: pick(r.transition, a.transition),
  };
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

export const RECIPE_PROMPT = `THREE FIXED ROLES. Each version takes a different role, one of each, in any order (version 1 is still the best fit):
- "clean" (Clean & premium): natural or warm color, small or medium captions in the lower part or a top box, steady pacing, slow drift or steady camera, cuts or soft fades. Calm and expensive.
- "hype": punchy or cool color, one big word at a time popping on screen, fast pacing with pauses cut, zoom punch-ins on emphasis, flashes, whip or flash transitions. Loud and kinetic.
- "cinematic": film or black-and-white look with grain and black letterbox bars, film subtitles in the lower bar, calm pacing that keeps pauses, handheld or drift camera, fades through black. Moody and slow.
For each version also return:
- "archetype": "clean" | "hype" | "cinematic".
- "recipe": the exact settings the renderer follows. Only these values exist: ${JSON.stringify(CHOICES)}. Each role may use only: ${JSON.stringify(ALLOWED)}.
- "edits": timed cuts and zooms [{"at":seconds,"until":seconds,"type":"punch-in|hard-punch|mono","why":"what happens then"}], never in the first second, never overlapping. Hype uses many (one every few seconds), clean a few, cinematic one or none.
- "animations": timed motion [{"at":seconds,"until":seconds,"type":"flash|shake|word-pop|gold-sweep","text":"for word-pop only: a word actually said","why":"..."}]. Hype uses many, clean one or two gold sweeps, cinematic almost none.
- "higgsfield": Only if you clearly see the original performer at that time, suggest up to two edits of THAT performer. Choose idea verbatim from ${looks.join(", ")}. Format [{"idea":"Slow push-in","at":0,"seconds":5,"why":"Explain the visual cue"}]. Keep the same person visible throughout, preserve voice, appearance and timing. No additional people, stock shots, cutaways, clients, documents, logos or results. Return [] if unclear. No generation or spending.
Without a transcript, place timed edits and animations from the duration and frames only, and keep them few; they are re-timed to the real words later.`;
