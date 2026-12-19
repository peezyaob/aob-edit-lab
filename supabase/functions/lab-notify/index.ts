// Edit Lab phone alerts. Sends a web push notification to every phone Peezy turned alerts on for.
// Called by the lab_docs trigger (header x-aob-key) or by the Lab owner from the app for a test (Bearer sign-in token).
// It only sends a notification. It never changes posts, cards or anything else.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGINS = ["https://lab.aobcg.com", "https://aob-edit-lab.netlify.app"];
let origin = "";
const cors = (): Record<string, string> => (ORIGINS.includes(origin)
  ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization, content-type, apikey, x-client-info", "access-control-allow-methods": "POST, OPTIONS", vary: "Origin" }
  : {});
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", ...cors() } });

async function secrets(names: string[]) {
  const { data } = await sb.from("app_secrets").select("name,value").in("name", names);
  return Object.fromEntries((data ?? []).map((x: any) => [x.name, String(x.value ?? "")]));
}
async function owner(req: Request): Promise<boolean> {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok) return false;
  const { data, error } = await sb.auth.getUser(tok);
  const email = data?.user?.email?.toLowerCase();
  if (error || !email) return false;
  const { data: row } = await sb.from("lab_admins").select("email").ilike("email", email).maybeSingle();
  return !!row;
}

Deno.serve(async (req) => {
  origin = req.headers.get("origin") ?? "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
  if (req.method !== "POST") return json({ error: "use POST" }, 405);
  try {
    const s = await secrets(["content_hook", "vapid_public", "vapid_private"]);
    const byKey = !!s.content_hook && req.headers.get("x-aob-key") === s.content_hook;
    if (!byKey && !(await owner(req))) return json({ error: "Sign in to the Lab first." }, 401);
    if (!s.vapid_public || !s.vapid_private) return json({ error: "Alert keys are missing." }, 500);
    const body = await req.json().catch(() => ({}));
    const test = body.action === "test";
    const msg = {
      title: String(test ? "Your Lab alerts work" : body.title ?? "Your Lab").slice(0, 80),
      body: String(test ? "You'll get a ping like this when something needs you." : body.body ?? "").slice(0, 160),
      tag: String(body.tag ?? (test ? "test" : "lab")).slice(0, 80),
      url: "https://lab.aobcg.com/",
    };
    webpush.setVapidDetails("mailto:info@aobcg.com", s.vapid_public, s.vapid_private);
    const { data: subs } = await sb.from("lab_push_subs").select("endpoint,p256dh,auth");
    let sent = 0, gone = 0, failed = 0;
    for (const x of subs ?? []) {
      try {
        await webpush.sendNotification({ endpoint: x.endpoint, keys: { p256dh: x.p256dh, auth: x.auth } }, JSON.stringify(msg), { TTL: 86400 });
        sent++;
      } catch (e: any) {
        const code = Number(e?.statusCode ?? 0);
        if (code === 404 || code === 410) { await sb.from("lab_push_subs").delete().eq("endpoint", x.endpoint); gone++; }
        else failed++;
      }
    }
    return json({ ok: true, sent, gone, failed, phones: (subs ?? []).length });
  } catch (e) {
    return json({ error: "The alert couldn't be sent.", detail: String(e).slice(0, 200) }, 500);
  }
});
