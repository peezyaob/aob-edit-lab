// Edit Lab posting controls: pause, resume, move or cancel a queued post, and check connections.
// Only the Lab owner (public.lab_admins) can call it; it checks the caller's own sign-in token itself.
// It never creates or publishes a post. A post already handed to Postiz is deleted from Postiz first.
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const POSTIZ = "https://api.postiz.com/public/v1";
const ORIGINS = ["https://lab.aobcg.com", "https://aob-edit-lab.netlify.app"];
let origin = "";
const cors = (): Record<string, string> => (ORIGINS.includes(origin)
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

function postizIds(r: any): string[] {
  const pr = r?.platform_results ?? {};
  const ids = Object.values(pr).map((v: any) => String(v ?? "")).filter((v) => v.startsWith("ok:")).map((v) => v.slice(3)).filter(Boolean);
  return [...new Set(ids)];
}
async function unschedulePostiz(r: any) {
  const key = Deno.env.get("POSTIZ_API_KEY") ?? "";
  const ids = postizIds(r);
  if (!ids.length) throw new Say("This post is already with Postiz, but its Postiz ID wasn't saved. Delete it in Postiz itself.");
  if (!key) throw new Say("Postiz isn't connected to the engine right now.");
  for (const id of ids) {
    const res = await fetch(`${POSTIZ}/posts/${encodeURIComponent(id)}`, { method: "DELETE", headers: { Authorization: key } });
    if (!res.ok && res.status !== 404) throw new Say(`Postiz wouldn't remove it (${res.status}). Nothing was changed.`);
  }
}

const MIN_LEAD = 10 * 60000;
async function act(body: any) {
  const id = String(body.id ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Say("That post wasn't found.");
  const { data: r } = await sb.from("content_queue").select("*").eq("id", id).maybeSingle();
  if (!r) throw new Say("That post wasn't found.");
  const a = String(body.action);
  const when = r.scheduled_at ? new Date(r.scheduled_at).getTime() : 0;
  const live = r.status === "scheduled" || r.status === "publishing";
  if ((a === "pause" || a === "cancel" || a === "move") && live && when && when - Date.now() < MIN_LEAD)
    throw new Say("It posts in less than 10 minutes, so it can't be changed now.");
  let patch: Record<string, unknown>;
  if (a === "pause") {
    if (!live) throw new Say("Only a scheduled post can be paused.");
    patch = { status: "paused" };
  } else if (a === "resume") {
    if (r.status !== "paused") throw new Say("That post isn't paused.");
    patch = { status: "scheduled", scheduled_at: new Date(Math.max(when, Date.now() + 20 * 60000)).toISOString() };
  } else if (a === "move") {
    if (!live && r.status !== "paused") throw new Say("Only a scheduled or paused post can be moved.");
    const t = new Date(String(body.when ?? "")).getTime();
    if (!t || t < Date.now() + 20 * 60000) throw new Say("Pick a time at least 20 minutes from now.");
    if (t > Date.now() + 400 * 86400000) throw new Say("Pick a time within the next year.");
    patch = { status: "scheduled", scheduled_at: new Date(t).toISOString() };
  } else if (a === "cancel") {
    if (!live && r.status !== "paused") throw new Say("Only a scheduled or paused post can be cancelled.");
    patch = { status: "skipped" };
  } else throw new Say("Unknown action.");
  if (r.status === "publishing") {
    await unschedulePostiz(r);
    patch.container_id = null;
    patch.platform_results = null;
  }
  const { data: upd, error } = await sb.from("content_queue").update(patch).eq("id", id).eq("status", r.status).select("id,status,scheduled_at");
  if (error) throw new Error(error.message);
  if (!upd?.length) throw new Say("It changed a moment ago. Refresh and try again.");
  return { ok: true, post: upd[0] };
}

async function connections() {
  const out: any = { postiz: { ok: false, channels: [] as any[] }, ghl: { ok: false } };
  const key = Deno.env.get("POSTIZ_API_KEY") ?? "";
  if (!key) out.postiz.note = "No Postiz key on the engine";
  else {
    try {
      const res = await fetch(`${POSTIZ}/integrations`, { headers: { Authorization: key } });
      const j: any = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(j)) out.postiz.note = `Postiz answered ${res.status}`;
      else {
        out.postiz.ok = true;
        out.postiz.channels = j.map((i: any) => ({
          name: String(i.name ?? i.profile ?? ""), provider: String(i.identifier ?? i.providerIdentifier ?? ""),
          disabled: !!i.disabled, needsReconnect: !!(i.refreshNeeded ?? i.refresh_needed) || !!i.inBetweenSteps,
        }));
      }
    } catch (e) { out.postiz.note = String(e).slice(0, 120); }
  }
  try {
    const { data } = await sb.from("app_secrets").select("name,value").in("name", ["ghl_api", "ghl_location"]);
    const m = Object.fromEntries((data ?? []).map((x: any) => [x.name, String(x.value ?? "")]));
    if (!m.ghl_api || !m.ghl_location) out.ghl.note = "No GHL key saved";
    else {
      const res = await fetch(`https://services.leadconnectorhq.com/locations/${encodeURIComponent(m.ghl_location)}`, { headers: { Authorization: `Bearer ${m.ghl_api}`, Version: "2021-07-28", Accept: "application/json" } });
      out.ghl.ok = res.ok;
      if (!res.ok) out.ghl.note = `GHL answered ${res.status}`;
      await res.body?.cancel();
    }
  } catch (e) { out.ghl.note = String(e).slice(0, 120); }
  const { data: last } = await sb.from("content_queue").select("posted_at").eq("status", "posted").order("posted_at", { ascending: false }).limit(1);
  const { count: failed } = await sb.from("content_queue").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", new Date(Date.now() - 14 * 86400000).toISOString());
  out.engine = { lastPosted: last?.[0]?.posted_at ?? null, failed14d: failed ?? 0 };
  return out;
}

Deno.serve(async (req) => {
  origin = req.headers.get("origin") ?? "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
  if (req.method !== "POST") return json({ error: "use POST" }, 405);
  try {
    if (!(await owner(req))) return json({ error: "Sign in to the Lab first." }, 401);
    const body = await req.json().catch(() => ({}));
    if (body.action === "connections") return json(await connections());
    return json(await act(body));
  } catch (e) {
    if (e instanceof Say) return json({ error: e.message }, 400);
    return json({ error: "Something went wrong. Nothing was changed.", detail: String(e).slice(0, 200) }, 500);
  }
});
