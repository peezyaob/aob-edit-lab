import { sb } from "./supabase";

// The AI team and scheduled tasks share lab_docs. This app reads it with the
// exact collection and field names the classic page uses (see AGENTS.md).
// Phase B foundation is READ-ONLY: nothing here writes to lab_docs.

export type Treatment = {
  name?: string; styleId?: string; styleName?: string; renderFamily?: string;
  hookFx?: string; fxName?: string; visuals?: string[]; color?: string;
  captionCues?: { start: number; end: number; text: string }[];
  captionStyle?: string; pacing?: string; transitions?: string; why?: string;
};
export type Assessment = Record<string, { score?: number; evidence?: string; next?: string }>;
export type DirectorPlan = { assessment?: Assessment; status?: string; analyzedAt?: string; model?: string; audio?: { transcript?: string }; versions?: Treatment[] };
export type Video = {
  id: string; title?: string; stage?: string; turn?: string; source?: string;
  directorStatus?: string; directorError?: string; directorPlan?: DirectorPlan;
  upload?: { id?: string; done?: boolean; name?: string };
  debrief?: Partial<Record<"views" | "saves" | "shares" | "follows" | "comments" | "avgWatch" | "skipRate" | "kept", number | string | null>> &
    { source?: string; at?: string; read?: string; tryNext?: string[] };
  updatedAt?: string; createdAt?: string;
};

export async function loadVideos(signal?: AbortSignal): Promise<Video[]> {
  const videos: Video[] = [];
  let after: string | undefined;
  while (true) {
    let query = sb.from("lab_docs").select("id,data").eq("collection", "videos")
      .order("id", { ascending: true }).limit(1000);
    if (after !== undefined) query = query.gt("id", after);
    if (signal) query = query.abortSignal(signal);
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

export async function loadRenderReview(contentVideoId: string): Promise<{ renders: RenderRow[]; assessment?: Assessment; transcript?: SourceTranscript }> {
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body: { action: "render-status", contentVideoId } });
  if (error) throw error;
  if (!data?.ok) throw new Error(data?.error || "Could not load renders.");
  return { renders: Array.isArray(data.renders) ? data.renders : [], assessment: data.assessment, transcript: data.transcript || undefined };
}

export async function loadSourceUrl(contentVideoId: string): Promise<string> {
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body: { action: "source-url", contentVideoId } });
  if (error || !data?.ok || typeof data.sourceUrl !== "string" || !data.sourceUrl.startsWith("https://"))
    throw new Error("Original upload unavailable.");
  return data.sourceUrl;
}
