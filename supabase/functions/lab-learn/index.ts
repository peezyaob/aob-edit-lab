// AOB Edit Lab: "Learn from this". Reads a post, link, pasted text, screenshots or frames from a screen recording,
// works out what it teaches, and returns ready-to-save items for the right place in the Lab.
// It never writes to the Lab itself: the signed-in owner reviews and taps Add in the app, which saves through RLS.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { brandNotes, promptNotes } from "../_shared/brands.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const allowedOrigins = new Set([
  "https://lab.aobcg.com",
  "https://aob-edit-lab.netlify.app",
]);
let origin = "";
const cors = () => ({
  ...(allowedOrigins.has(origin) || /^https:\/\/deploy-preview-\d+--aob-edit-lab\.netlify\.app$/.test(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(), "Content-Type": "application/json" } });

// Where each kind of lesson goes. Shapes match what the AI team already reads.
const TARGETS: Record<string, { where: string; who: string; shape: string }> = {
  hook: { where: "Hook templates (profile/hooks2027)", who: "Don", shape: '{"name":"short name","type":"hook type, e.g. Relevance, Curiosity, Fear, Proof, Story","template":"fill-in-the-blank with [brackets]","example":"one credit/money example in Peezy\'s voice"}' },
  script: { where: "Don's script rules (profile/playbook)", who: "Don", shape: '{"rule":"one clear rule for writing scripts or telling stories","why":"why it works, from the source"}' },
  growth: { where: "Growth playbook (profile/growth)", who: "Don and Joan", shape: '{"area":"one of: posting, trial reels, captions, CTA, profile, engagement, collabs, lead gen, offers, analytics, strategy","rule":"one concrete action","why":"why it works, from the source"}' },
  edit: { where: "Editor rules (profile/playbook)", who: "Editor and AI Director", shape: '{"rule":"one concrete editing technique (CapCut steps translated into what the edit should look like)","why":"what it does for the viewer"}' },
  film: { where: "Filming tips (profile/playbook)", who: "Film-day mode", shape: '{"rule":"one filming tip: angle, light, framing, B-roll, delivery","why":"why it helps"}' },
  style: { where: "Style library (styles)", who: "AI Director rotation", shape: '{"name":"2-3 word style name","what":"one sentence on how it looks","film":["2-4 filming steps"],"rules":["3-5 concrete edit rules: layout, captions, motion, pacing, sound"]}' },
  hookfx: { where: "Hook effects (profile/hookfx)", who: "Editor", shape: '{"name":"effect name","what":"one sentence","rules":"timing and placement for the first 3 seconds, in one paragraph"}' },
  visual: { where: "Visual library (profile/visuals)", who: "Editor", shape: '{"name":"visual name","what":"one sentence","group":"one of: Behind you, Beside you, Full screen, Captions, Transitions","rules":"how and when it appears, one paragraph"}' },
  format: { where: "Formats to film (profile/formats)", who: "Don", shape: '{"name":"format name","what":"one sentence","rules":["2-4 rules"]}' },
  carousel: { where: "Carousel playbook (profile/carousel)", who: "Stan", shape: '{"rule":"one carousel design or structure rule"}' },
  rule: { where: "Locked style rules (profile/style)", who: "Everyone", shape: '{"label":"2-3 word label","value":"the rule in one or two plain sentences"}' },
};

// Social video links (Peezy, Dec 16 2026): read through Firecrawl's catalogued providers with his own Firecrawl key.
const FC_KEY = Deno.env.get("FIRECRAWL_API_KEY") || "";
type Social = { platform: "instagram" | "tiktok" | "youtube"; url: string; id: string };
function socialOf(link: string): Social | null {
  try {
    const u = new globalThis.URL(link); const host = u.hostname.replace(/^(www|m)\./, "");
    if (host === "instagram.com") { const m = u.pathname.match(/^\/(?:[^/]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/); if (m) return { platform: "instagram", id: m[2], url: `https://www.instagram.com/p/${m[2]}/` }; }
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return { platform: "tiktok", id: u.pathname, url: link };
    if (host === "youtube.com" || host === "youtu.be") {
      const id = host === "youtu.be" ? u.pathname.slice(1, 12) : (u.searchParams.get("v") || (u.pathname.match(/\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})/) || [])[1] || "");
      if (/^[A-Za-z0-9_-]{11}$/.test(id)) return { platform: "youtube", id, url: `https://www.youtube.com/watch?v=${id}` };
    }
  } catch { /* not a url */ }
  return null;
}
async function fc(calls: unknown[]) {
  const r = await fetch("https://api.firecrawl.dev/v2/scrape", { method: "POST", headers: { Authorization: `Bearer ${FC_KEY}`, "Content-Type": "application/json", "x-request-id": crypto.randomUUID() }, body: JSON.stringify({ alexandria: calls }) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j?.success) throw new Error(`Firecrawl ${r.status}: ${String(j?.error || "no answer").slice(0, 160)}`);
  return (j?.data?.alexandria || []) as any[];
}
const segText = (a: any[]) => (Array.isArray(a) ? a : []).map((x) => String(x?.text || "").trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 12000);
function deep(o: any, test: (k: string, v: any) => boolean, depth = 0): any {
  if (!o || typeof o !== "object" || depth > 8) return undefined;
  for (const [k, v] of Object.entries(o)) { if (test(k, v)) return v; const d = deep(v, test, depth + 1); if (d !== undefined) return d; }
  return undefined;
}
async function saveVideo(admin: any, src: string) {
  const r = await fetch(src, { headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15" } });
  if (!r.ok) throw new Error(`video download ${r.status}`);
  const buf = await r.arrayBuffer();
  if (buf.byteLength < 10000) throw new Error("video too small");
  if (buf.byteLength > 80 * 1024 * 1024) throw new Error("video over 80 MB");
  const path = `lab/learn/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.mp4`;
  const { error } = await admin.storage.from("reels").upload(path, buf, { contentType: "video/mp4", upsert: false });
  if (error) throw new Error(error.message);
  return admin.storage.from("reels").getPublicUrl(path).data.publicUrl as string;
}
async function ytStoryboard(id: string) {
  const out: string[] = [];
  try {
    const r = await fetch(`https://www.youtube.com/watch?v=${id}`, { headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15", "Accept-Language": "en-US,en;q=0.9" } });
    const html = await r.text();
    const m = html.match(/"playerStoryboardSpecRenderer":\{"spec":"([^"]+)"/);
    if (m) {
      const spec = JSON.parse('"' + m[1] + '"') as string; const parts = spec.split("|"); const base = parts[0]; const levels = parts.slice(1); const L = levels.length - 1;
      const [w, h, count, cols, rows, , name, sigh] = levels[L].split("#");
      const sheets = Math.max(1, Math.ceil(Number(count) / (Number(cols) * Number(rows))));
      const pickN = Math.min(sheets, 4);
      for (let k = 0; k < pickN; k++) {
        const i = Math.floor((k + 0.5) * sheets / pickN);
        out.push(base.replace("$L", String(L)).replace("$N", name.replace("$M", String(i))) + (base.includes("?") ? "&" : "?") + "sigh=" + sigh);
      }
      if (!w || !h) out.length = 0;
    }
  } catch { /* no storyboard */ }
  if (!out.length) out.push(`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
  const imgs: any[] = [];
  for (const u of out) {
    try { const r = await fetch(u); if (!r.ok) continue; const b = new Uint8Array(await r.arrayBuffer()); if (b.byteLength < 2000) continue;
      let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
      imgs.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: btoa(bin) } }); if (imgs.length >= 4) break; } catch { /* skip */ }
  }
  return imgs;
}
// Reads a social video link. Returns text (caption, title, transcript), an optional stored copy of the video for the phone to take stills from, and images (YouTube frame previews).
async function readSocial(admin: any, so: Social) {
  const res: { title: string; text: string; videoUrl: string; images: any[]; note: string; transcript: boolean } = { title: "", text: "", videoUrl: "", images: [], note: "", transcript: false };
  if (so.platform === "instagram") {
    const [post, tr] = await fc([
      { provider: "scrapecreators", capability: "instagram/post", options: { url: so.url, trim: true, include_play_count: false } },
      { provider: "influencers-club", capability: "instagram/post-details", options: { url: so.url, content_type: "transcript" } },
    ]);
    const m = post?.data?.xdt_shortcode_media || {};
    const cap = String(m?.edge_media_to_caption?.edges?.[0]?.node?.text || "");
    const words = segText(tr?.data?.result?.transcript);
    res.title = m?.owner?.username ? "@" + m.owner.username : "Instagram post";
    res.text = [cap ? "Caption:\n" + cap : "", words ? "What is said in the video:\n" + words : ""].filter(Boolean).join("\n\n");
    res.transcript = !!words;
    if (m?.video_url) { try { res.videoUrl = await saveVideo(admin, String(m.video_url)); } catch (e) { res.note = "Couldn't copy the video: " + String((e as Error).message).slice(0, 80); } }
    else if (m?.display_url) { try { const r = await fetch(String(m.display_url)); const b = new Uint8Array(await r.arrayBuffer()); let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000)); res.images.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: btoa(bin) } }); } catch { /* skip */ } }
    if (!post?.data && !words) throw new Error("Instagram didn't share that post. It may be private or deleted.");
  } else if (so.platform === "tiktok") {
    const [vid, tr] = await fc([
      { provider: "scrapecreators", capability: "tiktok/video", options: { url: so.url, trim: true } },
      { provider: "fiber-ai", capability: "tiktok/video-transcript", options: { videoUrl: so.url } },
    ]);
    const a = vid?.data?.aweme_detail || {};
    const words = segText(tr?.data?.output?.segments);
    res.title = a?.author?.unique_id ? "@" + a.author.unique_id : "TikTok video";
    res.text = [a?.desc ? "Caption:\n" + a.desc : "", words ? "What is said in the video:\n" + words : ""].filter(Boolean).join("\n\n");
    res.transcript = !!words;
    const play = (a?.video?.play_addr?.url_list || a?.video?.download_addr?.url_list || [])[0] || deep(a, (k, v) => /play.*url|download.*url/i.test(k) && typeof v === "string" && /^https:/.test(v));
    if (play) { try { res.videoUrl = await saveVideo(admin, String(play)); } catch (e) { res.note = "Couldn't copy the video: " + String((e as Error).message).slice(0, 80); } }
    if (!a?.desc && !words && !res.videoUrl) throw new Error("TikTok didn't share that video.");
  } else {
    const [vid, tr] = await fc([
      { provider: "scrapecreators", capability: "youtube/video", options: { url: so.url } },
      { provider: "fiber-ai", capability: "youtube/transcript", options: { videoId: so.id } },
    ]);
    const v = vid?.data || {};
    const words = segText(tr?.data?.output?.segments);
    res.title = String(v?.title || "YouTube video").slice(0, 120);
    res.text = [v?.title ? "Title: " + v.title : "", v?.channel?.title ? "Channel: " + v.channel.title : "", v?.description ? "Description:\n" + String(v.description).slice(0, 3000) : "", words ? "What is said in the video:\n" + words : ""].filter(Boolean).join("\n\n");
    res.transcript = !!words;
    res.images = await ytStoryboard(so.id);
  }
  return res;
}

function pick(re: RegExp, s: string) { const m = re.exec(s); return m ? m[1] : ""; }
function decode(s: string) {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}
async function readLink(link: string) {
  const u = new globalThis.URL(link);
  if (u.protocol !== "https:") throw new Error("Use an https link.");
  const host = u.hostname.replace(/^www\./, "");
  const out: { title: string; text: string; host: string; blocked: boolean; note: string } = { title: "", text: "", host, blocked: false, note: "" };
  try {
    const r = await fetch(u.toString(), { headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15", "Accept-Language": "en-US,en;q=0.9" }, redirect: "follow" });
    const html = (await r.text()).slice(0, 600000);
    out.title = decode(pick(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i, html) || pick(/<title>([^<]*)<\/title>/i, html)).trim();
    const desc = decode(pick(/<meta[^>]+property="og:description"[^>]+content="([^"]*)"/i, html) || pick(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i, html)).trim();
    let body = "";
    if (/youtube\.com|youtu\.be/.test(host)) {
      const sd = pick(/"shortDescription":"((?:[^"\\]|\\.)*)"/, html);
      if (sd) { try { body = JSON.parse('"' + sd + '"'); } catch { body = sd; } }
    } else if (!/instagram\.com|tiktok\.com|facebook\.com|threads\.net/.test(host)) {
      body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      body = decode(body).slice(0, 12000);
    }
    out.text = [desc, body].filter(Boolean).join("\n\n").slice(0, 14000);
    if (!out.text || r.status >= 400 || /login|log in/i.test(out.title) && out.text.length < 120) {
      out.blocked = true;
      out.note = "The site only showed a sign-in page or a short preview.";
    }
  } catch (e) {
    out.blocked = true;
    out.note = "Could not open the link: " + String((e as Error)?.message || e).slice(0, 120);
  }
  return out;
}

Deno.serve(async (req: Request) => {
  origin = req.headers.get("Origin") || "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const auth = req.headers.get("Authorization") || "";
    const token = auth.replace(/^Bearer\s+/i, "");
    if (!token || token === auth) return reply({ error: "Sign in required" }, 401);
    const userClient = createClient(URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: u, error: ue } = await userClient.auth.getUser(token);
    if (ue || !u?.user?.id) return reply({ error: "Session is not valid" }, 401);
    // The same gate as the AI Director: a read that row security leaves empty is not a refusal, and this function spends credits.
    const { data: isLabAdmin, error: gateError } = await userClient.rpc("is_lab_admin");
    if (gateError || isLabAdmin !== true) return reply({ error: "This account is not authorized for AOB Edit Lab" }, 403);

    const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();
    const link = String(body.url || "").trim().slice(0, 600);
    const pasted = String(body.text || "").slice(0, 14000);
    const frames = (Array.isArray(body.frames) ? body.frames : []).slice(0, 12);
    const want = String(body.want || "").slice(0, 400);
    let page = null as null | Awaited<ReturnType<typeof readLink>>;
    const so = link ? socialOf(link) : null;
    let social: any = body.prep && typeof body.prep === "object" ? body.prep : null;
    let socialImages: any[] = [];
    if (so && !social) {
      if (!FC_KEY) {
        page = { title: "", text: "", host: so.platform, blocked: true, note: "Video links need your Firecrawl key in Supabase (Edge Functions, Secrets, FIRECRAWL_API_KEY)." };
      } else {
        try {
          const r = await readSocial(admin, so);
          socialImages = r.images;
          social = { platform: so.platform, title: r.title, text: r.text, transcript: r.transcript, note: r.note };
          // A copied video comes back to the phone first, so it can take stills, then the phone calls again with frames and this prep.
          console.log("[learn] read", JSON.stringify({ platform: so.platform, video: !!r.videoUrl, transcript: r.transcript, textLen: r.text.length, note: r.note }));
          if (r.videoUrl && !frames.length) return reply({ ok: true, needFrames: true, videoUrl: r.videoUrl, prep: social });
        } catch (e) { page = { title: "", text: "", host: so.platform, blocked: true, note: String((e as Error).message).slice(0, 160) }; }
      }
    }
    if (social) page = { title: String(social.title || ""), text: String(social.text || "").slice(0, 16000), host: String(social.platform || ""), blocked: false, note: String(social.note || "") };
    else if (link && !page) page = await readLink(link);
    const images: any[] = [...socialImages];
    for (const raw of frames) {
      const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(raw || ""));
      if (m) images.push({ type: "image", source: { type: "base64", media_type: m[1] === "jpg" ? "image/jpeg" : `image/${m[1]}`, data: m[2] } });
    }
    const material = [page?.title ? "Title: " + page.title : "", page?.text ? "Page text:\n" + page.text : "", pasted ? "Pasted by Peezy:\n" + pasted : ""].filter(Boolean).join("\n\n");
    if (!material && !images.length) {
      return reply({ error: page?.blocked ? `${page.note} Upload a screen recording or screenshots of the post, or paste its caption, and try again.` : "Paste a link, some text, or add a screen recording or screenshots." }, 422);
    }

    // What the Lab already has, so nothing gets added twice.
    const { data: have } = await admin.from("lab_docs").select("collection,id,data")
      .or("and(collection.eq.profile,id.in.(hooks2027,playbook,growth,style,formats,hookfx,visuals,carousel,brands)),collection.eq.styles");
    const names: string[] = [];
    let brand = "";
    for (const d of have ?? []) {
      if (d.collection === "profile" && d.id === "brands") { brand = promptNotes(brandNotes(d.data, "aob")); continue; }
      const x = d.data || {};
      if (d.collection === "styles") names.push(String(x.name || d.id));
      for (const k of ["list", "more", "don", "editor", "film", "rules"]) for (const it of Array.isArray(x[k]) ? x[k] : []) {
        const n = it?.name || it?.label || it?.rule || it?.template; if (n) names.push(String(n).slice(0, 80));
      }
    }

    const { data: secret } = await admin.from("app_secrets").select("value").eq("name", "anthropic").single();
    if (!secret?.value) throw new Error("The server-side AI provider key is not configured.");
    const prompt = `You are the learning desk for AOB Edit Lab, the content studio of Peezy (AOB Capital Group: credit repair, business credit and funding education, audience from poverty or the streets getting their credit and money right). He sends posts, Reels, YouTube videos, tutorials and lists he wants his system to learn from: hook lists, CapCut or editing tutorials, script and storytelling frameworks, marketing strategy, Instagram growth, carousel design, filming tips, or a video whose look he wants copied.

Your job: pull out every usable lesson and turn each one into a ready-to-save item for the right place in his Lab. Copy techniques, frameworks, templates, structures, edit styles, pacing and strategies fully and faithfully. Translate tool-specific steps (like CapCut menu clicks) into what the finished edit should look like, since his editor is not CapCut.

${want ? "What Peezy said he wants from this: " + want + "\n\n" : ""}MATERIAL${page?.host ? " (from " + page.host + ")" : ""}
${material || "(no text; use the images)"}
${images.length ? `\n${images.length} image(s) attached: screenshots or frames from a screen recording, in order. Read any text on them (carousel slides, captions, lists) and study the visual style.` : ""}

WHERE THINGS GO (target: where it is saved, who uses it, item shape)
${Object.entries(TARGETS).map(([k, t]) => `- ${k}: ${t.where}, used by ${t.who}. Shape ${t.shape}`).join("\n")}

${brand}ALREADY IN THE LAB (skip anything that says the same thing): ${JSON.stringify(names.slice(0, 250))}

RULES
- Only lessons actually in the material. Do not pad, invent sources or make up statistics.
- A list of N hooks becomes N hook items. A tutorial becomes edit items plus, if it defines a whole look, one style item. A Reel whose look should be copied becomes one style item plus any hookfx or visual items it uses.
- Never copy another creator's actual script, personal story, branding, logo, face or catchphrase as Peezy's. Keep the structure and rewrite examples in Peezy's plain, direct, street-level voice about credit and money.
- No promised results, no guaranteed score increases, no fake clients or testimonials, no em dashes, no hype words (unlock, game-changer, elevate).
- Plain words a person with zero editing experience understands.
- Return strict JSON only:
{"kind":"what this material is, 2-5 words","summary":"one or two sentences on what it teaches","source":"creator handle or title if visible, else empty","items":[{"target":"one target key","data":{...shape for that target...}}],"skipped":["short notes on anything left out and why"]}`;

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": String(secret.value), "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 16000, output_config: { effort: "medium" }, messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...images] }] }),
    });
    const raw = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(`AI reading failed (${resp.status}): ${String(raw?.error?.message || "provider error").slice(0, 200)}`);
    const text = (raw?.content || []).filter((x: any) => x.type === "text").map((x: any) => x.text).join("\n");
    let out: any;
    try { out = JSON.parse(text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "")); }
    catch { throw new Error("The reading came back unreadable. Try again."); }

    const s = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
    const arr = (v: unknown, k: number, n: number) => (Array.isArray(v) ? v : []).map((x) => s(x, n)).filter(Boolean).slice(0, k);
    const items: any[] = [];
    for (const it of Array.isArray(out?.items) ? out.items.slice(0, 40) : []) {
      const t = String(it?.target || ""), d = it?.data || {};
      if (!TARGETS[t]) continue;
      let data: any = null;
      if (t === "hook") data = { name: s(d.name, 60), type: s(d.type, 30), template: s(d.template, 300), example: s(d.example, 300) };
      else if (t === "script" || t === "edit" || t === "film") data = { rule: s(d.rule, 400), why: s(d.why, 300) };
      else if (t === "growth") data = { area: s(d.area, 30), rule: s(d.rule, 400), why: s(d.why, 300) };
      else if (t === "style") data = { name: s(d.name, 40), what: s(d.what, 240), film: arr(d.film, 5, 200), rules: arr(d.rules, 6, 300) };
      else if (t === "hookfx") data = { name: s(d.name, 40), what: s(d.what, 200), rules: s(d.rules, 600) };
      else if (t === "visual") data = { name: s(d.name, 40), what: s(d.what, 200), group: s(d.group, 30), rules: s(d.rules, 600) };
      else if (t === "format") data = { name: s(d.name, 40), what: s(d.what, 240), rules: arr(d.rules, 5, 240) };
      else if (t === "carousel") data = { rule: s(d.rule, 400) };
      else if (t === "rule") data = { label: s(d.label, 40), value: s(d.value, 400) };
      const main = data && (data.name || data.rule || data.label || data.template);
      if (main) items.push({ target: t, where: TARGETS[t].where, who: TARGETS[t].who, data });
    }
    console.log("[learn] ok", JSON.stringify({ items: items.length, frames: frames.length, images: images.length, platform: social?.platform || "", transcript: !!social?.transcript, blocked: !!page?.blocked, note: page?.note || "" }));
    const result: any = {
      ok: true, kind: s(out?.kind, 60), summary: s(out?.summary, 400), source: s(out?.source || page?.title || "", 120),
      link, items, skipped: arr(out?.skipped, 8, 200),
      readFrom: { page: !!page?.text, blocked: !!page?.blocked, note: page?.note || "", images: images.length, platform: social?.platform || "", transcript: !!social?.transcript },
    };
    // Keep the reading in a waiting tray (learnq) so it survives the phone locking or the page reloading during the minute it takes.
    // Nothing reaches the team's rules until Peezy taps Add in the Lab.
    if (items.length) {
      const qid = "q" + Date.now().toString(36) + crypto.randomUUID().slice(0, 4);
      const { error: qe } = await admin.from("lab_docs").insert({ collection: "learnq", id: qid, data: { ...result, at: new Date().toISOString() } });
      if (qe) console.error("[learn] tray save failed:", qe.message); else result.qid = qid;
    }
    return reply(result);
  } catch (e) {
    console.error("[learn] failed:", String((e as Error)?.stack || (e as Error)?.message || e).slice(0, 800));
    return reply({ error: String((e as Error)?.message || e).slice(0, 400) }, 500);
  }
});
