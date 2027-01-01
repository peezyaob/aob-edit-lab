import { roomCaptionMap } from "../_shared/roomCaptions.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";
import { retryVerdict, wentQuiet } from "./retry.ts";
import { clientColors } from "../_shared/brands.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// The Lab backend lives in peezyaob/aob-edit-lab (moved from aob-dispute, owner 2026-12-19).
// Used for the GitHub backup workflow's sign-in and as the label inside job leases.
const REPOSITORY = "peezyaob/aob-edit-lab";
const ALLOWED_REFS = new Set([
  "refs/heads/feature/ai-director-editor-handoff",
  "refs/heads/main",
]);
const jwks = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

type WorkerAuth = { kind: "oidc" } | { kind: "worker" } | { kind: "lease"; jobId: string };
// Cloud render worker (owner, 2026-12-18): a long random key stored only in the Supabase
// secret DIRECTOR_WORKER_KEY and on the worker. Unset = this login is off.
const WORKER_KEY = Deno.env.get("DIRECTOR_WORKER_KEY") || "";
async function sameSecret(a: string, b: string): Promise<boolean> {
  // Compare HMAC digests so the check takes the same time whatever the input.
  const key = await crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const [x, y] = await Promise.all([a, b].map((v) => crypto.subtle.sign("HMAC", key, new TextEncoder().encode(v))));
  const ua = new Uint8Array(x), ub = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= ua[i] ^ ub[i];
  return diff === 0;
}
const WORKER_ACTIONS = new Set(["claim", "preflight", "fx-claim"]);
async function leaseKey() {
  return await crypto.subtle.importKey("raw", new TextEncoder().encode(SERVICE_ROLE),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
function b64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromB64url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}
async function issueLease(jobId: string) {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({
    aud: "aob-director-render", repo: REPOSITORY, jobId, exp: Math.floor(Date.now() / 1000) + 2 * 60 * 60,
  })));
  const signature = await crypto.subtle.sign("HMAC", await leaseKey(), new TextEncoder().encode(payload));
  return payload + "." + b64url(new Uint8Array(signature));
}
async function verifyLease(token: string, jobId: string): Promise<boolean> {
  try {
    const [payloadPart, signaturePart] = token.split(".");
    if (!payloadPart || !signaturePart) return false;
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(payloadPart)));
    const valid = await crypto.subtle.verify("HMAC", await leaseKey(), fromB64url(signaturePart), new TextEncoder().encode(payloadPart));
    return valid && payload.aud === "aob-director-render" && payload.repo === REPOSITORY &&
      payload.jobId === jobId && Number(payload.exp) > Math.floor(Date.now() / 1000);
  } catch { return false; }
}
async function authorized(req: Request, action: string, jobId: string): Promise<WorkerAuth | null> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: "https://token.actions.githubusercontent.com",
      audience: "aob-director-render",
    });
    const expectedWorkflow = `${REPOSITORY}/.github/workflows/director-renderer.yml@${String(payload.ref || "")}`;
    if (payload.repository === REPOSITORY &&
      typeof payload.ref === "string" && ALLOWED_REFS.has(payload.ref) &&
      (payload.event_name === "workflow_dispatch" || payload.event_name === "schedule") &&
      payload.workflow_ref === expectedWorkflow) {
      return action === "claim" || action === "preflight" ? { kind: "oidc" } : null;
    }
  } catch { /* try the cloud worker key, then the job-scoped lease, below */ }
  if (WORKER_KEY.length >= 32 && WORKER_ACTIONS.has(action) && await sameSecret(token, WORKER_KEY)) {
    return { kind: "worker" };
  }
  if ((action === "complete" || action === "fail" || action === "stage" || action === "audio-refine" || action === "fx-complete" || action === "fx-fail") && await verifyLease(token, jobId)) {
    return { kind: "lease", jobId };
  }
  return null;
}

function matchGrade(plan: unknown): Record<string, unknown> | null {
  const grade = plan && typeof plan === "object" ? (plan as Record<string, unknown>).grade : null;
  if (!grade || typeof grade !== "object") return null;
  const parts = (grade as Record<string, unknown>).parts;
  return Array.isArray(parts) && parts.some((p) => p && typeof p === "object") ? grade as Record<string, unknown> : null;
}

async function shortHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).slice(0, 5).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function reelExists(admin: any, path: string): Promise<boolean> {
  const slash = path.lastIndexOf("/");
  const { data, error } = await admin.storage.from("reels").list(path.slice(0, slash), { search: path.slice(slash + 1), limit: 5 });
  if (error) throw error;
  return (data || []).some((o: any) => o.name === path.slice(slash + 1));
}

// The file a render reads: the original (or joined) clip, or its graded copy when the plan has a match grade.
async function readPathOf(sourcePath: string, parts: string[], grade: Record<string, unknown> | null): Promise<string> {
  return grade && parts.length > 0
    ? `${sourcePath.slice(0, sourcePath.lastIndexOf("/"))}/graded-${await shortHash(JSON.stringify(grade))}.mp4` : sourcePath;
}

// The Lab's Health screen (Studio 3): the signed-in owner, checked exactly like aob-ai-director does.
// owner-check reads one video's renders and says which failed ones may go again; owner-retry puts one back
// in line. Nothing here calls the AI Director, and only a job that is still failed can change.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function ownerAction(req: Request, action: string, body: Record<string, unknown>): Promise<Response> {
  const header = req.headers.get("authorization") || "", token = header.replace(/^Bearer\s+/i, "");
  if (!token || token === header) return json({ error: "Sign in required" }, 401);
  const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: header } }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData?.user?.id || !userData.user.email) return json({ error: "Session is not valid" }, 401);
  const { data: isLabAdmin, error: gateError } = await userClient.rpc("is_lab_admin");
  if (gateError || isLabAdmin !== true) return json({ error: "This account is not authorized for AOB Edit Lab" }, 403);

  const contentVideoId = String(body.contentVideoId || ""), jobId = String(body.jobId || "");
  if (!UUID.test(contentVideoId)) return json({ error: "A valid uploaded video reference is required" }, 400);
  if (action === "owner-retry" && !UUID.test(jobId)) return json({ error: "A valid render reference is required" }, 400);
  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const { data: video, error: videoError } = await admin.from("content_videos")
      .select("id,source_path,source_parts,song_path,director_plan").eq("id", contentVideoId).maybeSingle();
    if (videoError) throw videoError;
    const sourcePath = String(video?.source_path || "");
    // Only clips that came through the Edit Lab's own upload, as in render-status.
    if (!video || !["mp4", "mov", "m4v"].some((ext) => sourcePath === `incoming/${contentVideoId}/source.${ext}`)) return json({ error: "That Edit Lab upload was not found" }, 404);
    const { data: jobs, error: jobsError } = await admin.from("director_render_jobs")
      .select("id,version_index,status,error,attempts,plan_snapshot,created_at,updated_at").eq("content_video_id", contentVideoId).order("version_index");
    if (jobsError) throw jobsError;
    let footage = false;
    if ((jobs || []).some((j: any) => j.status === "failed")) {
      // The same file claim opens, or everything it needs to build that file again.
      const parts: string[] = Array.isArray(video.source_parts) ? video.source_parts.map(String) : [], song = String(video.song_path || "");
      footage = await reelExists(admin, await readPathOf(sourcePath, parts, matchGrade(video.director_plan)));
      if (!footage && (parts.length > 1 || (song && parts.length > 0))) {
        const wanted = [...parts, ...(song ? [song] : [])];
        footage = (await Promise.all(wanted.map((path) => reelExists(admin, path)))).every(Boolean);
      }
    }
    const facts = { footage, plan: video.director_plan };
    if (action === "owner-check") {
      return json({ ok: true, canRetry: true, jobs: (jobs || []).map((j: any) => ({
        id: j.id, version_index: j.version_index, status: j.status, attempts: j.attempts, created_at: j.created_at, updated_at: j.updated_at, ...retryVerdict(j, facts),
      })) });
    }
    const job = (jobs || []).find((j: any) => j.id === jobId);
    if (!job) return json({ error: "That render was not found" }, 404);
    const verdict = retryVerdict(job, facts);
    if (!verdict.retry) return json({ error: verdict.why }, 409);
    // The status and the time it was read are both checked again here, so two taps can't start two renders.
    const { data: requeued, error: queueError } = await admin.from("director_render_jobs").update({
      status: "queued", attempts: 0, error: null, completed_at: null, stage: null, stage_at: null, updated_at: new Date().toISOString(),
    }).eq("id", jobId).eq("status", "failed").eq("updated_at", job.updated_at).select("id").maybeSingle();
    if (queueError) throw queueError;
    if (!requeued) return json({ error: "This version changed a moment ago. Check again." }, 409);
    return json({ ok: true, queued: true });
  } catch (error) {
    console.error("director render owner action:", error);
    return json({ error: "The render queue did not answer. Try again." }, 500);
  }
}

const STAGES = new Set(["waiting", "analyzing", "transcribing", "directing", "effects", "cutting", "rendering", "uploading"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("object required");
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }

  const action = String(body.action || "");
  if (action === "owner-check" || action === "owner-retry") return await ownerAction(req, action, body);
  const jobId = String(body.jobId || "");
  const auth = await authorized(req, action, jobId);
  if (!auth) return json({ error: "unauthorized" }, 401);
  if ((action === "claim" || action === "fx-claim") && auth.kind !== "oidc" && auth.kind !== "worker") {
    return json({ error: "Worker authorization required to claim jobs" }, 403);
  }
  if ((action === "complete" || action === "fail" || action === "stage" || action === "audio-refine" || action === "fx-complete" || action === "fx-fail") &&
    (auth.kind !== "lease" || auth.jobId !== jobId)) {
    return json({ error: "job-scoped worker lease required" }, 403);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  try {
    if (action === "preflight") {
      // Read-only health check: never claims, updates, downloads, or renders a job.
      const [queued, rendering, completed, failed, sourceBucket, outputBucket, fxConfirmed] = await Promise.all([
        admin.from("director_render_jobs").select("id", { count: "exact", head: true }).eq("status", "queued"),
        admin.from("director_render_jobs").select("id", { count: "exact", head: true }).eq("status", "rendering"),
        admin.from("director_render_jobs").select("id", { count: "exact", head: true }).eq("status", "completed"),
        admin.from("director_render_jobs").select("id", { count: "exact", head: true }).eq("status", "failed"),
        admin.storage.getBucket("reels"),
        admin.storage.getBucket("director-renders"),
        admin.from("director_fx_jobs").select("id", { count: "exact", head: true }).eq("status", "confirmed"),
      ]);
      const queryError = [queued, rendering, completed, failed].find((result) => result.error)?.error;
      if (queryError) throw queryError;
      const bucketError = sourceBucket.error || outputBucket.error;
      if (bucketError) throw bucketError;
      return json({
        ok: true,
        mode: "preflight",
        readOnly: true,
        queue: {
          queued: queued.count || 0,
          rendering: rendering.count || 0,
          completed: completed.count || 0,
          failed: failed.count || 0,
          fxConfirmed: fxConfirmed.count || 0,
        },
        buckets: { source: !!sourceBucket.data, output: !!outputBucket.data },
      });
    }

    if (action === "claim") {
      const staleBefore = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
      const { error: retryError } = await admin.from("director_render_jobs")
        .update({ status: "queued", updated_at: new Date().toISOString(), error: "Previous worker lease expired; retrying." })
        .eq("status", "rendering").lt("attempts", 3).lt("updated_at", staleBefore);
      if (retryError) throw retryError;
      const { error: exhaustError } = await admin.from("director_render_jobs")
        .update({ status: "failed", updated_at: new Date().toISOString(), error: "Worker lease expired after the retry limit." })
        .eq("status", "rendering").gte("attempts", 3).lt("updated_at", staleBefore);
      if (exhaustError) throw exhaustError;
      // A worker that was reporting in every minute and stopped: take its render back now, not after three hours.
      const { data: held, error: heldError } = await admin.from("director_render_jobs")
        .select("id,status,attempts,stage_at,updated_at").eq("status", "rendering");
      if (heldError) throw heldError;
      for (const row of (held || []).filter((r: any) => wentQuiet(r, Date.now()))) {
        const again = Number(row.attempts || 0) < 3;
        const { error: quietError } = await admin.from("director_render_jobs").update({
          status: again ? "queued" : "failed", updated_at: new Date().toISOString(), stage: null, stage_at: null,
          error: again ? "Previous worker lease expired; retrying." : "Worker lease expired after the retry limit.",
        }).eq("id", row.id).eq("status", "rendering").eq("updated_at", row.updated_at); // a check-in just now wins
        if (quietError) throw quietError;
      }
      const { data: queued, error } = await admin
        .from("director_render_jobs")
        .select("id,content_video_id,version_index,version_name,plan_snapshot,attempts")
        .eq("status", "queued")
        .lt("attempts", 3)
        .order("created_at", { ascending: true })
        // The cloud worker asks for one at a time (owner, 2026-12-22): each lease lasts two hours from
        // its claim, so versions waiting behind a slow encode would otherwise expire. Default stays 3.
        .limit(Math.min(3, Math.max(1, Math.floor(Number(body.limit)) || 3)));
      if (error) throw error;

      const jobs = [];
      for (const job of queued || []) {
        const { data: claimed, error: claimError } = await admin
          .from("director_render_jobs")
          .update({ status: "rendering", attempts: Number(job.attempts || 0) + 1, updated_at: new Date().toISOString(), error: null, stage: "waiting", stage_at: new Date().toISOString() })
          .eq("id", job.id)
          .eq("status", "queued")
          .select("id,content_video_id,version_index,version_name,plan_snapshot")
          .maybeSingle();
        if (claimError) throw claimError;
        if (!claimed) continue;

        // One clip that can't be opened must not cost the others: they are already marked rendering, and
        // an error here would leave them all waiting three hours for a worker that never got them.
        try {
        const { data: video, error: videoError } = await admin
          .from("content_videos")
          .select("id,source_path,source_parts,song_path,title,kind,director_plan")
          .eq("id", claimed.content_video_id)
          .maybeSingle();
        if (videoError) throw videoError;
        if (!video?.source_path || video.source_path.endsWith("/")) {
          await admin.from("director_render_jobs").update({
            status: "failed", error: "A single source video file is required for Director rendering.", updated_at: new Date().toISOString(),
          }).eq("id", claimed.id).eq("status", "rendering");
          continue;
        }

        // Several clips in one upload (owner, 2026-12-19): until the worker has joined them into
        // source_path, hand it each part in order plus a one-time slot for the joined file.
        const parts: string[] = Array.isArray(video.source_parts) ? video.source_parts.map(String) : [];
        // Music videos (owner, 2026-12-19): the song plus 1 to 10 clips. The worker lines the clips up
        // with the song and saves the cut, with the song as its sound, to source_path.
        const songPath = typeof video.song_path === "string" && video.song_path ? video.song_path : "";
        // Match grade (owner, 2026-12-21): a grade learned from Higgsfield-graded stills lives in the
        // plan as `grade`. The worker builds a graded copy beside the original join; source_path and the
        // uploaded clips are never overwritten. A changed grade gets a new copy (the name carries its hash).
        const grade = matchGrade((video as Record<string, unknown>).director_plan);
        const readPath = await readPathOf(video.source_path, parts, grade);
        let join: { parts: string[]; uploadUrl: string; song?: string; grade?: unknown } | null = null;
        if ((parts.length > 1 || (songPath && parts.length > 0)) && !(await reelExists(admin, readPath))) {
          const urls: string[] = [];
          for (const part of parts) {
            const { data: signed, error: partError } = await admin.storage.from("reels").createSignedUrl(part, 7200);
            if (partError || !signed?.signedUrl) throw partError || new Error("Could not sign an uploaded clip");
            urls.push(signed.signedUrl);
          }
          const { data: slot, error: slotError } = await admin.storage.from("reels").createSignedUploadUrl(readPath, { upsert: true });
          if (slotError || !slot?.signedUrl) throw slotError || new Error("Could not create the joined clip upload URL");
          join = { parts: urls, uploadUrl: slot.signedUrl, ...(grade ? { grade } : {}) };
          if (songPath) {
            const { data: song, error: songError } = await admin.storage.from("reels").createSignedUrl(songPath, 7200);
            if (songError || !song?.signedUrl) throw songError || new Error("Could not sign the uploaded song");
            join.song = song.signedUrl;
          }
        }
        // His typed lyrics (the Lab card's `lyrics`) become the captions, timed to the song.
        // A client's commercial also gets the client's colors, read fresh for every render (2026-12-23).
        const readCard = () => admin.from("lab_docs").select("data").eq("collection", "videos").eq("data->upload->>id", video.id).limit(1).maybeSingle();
        let found = await readCard();
        if (found.error) found = await readCard();
        if (found.error) console.error("director render claim: the Lab card could not be read, so AOB's colors are used", claimed.id, found.error.message);
        const card = found.data?.data;
        const lyrics = songPath ? String((card as Record<string, unknown> | undefined)?.lyrics || "").slice(0, 6000) : "";
        let palette = clientColors(card, null);
        if (palette) {
          const { data: brands, error: brandsError } = await admin.from("lab_docs").select("data").eq("collection", "profile").eq("id", "brands").maybeSingle();
          if (brandsError) console.error("director render claim: the brands could not be read, so plain colors are used", claimed.id, brandsError.message);
          else palette = clientColors(card, brands?.data);
        }
        const { data: source, error: sourceError } = join
          ? { data: { signedUrl: "" }, error: null }
          : await admin.storage.from("reels").createSignedUrl(readPath, 7200);
        if (sourceError || (!join && !source?.signedUrl)) throw sourceError || new Error("Could not sign source video");
        const outputPath = `director-outputs/${claimed.content_video_id}/${claimed.id}.mp4`;
        const { data: upload, error: uploadError } = await admin.storage.from("director-renders").createSignedUploadUrl(outputPath, { upsert: true });
        if (uploadError || !upload?.signedUrl) throw uploadError || new Error("Could not create output upload URL");

        // DaVinci Resolve timeline (optional finishing): one per video, made with treatment 1.
        let resolve: { path: string; uploadUrl: string } | null = null;
        if (Number(claimed.version_index) === 0) {
          const resolvePath = `director-outputs/${claimed.content_video_id}/resolve.fcpxml`;
          const { data: r } = await admin.storage.from("director-renders").createSignedUploadUrl(resolvePath, { upsert: true });
          if (r?.signedUrl) resolve = { path: resolvePath, uploadUrl: r.signedUrl };
        }
        jobs.push({
          ...claimed,
          source: { url: source?.signedUrl || null, title: video.title, kind: video.kind, ...(join ? { join } : {}), ...(palette ? { palette } : {}),
            ...(songPath ? { music: true, ...(lyrics ? { lyrics } : {}) } : {}), ...(grade && parts.length > 0 ? { graded: true } : {}) },
          output: { path: outputPath, uploadUrl: upload.signedUrl, resolve },
          workerToken: await issueLease(claimed.id),
        });
        } catch (prepareError) {
          console.error("director render claim:", claimed.id, prepareError);
          await admin.from("director_render_jobs").update({ error: "Could not open the saved clip for rendering." })
            .eq("id", claimed.id).eq("status", "rendering");
        }
      }
      return json({ jobs });
    }

    if (action === "audio-refine") {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/aob-ai-director`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${SERVICE_ROLE}`,
          "apikey": SERVICE_ROLE,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...body, action: "audio-refine" }),
      });
      const payload = await response.json().catch(() => ({ error: "Audio refinement returned an invalid response" }));
      return json(payload, response.status);
    }

    // Paid cinematic effects (owner, 2026-12-18): only jobs he confirmed at a shown price.
    if (action === "fx-claim") {
      const { data: rows, error } = await admin.from("director_fx_jobs")
        .select("id,content_video_id,provider,model,seconds,prompt,quote_usd,start_seconds")
        .eq("status", "confirmed").order("confirmed_at", { ascending: true }).limit(2);
      if (error) throw error;
      const jobs = [];
      for (const row of rows || []) {
        const { data: claimed } = await admin.from("director_fx_jobs")
          .update({ status: "running", updated_at: new Date().toISOString() })
          .eq("id", row.id).eq("status", "confirmed").select("id").maybeSingle();
        if (!claimed) continue;
        const { data: video } = await admin.from("content_videos").select("source_path").eq("id", row.content_video_id).maybeSingle();
        const { data: src } = video?.source_path
          ? await admin.storage.from("reels").createSignedUrl(video.source_path, 7200) : { data: null };
        const outputPath = `fx-outputs/${row.content_video_id}/${row.id}.mp4`;
        const { data: up, error: upError } = await admin.storage.from("director-renders").createSignedUploadUrl(outputPath, { upsert: true });
        if (upError || !up?.signedUrl || !src?.signedUrl) {
          await admin.from("director_fx_jobs").update({ status: "failed", error: "Could not open the clip or the output slot.", updated_at: new Date().toISOString() }).eq("id", row.id);
          continue;
        }
        jobs.push({ ...row, source: { url: src.signedUrl }, output: { path: outputPath, uploadUrl: up.signedUrl },
          workerToken: await issueLease(row.id) });
      }
      return json({ jobs });
    }

    if (action === "fx-complete" || action === "fx-fail") {
      const id = String(body.jobId || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "valid jobId required" }, 400);
      const { data: row } = await admin.from("director_fx_jobs").select("id,content_video_id,status").eq("id", id).maybeSingle();
      if (!row || row.status !== "running") return json({ error: "effect is not running" }, 409);
      if (action === "fx-fail") {
        // A failed paid call is not retried automatically: he decides whether to pay again.
        await admin.from("director_fx_jobs").update({ status: "failed", error: String(body.error || "Effect failed").slice(0, 500),
          ...(body.providerTask ? { provider_task: String(body.providerTask).slice(0, 120) } : {}), // so a paid result can be found again
          charged: body.charged === true, updated_at: new Date().toISOString() }).eq("id", id);
        return json({ ok: true });
      }
      const expected = `fx-outputs/${row.content_video_id}/${row.id}.mp4`;
      if (body.outputPath !== expected) return json({ error: "output path mismatch" }, 400);
      await admin.from("director_fx_jobs").update({ status: "completed", output_path: expected, charged: true,
        provider_task: String(body.providerTask || "").slice(0, 120), completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString() }).eq("id", id);
      return json({ ok: true, outputPath: expected });
    }

    if (action === "stage") {
      // Progress only: which step this render is on. Also counts as a heartbeat for the lease.
      const stage = String(body.stage || "");
      if (!STAGES.has(stage)) return json({ error: "unknown stage" }, 400);
      const now = new Date().toISOString();
      const { error } = await admin.from("director_render_jobs")
        // `beat`: still on the same step. Only the time it was last heard from moves.
        .update(body.beat === true ? { updated_at: now } : { stage, stage_at: now, updated_at: now }).eq("id", jobId).eq("status", "rendering");
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === "complete" || action === "fail") {
      const id = String(body.jobId || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "valid jobId required" }, 400);
      const { data: job, error: readError } = await admin
        .from("director_render_jobs")
        .select("id,content_video_id,status,attempts,plan_snapshot")
        .eq("id", id)
        .maybeSingle();
      if (readError) throw readError;
      if (!job || job.status !== "rendering") return json({ error: "job is not currently rendering" }, 409);

      if (action === "fail") {
        const message = String(body.error || "Render failed").slice(0, 500);
        const { error } = await admin.from("director_render_jobs")
          .update({ status: Number(job.attempts || 0) < 3 ? "queued" : "failed", error: message, updated_at: new Date().toISOString(), stage: null, stage_at: null })
          .eq("id", id).eq("status", "rendering");
        if (error) throw error;
        return json({ ok: true });
      }

      const expectedPath = `director-outputs/${job.content_video_id}/${job.id}.mp4`;
      if (body.outputPath !== expectedPath) return json({ error: "output path mismatch" }, 400);
      const { data: files, error: listError } = await admin.storage.from("director-renders")
        .list(`director-outputs/${job.content_video_id}`, { search: `${job.id}.mp4`, limit: 5 });
      if (listError) throw listError;
      if (!(files || []).some((f) => f.name === `${job.id}.mp4`)) return json({ error: "render output is not present in storage" }, 409);
      // Store the caption report only with this successful room render. An old worker or
      // an unsafe clock clears a previous report, rather than inheriting stale captions.
      const snapshot = job.plan_snapshot || {}, now = new Date().toISOString();
      const { roomCaptionMap: _oldMap, ...plan } = snapshot;
      const captionMap = plan.room ? roomCaptionMap(body.captionMap) : null;
      const { error } = await admin.from("director_render_jobs").update({
        ...(plan.room ? { plan_snapshot: { ...plan, ...(captionMap ? { roomCaptionMap: { at: now, map: captionMap } } : {}) } } : {}),
        status: "completed", output_path: expectedPath, output_url: null,
        error: null, completed_at: now, updated_at: now, stage: null, stage_at: null,
      }).eq("id", id).eq("status", "rendering").eq("attempts", job.attempts);
      if (error) throw error;
      return json({ ok: true, outputPath: expectedPath });
    }

    return json({ error: "action must be preflight, claim, stage, complete, fail, fx-claim, fx-complete or fx-fail" }, 400);
  } catch (error) {
    console.error("director render worker:", error);
    return json({ error: String(error).slice(0, 400) }, 500);
  }
});
