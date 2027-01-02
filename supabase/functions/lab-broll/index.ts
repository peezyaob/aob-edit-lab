// His B-roll library (Peezy, 2027-01-02): "sort find and organize broll by the type of shot and scene so they can be reused".
// sort: a few small stills of one clip in, its shot, scene and words out, and a place to put the file. Paid, about two cents a clip.
// done: the file arrived. links: short-lived addresses to look at clips. use: copies saved clips onto a video before its cut. drop: deletes one for good.
// Who may call it: the signed-in owner, or his Mac with its own key. The Mac can only add: it can't look at, use or delete anything.
// Files are in the private bucket `broll`, which has no rules for browsers at all. Records are `lab_docs`, collection `broll`.
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { allowed, cleanRoll, cleanSorted, MOST_A_DAY, SORT_SCHEMA, sortPrompt, TYPES } from "../_shared/broll.ts";
import { MOST_CLIPS } from "../_shared/cut.ts";

const URL = Deno.env.get("SUPABASE_URL")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, BUCKET = "broll";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, ID = /^[a-z0-9-]{16,60}$/;
const site = (o: string) => o === "https://lab.aobcg.com" || o === "https://aob-edit-lab.netlify.app" || /^https:\/\/deploy-preview-\d+--aob-edit-lab\.netlify\.app$/.test(o);
class Say extends Error { status: number; constructor(text: string, status = 502) { super(text); this.status = status; } }
const must = <T>({ data, error }: { data: T; error: unknown }): T => { if (error) throw error; return data; };
const hash = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, "0")).join("");
const fresh = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const headers = { ...(site(origin) ? { "Access-Control-Allow-Origin": origin } : {}), "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin", "Content-Type": "application/json" };
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } }), body = await req.json(), action = String(body.action || ""), key = req.headers.get("x-lab-mac") || "";
    const files = admin.storage.from(BUCKET), docs = () => admin.from("lab_docs");
    const read = async (id: string) => (must(await docs().select("data").eq("collection", "broll").eq("id", id).maybeSingle()) as any)?.data || null;
    const save = async (collection: string, id: string, data: unknown) => { must(await docs().upsert({ collection, id, data }, { onConflict: "collection,id" })); };
    let mac = false;
    if (key) {
      const saved = (must(await admin.from("app_secrets").select("value").eq("name", "lab_broll_mac").maybeSingle()) as any)?.value;
      if (!saved || saved !== await hash(key)) throw new Say("This Mac isn't connected to the Lab.", 401);
      if (!["known", "sort", "done", "checked"].includes(action)) throw new Say("The Mac can't do that.", 403);
      mac = true;
    } else {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), mine = createClient(URL, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
      const { data: who, error: bad } = await mine.auth.getUser(token);
      if (!token || bad || !who?.user) throw new Say("Sign in again.", 401);
      const { data: owner, error: gate } = await mine.rpc("is_lab_admin");
      if (gate || owner !== true) throw new Say("This account can't use the Lab.", 403);
    }
    const id = String(body.id || "");

    // What the Mac has sent already, so nothing is sorted or paid for twice. A clip he deleted stays known: it never comes back by itself.
    if (action === "known") {
      const out: Record<string, string> = {};
      for (let from = 0; ; from += 1000) {
        const l = must(await docs().select("id,data").in("collection", ["broll", "broll_gone"]).order("id").range(from, from + 999)) as any[];
        for (const r of l) out[r.id] = r.data?.clip || r.data?.gone ? "done" : allowed(cleanRoll(r.data)) ? "file" : "held";
        if (l.length < 1000) break;
      }
      return reply({ ok: true, known: out });
    }
    if (action === "checked") {
      await save("broll_state", "mac", { at: new Date().toISOString(), found: Number(body.found) || 0, added: Number(body.added) || 0, left: Number(body.left) || 0, wrong: String(body.wrong || "").slice(0, 200) });
      return reply({ ok: true });
    }
    if (action === "sort") {
      const ext = String(body.ext || ""), seconds = Math.min(36000, Math.max(0, Number(body.seconds) || 0)), stills = (Array.isArray(body.stills) ? body.stills : []).slice(0, 4).filter((s: any) => /^[A-Za-z0-9+/=]{100,400000}$/.test(String(s?.image || "")));
      if (!ID.test(id) || !TYPES[ext] || seconds < 1) throw new Say("That clip can't be used.", 400);
      if (!stills.length) throw new Say("No picture could be read from that clip.", 422);
      const place = async (d: any) => { const path = `clips/${id}-${fresh()}.${ext}`; return { ok: true, clip: { ...d, id }, upload: must(await files.createSignedUploadUrl(path)), type: TYPES[ext] }; };
      const old = await read(id); if (old) return reply(old.clip ? { ok: true, clip: { ...old, id } } : await place(old)); // a second try after a lost connection is free
      if (must(await docs().select("id").eq("collection", "broll_gone").eq("id", id).maybeSingle())) throw new Say("You deleted that clip.", 409);
      const { count, error } = await docs().select("id", { count: "exact", head: true }).eq("collection", "broll").gte("data->>addedAt", new Date(Date.now() - 864e5).toISOString());
      if (error) throw error; if ((count || 0) >= MOST_A_DAY) throw new Say("That's enough clips for one day. The rest wait for tomorrow.", 429);
      const secret = must(await admin.from("app_secrets").select("value").eq("name", "anthropic").single()) as any, client = new Anthropic({ apiKey: String(secret.value), timeout: 60_000, maxRetries: 1 });
      const r = await client.beta.messages.create({ model: "claude-opus-5-6", max_tokens: 3000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", output_config: { effort: "low", format: { type: "json_schema", schema: SORT_SCHEMA } },
        messages: [{ role: "user", content: [...stills.map((s: any) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: String(s.image) } })), { type: "text" as const, text: sortPrompt(seconds, stills.map((s: any) => Number(s.at) || 0)) }] }] });
      console.log("[lab-broll]", JSON.stringify({ in: r.usage.input_tokens, out: r.usage.output_tokens, stop: r.stop_reason }));
      let answer: unknown = null; if (r.stop_reason === "end_turn") try { answer = JSON.parse(r.content.flatMap(b => b.type === "text" ? [b.text] : []).join("")); } catch { /* said below */ }
      if (!answer && r.stop_reason !== "refusal") throw new Say("That clip couldn't be sorted. Try again.");
      // A clip the AI won't look at is kept, and held for him.
      const at = new Date().toISOString(), still = `stills/${id}-${fresh()}.jpg`, filmed = Date.parse(String(body.filmedAt || "")), sorted = answer ? cleanSorted(answer, seconds) : { ...cleanSorted({ hold: "private" }, seconds), desc: "A clip to check" };
      must(await files.upload(still, Uint8Array.from(atob(stills[Math.floor(stills.length / 2)].image), c => c.charCodeAt(0)), { contentType: "image/jpeg" }));
      const d = { ...sorted, lengthSec: Math.round(seconds), still, clip: "", use: "", source: mac ? "mac" : "phone", addedAt: at, createdAt: at, ...(filmed > 0 ? { filmedAt: new Date(filmed).toISOString() } : {}) };
      await save("broll", id, d);
      // The Mac leaves a held clip where it is. Its file is only sent after he says yes to it.
      return reply(mac && !allowed(cleanRoll(d)) ? { ok: true, clip: { ...d, id } } : await place(d));
    }
    if (action === "done") {
      const path = String(body.path || ""), d = await read(id);
      if (!d || !path.startsWith(`clips/${id}-`) || !/^clips\/[a-z0-9-]+\.(mov|mp4|m4v)$/.test(path)) throw new Say("That clip isn't here.", 404);
      const there = (must(await files.list("clips", { search: path.slice(6), limit: 2 })) as any[]).some(o => o.name === path.slice(6) && Number(o.metadata?.size) > 0);
      if (!there) throw new Say("The clip didn't arrive. Try again.", 409);
      const seconds = Number(body.seconds); await save("broll", id, { ...await read(id), clip: path, ...(seconds >= 1 ? { lengthSec: Math.round(seconds), best: 0 } : {}) });
      return reply({ ok: true });
    }
    if (action === "links") {
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String))].slice(0, 60) as string[], rows = ids.length ? must(await docs().select("id,data").eq("collection", "broll").in("id", ids)) as any[] : [];
      const want = rows.flatMap(r => [r.data?.still, body.clips === true ? r.data?.clip : ""].filter(Boolean).map((path: string) => ({ id: r.id, path }))), links: Record<string, { still?: string; clip?: string }> = {};
      const signed = want.length ? must(await files.createSignedUrls(want.map(w => w.path), 6 * 3600)) as any[] : [];
      want.forEach((w, i) => { if (signed[i]?.signedUrl) (links[w.id] ||= {})[w.path.startsWith("clips/") ? "clip" : "still"] = signed[i].signedUrl; });
      return reply({ ok: true, links });
    }
    if (action === "drop") {
      const d = await read(id); if (!d) return reply({ ok: true });
      const paths = [d.still, d.clip].filter(Boolean); if (paths.length) must(await files.remove(paths));
      await save("broll_gone", id, { gone: new Date().toISOString() }); must(await docs().delete().eq("collection", "broll").eq("id", id));
      return reply({ ok: true });
    }
    if (action === "use") {
      const videoId = String(body.videoId || ""), ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String))].slice(0, MOST_CLIPS) as string[];
      if (!UUID.test(videoId) || !ids.length) throw new Say("Add your clips first.", 400);
      const video = must(await admin.from("content_videos").select("note").eq("id", videoId).maybeSingle()) as any;
      if (video?.note !== `LAB room ${String(body.postId || "")}`) throw new Say("Those clips aren't here anymore.", 404);
      const rows = must(await docs().select("id,data").eq("collection", "broll").in("id", ids)) as any[], used: { id: string; path: string; seconds: number }[] = [];
      for (const one of ids) {
        const d = rows.find(r => r.id === one)?.data; if (!d?.clip || !allowed(cleanRoll(d))) continue;
        // The same clip always gets the same name on the same video, so asking twice never puts it in twice.
        const name = (await hash(videoId + one)).slice(0, 16), ext = d.clip.split(".").pop(), to = `incoming/${videoId}/part-${name}.${ext}`;
        const { error } = await files.copy(d.clip, to, { destinationBucket: "reels" });
        if (error && !/exist|duplicate/i.test(String((error as any).message))) { console.error("[lab-broll] copy", (error as any).message); continue; }
        used.push({ id: one, path: to, seconds: Number(d.lengthSec) || 0 });
      }
      return reply({ ok: true, used });
    }
    throw new Say("Unknown action", 400);
  } catch (e) {
    if (e instanceof Say) return reply({ error: e.message }, e.status);
    console.error("[lab-broll]", (e as any)?.message || e);
    return reply({ error: "That didn't work. Try again in a minute." }, 502);
  }
});
