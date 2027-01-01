import { sb } from "./supabase";
import { cached, forget } from "./cache";

// Generic lab_docs helpers for screens moved from the classic page. Same storage and the same
// write styles as the classic db shim (index.html): doc().update = fresh read + top-level merge,
// doc().set = whole document, collection().add = new 16-character id, doc().delete.

export type Doc = Record<string, unknown> & { id: string };

/** Every document in a collection. Shared for 15 s across screens (lib/cache.ts). */
export function loadCollection(collection: string): Promise<Doc[]> {
  return cached("c:" + collection, () => fetchCollection(collection)).then(list => list.slice());
}

async function fetchCollection(collection: string): Promise<Doc[]> {
  const out: Doc[] = [];
  let after: string | undefined;
  while (true) {
    let q = sb.from("lab_docs").select("id,data").eq("collection", collection).order("id", { ascending: true }).limit(1000);
    if (after !== undefined) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) throw error;
    if (!data?.length) break;
    for (const row of data) out.push({ ...(row.data || {}), id: row.id } as Doc);
    if (data.length < 1000) break;
    after = data[data.length - 1].id;
  }
  return out;
}

export async function loadDoc(collection: string, id: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await sb.from("lab_docs").select("data").eq("collection", collection).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? (data.data || {}) as Record<string, unknown> : null;
}

/** Change one document from what is saved right now, one change at a time per document, so a list that also changed on
 *  another screen or was changed by the team is never put back to an older copy. `change` gets the fresh document (null when
 *  there isn't one) and returns the fields to save. Whatever it throws stops the save. Returns the document as saved. */
const turns = new Map<string, Promise<unknown>>();
export function changeDoc(collection: string, id: string, change: (fresh: Record<string, unknown> | null) => Record<string, unknown>): Promise<Record<string, unknown>> {
  const key = collection + "/" + id, mine = (turns.get(key) || Promise.resolve()).then(async () => {
    const before = await loadDoc(collection, id), data = { ...before, ...change(before) };
    const { error } = await sb.from("lab_docs").upsert({ collection, id, data }, { onConflict: "collection,id" });
    if (error) throw error;
    forget(); return data;
  });
  turns.set(key, mine.catch(() => undefined)); return mine;
}
/** The rows of a saved list. */
export const rowsOf = <T,>(d: Record<string, unknown> | null, key = "list"): T[] => Array.isArray(d?.[key]) ? d![key] as T[] : [];

/** classic doc().update(): the document must exist; top-level fields are merged. */
export async function updateDoc(collection: string, id: string, patch: Record<string, unknown>) {
  await changeDoc(collection, id, before => { if (!before) throw new Error("That record no longer exists."); return patch; });
}

/** classic stSave(): update when the document exists, set it when it doesn't. */
export async function updateOrSet(collection: string, id: string, body: Record<string, unknown>) { await changeDoc(collection, id, () => body); }

export function newId() {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789", r = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(r, x => a[x % a.length]).join("");
}

export async function addDoc(collection: string, data: Record<string, unknown>): Promise<string> {
  const id = newId();
  const { error } = await sb.from("lab_docs").upsert({ collection, id, data }, { onConflict: "collection,id" });
  if (error) throw error;
  forget();
  return id;
}

/** Deletes one document and returns it as it was saved, not as this screen last read it, so Undo can put it back exactly. */
export async function deleteDoc(collection: string, doc: Doc): Promise<Record<string, unknown>> {
  const { id, ...copy } = doc;
  const { data, error } = await sb.from("lab_docs").delete().eq("collection", collection).eq("id", id).select("data");
  if (error) throw error;
  forget();
  return (data?.[0]?.data as Record<string, unknown> | undefined) || copy;
}
export async function restoreDoc(collection: string, id: string, data: Record<string, unknown>) {
  const { error } = await sb.from("lab_docs").upsert({ collection, id, data }, { onConflict: "collection,id" });
  if (error) throw error;
  forget();
}

/** Style history rows, exactly as the classic page reads them (select only). */
export async function loadStyleHistory(): Promise<{ video_ref: string; style_id: string; version_name?: string; source?: string; created_at?: string }[]> {
  const { data, error } = await sb.from("lab_style_history").select("video_ref,style_id,version_name,source,created_at")
    .order("created_at", { ascending: false }).limit(120);
  if (error) throw error;
  return data || [];
}

export const today = () => new Date().toISOString().slice(0, 10);

// A price or approval belongs to exactly the request displayed on this device.
export async function saveClipSnapshot(snapshot: Doc, patch: Record<string, unknown>) {
  const { id, ...before } = snapshot;
  const { data, error } = await sb.from("lab_docs")
    .update({ data: { ...before, ...patch, updatedAt: new Date().toISOString() } })
    .eq("collection", "higgsfield").eq("id", id).eq("data", JSON.stringify(before))
    .select("id").maybeSingle();
  forget();
  if (error) throw error;
  return !!data;
}


/** A stale delete must not erase a newly approved or claimed source-edit job. */
export async function deleteVisualSnapshot(snapshot:Doc):Promise<Record<string,unknown>|null> {
  if(snapshot.status==="approved"||snapshot.status==="making")return null;
  const {id,...before}=snapshot;
  const {data,error}=await sb.from("lab_docs").delete().eq("collection","higgsfield").eq("id",id).eq("data",JSON.stringify(before)).select("data").maybeSingle();
  forget();if(error)throw error;return data?.data||null;
}
