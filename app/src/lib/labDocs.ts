import type { DraftBeat } from "./scriptDoc.ts";
import { cached, forget } from "./cache";
import { sb } from "./supabase";
import { endOf, type Change } from "../../../supabase/functions/aob-ai-director/decide.ts";

// The AI team and scheduled tasks share lab_docs. This app reads it with the
// exact collection and field names the classic page uses (see AGENTS.md).
// Writes (owner, 2026-12-19): only saveVideo below, which saves the same fields the classic page's
// "Post this one" button saves, the same way (fresh read, top-level merge, upsert).

export type Treatment = {
  name?: string; styleId?: string; styleName?: string; renderFamily?: string;
  hookFx?: string; fxName?: string; visuals?: string[]; color?: string;
  captionCues?: { start: number; end: number; text: string }[];
  captionStyle?: string; pacing?: string; transitions?: string; why?: string; hookWord?: string; motion?: string; sound?: string;
  moments?: import("./recipeView").Moment[];
  revisions?: { at: string; note?: string; asks?: string[]; summary?: string; before?: unknown }[];
  // Exact recipe (2026-12-22): one role per version and the values the renderer follows.
  archetype?: string; recipe?: import("./recipeView").Recipe;
  edits?: import("./recipeView").Timed[]; animations?: import("./recipeView").Timed[]; higgsfield?: import("./recipeView").ClipIdea[];
  wants?: unknown; story?: unknown;
};
export type Variant = { name?: string; label?: string; pickUrl?: string; rec?: boolean; caption?: string };
export type Assessment = Record<string, { score?: number; evidence?: string; next?: string }>;
export type DirectorPlan = { assessment?: Assessment; status?: string; analyzedAt?: string; model?: string; audio?: { transcript?: string }; versions?: Treatment[]; recommended?: number; chosenAt?: string };
export type Video = {
  id: string; title?: string; stage?: string; turn?: string; source?: string;
  directorStatus?: string; directorError?: string; directorPlan?: DirectorPlan;
  upload?: { id?: string; done?: boolean; name?: string };
  variants?: Variant[]; pickedVariant?: string; approved?: Record<string, unknown>; engineId?: string;
  debrief?: Partial<Record<"views" | "saves" | "shares" | "follows" | "comments" | "avgWatch" | "skipRate" | "kept", number | string | null>> &
    { source?: string; at?: string; read?: string; tryNext?: string[] };
  link?: string; cover?: string;
  /** `brandId` is the row in profile/brands a commercial is for. None means AOB. */
  projectType?: string; brandId?: string | null;
  updatedAt?: string; createdAt?: string;
};

async function fetchVideos(): Promise<Video[]> {
  const videos: Video[] = [];
  let after: string | undefined;
  while (true) {
    let query = sb.from("lab_docs").select("id,data").eq("collection", "videos")
      .order("id", { ascending: true }).limit(1000);
    if (after !== undefined) query = query.gt("id", after);
    const { data, error } = await query;
    if (error) throw error;
    if (!data?.length) break;
    for (const row of data) videos.push({ ...row.data, id: row.id } as Video);
    const last: string = data[data.length - 1].id;
    if (last === after) throw new Error("Project list did not advance. Try refreshing.");
    after = last;
  }
  return videos.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

/** All videos, newest first. Shared for 15 s across screens (lib/cache.ts); a caller's abort only stops its own wait. */
export async function loadVideos(signal?: AbortSignal): Promise<Video[]> {
  const shared = cached("videos", fetchVideos).then(list => list.slice());
  if (!signal) return shared;
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  return Promise.race([shared, new Promise<never>((_, bad) => signal.addEventListener("abort", () => bad(new DOMException("Aborted", "AbortError")), { once: true }))]);
}

export type SourceTranscript = { text: string; cues: { start: number; end: number; text: string }[] };
export type RenderRow = { id: string; version_index: number; version_name?: string; status: string; error?: string | null; output_url?: string | null; stage?: string | null; stage_at?: string | null };

// The render worker reports which step it's on (owner, 2026-12-19).
export const STAGE_LABEL: Record<string, string> = {
  waiting: "In line behind the other versions",
  analyzing: "Reading the footage",
  transcribing: "Listening to what you said",
  directing: "AI Director taking a second look",
  effects: "Building the hook effect",
  cutting: "Cutting the long pauses",
  rendering: "Rendering the video",
  uploading: "Uploading the finished video",
};

export function renderLine(r?: RenderRow | null): string {
  if (!r) return "not queued";
  if (r.status === "rendering" && r.stage) return STAGE_LABEL[r.stage] || "rendering";
  return r.status;
}

/** The plan the server would change right now. `decide` in the render-status reply also says the exact path exists there. */
export type Catalog = { effects?: { id: string; name?: string }[]; visuals?: { id: string; name?: string }[] };
/** `unchecked`: the server could not be asked, so this is the plan saved on the card. */
export type LivePlan = { exact: boolean; /** The server can change length, framing and timeline. */ lengths?: boolean; unchecked?: boolean; music?: boolean; catalog?: Catalog | null; versions: { stamp?: string; end: number; version: Treatment }[] };
export async function loadRenderReview(contentVideoId: string): Promise<{ renders: RenderRow[]; assessment?: Assessment; transcript?: SourceTranscript; live?: LivePlan }> {
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body: { action: "render-status", contentVideoId } });
  if (error) throw error;
  if (!data?.ok) throw new Error(data?.error || "Could not load renders.");
  return { renders: Array.isArray(data.renders) ? data.renders : [], assessment: data.assessment, transcript: data.transcript || undefined,
    live: Array.isArray(data.decide?.versions) && data.decide.versions.length ? { ...data.decide, exact: true } : undefined };
}

/** The plan as the renders use it, from the older "saved-plan" action (reads only). For servers without `decide`. */
export async function loadSavedPlan(contentVideoId: string): Promise<LivePlan & { pick?: number; pickedAt?: string } | null> {
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body: { action: "saved-plan", contentVideoId } });
  if (error || !data?.ok) throw new Error("Could not check the newest plan.");
  const p = data.directorPlan as DirectorPlan | null | undefined;
  return p?.versions?.length ? { ...cardPlan(p, false), ...(p.chosenAt && Number.isInteger(p.recommended) ? { pick: p.recommended, pickedAt: p.chosenAt } : {}) } : null;
}

/** The plan saved on the card, in the same shape. */
export function cardPlan(plan: DirectorPlan, unchecked: boolean): LivePlan {
  // No timed lines here, so the end isn't known (0). The page works it out from the transcript.
  const p = plan as DirectorPlan & { catalog?: Catalog };
  return { exact: false, unchecked, catalog: p.catalog, versions: (p.versions || []).map(version => ({ end: endOf(version), version })) };
}

/** `whole`: refuse when only the first of several clips exists, because the joined cut would be different footage. */
export async function loadSourceUrl(contentVideoId: string, whole = false): Promise<string> {
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body: { action: "source-url", contentVideoId } });
  if (error || !data?.ok || typeof data.sourceUrl !== "string" || !data.sourceUrl.startsWith("https://"))
    throw new Error("Original upload unavailable.");
  if (whole && data.firstClipOnly) throw new Error("Available after the first version renders.");
  return data.sourceUrl;
}

// ---- Writes (owner, 2026-12-19) ----

const FEEDBACK_FIELDS = ["layout", "color", "hookFx", "visuals", "pickedVariant", "variants", "caption", "cover", "cuts", "storyboard"];

/** Same as the classic page's labDirectorFeedback: tells the Director what he chose or liked. */
export async function sendFeedback(videoId: string, before: Record<string, unknown>, after: Record<string, unknown>, event?: string) {
  const b: Record<string, unknown> = {}, a: Record<string, unknown> = {};
  for (const k of FEEDBACK_FIELDS) if (Object.prototype.hasOwnProperty.call(after, k)) { b[k] = k in before ? before[k] : null; a[k] = after[k]; }
  if (!Object.keys(a).length) return;
  const kind = event || ("pickedVariant" in a ? "accepted_version" : "user_edit");
  const { error } = await sb.functions.invoke("aob-ai-director", { body: { action: "feedback", videoId, before: b, after: a, event: kind } });
  if (error) console.warn("Director feedback was not recorded", error);
}

/** Exactly what the classic page's save() does: re-read the card, merge top-level fields, write it back.
 *  A patch that changes part of a list is a function of the fresh card, so what the team added since stays. */
export type Patch = Record<string, unknown> | ((fresh: Record<string, unknown>) => Record<string, unknown>);
/** `keepDate`: the page is putting the card right by itself, so the card keeps its date too. */
export function saveVideo(id: string, patch: Patch, keepDate = false): Promise<Video> {
  // One at a time: each save writes the whole card, so two at once from this page would undo each other.
  const mine = lastSave.then(() => writeVideo(id, patch, keepDate)); lastSave = mine.catch(() => undefined); return mine;
}
let lastSave: Promise<unknown> = Promise.resolve();
// Sorting a card changes nothing about the work on it, so it keeps the date that "waiting 3 days" and the stuck checks count from.
const SORTING = ["projectType", "archivedAt"];
async function writeVideo(id: string, what: Patch, keepDate: boolean): Promise<Video> {
  const { data, error } = await sb.from("lab_docs").select("data").eq("collection", "videos").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("That record no longer exists.");
  const before = (data.data || {}) as Record<string, unknown>, patch = typeof what === "function" ? what(before) : what;
  const next = { ...before, ...patch, ...(before.updatedAt && (keepDate || Object.keys(patch).every(k => SORTING.includes(k))) ? {} : { updatedAt: new Date().toISOString() }) };
  const { error: writeError } = await sb.from("lab_docs").upsert({ collection: "videos", id, data: next }, { onConflict: "collection,id" });
  if (writeError) throw writeError;
  forget();
  void sendFeedback(id, before, patch);
  return { ...(next as Video), id };
}

async function director<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body });
  if (error) {
    const detail = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw Object.assign(new Error(detail?.error || error.message || "The Director did not answer."), { conflict: detail?.conflict === true });
  }
  if (!data?.ok) throw Object.assign(new Error(data?.error || "The Director did not answer."), { conflict: data?.conflict === true });
  return data as T;
}

/** "Choose <version>": his choice becomes the plan's recommended treatment, which the Editor reads. Nothing renders and the video stays the same. */
export function chooseCut(contentVideoId: string, versionIndex: number) {
  return director<{ recommended: number }>({ action: "choose", contentVideoId, versionIndex });
}

/** "Make this style": a style the Director already planned goes in line to render. No AI call. */
export function makeStyle(contentVideoId: string, versionIndex: number) {
  return director<{ already?: boolean }>({ action: "make", contentVideoId, versionIndex });
}

/** Fills in a script's filming plan (props, angles, wardrobe, lighting) and gives back the filled fields. */
export function planScript(scriptId: string): Promise<{ fields: Record<string, string> }> {
  return director<{ fields: Record<string, string> }>({ action: "plan-script", scriptId });
}

/** Section names and what to do on camera, one per line. Changes nothing by itself: the answer lands in the page he is writing. */
export function sectionScript(title: string, lines: string[]): Promise<{ beats: { n: number; section?: string; move?: string; do?: string }[] }> {
  return director<{ beats: { n: number; section?: string; move?: string; do?: string }[] }>({ action: "section-script", title, lines });
}

/** A first draft from one idea. Saves nothing by itself. */
export function draftScript(idea: string, seconds: number): Promise<{ title?: string; beats: DraftBeat[]; check?: string[] }> {
  return director<{ title?: string; beats: DraftBeat[]; check?: string[] }>({ action: "draft-script", idea, seconds });
}

/** "Change something": the Director revises one version and only that version renders again. */
export function reviseCut(contentVideoId: string, versionIndex: number, note: string, asks: string[]) {
  return director<{ summary: string; version: Treatment }>({ action: "revise", contentVideoId, versionIndex, note, asks });
}

/** Exact changes with no AI call. `stamp` is the plan these were made on: the server refuses them if it changed since. */
export function decideCut(contentVideoId: string, versionIndex: number, stamp: string, what: { changes: Change[] } | { putBack: true }) {
  return director<{ summary: string; version: Treatment; stamp: string }>({ action: "decide", contentVideoId, versionIndex, stamp, ...what });
}

export const CHANGE_TAPS: { id: string; label: string; not?: string }[] = [
  { id: "bigger_captions", label: "Bigger captions", not: "smaller_captions" },
  { id: "smaller_captions", label: "Smaller captions", not: "bigger_captions" },
  { id: "faster", label: "Faster", not: "slower" },
  { id: "slower", label: "Slower", not: "faster" },
  { id: "new_hook", label: "Different hook" },
  { id: "fewer_effects", label: "Fewer effects" },
];

/** "Liked" taps: recorded as liked_style feedback the Director reads before planning the next video. */
export const LIKE_TAPS: { id: string; label: string; field: string; value: (t: Treatment) => unknown }[] = [
  { id: "captions", label: "Captions", field: "caption", value: t => t.captionStyle || "" },
  { id: "color", label: "Color", field: "color", value: t => t.color || "" },
  { id: "hook", label: "Hook", field: "hookFx", value: t => ({ hookFx: t.hookFx || "", hookWord: t.hookWord || "" }) },
  { id: "pace", label: "Pace", field: "cuts", value: t => t.pacing || "" },
  { id: "style", label: "Overall style", field: "layout", value: t => t.styleId || "" },
];

/** "Delete video and files" (classic window.labDeleteVideo): lab-delete removes the clip, its files and the card for good. */
export async function deleteVideoAndFiles(cardId: string): Promise<{ ok: true; removed?: number }> {
  const { data, error } = await sb.functions.invoke("lab-delete", { body: { cardId } });
  if (error) {
    const j = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(j?.error || "That did not delete. Try again.");
  }
  if (!data?.ok) throw new Error(data?.error || "That did not delete. Try again.");
  return data;
}
