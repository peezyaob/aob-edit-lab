// Every effect the editor has, as one list: the 100 Reel effects (reelfx.ts) and the Director's openers, visuals, looks and mix (catalog.ts).
// Groups for the visuals match SCENES in supabase/functions/_shared/touches.ts; tests/unit/allFx.test.ts fails when they don't.
import { HOOKFX, VIS } from "./catalog.ts";
import { FX_GROUPS, REEL_FX, type FxGroup, type ReelFx } from "./reelfx.ts";

export type FxKind = "opener" | FxGroup | "look" | "mix";
/** `id` is what a saved favorite holds, so it never changes. `film` is the clip in app/src/fx, `reel` the effect drawn live. */
export type AnyFx = { id: string; name: string; what: string; kind: FxKind; film?: string; reel?: ReelFx };
export const FX_KINDS: [FxKind, string][] = [["opener", "Openers"], ...FX_GROUPS, ["look", "Color looks"], ["mix", "Director's mix"]];
const GROUPS: Record<FxGroup, string> = {
  camera: "vertigo", cut: "glitchcut vhsrewind slider", light: "spotlight colorpop", frame: "magazine papercut chatframe pullback framebreak papercutout doodleboil stickerpop phonemockup polaroid storydeck clonesplit",
  words: "statement equation beforeafter scribble neonsign wordbehind orbit highlighter glasstype",
  graphic: "pinned window checklist step sticky chat click walkthrough commentbar commentthread keywordpill email dm inbox board phonefan alerts",
};
const groupOf = (id: string) => (Object.keys(GROUPS) as FxGroup[]).find(g => GROUPS[g].split(" ").includes(id))!;
const LOOKS: [string, string, string][] = [
  ["natural", "Natural", "Your real colors, a touch cleaner."], ["warm", "Warm", "Sunnier skin and softer highlights."], ["punchy", "Punchy", "Strong contrast and bright color."], ["cool", "Cool", "Blue and calm."],
  ["film", "Film", "Faded blacks and a little grain."], ["mono", "Black and white", "No color at all."], ["golden", "Golden", "Late sun, gold over everything."], ["night", "Night", "Dark, deep and moody."]];
const MIX: [string, string, string][] = [
  ["signature", "Signature", "Thin gold lines top and bottom, a clean title and calm captions."], ["impact", "Impact", "A burgundy band, big words and hard color."], ["cinematic", "Cinematic", "Film bars, faded color and movie subtitles."],
  ["explainer", "Explainer", "A dark bar up top that holds the point while you talk."], ["raw", "Raw", "One thin line and your footage, almost untouched."]];
/** An older line told the old Director when to hold back. The one editor picks by itself now. */
const plain = (x: string) => x.replace(" Only when you pick it.", "");
const scenes: AnyFx[] = VIS.flatMap(g => g[1]).map(([id, name, what]) => ({ id: "visual." + id, name, what: plain(what), kind: groupOf(id), film: "visual-" + id }));
const list: AnyFx[] = [
  ...HOOKFX.filter(x => x[0]).map(([id, name, what]): AnyFx => ({ id: "hookfx." + id, name, what, kind: "opener", film: "hook-" + id })),
  ...FX_GROUPS.flatMap(([g]): AnyFx[] => [...scenes.filter(x => x.kind === g), ...REEL_FX.filter(f => f.group === g).map(f => ({ id: "reel:" + f.id, name: f.name, what: f.what, kind: g, reel: f }))]),
  ...LOOKS.map(([id, name, what]): AnyFx => ({ id: "look." + id, name, what, kind: "look", film: "color-" + id })),
  ...MIX.map(([id, name, what]): AnyFx => ({ id: "family." + id, name, what, kind: "mix", film: "mix-" + id })),
];
export const ALL_FX = list;
const byId = new Map(list.map(x => [x.id, x]));
export const findFx = (id: string) => byId.get(id);
/** Effects whose name, line or group has every word typed. */
export const allFx = (q: string) => { const t = q.trim().toLowerCase().split(/\s+/); return list.filter(x => t.every(w => `${x.name} ${x.what} ${FX_KINDS.find(k => k[0] === x.kind)![1]}`.toLowerCase().includes(w))); };
