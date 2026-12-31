// The new Lab's cuts (Peezy, 2026-12-30): raw clips in, three finished Cinematics out, each its own job and its own answer.
// start / status: the signed-in owner, for clips the new Lab uploaded. cut: the render worker, with the pass for its one job.
// clips: the owner again. Raw clips that are already in storage go on their video, or make it. More can be added until the first cut starts.
// A yap is cut once, whole. The Reels in it come from the same answer, each a video of its own (`work.yap.from`), and are free to make.
// color: the worker again, for the color tables of its job. missed: the worker says which sounds or effects it couldn't make.
// touches: the owner takes the Director's sounds and effects off, or puts them back. The same cut is made again, with no new answer, so it's free.
// It reads room_posts, room_brain, room_looks and room_luts and never writes them. JWT checks are off at the gateway because the worker has no sign-in.
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { checkCut, cleanHeard, colorOf, CUTS, CUT_SCHEMA, cutPrompt, MOST_CLIPS, planOf, STAGE_TEXT, unseen } from "../_shared/cut.ts";
import { gradeSourcePaths } from "../_shared/gradeSources.ts";
import { cleanColorReport, matchingReport } from "../_shared/colorReport.ts";
import { clipSources, jobColor, needsConversion } from "../_shared/clipProfiles.ts";
import { validLease } from "../_shared/lease.ts";
import { cleanKnown, cleanWork, modeOf, systemFor } from "../_shared/room.ts";
import { mark, placedOf } from "../_shared/touches.ts";
import { mergeReels, MOST_REELS, planYap, spoken, YAP, YAP_SCHEMA, yapPrompt } from "../_shared/yap.ts";

const URL = Deno.env.get("SUPABASE_URL")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowed = (o: string) => o === "https://lab.aobcg.com" || o === "https://aob-edit-lab.netlify.app" || /^https:\/\/deploy-preview-\d+--aob-edit-lab\.netlify\.app$/.test(o);
class Say extends Error { status: number; constructor(text: string, status = 502) { super(text); this.status = status; } }
const must = <T>({ data, error }: { data: T; error: unknown }): T => { if (error) throw error; return data; };
/** What is saved about one cut, inside the video's `director_plan.cuts`. */
const cutOf = (plan: any, i: number) => plan?.cuts?.[i] || {};
/** Changes `director_plan` on its newest copy. Three cuts of one video can finish together, and none may wipe another's. */
async function change(admin: any, id: string, how: (old: any) => any) {
  for (let i = 0; i < 6; i++) {
    const now = must(await admin.from("content_videos").select("director_plan,director_updated_at").eq("id", id).maybeSingle()) as any; if (!now) throw new Say("Those clips aren't here anymore.", 404);
    const at = new Date().toISOString(), save = admin.from("content_videos").update({ director_plan: how(now.director_plan || {}), director_updated_at: at }).eq("id", id);
    if ((must(await (now.director_updated_at ? save.eq("director_updated_at", now.director_updated_at) : save.is("director_updated_at", null)).select("id")) as any[]).length) return;
    await new Promise(r => setTimeout(r, 40 + Math.random() * 200));
  }
  throw new Say("Something else was saving. Try again.", 409);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const headers = { ...(allowed(origin) ? { "Access-Control-Allow-Origin": origin } : {}), "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin", "Content-Type": "application/json" };
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), body = await req.json(), action = String(body.action || "");
    const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const doc = async (collection: string, id: string) => (must(await admin.from("lab_docs").select("data").eq("collection", collection).eq("id", id).maybeSingle()) as any)?.data;
    const postOf = (id: string) => doc("room_posts", id);

    if (action === "cut" || action === "color" || action === "color-report" || action === "missed") {
      const jobId = String(body.jobId || "");
      if (!UUID.test(jobId) || !await validLease(token, jobId, SERVICE)) throw new Say("Worker pass required", 401);
      const job = must(await admin.from("director_render_jobs").select("id,content_video_id,version_index,status,plan_snapshot").eq("id", jobId).maybeSingle()) as any;
      if (job?.status !== "rendering" || !job.plan_snapshot?.room) throw new Say("Not a cut in progress", 409);
      const color = job.plan_snapshot.clipColor || null;
      if (action === "color") {
        const table = async (id: string) => { if (!id) return null; const d = (await doc("room_luts", id))?.data; if (typeof d !== "string") throw new Say("A color file is missing", 422); return d; };
        return reply({ ok: true, camera: await table(color?.camera || ""), look: await table(color?.look || ""), log: color?.log === true });
      }
      if (action === "color-report") {
        // A cached graded source can inherit only evidence from this same video and identical color choices.
        if (color?.inspector !== 1) return reply({ ok: true, saved: false });
        const existing = cleanColorReport(job.plan_snapshot.colorReport, color);
        if (existing) return reply({ ok: true, saved: true });
        const submitted = cleanColorReport(body.report, color);
        if (body.report !== undefined && !submitted) throw new Say("Invalid color evidence", 422);
        const siblings = submitted ? [] : must(await admin.from("director_render_jobs").select("plan_snapshot").eq("content_video_id", job.content_video_id).limit(3)) as unknown[];
        const report = submitted || matchingReport(job.plan_snapshot, siblings || []);
        if (!report) return reply({ ok: true, saved: false });
        must(await admin.from("director_render_jobs").update({ plan_snapshot: { ...job.plan_snapshot, colorReport: report } }).eq("id", jobId).eq("status", "rendering"));
        return reply({ ok: true, saved: true });
      }
      const own = CUTS[Number(job.version_index)] ? Number(job.version_index) : 0;
      if (action === "missed") {
        const keys = (Array.isArray(body.keys) ? body.keys : []).slice(0, 60).map(String);
        await change(admin, job.content_video_id, old => { const c = cutOf(old, own); return c.touches ? { ...old, cuts: { ...old.cuts, [own]: { ...c, touches: mark(c.touches, keys, "missed") } } } : old; });
        return reply({ ok: true });
      }
      // A second try after a failed render uses the cut already paid for.
      if (job.plan_snapshot.rows?.length) { const { colorReport: _report, ...plan } = job.plan_snapshot; return reply({ ok: true, plan }); }
      const video = must(await admin.from("content_videos").select("director_plan").eq("id", job.content_video_id).maybeSingle()) as any, shared = video?.director_plan || {}, way = own, saved = cutOf(shared, way);
      const post = await postOf(String(job.plan_snapshot.room));
      if (!post) throw new Say("That video was deleted", 409);
      const mode = modeOf(post.mode), yap = mode.id === "yap", w = cleanWork(post.work?.[mode.id], mode), heard = cleanHeard({ ...body, clips: body.clips?.length ? body.clips : shared.clips });
      if (heard.seconds < 1) throw new Say("The clips could not be read", 422);
      const levels = (Array.isArray(body.loudness?.levels) ? body.loudness.levels : []).slice(0, 130).map((x: unknown) => Math.round(Number(x)) || 0);
      const pictures = (Array.isArray(body.stills) ? body.stills : []).slice(0, 60).filter((s: any) => /^[A-Za-z0-9+/=]+$/.test(String(s?.image || "")));
      if (!pictures.length) throw new Say("The clips could not be seen", 422);
      const asks = (Array.isArray(post.asks) ? post.asks : []).filter((a: any) => a?.mode === mode.id && typeof a.text === "string" && (a.cut === undefined || a.cut === way)).slice(-20).map((a: any) => ({ part: String(a.part), text: a.text.slice(0, 400), at: String(a.at || "") }));
      const known = cleanKnown((must(await admin.from("lab_docs").select("data").eq("collection", "room_brain").order("id").limit(400)) as any[]).map(r => r.data));
      const secret = must(await admin.from("app_secrets").select("value").eq("name", "anthropic").single()) as any;
      const client = new Anthropic({ apiKey: String(secret.value), timeout: 135_000, maxRetries: 0 });
      const before = Array.isArray(saved.rows) ? saved.rows : [], loud = levels.length > 1 ? { every: Number(body.loudness.every) || 1, levels } : null;
      const prompt = yap ? yapPrompt({ title: String(post.title || "").slice(0, 200), mode, w, asks, heard, loud, pictures: pictures.length, before: saved.told || before, older: Array.isArray(saved.was) ? saved.was : [], ownLook: !!color?.look, last: saved.touches, ...(way ? { reel: String(shared.reels?.[way]?.name || post.title || "").slice(0, 200) } : {}) })
        : cutPrompt(String(post.title || "").slice(0, 200), mode, w, asks, heard, loud, pictures.length, before, !!color?.look, Array.isArray(saved.was) ? saved.was : [], way, saved.touches);
      const r = await client.beta.messages.create({ model: "claude-opus-5-6", max_tokens: 20000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        system: [{ type: "text", text: systemFor(known, mode.id), cache_control: { type: "ephemeral" } }], output_config: { effort: "medium", format: { type: "json_schema", schema: yap ? YAP_SCHEMA : CUT_SCHEMA } },
        messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...pictures.flatMap((s: any) => [{ type: "text" as const, text: `${Number(s.at).toFixed(1)}s` }, { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: String(s.image) } }])] }] });
      console.log("[room-cut]", JSON.stringify({ in: r.usage.input_tokens, cached: r.usage.cache_read_input_tokens, out: r.usage.output_tokens, stop: r.stop_reason }));
      if (r.stop_reason !== "end_turn") throw new Say("The Director could not finish the cut");
      let answer: unknown; try { answer = JSON.parse(r.content.flatMap(b => b.type === "text" ? [b.text] : []).join("")); } catch { throw new Say("The Director's cut could not be read"); }
      const colors = w.made.look?.[w.picks.look ?? 0]?.colors || [], whole = yap ? planYap(answer, heard, mode, w, { colors, ownLook: !!color?.look, mute: w.cuss === "mute" }) : null;
      const plan = yap ? whole?.plan : planOf(answer, heard, mode, w, colors, !!color?.look, way);
      if (!plan) throw new Say("The Director found nothing to cut");
      // What he asked for since the last cut. Anything else that moved is flagged.
      const last = String(saved.at || ""), fresh = asks.filter((a: { at: string }) => a.at > last);
      const next = { ...plan, room: job.plan_snapshot.room, ...(color ? { clipColor: color } : {}) }, at = new Date().toISOString();
      must(await admin.from("director_render_jobs").update({ plan_snapshot: { ...next, ...(job.plan_snapshot.colorReport ? { colorReport: job.plan_snapshot.colorReport } : {}) }, updated_at: at }).eq("id", jobId).eq("status", "rendering"));
      // He freestyles from an outline, so only a full script is checked word for word.
      const script = yap && w.form === "points" ? { ...w, lines: [] } : w;
      const mine = { rows: plan.rows, ...(whole ? { told: whole.told, name: whole.name, text: spoken(plan.rows, heard, w.cuss === "mute") } : {}), ...(before.length ? { was: saved.told || before } : {}), touches: plan.touches, note: plan.note, missing: plan.missing, unseen: unseen((answer as any).clips, plan.rows, w.shots, heard.clips.length), checks: checkCut(plan.rows, heard, mode, script, before, fresh), at };
      const made = yap && !way ? (must(await admin.from("director_render_jobs").select("version_index").eq("content_video_id", job.content_video_id)) as any[]).map(j => Number(j.version_index)).filter(i => i > 0) : [];
      const reels = (old: any) => yap && !way ? { reels: mergeReels(old.reels, made, whole!.reels.map(r => ({ ...r, text: spoken(r.plan.rows, heard, w.cuss === "mute") }))) } : {};
      await change(admin, job.content_video_id, old => ({ ...old, ...(yap && way ? {} : { room: next.room }), clips: heard.clips, ...reels(old), cuts: { ...old.cuts, [way]: mine } }));
      return reply({ ok: true, plan: next });
    }

    // Everything else is the owner.
    const mine = createClient(URL, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: who, error: bad } = await mine.auth.getUser(token);
    if (!token || bad || !who?.user) throw new Say("Sign in again.", 401);
    const { data: owner, error: gate } = await mine.rpc("is_lab_admin");
    if (gate || owner !== true) throw new Say("This account can't use the Lab.", 403);
    const videoId = String(body.videoId || ""), postId = String(body.postId || "");
    if (!UUID.test(videoId) || !postId) throw new Say("Add your clips first.", 400);
    if (action === "clips") {
      const folder = `incoming/${videoId}`, paths = [...new Set((Array.isArray(body.paths) ? body.paths : []).map(String))] as string[], own = new RegExp(`^${folder}/part-[a-z0-9]{16}\\.(mp4|mov|m4v)$`), note = `LAB room ${postId}`;
      if (!paths.length || !paths.every(p => own.test(p))) throw new Say("Those clips can't be used. Pick them again.", 400);
      if (!await postOf(postId)) throw new Say("That video was deleted.", 404);
      const there = must(await admin.storage.from("reels").list(folder, { limit: 200 })) as any[];
      if (!paths.every(p => there.some(o => `${folder}/${o.name}` === p && Number(o.metadata?.size) > 0))) throw new Say("A clip didn't arrive. Pick the same clips again.", 409);
      const old = must(await admin.from("content_videos").select("note,status,source_path,source_parts,updated_at").eq("id", videoId).maybeSingle()) as any;
      if (old && old.note !== note) throw new Say("Those clips aren't here anymore. Add them again.", 404);
      if (old?.status === "uploading") throw new Say("Your first clips are still uploading.", 409);
      const all = [...new Set([...(old ? old.source_parts?.length ? old.source_parts : [old.source_path] : []), ...paths])] as string[], now = new Date().toISOString();
      if (all.length > MOST_CLIPS) throw new Say(`A video can have up to ${MOST_CLIPS} clips.`, 400);
      if (old && (must(await admin.from("director_render_jobs").select("id").eq("content_video_id", videoId).limit(1)) as any[]).length) throw new Say("These clips are already being cut, so more can't be added.", 409);
      // One clip is used as it is. More are joined by the worker into a file of their own.
      const put = { source_path: all.length > 1 ? `${folder}/joined.mp4` : all[0], source_parts: all.length > 1 ? all : null, status: "incoming", updated_at: now };
      if (!old) must(await admin.from("content_videos").insert({ id: videoId, kind: "reel", origin: "dropbox", source_type: "raw", title: String(body.title || "").slice(0, 200), note, ...put }));
      else if (!(must(await admin.from("content_videos").update(put).eq("id", videoId).eq("updated_at", old.updated_at).select("id")) as any[]).length) throw new Say("Something else was saving. Try again.", 409);
      return reply({ ok: true, n: all.length, paths: all });
    }
    // A Reel from a yap has no clips of its own: it is one numbered cut of that yap's, and nothing else there is its to touch.
    const own = await postOf(postId), mode = modeOf(own?.mode), from = mode.id === "yap" ? cleanWork(own.work?.yap, mode).from : undefined, only = mode.id === "yap" ? from?.cut ?? 0 : null;
    const video = must(await admin.from("content_videos").select("id,note,status,director_plan,source_parts,source_path").eq("id", videoId).maybeSingle()) as any;
    if (!video || video.note !== `LAB room ${from?.post || postId}`) throw new Say("Those clips aren't here anymore. Add them again.", 404); // never a video from the current Lab
    const jobs = must(await admin.from("director_render_jobs").select("id,version_index,status,stage,output_path,completed_at,error").eq("content_video_id", videoId).order("version_index")) as any[], jobOf = (i: number) => jobs.find(j => Number(j.version_index) === i);

    if (action === "grade-sources") {
      // A read-only owner action for an explicit repeat preview after reload. Never sign a
      // user-supplied path, a graded join, another video's file, or an uploading video.
      if (video.status === "uploading") throw new Say("Your clips are still uploading.", 409);
      const post = await postOf(postId), w = cleanWork(post?.work?.cinematic, modeOf("cinematic"));
      const paths: string[] = Array.isArray(video.source_parts) && video.source_parts.length ? video.source_parts : [video.source_path];
      if (post?.mode !== "cinematic" || w.clips?.id !== videoId || w.clips?.n !== paths.length || paths.length > MOST_CLIPS) throw new Say("Those clips changed.", 409);
      const profiles = clipSources(paths.length, w.clips.sources);
      if (profiles.some((s, i) => s.path && s.path !== paths[i])) throw new Say("Those clips changed.", 409);
      const selected = gradeSourcePaths(videoId, paths, profiles.map(s => s.profile), body.indices);
      if (!selected) throw new Say("Choose valid confirmed source clips.", 400);
      const sources = [];
      for (const { index: i, path } of selected) {
        const signed = must(await admin.storage.from("reels").createSignedUrl(path, 600));
        if (!signed?.signedUrl) throw new Say("Could not open your clip.", 404);
        sources.push({ index: i, url: signed.signedUrl });
      }
      return reply({ ok: true, sources });
    }

    if (action === "start") {
      if (video.status === "uploading") throw new Say("Your clips are still uploading.", 409);
      // One cut he asks for by number is made again. Without a number: every cut that isn't made or on its way, so a second tap never pays twice.
      const asked = only !== null ? only : body.cut === undefined ? null : Number(body.cut);
      if (only !== null && body.cut !== undefined && Number(body.cut) !== only) throw new Say("That cut belongs to another video.", 400);
      if (asked !== null && !CUTS[asked]) throw new Say("That cut doesn't exist.", 400);
      const todo = CUTS.map((_, i) => i).filter(i => { const s = jobOf(i)?.status; return !["queued", "rendering"].includes(s) && (asked === null ? s !== "completed" : i === asked); });
      if (!todo.length) return reply({ ok: true });
      const post = own;
      if (!post || mode.id === "music") throw new Say("The Director doesn't cut music videos yet.", 400);
      const w = cleanWork(post.work?.[mode.id], mode), reel = only ? video.director_plan?.reels?.[only] : null;
      if (mode.id === "yap" && !w.cuss) throw new Say("Say what to do with the cussing first.", 400);
      if (only && !reel) throw new Say("That Reel isn't in the yap anymore.", 409);
      // His color goes on the raw clips, so the Director sees the real picture. `grade` names the colored copy: a new color, a new copy.
      const lut = w.lut || "";
      const color = mode.id === "cinematic" ? await (async () => {
        const count = Array.isArray(video.source_parts) && video.source_parts.length ? video.source_parts.length : 1;
        if (count > MOST_CLIPS || w.clips?.id !== videoId || w.clips.n !== count) throw new Say("The uploaded clips changed. Reopen the video or add the clips again.", 409);
        const chosen = lut ? await doc("room_looks", lut) : null;
        if (lut && !chosen) throw new Say("That saved look is missing. Choose another in the Look step.", 422);
        const sources = clipSources(count, w.clips.sources), paths = video.source_parts?.length ? video.source_parts : [video.source_path];
        if (sources.some((s, i) => s.path && s.path !== paths[i])) throw new Say("The uploaded clips changed. Reopen the video or add the clips again.", 409);
        const color = jobColor(await doc("room_looks", "camera"), chosen, lut, sources.map(s => s.profile), sources.map(s => s.balance !== false));
        if (needsConversion(color)) throw new Say("Add DJI's D-Log M to Rec.709 LUT in Brain → Color before cutting these clips.", 422);
        return color;
      })() : colorOf(await doc("room_looks", "camera"), lut ? await doc("room_looks", lut) : null, lut);
      // The first time a Reel is made it uses the answer the yap already paid for. Once he asks for changes it is a cut of its own.
      const free = reel && !cutOf(video.director_plan, only!).at ? reel : null;
      await change(admin, videoId, ({ grade: _, ...rest }) => ({ ...rest, ...(color ? { grade: { by: "room-color", parts: [color] } } : {}), ...(free ? { cuts: { ...rest.cuts, [only!]: { rows: free.plan.rows, told: free.told, touches: mark(free.plan.touches, [], "missed"), note: free.why, name: free.name, text: free.text || "" } } } : {}) }));
      const now = new Date().toISOString(), fresh = { status: "queued", attempts: 0, error: null, stage: null, stage_at: null, completed_at: null, updated_at: now, plan_snapshot: { ...(free ? free.plan : {}), room: postId, ...(color ? { clipColor: color } : {}) } };
      for (const i of todo) {
        if (jobOf(i)) must(await admin.from("director_render_jobs").update(fresh).eq("id", jobOf(i).id).in("status", ["completed", "failed"]));
        else must(await admin.from("director_render_jobs").insert({ content_video_id: videoId, version_index: i, version_name: only === null ? CUTS[i].name : reel ? String(reel.name).slice(0, 80) : YAP, ...fresh }));
      }
      return reply({ ok: true });
    }
    if (action === "touches") {
      const i = only ?? Number(body.cut), job = CUTS[i] && jobOf(i), plan = cutOf(video.director_plan || {}, i), off = (Array.isArray(body.off) ? body.off : []).slice(0, 60).map(String);
      if (job?.status !== "completed" || !plan.touches) throw new Say("That cut isn't ready yet.", 409);
      const old = must(await admin.from("director_render_jobs").select("plan_snapshot").eq("id", job.id).maybeSingle()) as any;
      if (!old?.plan_snapshot?.rows?.length || !old.plan_snapshot.touches) throw new Say("That cut can't be changed this way. Ask for a change instead.", 409);
      // The saved cut goes back in line with its rows in it, so the worker is handed the same cut and nothing is asked or paid again.
      must(await admin.from("director_render_jobs").update({ status: "queued", attempts: 0, error: null, stage: null, stage_at: null, completed_at: null, updated_at: new Date().toISOString(), plan_snapshot: { ...old.plan_snapshot, touches: mark(old.plan_snapshot.touches, off, "off") } }).eq("id", job.id).eq("status", "completed"));
      await change(admin, videoId, now => ({ ...now, cuts: { ...now.cuts, [i]: { ...cutOf(now, i), touches: mark(mark(cutOf(now, i).touches || plan.touches, off, "off"), [], "missed") } } }));
      return reply({ ok: true });
    }
    if (action === "inspect-color") {
      if (mode.id !== "cinematic" || only !== null) throw new Say("Color inspection is available for Cinematic cuts.", 400);
      const i = Number(body.cut), job = Number.isInteger(i) && CUTS[i] ? jobOf(i) : null;
      if (!job || job.status !== "completed") throw new Say("This cut isn't ready yet.", 409);
      if (String(body.at || "") !== String(job.completed_at || "")) throw new Say("This cut changed. Reopen it to see the latest color.", 409);
      const rows = must(await admin.from("director_render_jobs").select("id,status,completed_at,plan_snapshot").eq("content_video_id", videoId).limit(3)) as any[];
      const selected = rows.find(j => j.id === job.id && j.status === "completed" && j.completed_at === job.completed_at);
      if (!selected) throw new Say("This cut changed. Reopen it to see the latest color.", 409);
      return reply({ ok: true, report: matchingReport(selected.plan_snapshot, rows) });
    }
    if (action === "status") {
      const reels = only === 0 && jobOf(0)?.status === "completed" ? video.director_plan?.reels || {} : {};
      return reply({ ok: true, reels: [1, 2].slice(0, MOST_REELS).flatMap(i => reels[i] ? [{ index: i, name: String(reels[i].name), why: String(reels[i].why || ""), seconds: Number(reels[i].seconds) || 0 }] : []), cuts: await Promise.all(CUTS.map(async (_, i) => {
        const job = jobOf(i), plan = cutOf(video.director_plan || {}, i), state = !job ? "none" : job.status === "completed" ? "done" : job.status === "failed" ? "failed" : "working", done = state === "done";
        if (only !== null && only !== i) return { state: "none" }; // another video's
        let url = "";
        if (job?.output_path) { const { data } = await admin.storage.from("director-renders").createSignedUrl(job.output_path, 3600); url = data?.signedUrl || ""; }
        return { ...(only !== null ? { name: String(plan.name || ""), text: done ? String(plan.text || "") : "", free: i > 0 && !plan.at } : {}), state, says: state === "failed" && typeof job?.error === "string" && job.error.includes("D-Log M conversion LUT") ? "Add DJI’s D-Log M conversion LUT in Brain → Color, then retry." : state !== "working" ? "" : job.status === "queued" ? "In line" : STAGE_TEXT[job.stage] || "Working on it", url, at: job?.completed_at || "", asked: done ? String(plan.at || "") : "", touches: done ? placedOf(plan.touches) : [], note: done ? String(plan.note || "") : "", missing: done ? String(plan.missing || "") : "",
          checks: done && Array.isArray(plan.checks) ? plan.checks : [], unseen: done && Array.isArray(plan.unseen) ? plan.unseen : [],
          rows: done && Array.isArray(plan.rows) ? plan.rows.map((r: any) => ({ part: r.part, seconds: r.end - r.start, why: r.why || "" })) : [] };
      })) });
    }
    throw new Say("The Director doesn't know that one.", 400);
  } catch (e) {
    if (e instanceof Say) return reply({ error: e.message }, e.status);
    console.error("[room-cut]", e instanceof Anthropic.APIError ? JSON.stringify({ status: e.status, type: e.name }) : String((e as Error)?.message || JSON.stringify(e)).slice(0, 300));
    return reply({ error: "Something went wrong. Try again." }, 500);
  }
});

