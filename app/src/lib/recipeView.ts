import { validPrompt } from "../../../supabase/functions/_shared/performer.ts";
import { TYPES, WORDS } from "../../../supabase/functions/aob-ai-director/decide.ts";
// How a version's exact recipe reads in the app (2026-12-22). Plain words only; the values come from
// aob-ai-director (supabase/functions/aob-ai-director/recipe.ts) and the renderer follows them. The words live in
// decide.ts there, so the server and the Studio describe a setting the same way.

export type Recipe = Partial<Record<"look" | "frame" | "captions" | "captionSize" | "captionColor" | "pace" | "camera" | "transition", string>>;
export type Timed = { at?: number; until?: number; type?: string; text?: string; why?: string };
export type Moment = { at?: number; until?: number; visual?: string; why?: string };
export type ClipIdea = { idea?: string; prompt?: string; at?: number; seconds?: number; why?: string };

export const ROLE_LABEL: Record<string, string> = { clean: "Clean & premium", hype: "Hype", cinematic: "Cinematic" };

/** Rows for "How this version is built", in a fixed order; unknown values are left out. */
export function recipeRows(r: Recipe | undefined): [string, string][] {
  if (!r) return [];
  const caption = WORDS.captions[r.captions || ""];
  const size = r.captionSize && r.captions !== "none" ? `, ${r.captionSize}` : "";
  const rows: [string, string | undefined][] = [["Look", WORDS.look[r.look || ""]], ["Frame", WORDS.frame[r.frame || ""]],
    ["Captions", caption ? caption + size : undefined], ["Pace", WORDS.pace[r.pace || ""]], ["Camera", WORDS.camera[r.camera || ""]],
    ["Transitions", WORDS.transition[r.transition || ""]]];
  return rows.filter((x): x is [string, string] => Boolean(x[1]));
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Timed edits and animations together, in time order, as "0:04 Zoom in" lines. */
export function timeline(edits: Timed[] | undefined, animations: Timed[] | undefined): { at: string; what: string; why: string }[] {
  return [...(edits || []), ...(animations || [])]
    .filter(x => Number.isFinite(x.at) && TYPES[x.type || ""])
    .sort((a, b) => Number(a.at) - Number(b.at))
    .map(x => ({ at: clock(Number(x.at)), what: TYPES[x.type!] + (x.type === "word-pop" && x.text ? `: "${x.text}"` : ""), why: x.why || "" }));
}

/** The AI clips request for one idea: the same document the AI clips form saves, marked as the Director's. */
export function clipRequest(h: ClipIdea, videoId: string, version: string, now: string) {
  if (!videoId || !validPrompt(h.prompt)) throw new Error("Choose a source-based effect first.");
  const want = Number(h.seconds) || 5;
  const duration = [5, 8, 10].reduce((best, x) => Math.abs(x - want) < Math.abs(best - want) ? x : best, 5);
  return { title: String(h.idea || "AI clip").slice(0, 80), ask: String(h.prompt || ""), kind: "restyle", duration, startSeconds: Math.max(0, Number(h.at) || 0), aspect: "9:16",
    by: "AI Director", why: `${version}, at ${clock(Number(h.at) || 0)}: ${h.why || ""}`.slice(0, 240), videoId, status: "suggested", at: now };
}

/** The Director's one next edit, from the part it rated lowest, when it is short enough to read at a glance. */
export function tipOf(a?: Record<string, { score?: unknown; next?: unknown } | undefined> | null): string {
  const list = ["hook", "retention", "visual", "audio", "cta"].map(k => a?.[k]).filter(x => typeof x?.score === "number" && typeof x.next === "string" && x.next.trim());
  if (!list.length) return "";
  const t = String(list.reduce((x, y) => Number(x!.score) <= Number(y!.score) ? x : y)!.next).trim();
  return t.length <= 140 ? t : "";
}
