import { sb } from "./supabase";
import { forget } from "./cache";

// The team's updates (collection `inbox`), read and written with the same field names and the same
// writes as the classic page's Inbox (index.html msgEl / inboxBox): read, answers, answeredAt, delete.
export type InboxLink = { label?: string; url?: string };
export type InboxMsg = {
  id: string; title?: string; from?: string; at?: string; needs?: string;
  lines?: unknown[]; links?: InboxLink[]; questions?: unknown[];
  answers?: Record<string, string>; answeredAt?: string; read?: boolean;
};

export async function loadInbox(): Promise<InboxMsg[]> {
  const out: InboxMsg[] = [];
  let after: string | undefined;
  while (true) {
    let q = sb.from("lab_docs").select("id,data").eq("collection", "inbox").order("id", { ascending: true }).limit(1000);
    if (after !== undefined) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) break;
    for (const row of data) out.push({ ...(row.data || {}), id: row.id } as InboxMsg);
    if (data.length < 1000) break;
    after = data[data.length - 1].id;
  }
  return out.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
}

/** Same as the classic update(): re-read the message, merge the top-level fields, write it back. */
export async function updateMsg(id: string, patch: Partial<InboxMsg>): Promise<InboxMsg> {
  const { data, error } = await sb.from("lab_docs").select("data").eq("collection", "inbox").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("That message no longer exists.");
  const next = { ...(data.data || {}), ...patch };
  const { error: w } = await sb.from("lab_docs").upsert({ collection: "inbox", id, data: next }, { onConflict: "collection,id" });
  forget();
  if (w) throw w;
  return { ...next, id } as InboxMsg;
}

/** Deletes the message and returns it as saved, so Undo can put it back exactly. */
export async function deleteMsg(m: InboxMsg): Promise<Record<string, unknown>> {
  const { id, ...copy } = m;
  const { error } = await sb.from("lab_docs").delete().eq("collection", "inbox").eq("id", id);
  forget();
  if (error) throw error;
  return copy;
}

export async function restoreMsg(id: string, data: Record<string, unknown>) {
  const { error } = await sb.from("lab_docs").upsert({ collection: "inbox", id, data }, { onConflict: "collection,id" });
  forget();
  if (error) throw error;
}

export function ago(t?: string): string {
  const d = (Date.now() - new Date(String(t)).getTime()) / 60000;
  if (!isFinite(d)) return "";
  if (d < 60) return Math.max(1, Math.round(d)) + " min ago";
  if (d < 1440) return Math.round(d / 60) + " hr ago";
  return Math.round(d / 1440) + " days ago";
}
