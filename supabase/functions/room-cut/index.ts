// The new Lab's cuts (Peezy, 2026-12-30): raw clips in, three finished Cinematics out, each its own job and its own answer.
// start / status: the signed-in owner, for clips the new Lab uploaded. cut: the render worker, with the pass for its one job.
// clips: the owner again. Raw clips that are already in storage go on their video, or make it. More can be added until the first cut starts.
// A yap is cut once, whole. The Reels in it come from the same answer, each a video of its own (`work.yap.from`), and are free to make.
// A music video is asked about once too: the full wide video, and the tall Reel laid from that same answer and free. _shared/song.ts does the work.
// color: the worker again, for the color tables of its job. missed: the worker says which sounds or effects it couldn't make.
// touches: the owner takes the Director's sounds and effects off, or puts them back. The same cut is made again, with no new answer, so it's free.
// It reads room_posts, room_brain, room_looks and room_luts and never writes them. JWT checks are off at the gateway because the worker has no sign-in.
import Anthropic from "npm:@anthropic-ai/sdk@1.25.0";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { checkCut, cleanHeard, colorOf, CUTS, CUT_SCHEMA, cutPrompt, MOST_CLIPS, planOf, STAGE_TEXT, unseen } from "../_shared/cut.ts";
import { inCut, leftOut } from "../_shared/broll.ts";
import { validLease } from "../_shared/lease.ts";
import { cleanKnown, cleanWork, modeOf, systemFor } from "../_shared/room.ts";
import { checkSong, cleanSongHeard, cleanTold, MOST_SONG_CLIPS, planSong, rollsIn, SONG_SCHEMA, songNeeds, songPrompt, takesIn, VIDEOS2 } from "../_shared/song.ts";
import { SONG_STYLES, songOff, songPlaced, styleOf } from "../_shared/songEffects.ts";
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

    if (action === "cut" || action === "color" || action === "missed") {
      const jobId = String(body.jobId || "");
      if (!UUID.test(jobId) || !await validLease(token, jobId, SERVICE)) throw new Say("Worker pass required", 401);
      const job = must(await admin.from("director_render_jobs").select("id,content_video_id,version_index,status,plan_snapshot").eq("id", jobId).maybeSingle()) as any;
      if (job?.status !== "rendering" || !job.plan_snapshot?.room) throw new Say("Not a cut in progress", 409);
      const color = job.plan_snapshot.clipColor || null;
      if (action === "color") {
        const table = async (id: string) => { if (!id) return null; const d = (await doc("room_luts", id))?.data; if (typeof d !== "string") throw new Say("A color file is missing", 422); return d; };
        return reply({ ok: true, camera: await table(color?.camera || ""), look: await table(color?.look || ""), log: color?.log === true });
      }
      const own = CUTS[Number(job.version_index)] ? Number(job.version_index) : 0;
      if (action === "missed") {
        const keys = (Array.isArray(body.keys) ? body.keys : []).slice(0, 60).map(String);
        await change(admin, job.content_video_id, old => { const c = cutOf(old, own); return c.touches ? { ...old, cuts: { ...old.cuts, [own]: { ...c, touches: mark(c.touches, keys, "missed") } } } : old; });
        return reply({ ok: true });
      }
      // A second try after a failed render uses the cut already paid for.
      if (job.plan_snapshot.rows?.length) return reply({ ok: true, plan: job.plan_snapshot });
      const video = must(await admin.from("content_videos").select("director_plan,source_path,source_parts").eq("id", job.content_video_id).maybeSingle()) as any, shared = video?.director_plan || {}, way = own, saved = cutOf(shared, way);
      const post = await postOf(String(job.plan_snapshot.room));
      if (!post) throw new Say("That video was deleted", 409);
      const mode = modeOf(post.mode), yap = mode.id === "yap", music = mode.id === "music", w = cleanWork(post.work?.[mode.id], mode), tune = music ? cleanSongHeard(body) : null, heard = cleanHeard({ ...body, clips: body.clips?.length ? body.clips : shared.clips });
      if ((tune || heard).seconds < 1) throw new Say("The clips could not be read", 422);
      // Which of these clips come from his B-roll library, and the shot each one is for.
      const mySaved = inCut(w.roll?.put, video?.source_parts?.length ? video.source_parts : [video?.source_path || ""], w.shots);
      const levels = (Array.isArray(body.loudness?.levels) ? body.loudness.levels : []).slice(0, 130).map((x: unknown) => Math.round(Number(x)) || 0);
      const pictures = (Array.isArray(body.stills) ? body.stills : []).slice(0, music ? 90 : 60).filter((s: any) => /^[A-Za-z0-9+/=]+$/.test(String(s?.image || "")));
      if (!pictures.length) throw new Say("The clips could not be seen", 422);
      const asks = (Array.isArray(post.asks) ? post.asks : []).filter((a: any) => a?.mode === mode.id && typeof a.text === "string" && (a.cut === undefined || a.cut === way)).slice(-20).map((a: any) => ({ part: String(a.part), text: a.text.slice(0, 400), at: String(a.at || "") }));
      // Another style of a song (`style` on a job without shots; `of` says which video, 0 the full one and 1 the Reel) is laid from the answer already paid for.
      // Only the same footage and song, with no change asked for since, can use that answer.
      const asked = tune ? styleOf(job.plan_snapshot.style) : undefined, of = tune ? (asked && [0, 1].includes(job.plan_snapshot.of) ? job.plan_snapshot.of : Math.min(own, 1)) : own, source = cutOf(shared, of).told ? cutOf(shared, of) : cutOf(shared, 0);
      const footage = tune ? [tune.seconds, ...tune.clips.map(c => `${c.seconds}:${c.spans.length}`)].join("|") : "", again = asked && source.told && source.footage === footage && !asks.some(a => a.at > String(source.at || "")) ? source.told : null;
      const known = cleanKnown((must(await admin.from("lab_docs").select("data").eq("collection", "room_brain").order("id").limit(400)) as any[]).map(r => r.data));
      const secret = must(await admin.from("app_secrets").select("value").eq("name", "anthropic").single()) as any;
      const client = new Anthropic({ apiKey: String(secret.value), timeout: 135_000, maxRetries: 0 });
      const before = Array.isArray(saved.rows) ? saved.rows : [], loud = levels.length > 1 ? { every: Number(body.loudness.every) || 1, levels } : null;
      const prompt = tune ? songPrompt(String(post.title || "").slice(0, 200), mode, w, asks, tune, pictures.length, saved.told || null, !!color?.look, of, mySaved) : yap ? yapPrompt({ title: String(post.title || "").slice(0, 200), mode, w, asks, heard, loud, pictures: pictures.length, before: saved.told || before, older: Array.isArray(saved.was) ? saved.was : [], ownLook: !!color?.look, last: saved.touches, saved: mySaved, ...(way ? { reel: String(shared.reels?.[way]?.name || post.title || "").slice(0, 200) } : {}) })
        : cutPrompt(String(post.title || "").slice(0, 200), mode, w, asks, heard, loud, pictures.length, before, !!color?.look, Array.isArray(saved.was) ? saved.was : [], way, saved.touches, mySaved);
      // A picture from a music video says its clip, and which take or piece of B-roll it shows.
      const takes = tune ? takesIn(tune) : [], rolls = tune ? rollsIn(tune) : [];
      const label = (s: any) => { const at = Number(s.at) || 0; if (!tune) return `${at.toFixed(1)}s`; const c = Number(s.clip) - 1, inside = (p: { clip: number; start: number; end: number }) => p.clip === c && at >= p.start - 0.6 && at <= p.end + 0.6, t = takes.findIndex(inside), l = rolls.findIndex(inside); return `Clip ${c + 1}, ${at.toFixed(1)}s${t >= 0 ? `, Take ${t + 1}` : l >= 0 ? `, Roll ${l + 1}` : ""}`; };
      const r = again ? null : await client.beta.messages.create({ model: "claude-opus-5-6", max_tokens: 20000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        system: [{ type: "text", text: systemFor(known, mode.id), cache_control: { type: "ephemeral" } }], output_config: { effort: "medium", format: { type: "json_schema", schema: tune ? SONG_SCHEMA : yap ? YAP_SCHEMA : CUT_SCHEMA } },
        messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...pictures.flatMap((s: any) => [{ type: "text" as const, text: label(s) }, { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: String(s.image) } }])] }] });
      if (r) console.log("[room-cut]", JSON.stringify({ in: r.usage.input_tokens, cached: r.usage.cache_read_input_tokens, out: r.usage.output_tokens, stop: r.stop_reason }));
      if (r && r.stop_reason !== "end_turn") throw new Say("The Director could not finish the cut");
      let answer: unknown = again; if (r) try { answer = JSON.parse(r.content.flatMap(b => b.type === "text" ? [b.text] : []).join("")); } catch { throw new Say("The Director's cut could not be read"); }
      const colors = w.made.look?.[w.picks.look ?? 0]?.colors || [];
      if (tune) {
        const told = cleanTold(answer, tune, w), at = new Date().toISOString(), extra = { room: job.plan_snapshot.room, ...(job.plan_snapshot.lyrics ? { lyrics: job.plan_snapshot.lyrics } : {}), ...(color ? { clipColor: color } : {}) };
        const make = (i: number) => { const { laid, plan } = planSong(told, tune, w, colors, !!color?.look, i, asked); return { next: { ...plan, ...extra }, cut: { rows: laid.rows, fx: plan.fx, told, footage, note: i === of ? told.note : told.reel.why, missing: i === of ? told.missing : "", checks: checkSong(told, laid, tune, w.song, i), unseen: [] as string[] } }; };
        const mine = make(of), reel = own ? null : make(1);
        if (!mine.next.rows.length) throw new Say("The Director found nothing to cut");
        must(await admin.from("director_render_jobs").update({ plan_snapshot: mine.next, updated_at: at }).eq("id", jobId).eq("status", "rendering"));
        // The Reel comes with the first full video. After that each of the two only changes when he asks about that one.
        const had = own ? null : must(await admin.from("director_render_jobs").select("id").eq("content_video_id", job.content_video_id).eq("version_index", 1).maybeSingle()) as any;
        await change(admin, job.content_video_id, old => ({ ...old, room: extra.room, cuts: { ...old.cuts, [way]: { ...mine.cut, at }, ...(reel && !had ? { 1: reel.cut } : {}) } }));
        if (reel && !had) must(await admin.from("director_render_jobs").insert({ content_video_id: job.content_video_id, version_index: 1, version_name: VIDEOS2[1].name, status: "queued", attempts: 0, updated_at: at, plan_snapshot: reel.next }));
        return reply({ ok: true, plan: mine.next });
      }
      const whole = yap ? planYap(answer, heard, mode, w, { colors, ownLook: !!color?.look, mute: w.cuss === "mute" }) : null;
      const plan = yap ? whole?.plan : planOf(answer, heard, mode, w, colors, !!color?.look, way);
      if (!plan) throw new Say("The Director found nothing to cut");
      // What he asked for since the last cut. Anything else that moved is flagged.
      const last = String(saved.at || ""), fresh = asks.filter((a: { at: string }) => a.at > last);
      const next = { ...plan, room: job.plan_snapshot.room, ...(color ? { clipColor: color } : {}) }, at = new Date().toISOString();
      must(await admin.from("director_render_jobs").update({ plan_snapshot: next, updated_at: at }).eq("id", jobId).eq("status", "rendering"));
      // He freestyles from an outline, so only a full script is checked word for word.
      const script = yap && w.form === "points" ? { ...w, lines: [] } : w;
      const mine = { rows: plan.rows, ...(whole ? { told: whole.told, name: whole.name, text: spoken(plan.rows, heard, w.cuss === "mute") } : {}), ...(before.length ? { was: saved.told || before } : {}), touches: plan.touches, note: plan.note, missing: plan.missing, unseen: unseen((answer as any).clips, plan.rows, w.shots, heard.clips.length), checks: [...checkCut(plan.rows, heard, mode, script, before, fresh), ...(way && yap ? [] : leftOut(mySaved, plan.rows, heard.clips, mode.parts[0].id))], at };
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
      const whose = await postOf(postId), music = modeOf(whose?.mode).id === "music", most = music ? MOST_SONG_CLIPS : MOST_CLIPS;
      if (!whose) throw new Say("That video was deleted.", 404);
      const there = must(await admin.storage.from("reels").list(folder, { limit: 200 })) as any[];
      if (!paths.every(p => there.some(o => `${folder}/${o.name}` === p && Number(o.metadata?.size) > 0))) throw new Say("A clip didn't arrive. Pick the same clips again.", 409);
      const old = must(await admin.from("content_videos").select("note,status,source_path,source_parts,updated_at").eq("id", videoId).maybeSingle()) as any;
      if (old && old.note !== note) throw new Say("Those clips aren't here anymore. Add them again.", 404);
      if (old?.status === "uploading") throw new Say("Your first clips are still uploading.", 409);
      const all = [...new Set([...(old ? old.source_parts?.length ? old.source_parts : [old.source_path] : []), ...paths])] as string[], now = new Date().toISOString();
      if (all.length > most) throw new Say(`A video can have up to ${most} clips.`, 400);
      if (old && (must(await admin.from("director_render_jobs").select("id").eq("content_video_id", videoId).limit(1)) as any[]).length) throw new Say("These clips are already being cut, so more can't be added.", 409);
      // One clip is used as it is. More are joined by the worker into a file of their own. A music video always keeps its clips apart.
      const apart = music || all.length > 1, put = { source_path: apart ? `${folder}/joined.mp4` : all[0], source_parts: apart ? all : null, status: "incoming", updated_at: now };
      if (!old) must(await admin.from("content_videos").insert({ id: videoId, kind: "reel", origin: "dropbox", source_type: "raw", title: String(body.title || "").slice(0, 200), note, ...put }));
      else if (!(must(await admin.from("content_videos").update(put).eq("id", videoId).eq("updated_at", old.updated_at).select("id")) as any[]).length) throw new Say("Something else was saving. Try again.", 409);
      return reply({ ok: true, n: all.length });
    }
    // A Reel from a yap has no clips of its own: it is one numbered cut of that yap's, and nothing else there is its to touch.
    const own = await postOf(postId), mode = modeOf(own?.mode), from = mode.id === "yap" ? cleanWork(own.work?.yap, mode).from : undefined, only = mode.id === "yap" ? from?.cut ?? 0 : null;
    const video = must(await admin.from("content_videos").select("id,note,status,director_plan,song_path,source_path,source_parts").eq("id", videoId).maybeSingle()) as any;
    if (!video || video.note !== `LAB room ${from?.post || postId}`) throw new Say("Those clips aren't here anymore. Add them again.", 404); // never a video from the current Lab
    const jobs = must(await admin.from("director_render_jobs").select("id,version_index,status,stage,output_path,completed_at").eq("content_video_id", videoId).order("version_index")) as any[], jobOf = (i: number) => jobs.find(j => Number(j.version_index) === i);

    const music = mode.id === "music", kinds: { name: string }[] = music ? [...VIDEOS2, { name: "Another style" }] : CUTS;
    // A song has one place for another style, made only when he asks (owner, 2027-01-01): `styled` says which style and of which of the two videos.
    const styled = (x: any) => { const style = styleOf(x?.style), of = Number(x?.of); return style && (of === 0 || of === 1) ? { style, of, name: `${SONG_STYLES.find(s => s.id === style)!.name}, ${of ? "Reel" : "full video"}` } : null; };
    /** Whether another style is laid from the answer already paid for. The same rule as in "cut": nothing asked for since, and an answer that says its footage. */
    const spare = (of: number) => { const plan = video.director_plan || {}, from = cutOf(plan, of).told ? cutOf(plan, of) : cutOf(plan, 0); return !!from.told && !!from.footage && video.song_path === cleanWork(own.work?.music, mode).song?.path && !(Array.isArray(own.asks) ? own.asks : []).some((a: any) => a?.mode === "music" && (a.cut === undefined || a.cut === 2) && String(a.at || "") > String(from.at || "")); };
    /** A music video that failed after its answer was paid for is made again from that answer, unless he changed the song. */
    const paid = async (i: number) => { const j = jobOf(i); if (!music || j?.status !== "failed" || video.song_path !== cleanWork(own.work?.music, mode).song?.path) return null; const old = (must(await admin.from("director_render_jobs").select("plan_snapshot").eq("id", j.id).maybeSingle()) as any)?.plan_snapshot; return old?.rows?.length ? old : null; };
    if (action === "start") {
      if (video.status === "uploading") throw new Say("Your clips are still uploading.", 409);
      // One cut he asks for by number is made again. Without a number: a Cinematic's first cut
      // (owner, 2027-01-01: one finished video, other styles only when he asks) or a song's videos, unless made or on their way, so a second tap never pays twice.
      const asked = only !== null ? only : body.cut === undefined ? null : Number(body.cut);
      if (only !== null && body.cut !== undefined && Number(body.cut) !== only) throw new Say("That cut belongs to another video.", 400);
      if (asked !== null && !kinds[asked]) throw new Say("That cut doesn't exist.", 400);
      const todo = kinds.map((_, i) => i).filter(i => { const s = jobOf(i)?.status; return !["queued", "rendering"].includes(s) && !(music && i === 1 && !jobOf(i)) && (asked === null ? s !== "completed" && (music ? i < 2 : !i) : i === asked); });
      if (!todo.length) return reply({ ok: true });
      const other = music && asked === 2 ? styled(body.style ? body : video.director_plan?.another) : null;
      if (music && asked === 2 && !other) throw new Say("Pick a style first.", 400);
      if (other && jobOf(other.of)?.status !== "completed") throw new Say("That video has to be finished first.", 409);
      const post = own;
      if (!post) throw new Say("That video was deleted.", 404);
      const w = cleanWork(post.work?.[mode.id], mode), reel = only ? video.director_plan?.reels?.[only] : null;
      if (music) {
        const needs = songNeeds(w.song), path = w.song?.path || ""; if (needs) throw new Say(needs, 400);
        const cut = path.lastIndexOf("/"), there = must(await admin.storage.from("reels").list(path.slice(0, cut), { limit: 200 })) as any[];
        if (!there.some(o => o.name === path.slice(cut + 1) && Number(o.metadata?.size) > 0)) throw new Say("Your song didn't arrive. Add it again.", 409);
        const parts = video.source_parts?.length ? video.source_parts : [video.source_path];
        if (parts.length > MOST_SONG_CLIPS) throw new Say(`A music video can have up to ${MOST_SONG_CLIPS} clips.`, 400);
        // The worker gets the song and every clip by itself. Nothing is ever saved under this joined name.
        must(await admin.from("content_videos").update({ song_path: path, source_parts: parts, source_path: `incoming/${videoId}/joined.mp4` }).eq("id", videoId));
      }
      if (mode.id === "yap" && !w.cuss) throw new Say("Say what to do with the cussing first.", 400);
      if (only && !reel) throw new Say("That Reel isn't in the yap anymore.", 409);
      // His color goes on the raw clips, so the Director sees the real picture. `grade` names the colored copy: a new color, a new copy.
      const lut = w.lut || "", color = colorOf(await doc("room_looks", "camera"), lut ? await doc("room_looks", lut) : null, lut);
      // The first time a Reel is made it uses the answer the yap already paid for. Once he asks for changes it is a cut of its own.
      const free = reel && !cutOf(video.director_plan, only!).at ? reel : null;
      await change(admin, videoId, ({ grade: _, ...rest }) => ({ ...rest, ...(other ? { another: { style: other.style, of: other.of } } : {}), ...(color ? { grade: { by: "room-color", parts: [color] } } : {}), ...(free ? { cuts: { ...rest.cuts, [only!]: { rows: free.plan.rows, told: free.told, touches: mark(free.plan.touches, [], "missed"), note: free.why, name: free.name, text: free.text || "" } } } : {}) }));
      const now = new Date().toISOString(), fresh = { status: "queued", attempts: 0, error: null, stage: null, stage_at: null, completed_at: null, updated_at: now, plan_snapshot: { ...(free ? free.plan : {}), room: postId, ...(other ? { style: other.style, of: other.of } : {}), ...(music && w.song?.words.trim() ? { lyrics: w.song.words } : {}), ...(color ? { clipColor: color } : {}) } };
      for (const i of todo) {
        const old = await paid(i); if (old && (!other || (old.style === other.style && old.size === (other.of ? "tall" : "wide")))) { must(await admin.from("director_render_jobs").update({ ...fresh, plan_snapshot: old }).eq("id", jobOf(i).id).eq("status", "failed")); continue; }
        if (jobOf(i)) must(await admin.from("director_render_jobs").update({ ...fresh, ...(other ? { version_name: other.name } : {}) }).eq("id", jobOf(i).id).in("status", ["completed", "failed"]));
        else must(await admin.from("director_render_jobs").insert({ content_video_id: videoId, version_index: i, version_name: other ? other.name : only === null ? kinds[i].name : reel ? String(reel.name).slice(0, 80) : YAP, ...fresh }));
      }
      return reply({ ok: true });
    }
    if (action === "touches") {
      const i = only ?? Number(body.cut), job = CUTS[i] && jobOf(i), plan = cutOf(video.director_plan || {}, i), off = (Array.isArray(body.off) ? body.off : []).slice(0, 60).map(String);
      if (job?.status !== "completed" || !(music ? plan.fx : plan.touches)) throw new Say("That cut isn't ready yet.", 409);
      const old = must(await admin.from("director_render_jobs").select("plan_snapshot").eq("id", job.id).maybeSingle()) as any;
      if (!old?.plan_snapshot?.rows?.length || !(music ? old.plan_snapshot.fx : old.plan_snapshot.touches)) throw new Say("That cut can't be changed this way. Ask for a change instead.", 409);
      // The saved cut goes back in line with its rows in it, so the worker is handed the same cut and nothing is asked or paid again.
      must(await admin.from("director_render_jobs").update({ status: "queued", attempts: 0, error: null, stage: null, stage_at: null, completed_at: null, updated_at: new Date().toISOString(), plan_snapshot: { ...old.plan_snapshot, ...(music ? { fx: songOff(old.plan_snapshot.fx, off) } : { touches: mark(old.plan_snapshot.touches, off, "off") }) } }).eq("id", job.id).eq("status", "completed"));
      await change(admin, videoId, now => ({ ...now, cuts: { ...now.cuts, [i]: { ...cutOf(now, i), ...(music ? { fx: songOff(cutOf(now, i).fx || plan.fx, off) } : { touches: mark(mark(cutOf(now, i).touches || plan.touches, off, "off"), [], "missed") }) } } }));
      return reply({ ok: true });
    }
    if (action === "status") {
      const reels = only === 0 && jobOf(0)?.status === "completed" ? video.director_plan?.reels || {} : {};
      return reply({ ok: true, ...(music ? { spare: [spare(0), spare(1)], another: styled(video.director_plan?.another) } : {}), reels: [1, 2].slice(0, MOST_REELS).flatMap(i => reels[i] ? [{ index: i, name: String(reels[i].name), why: String(reels[i].why || ""), seconds: Number(reels[i].seconds) || 0 }] : []), cuts: await Promise.all(kinds.map(async (_, i) => {
        const job = jobOf(i), plan = cutOf(video.director_plan || {}, i), state = !job ? "none" : job.status === "completed" ? "done" : job.status === "failed" ? "failed" : "working", done = state === "done";
        let url = "";
        if (job?.output_path) { const { data } = await admin.storage.from("director-renders").createSignedUrl(job.output_path, 3600); url = data?.signedUrl || ""; }
        if (only !== null && only !== i) return { state: "none" }; // another video's
        // Dozens of shots say little: a music video is told by the parts of the song.
        const rows = done && Array.isArray(plan.rows) ? plan.rows as any[] : [], told = music ? rows.reduce((l: any[], r) => { const x = l[l.length - 1]; if (x?.part === r.part && !r.why) x.seconds += r.end - r.start; else l.push({ part: r.part, seconds: r.end - r.start, why: r.why || "" }); return l; }, []) : rows.map(r => ({ part: r.part, seconds: r.end - r.start, why: r.why || "" }));
        return { ...(music ? { free: (i === 1 && !plan.at) || !!await paid(i) } : {}), ...(only !== null ? { name: String(plan.name || ""), text: done ? String(plan.text || "") : "", free: i > 0 && !plan.at } : {}), state, says: state !== "working" ? "" : job.status === "queued" ? "In line" : STAGE_TEXT[job.stage] || "Working on it", url, at: job?.completed_at || "", asked: done ? String(plan.at || "") : "", touches: !done ? [] : music ? songPlaced(plan.fx, Number(plan.rows?.[0]?.start) || 0) : placedOf(plan.touches), note: done ? String(plan.note || "") : "", missing: done ? String(plan.missing || "") : "",
          checks: done && Array.isArray(plan.checks) ? plan.checks : [], unseen: done && Array.isArray(plan.unseen) ? plan.unseen : [],
          rows: told };
      })) });
    }
    throw new Say("The Director doesn't know that one.", 400);
  } catch (e) {
    if (e instanceof Say) return reply({ error: e.message }, e.status);
    console.error("[room-cut]", e instanceof Anthropic.APIError ? JSON.stringify({ status: e.status, type: e.name }) : String((e as Error)?.message || JSON.stringify(e)).slice(0, 300));
    return reply({ error: "Something went wrong. Try again." }, 500);
  }
});
