import { sb } from "./supabase";

// Don's scripts (collection `scripts`), with the same fields and writes as the classic page's
// Scripts tab (index.html scriptCard / scriptActions / hookField).
export type Hook = { text?: string; type?: string };
export type Script = {
  id: string; title?: string; topic?: string; pillar?: string; kind?: string; status?: string; approved?: boolean;
  createdAt?: string; hook?: string; hooks?: Hook[]; hookPick?: string | null; body?: unknown[]; cta?: string;
  onScreenHook?: string; hookType?: string; cover?: string; filming?: string; angle?: string;
  shots?: { what?: string; where?: string }[]; gate?: { verdict?: string; fixes?: unknown[] };
  grade?: { score?: number; strong?: string; weak?: string; rewrite?: string }; check?: { item?: string; ok?: boolean; note?: string }[];
  hook3?: { see?: string; read?: string; hear?: string }; closer?: { opinion?: string; part2?: string };
  prevText?: { hook?: string; hooks?: Hook[]; body?: unknown[]; cta?: string; onScreenHook?: string; cover?: string } | null;
  recheck?: boolean;
  [k: string]: unknown;
};

export const KIND: Record<string, string> = { straight: "Straight talk", yap: "Yap", storytime: "Storytime" };
export const PILLARS: Record<string, string> = { report: "Read Your Report", approved: "Get Approved", business: "Business Credit From Zero", realtalk: "Real Talk" };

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

/** Same as the classic update(): re-read the script, merge the top-level fields, write it back. */
export async function patchScript(id: string, patch: Record<string, unknown>): Promise<Script> {
  const { data, error } = await sb.from("lab_docs").select("data").eq("collection", "scripts").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("That script no longer exists.");
  const next = { ...(data.data || {}), ...patch };
  const { error: w } = await sb.from("lab_docs").upsert({ collection: "scripts", id, data: next }, { onConflict: "collection,id" });
  if (w) throw w;
  return { ...next, id } as Script;
}

export async function trashScript(s: Script): Promise<Record<string, unknown>> {
  const { id, ...copy } = s;
  const { error } = await sb.from("lab_docs").delete().eq("collection", "scripts").eq("id", id);
  if (error) throw error;
  return copy;
}

export async function restoreScript(id: string, data: Record<string, unknown>) {
  const { error } = await sb.from("lab_docs").upsert({ collection: "scripts", id, data }, { onConflict: "collection,id" });
  if (error) throw error;
}

/** The classic snapPrev: the old value of every patched field (null when it was missing), for Undo. */
export function snapPrev(s: Script, patch: Record<string, unknown>) {
  const p: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) if (k !== "updatedAt") p[k] = s[k] === undefined ? null : s[k];
  return p;
}

export const hookList = (s: Script) => (Array.isArray(s.hooks) ? s.hooks : []).filter(x => x && x.text);
export function closerLines(s: Script) {
  const c = s.closer, out: string[] = [];
  if (!c || typeof c !== "object") return out;
  if (c.opinion) out.push("[End on your opinion, in your own words] " + String(c.opinion));
  if (c.part2) out.push("[Name part 2] " + String(c.part2));
  return out;
}
/** What he says, in order: the picked hook (or all of them), the body, the call to action, the closer. */
export function scriptText(s: Script) {
  const out: string[] = [], hs = hookList(s);
  if (hs.length && s.hookPick === "all") hs.forEach((x, i) => out.push("Hook " + (i + 1) + ": " + String(x.text)));
  else if (hs.length && hs[Number(s.hookPick)]) out.push(String(hs[Number(s.hookPick)].text));
  else if (s.hook) out.push(String(s.hook));
  (Array.isArray(s.body) ? s.body : []).forEach(p => out.push(String(p)));
  if (s.cta) out.push(String(s.cta));
  return out.concat(closerLines(s));
}
