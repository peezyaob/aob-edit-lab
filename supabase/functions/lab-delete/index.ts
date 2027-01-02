// Edit Lab delete: removes a video for good when Peezy taps "Delete video and files" on its card.
// Only the Lab owner (public.lab_admins) can call it; it checks the caller's own sign-in token itself.
// It deletes the clip, every draft and version, the personal edit and the Story frames from storage,
// and the AI Director's private copies (bucket `director-renders`), takes its waiting renders out of line,
// marks the engine video done, then removes the Lab card (and its cut list and storyboard).
// It refuses a video that is on hold, waiting on a pick, scheduled, still uploading, has posts queued, or has a
// version or an effect rendering right now (the video maker would save its file after the delete).
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGINS = ["https://lab.aobcg.com", "https://aob-edit-lab.netlify.app"];
let origin = "";
const cors = (): Record<string, string> => (ORIGINS.includes(origin) || /^https:\/\/[\w-]+--aob-edit-lab\.netlify\.app$/.test(origin)
  ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization, content-type, apikey, x-client-info", "access-control-allow-methods": "POST, OPTIONS", vary: "Origin" }
  : {});
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", ...cors() } });
class Say extends Error {}

async function owner(req: Request): Promise<boolean> {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok) return false;
  const { data, error } = await sb.auth.getUser(tok);
  const email = data?.user?.email?.toLowerCase();
  if (error || !email) return false;
  const { data: row } = await sb.from("lab_admins").select("email").ilike("email", email).maybeSingle();
  return !!row;
}

async function listAll(prefix: string, bucket = "reels"): Promise<string[]> {
  const out: string[] = [];
  const p = prefix.replace(/\/+$/, "");
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await sb.storage.from(bucket).list(p, { limit: 100, offset });
    if (error) throw new Error(error.message);
    for (const f of data ?? []) {
      const full = `${p}/${f.name}`;
      if (f.id === null) out.push(...(await listAll(full, bucket)));
      else out.push(full);
    }
    if ((data ?? []).length < 100) break;
  }
  return out;
}

async function removeAll(bucket: string, list: string[]) {
  for (let i = 0; i < list.length; i += 100) {
    const { error } = await sb.storage.from(bucket).remove(list.slice(i, i + 100));
    if (error) throw new Error(error.message);
  }
}

const HOLD: Record<string, string> = {
  saved: "This is an old video on hold. Release or leave it in the vault instead.",
  awaiting_pick: "This video is waiting on your pick. Skip it first, then delete.",
  scheduled: "This video has posts scheduled. Cancel them in Posting first, then delete.",
  uploading: "This clip is still uploading. Try again in a minute.",
};

async function del(body: any) {
  const cardId = String(body.cardId ?? "");
  if (!/^[\w-]{1,80}$/.test(cardId)) throw new Say("That video wasn't found.");
  const { data: card } = await sb.from("lab_docs").select("data").eq("collection", "videos").eq("id", cardId).maybeSingle();
  if (!card) throw new Say("That video wasn't found. It may already be deleted.");
  const engineId = String(card.data?.engineId ?? card.data?.upload?.id ?? "");
  let removed = 0;
  if (/^[0-9a-f-]{36}$/.test(engineId)) {
    const { data: v } = await sb.from("content_videos").select("id,status,source_path").eq("id", engineId).maybeSingle();
    if (v) {
      if (HOLD[v.status]) throw new Say(HOLD[v.status]);
      const { data: q } = await sb.from("content_queue").select("status").eq("video_id", engineId);
      const live = (q ?? []).filter((r: any) => ["awaiting_pick", "pending_approval", "scheduled", "publishing", "paused"].includes(r.status));
      if (live.length) throw new Say("This video still has posts waiting or scheduled. Cancel them in Posting first, then delete.");
      if ((q ?? []).some((r: any) => r.status === "posted") && body.allowPosted !== true) throw new Say("This video already posted. Its files stay so the posted versions keep working.");
      for (const [t, busy] of [["director_render_jobs", "rendering"], ["director_fx_jobs", "running"]]) {
        const { data: now, error } = await sb.from(t).select("id").eq("content_video_id", engineId).eq("status", busy);
        if (error) throw new Error(error.message);
        if (now?.length) throw new Say("A version of this video is being made right now. Wait for it to finish, then delete.");
      }
      const { error: qe } = await sb.from("director_render_jobs").update({ status: "failed", error: "Removed by owner.", updated_at: new Date().toISOString() }).eq("content_video_id", engineId).eq("status", "queued");
      if (qe) throw new Error(qe.message);
      const paths = new Set<string>();
      if (v.source_path) {
        if (v.source_path.endsWith("/")) (await listAll(v.source_path)).forEach((p) => paths.add(p));
        else paths.add(v.source_path);
      }
      for (const dir of [`incoming/${engineId}`, `versions/${engineId}`, `personal/${engineId}`]) (await listAll(dir)).forEach((p) => paths.add(p));
      const made = [...(await listAll(`director-outputs/${engineId}`, "director-renders")), ...(await listAll(`fx-outputs/${engineId}`, "director-renders"))];
      await removeAll("reels", [...paths]);
      await removeAll("director-renders", made);
      removed = paths.size + made.length;
      const note = `Deleted from the Lab ${new Date().toISOString().slice(0, 10)}: ${removed} file(s) removed`;
      const { error: ue } = await sb.from("content_videos").update({ status: "done", source_path: null, error: null, note, updated_at: new Date().toISOString() }).eq("id", engineId);
      if (ue) throw new Error(ue.message);
    }
  }
  for (const c of ["cuts", "boards"]) await sb.from("lab_docs").delete().eq("collection", c).eq("id", cardId);
  const { error: de } = await sb.from("lab_docs").delete().eq("collection", "videos").eq("id", cardId);
  if (de) throw new Error(de.message);
  return { ok: true, removed };
}

Deno.serve(async (req) => {
  origin = req.headers.get("origin") ?? "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
  if (req.method !== "POST") return json({ error: "use POST" }, 405);
  try {
    if (!(await owner(req))) return json({ error: "Sign in to the Lab first." }, 401);
    const body = await req.json().catch(() => ({}));
    return json(await del(body));
  } catch (e) {
    if (e instanceof Say) return json({ error: e.message }, 400);
    return json({ error: "Something went wrong. Nothing more was changed.", detail: String(e).slice(0, 200) }, 500);
  }
});
