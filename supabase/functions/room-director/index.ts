// The new Lab's Director (Peezy, 2026-12-30): writes each step, answers voice messages and learns from what he sends.
// It reads only the new Lab's own records (room_posts, room_brain) and saves nothing: the page saves what he keeps.
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { cleanChoices, cleanKit, cleanKnown, cleanLines, cleanShots, cleanWork, kitPrompt, LEARN, makePrompt, MODES, modeOf, postText, SCHEMAS, systemFor, TALK, type BrainKind, type KitPart } from "../_shared/room.ts";
import { cleanRoll, clipLine, ready, withSaved, type Roll } from "../_shared/broll.ts";

const URL = Deno.env.get("SUPABASE_URL")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MODEL = "claude-opus-5-6";
const allowed = (o: string) => o === "https://lab.aobcg.com" || o === "https://aob-edit-lab.netlify.app" || /^https:\/\/deploy-preview-\d+--aob-edit-lab\.netlify\.app$/.test(o);
/** A problem he can read. Anything else is logged and answered in general words. */
class Say extends Error { constructor(text: string, readonly status = 502) { super(text); } }

async function ask(key: string, system: string, messages: Anthropic.Beta.BetaMessageParam[], schema: Record<string, unknown>, effort: "low" | "medium"): Promise<any> {
  const client = new Anthropic({ apiKey: key, timeout: 60_000, maxRetries: 1 });
  let r: Anthropic.Beta.BetaMessage;
  try {
    r = await client.beta.messages.create({ model: MODEL, max_tokens: 12000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }], output_config: { effort, format: { type: "json_schema", schema } }, messages });
  } catch (e) {
    console.error("[room-director]", e instanceof Anthropic.APIError ? { status: e.status, type: e.name } : String(e).slice(0, 200));
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new Say("The AI account's key wasn't accepted.");
    if (e instanceof Anthropic.BadRequestError && /credit balance|usage limit|spend/i.test(e.message)) throw new Say("The AI account is out of credit.");
    throw new Say("The Director is busy. Try again in a minute.");
  }
  if (r.stop_reason !== "end_turn") { console.error("[room-director] stopped", r.stop_reason); throw new Say(r.stop_reason === "refusal" ? "The Director can't help with that one. Say it another way." : "The Director's answer was cut off. Try again."); }
  try { return JSON.parse(r.content.flatMap(b => b.type === "text" ? [b.text] : []).join("")); } catch { throw new Say("The Director's answer couldn't be read. Try again."); }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const headers = { ...(allowed(origin) ? { "Access-Control-Allow-Origin": origin } : {}), "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin", "Content-Type": "application/json" };
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const auth = req.headers.get("Authorization") || "", token = auth.replace(/^Bearer\s+/i, "");
    if (!token || token === auth) throw new Say("Sign in first.", 401);
    const mine = createClient(URL, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: who, error: bad } = await mine.auth.getUser(token);
    if (bad || !who?.user) throw new Say("Sign in again.", 401);
    const { data: owner, error: gate } = await mine.rpc("is_lab_admin");
    if (gate || owner !== true) throw new Say("This account can't use the Lab.", 403);

    const body = await req.json(), action = String(body.action || "");
    // His own sign-in reads the records, so row security applies here too.
    const { data: rows, error: down } = await mine.from("lab_docs").select("id,data").eq("collection", "room_brain").order("id").limit(400);
    if (down) throw down;
    const known = cleanKnown((rows || []).map((r: any) => r.data));
    let post: any = null;
    if (body.postId) {
      const { data, error } = await mine.from("lab_docs").select("data").eq("collection", "room_posts").eq("id", String(body.postId)).maybeSingle();
      if (error) throw error;
      if (!data) throw new Say("That video isn't here anymore.", 404);
      post = data.data;
    }
    // Music videos stand outside the pillars.
    const pillar = post?.pillar && post.mode !== "music" ? cleanKnown((rows || []).filter((r: any) => r.id === post.pillar && r.data?.kind === "pillar").map((r: any) => r.data))[0]?.title || "" : "";
    const { data: secret } = await createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } }).from("app_secrets").select("value").eq("name", "anthropic").single();
    if (!secret?.value) throw new Say("The Director has no AI key yet.");
    const key = String(secret.value);

    if (action === "make") {
      const mode = modeOf(post?.mode), step = mode.steps.find(s => s.id === body.step);
      if (!post || !step?.ask) throw new Say("There is nothing to write for this step.", 400);
      const w = cleanWork(post.work?.[mode.id], mode), swap = Number.isInteger(body.swap) ? body.swap : -1, first = body.first === true && !!step.first;
      // Places already planned for his other videos, so a film day needs fewer of them.
      let places: string[] = [], rolls: Roll[] = [];
      if (step.kind === "shots") {
        const { data: others } = await mine.from("lab_docs").select("id,data").eq("collection", "room_posts").order("updated_at", { ascending: false }).limit(60);
        places = [...new Set((others || []).filter((r: any) => r.id !== String(body.postId) && ["idea", "script"].includes(r.data?.stage)).flatMap((r: any) => cleanWork(r.data.work?.[modeOf(r.data.mode).id], modeOf(r.data.mode)).shots.map(s => s.spot)).filter(Boolean))].slice(0, 12);
      }
      // Clips he already has, so a script gets them in its shot list. Only ones he may use, never a held one. Without them the list is still written.
      if (step.kind === "shots") {
        const { data: mineToo, error: off } = await mine.from("lab_docs").select("id,data").eq("collection", "broll").order("updated_at", { ascending: false }).limit(1000);
        if (off) console.error("[room-director] broll", off.message); const on = new Set(swap >= 0 ? w.shots.map(s => s.clip?.id) : w.shots.filter(s => s.locked).map(s => s.clip?.id));
        rolls = ready((mineToo || []).map((r: any) => cleanRoll({ ...r.data, id: r.id }))).filter(r => !on.has(r.id) && !w.roll?.off.includes(r.id));
      }
      const out = await ask(key, systemFor(known, mode.id), [{ role: "user", content: makePrompt(String(post.title || "").slice(0, 200), mode, w, step, swap, first, pillar, places, rolls.map(clipLine)) }], SCHEMAS.make, first ? "low" : "medium");
      if (first) { const question = String(out.question || "").trim().slice(0, 300); if (!question) throw new Say("The Director came back empty. Try again."); return reply({ ok: true, question, choices: [], lines: [], shots: [] }); }
      const made = { choices: cleanChoices(out.choices), lines: cleanLines(out.lines, mode), shots: cleanShots(withSaved(out.shots, rolls)) };
      const enough = swap >= 0 || step.kind === "shots" ? made.shots.length : step.kind === "script" ? made.lines.length > 1 : made.choices.length > 1;
      if (!enough) throw new Say("The Director came back empty. Try again.");
      return reply({ ok: true, ...made });
    }
    if (action === "kit") {
      const mode = modeOf(post?.mode), part = (["caption", "freebie"].includes(body.part) ? body.part : "all") as KitPart;
      if (!post || !["approved", "posted"].includes(post.stage)) throw new Say("Approve the video first.", 400);
      const kit = cleanKit(await ask(key, systemFor(known, mode.id), [{ role: "user", content: kitPrompt(String(post.title || "").slice(0, 200), mode, cleanWork(post.work?.[mode.id], mode), part, pillar) }], SCHEMAS.kit, "medium"));
      if (!kit || (part === "freebie" ? !kit.freebie || !kit.keyword : !kit.caption)) throw new Say("The Director came back empty. Try again.");
      return reply({ ok: true, kit });
    }
    if (action === "talk") {
      const said = (Array.isArray(body.messages) ? body.messages : []).filter((m: any) => m && typeof m.text === "string" && m.text.trim()).slice(-20);
      while (said.length && said[0].who !== "you") said.shift();
      if (!said.length || said[said.length - 1].who !== "you") throw new Say("Say something first.", 400);
      const mode = post ? modeOf(post.mode) : null;
      const system = `${systemFor(known, mode?.id)}\n\n${TALK}${mode ? `\n\nYou are talking about this video:\n<data>\n${postText(String(post.title || "").slice(0, 200), mode, cleanWork(post.work?.[mode.id], mode), pillar)}\n</data>` : `\n\nThe modes: ${MODES.map(m => `${m.name}, ${m.note.toLowerCase()}`).join("; ")}.`}`;
      const out = await ask(key, system, said.map((m: any) => ({ role: m.who === "you" ? "user" as const : "assistant" as const, content: m.text.slice(0, 6000) })), SCHEMAS.talk, "low");
      const s = (x: unknown, n: number) => typeof x === "string" ? x.trim().slice(0, n) : "";
      if (!s(out.reply, 4000)) throw new Say("The Director came back empty. Try again.");
      return reply({ ok: true, reply: s(out.reply, 4000), learned: cleanKnown(out.learned).slice(0, 4), script: s(out.script, 6000), title: s(out.title, 120) });
    }
    if (action === "learn") {
      const kind = (["story", "voice", "rule"].includes(body.kind) ? body.kind : "rule") as BrainKind, mode = MODES.find(m => m.id === body.mode) || null, text = String(body.text || "").trim().slice(0, 16000);
      if (kind === "rule" && !mode) throw new Say("Pick a mode first.", 400);
      const pictures = (Array.isArray(body.frames) ? body.frames : []).slice(0, 10).flatMap((f: unknown) => { const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(f)); return m ? [{ type: "image" as const, source: { type: "base64" as const, media_type: `image/${m[1]}` as "image/jpeg", data: m[2] } }] : []; });
      if (!text && !pictures.length) throw new Say("Add a note, a link or a video first.", 400);
      const out = await ask(key, systemFor(known, mode?.id), [{ role: "user", content: [...pictures, { type: "text", text: `${LEARN(kind, mode)}\n${pictures.length ? "The pictures are stills from one video, in order. You can't hear it.\n" : ""}<data>\n${text || "No words, only the pictures."}\n</data>` }] }], SCHEMAS.learn, "medium");
      return reply({ ok: true, learned: cleanKnown((Array.isArray(out.learned) ? out.learned : []).map((k: any) => ({ ...k, kind, mode: kind === "rule" ? mode!.id : "" }))).slice(0, 4) });
    }
    throw new Say("The Director doesn't know that one.", 400);
  } catch (e) {
    if (e instanceof Say) return reply({ error: e.message }, e.status);
    console.error("[room-director]", String((e as Error)?.message || e).slice(0, 300));
    return reply({ error: "Something went wrong. Try again." }, 500);
  }
});
