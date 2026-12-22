import { sb } from "./supabase";
import { forget } from "./cache";

// Notes to the AI team (collection `notes`), same shape and id style as the classic page's
// "Tell your team" (index.html tellBox): {to, text, at, status: "new"}; the team adds seenBy and reply.
export const WHO: Record<string, string> = { don: "Don, scripts", editor: "The Editor", stan: "Stan, carousels", joan: "Joan, weekly report", all: "Everyone" };
export type Note = { id: string; to?: string; text?: string; at?: string; status?: string; reply?: string; seenBy?: Record<string, string> };

function newId() {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789", r = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(r, x => a[x % a.length]).join("");
}

export async function loadNotes(): Promise<Note[]> {
  const { data, error } = await sb.from("lab_docs").select("id,data").eq("collection", "notes").order("id", { ascending: true }).limit(1000);
  if (error) throw error;
  return (data || []).map(r => ({ ...(r.data || {}), id: r.id }) as Note)
    .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
}

export async function sendNote(to: string, text: string): Promise<Note> {
  const id = newId(), data = { to, text, at: new Date().toISOString(), status: "new" };
  const { error } = await sb.from("lab_docs").upsert({ collection: "notes", id, data }, { onConflict: "collection,id" });
  forget();
  if (error) throw error;
  return { ...data, id };
}
