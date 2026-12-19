import { sb } from "./supabase";

// The AI team and scheduled tasks share lab_docs. This app reads it with the
// exact collection and field names the classic page uses (see AGENTS.md).
// Phase B foundation is READ-ONLY: nothing here writes to lab_docs.

export type Treatment = {
  name?: string; styleId?: string; styleName?: string; renderFamily?: string;
  hookFx?: string; fxName?: string; visuals?: string[]; color?: string;
  captionStyle?: string; pacing?: string; transitions?: string; why?: string;
};
export type DirectorPlan = { status?: string; analyzedAt?: string; model?: string; versions?: Treatment[] };
export type Video = {
  id: string; title?: string; stage?: string; turn?: string; source?: string;
  directorStatus?: string; directorError?: string; directorPlan?: DirectorPlan;
  upload?: { id?: string; done?: boolean; name?: string };
  updatedAt?: string; createdAt?: string;
};

export async function loadVideos(): Promise<Video[]> {
  const { data, error } = await sb.from("lab_docs").select("id,data").eq("collection", "videos").limit(1000);
  if (error) throw error;
  return (data || [])
    .map((r: { id: string; data: Record<string, unknown> | null }) => ({ ...(r.data || {}), id: r.id }) as Video)
    .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

export type RenderRow = { id: string; version_index: number; version_name?: string; status: string; error?: string | null; output_url?: string | null };

export async function loadRenders(contentVideoId: string): Promise<RenderRow[]> {
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body: { action: "render-status", contentVideoId } });
  if (error) throw error;
  if (!data?.ok) throw new Error(data?.error || "Could not load renders.");
  return Array.isArray(data.renders) ? data.renders : [];
}
