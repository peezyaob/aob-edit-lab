import { sb } from "./supabase";
import { forget } from "./cache";

import type { Script } from "./scriptModel.ts";

export * from "./scriptModel.ts";

export async function loadScripts(): Promise<Script[]> {
  const out: Script[] = [];
  let after: string | undefined;
  while (true) {
    let q = sb.from("lab_docs").select("id,data").eq("collection", "scripts").order("id", { ascending: true }).limit(1000);
    if (after !== undefined) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) break;
    for (const row of data) out.push({ ...(row.data || {}), id: row.id } as Script);
    if (data.length < 1000) break;
    after = data[data.length - 1].id;
  }
  return out;
}

/** Same as the classic update(): re-read the script, merge the top-level fields, write it back.
 *  `check` sees the fresh copy first and can throw to stop the save. */
export async function patchScript(id: string, patch: Record<string, unknown>, check?: (fresh: Script) => void): Promise<Script> {
  const { data, error } = await sb.from("lab_docs").select("data").eq("collection", "scripts").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("That script no longer exists.");
  check?.({ ...(data.data || {}), id } as Script);
  const next = { ...(data.data || {}), ...patch };
  const { error: w } = await sb.from("lab_docs").upsert({ collection: "scripts", id, data: next }, { onConflict: "collection,id" });
  forget();
  if (w) throw w;
  return { ...next, id } as Script;
}

export async function trashScript(s: Script): Promise<Record<string, unknown>> {
  const { id, ...copy } = s;
  const { error } = await sb.from("lab_docs").delete().eq("collection", "scripts").eq("id", id);
  forget();
  if (error) throw error;
  return copy;
}

export async function restoreScript(id: string, data: Record<string, unknown>) {
  const { error } = await sb.from("lab_docs").upsert({ collection: "scripts", id, data }, { onConflict: "collection,id" });
  forget();
  if (error) throw error;
}
