import { sb } from "./supabase";
import { forget } from "./cache";

import type { Script } from "./scriptModel.ts";
import { autoFill, marksOf } from "./scriptAuto.ts";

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
export async function patchScript(id: string, what: Record<string, unknown> | ((fresh: Script) => Record<string, unknown>), check?: (fresh: Script) => void): Promise<Script> {
  const { data, error } = await sb.from("lab_docs").select("data").eq("collection", "scripts").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("That script no longer exists.");
  const fresh = { ...(data.data || {}), id } as Script; check?.(fresh);
  const patch = typeof what === "function" ? what(fresh) : what;
  // The marks of what the Lab filled in are added to the saved ones, never swapped for them.
  const next = { ...(data.data || {}), ...patch, ...("autoFilled" in patch ? { autoFilled: { ...marksOf(fresh), ...(patch.autoFilled || {}) } } : {}) };
  const { error: w } = await sb.from("lab_docs").upsert({ collection: "scripts", id, data: next }, { onConflict: "collection,id" });
  forget();
  if (w) throw w;
  return { ...next, id } as Script;
}

/** Saves the Lab's own text for the blanks of one script. Nobody asked for this write, so it only lands when the script is
 *  exactly as it was just read; if anyone saved in between, it does nothing. Null when there was nothing to save. */
export async function saveFill(id: string): Promise<Script | null> {
  const { data, error } = await sb.from("lab_docs").select("data,version").eq("collection", "scripts").eq("id", id).maybeSingle();
  if (error || data?.version == null) return null;
  const fresh = { ...(data.data || {}), id } as Script, fill = autoFill(fresh); if (!fill.autoFilled) return null;
  const next = { ...(data.data || {}), ...fill, autoFilled: { ...marksOf(fresh), ...fill.autoFilled } };
  const { data: saved, error: w } = await sb.from("lab_docs").update({ data: next }).eq("collection", "scripts").eq("id", id).eq("version", data.version).select("id").maybeSingle();
  if (w || !saved) return null;
  forget();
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
