// The scheduled Higgsfield runner's hands for ONE source-edit request (protocol v1).
//
// The runner is a Claude scheduled task: its database and Higgsfield access are connector tools, not code.
// This file runs the tested adapter (runVisualRequest) and stops whenever it needs one of those tools. It prints
// the exact call to make; the runner saves the tool's answer to the named file and runs the same command again.
// Answers are replayed in order, so every check, claim and price rule is the adapter's, never the task's judgment.
//
//   node --experimental-strip-types --no-warnings scripts/visual_runner.ts <request id> <new private folder> [--allow-submit]
//
// Production generation is locked until the provider enforces the exact approved credit ceiling.
// Even the legacy --allow-submit flag cannot enable it; paid-path tests use injected fake tools only.
// No secrets, no provider keys. Footage is cut in the private folder; only the chosen excerpt is uploaded.
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanWork, modeOf } from "../app/src/room/modes.ts";
import { beatKey } from "../supabase/functions/_shared/visualPlacement.ts";
import { runVisualRequest, type VisualRunnerPorts } from "../supabase/functions/_shared/visualRunnerAdapter.ts";
import type { VisualDoc } from "../supabase/functions/_shared/visualRunner.ts";

const PROJECT = "fdcaugbezpkwortcfeph";
const REELS = `https://${PROJECT}.supabase.co/storage/v1/object/public/reels/`;
const HERE = dirname(fileURLToPath(import.meta.url));
const ID = /^[A-Za-z0-9_-]{1,80}$/, VIDEO = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const obj = (x: unknown): VisualDoc => x && typeof x === "object" && !Array.isArray(x) ? x as VisualDoc : {};
const hash = (x: string | Buffer, how = "sha256") => createHash(how).update(x).digest("hex");

/** A plain reason he can read. The request keeps its status; nothing was submitted. */
export class Blocked extends Error {}
export type Need = { tool: string; args: Record<string, unknown>; save: string };
class Pause extends Error { need: Need; constructor(need: Need) { super("needs a tool"); this.need = need; } }

/** The rows of an execute_sql answer, with or without the connector's untrusted-data wrapper. */
export function rows(answer: string): VisualDoc[] {
  let text = answer.trim();
  try { const x = JSON.parse(text); if (Array.isArray(x)) return x; if (typeof x?.result === "string") text = x.result; } catch { /* plain text */ }
  const found = [...text.matchAll(/<untrusted-data-[^>]+>\s*(\[[\s\S]*?\])\s*<\/untrusted-data-/g)].pop()?.[1] ?? text;
  const list = JSON.parse(found); if (!Array.isArray(list)) throw new Error("Unreadable database answer");
  return list;
}
/** One jsonb document read as text, proven unchanged on its way here by the database's own fingerprint. */
export function sealed(answer: string): { text: string; md5: string } | null {
  const [row] = rows(answer); if (!row) return null;
  const text = String(row.t), md5 = String(row.m);
  if (hash(text, "md5") !== md5) throw new Error("The database answer was changed while saving it");
  return { text, md5 };
}
const quoted = (text: string) => { let tag = "vr"; while (text.includes(`$${tag}$`)) tag += "x"; return `$${tag}$${text}$${tag}$`; };
/** Changes the request only if the whole saved document is still the one that was read, and this text arrived intact. */
export function casSql(id: string, before: string, patch: VisualDoc): string {
  const text = JSON.stringify(patch);
  return `with p as (select ${quoted(text)}::text t) update public.lab_docs l set data = l.data || p.t::jsonb from p where l.collection = 'higgsfield' and l.id = '${id}' and md5(p.t) = '${hash(text, "md5")}' and md5(l.data::text) = '${before}' returning l.id`;
}
export function readQuote(answer: string, model: string): { ref: string; credits: number; balance: number } {
  const said = answer.match(/Cost preflight for (\S+): [\d.]+ credits \((\d+(?:\.\d+)?) exact\)\. No job submitted\. Videos quoted: 1\./);
  const ref = [...new Set([...answer.matchAll(/\bquote:[A-Za-z0-9_-]{8,}/g)].map(x => x[0]))], left = answer.match(/Workspace balance: (\d+(?:\.\d+)?) credits/);
  if (!said || said[1] !== model || ref.length !== 1 || !left) throw new Blocked("Higgsfield didn't give an exact price for this edit.");
  if (/adjust|coerc|clamp|ignored|unlim_choice/i.test(answer)) throw new Blocked("Higgsfield changed the request, so its price wasn't used.");
  return { ref: ref[0], credits: Number(said[2]), balance: Number(left[1]) };
}
/** jobs_wait: the one recorded job, in the compact table it prints. */
export function readJob(answer: string, jobId: string): { state: "working" | "failed" } | { state: "done"; url: string } {
  const line = answer.split("\n").find(x => x.trim().startsWith(`0,${jobId},`)); if (!line) throw new Error("Job not found");
  const status = line.trim().split(",")[2];
  if (status === "completed") {
    const url = line.match(/"?(https:\/\/[^",\s]+\.mp4)"?/)?.[1]; if (!url) throw new Error("Finished without a video");
    return { state: "done", url };
  }
  return { state: ["failed", "nsfw", "ip_detected", "canceled", "cancelled"].includes(status) ? "failed" : "working" };
}
/** The exact charge for one job: a single Editing Room spend inside its window, less its refund. Anything unclear is not guessed. */
export function readCharge(answer: string, from: number, to: number): number {
  const list = [...answer.matchAll(/^\s*"?(Videoshop[^",]*)"?,(-?\d+(?:\.\d+)?),(\w+),"([^"]+)"/gm)].map(x => ({ credits: Number(x[2]), action: x[3], at: Date.parse(x[4]) }));
  const spends = list.filter(x => x.action === "spend" && x.at >= from && x.at <= to);
  if (spends.length !== 1) throw new Error("The charge could not be matched to this job");
  const back = list.filter(x => x.action === "refund" && x.at >= spends[0].at);
  if (back.length > 1) throw new Error("More than one refund");
  return Math.max(0, -spends[0].credits - Math.abs(back[0]?.credits || 0));
}

const python = (script: string, args: string[]) => {
  try { return execFileSync("python3", [join(HERE, script), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 420_000 }); }
  catch (e) { throw Object.assign(new Error(script + " stopped"), { says: String((e as { stderr?: unknown }).stderr || "") }); }
};
const get = (url: string, to: string) => { if (!existsSync(to)) { execFileSync("curl", ["-sS", "--fail", "--proto", "=https", "-m", "400", "-o", to + ".part", url], { stdio: "ignore" }); renameSync(to + ".part", to); } };

export type Local = {
  /** Cuts the excerpt from his original. Same original, same bytes: that is how a later run proves nothing changed. */
  cut(path: string, start: number, seconds: number, dir: string): { file: string; sha256: string; seconds: number };
  put(file: string, url: string): void;
  look(url: string, dir: string): { file: string; sha256: string; seconds: number; width: number; height: number };
  angle(source: string, result: string): unknown;
};
export const local: Local = {
  cut(path, start, seconds, dir) {
    const src = join(dir, "original" + path.slice(path.lastIndexOf("."))), file = join(dir, "excerpt.mp4"), kept = join(dir, "receipt.json"), ask = ["--start", String(start), "--seconds", String(seconds)];
    get(REELS + path, src);
    try {
      if (!existsSync(kept)) writeFileSync(kept, python("director_visual_source.py", ["prepare", src, file, ...ask]), { mode: 0o600 });
      const r = JSON.parse(python("director_visual_source.py", ["verify", src, file, "--receipt", kept, ...ask]));
      const flat = execFileSync("python3", ["-c", "import sys; sys.path.insert(0, sys.argv[1]); import director_color as c; print(int(not c.about(sys.argv[4])[2] and c.flat(sys.argv[2], float(sys.argv[3]))))", HERE, file, String(seconds), src], { encoding: "utf8" }).trim();
      if (flat !== "0") throw new Blocked("This clip is flat camera footage (D-Log). It needs its color fixed before an AI edit.");
      return { file, sha256: r.sha256, seconds: r.seconds };
    } catch (e) { if (e instanceof Blocked) throw e; throw new Blocked("This clip can't be used for an AI edit yet. It has to be upright 9:16 in normal color, and the moment has to fit inside the video."); }
  },
  put(file, url) {
    const code = execFileSync("curl", ["-sS", "-m", "300", "-o", "/dev/null", "-w", "%{http_code}", "-X", "PUT", "-H", "Content-Type: video/mp4", "-H", "If-None-Match: *", "--data-binary", "@" + file, url], { encoding: "utf8" });
    if (code !== "200" && code !== "412") throw new Error("Upload refused: " + code);
  },
  look(url, dir) {
    const file = join(dir, "result.mp4"); get(url, file);
    const p = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", file], { encoding: "utf8" })), v = p.streams.find((s: { codec_type: string }) => s.codec_type === "video");
    execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-xerror", "-i", file, "-f", "null", "-"], { stdio: "ignore", timeout: 120_000 });
    return { file, sha256: hash(readFileSync(file)), seconds: Number(v.duration), width: v.width, height: v.height };
  },
  angle: (source, result) => JSON.parse(python("director_angle_screen.py", [source, result])),
};

type StepResult = { need: Need } | { outcome: string; why?: string };
/** Production entry point. The quote reference binds inputs, not a guaranteed maximum charge. */
export async function step(id: string, dir: string, allowSubmit = false): Promise<StepResult> {
  if (allowSubmit) return { outcome: "held", why: "Paid source edits are locked until Higgsfield enforces the approved credit limit. Nothing was charged." };
  return stepInternal(id, dir, false, local);
}

/** Offline test harness only. Never use against the scheduled task or live connectors. */
export async function simulateStep(id: string, dir: string, allowSubmit: boolean, on: Local): Promise<StepResult> {
  if (on === local) throw new Error("Simulation requires injected fake local tools");
  return stepInternal(id, dir, allowSubmit, on);
}

/** Runs until a tool is needed or the request is settled. */
async function stepInternal(id: string, dir: string, allowSubmit: boolean, on: Local): Promise<StepResult> {
  if (!ID.test(id)) throw new Error("Bad request id");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let n = 0, seen = "", upload = "", why = "", status = "", note: unknown, making = 0, etag = "", waiting: Pause | null = null;
  const slot = (kind: string, ext: string) => join(dir, `${String(++n).padStart(2, "0")}-${kind}.${ext}`);
  const keep = <T>(kind: string, make: () => T): T => { const f = slot(kind, "json"); if (!existsSync(f)) writeFileSync(f, JSON.stringify(make()), { mode: 0o600 }); return JSON.parse(readFileSync(f, "utf8")); };
  const ask = (kind: string, tool: string, args: Record<string, unknown>, once = false): string => {
    const save = slot(kind, "txt"); if (existsSync(save) && statSync(save).size) return readFileSync(save, "utf8");
    // A paid call is shown one time only. Coming back without its answer means it may have gone through.
    if (once) { if (existsSync(save + ".asked")) throw new Error("The paid call has no saved answer"); writeFileSync(save + ".asked", ""); }
    throw waiting = new Pause({ tool, args, save });
  };
  const sql = (kind: string, query: string) => ask(kind, "Supabase execute_sql", { project_id: PROJECT, query });
  const cut = (r: VisualDoc) => { if (!upload) throw new Error("Source not checked"); return on.cut(upload, Number(r.startSeconds), Number(r.duration), dir); };
  const p: VisualRunnerPorts = {
    async read() {
      const got = sealed(sql("read", `select data::text t, md5(data::text) m from public.lab_docs where collection = 'higgsfield' and id = '${id}'`));
      if (!got) return null;
      const d = JSON.parse(got.text); seen = got.md5; status = d.status; note = d.note; making = Date.parse(String(obj(d.visualClaim).at));
      return { ...d, id };
    },
    async cas(_before, patch) {
      const at = keep("saved-at", () => new Date().toISOString());
      return rows(sql("save", casSql(id, seen, { ...patch, note: "", updatedAt: at }))).length === 1;
    },
    async sourceMatches(r) {
      const post = String(r.roomPostId), video = String(r.uploadId);
      if (!ID.test(post) || !VIDEO.test(video)) throw new Blocked("This request doesn't name one of your uploads.");
      const got = sealed(sql("source", `select t, md5(t) m from (select jsonb_build_object('post', (select data from public.lab_docs where collection = 'room_posts' and id = '${post}'), 'path', v.source_path, 'etag', o.metadata->>'eTag', 'size', o.metadata->>'size')::text t from public.content_videos v left join storage.objects o on o.bucket_id = 'reels' and o.name = v.source_path where v.id = '${video}') x`));
      const s = got ? JSON.parse(got.text) : {}, project = obj(s.post);
      if (!project.work || project.mode !== "cinematic") throw new Blocked("This project was changed or deleted.");
      const w = cleanWork(obj(project.work).cinematic, modeOf("cinematic")), shot = w.shots[Number(r.beatIndex)];
      if (w.clips?.id !== video || !shot || shot.locked || beatKey(shot) !== r.beatKey) throw new Blocked("This part of the script or its footage changed. Ask for a new price.");
      if (!["mp4", "mov", "m4v"].some(x => s.path === `incoming/${video}/source.${x}`) || !s.etag || !(Number(s.size) > 0)) throw new Blocked("Your clips are still being joined. The price comes after that.");
      if (etag && etag !== s.etag) throw new Blocked("Your footage was replaced. Ask for a new price.");
      upload = s.path; etag = s.etag; return true;
    },
    async prepare(r) {
      const x = cut(r), given = ask("upload", "Higgsfield media_upload", { filename: `lab-${hash(id).slice(0, 12)}.mp4`, content_type: "video/mp4" });
      const url = given.match(/https:\/\/upload\.higgsfield\.ai\/[^'"\s]+/)?.[0], mediaId = given.match(UUID)?.[0];
      if (!url || !mediaId || !url.includes(mediaId)) throw new Error("No upload link");
      keep("sent", () => { on.put(x.file, url); return x.sha256; });
      if (!ask("confirm", "Higgsfield media_confirm", { type: "video", media_id: mediaId }).includes(`${mediaId} (uploaded)`)) throw new Error("Upload not confirmed");
      return { sha256: x.sha256, seconds: x.seconds, mediaId, uploadId: String(r.uploadId), startSeconds: Number(r.startSeconds) };
    },
    async sourceVerified(r, q) {
      if (cut(r).sha256 !== q.sourceSha256) throw new Blocked("The footage no longer matches the clip you were priced for. Ask for a new price.");
      return true;
    },
    async quote(r, mediaId) {
      const params = { model: r.modelHint, ...obj(r.modelParamsHint), prompt: r.ask, medias: [{ value: mediaId, role: "video_references" }], use_unlim: false, use_free_gens: false, count: 1 };
      // The words go to Higgsfield as a checked file, so nothing is retyped on the way.
      const text = JSON.stringify({ params }), sum = hash(text), file = `/home/user/vr/${sum.slice(0, 16)}.json`;
      const put = ask("words", "Higgsfield sandbox_exec", { command: `mkdir -p /home/user/vr && cat > ${file}.new <<'VISUAL_RUNNER_END'\n${text}\nVISUAL_RUNNER_END\ntruncate -s -1 ${file}.new && echo '${sum}  ${file}.new' | sha256sum -c && mv ${file}.new ${file} && echo WORDS_READY_${sum.slice(0, 16)}` });
      if (!put.includes("WORDS_READY_" + sum.slice(0, 16)) || !put.includes("exit code: 0")) throw new Error("The words did not arrive intact");
      const said = ask("price", "Higgsfield estimate_video_cost", { params: { ref: `sandbox:${file}#/params` } });
      if (!said.includes(`sandbox:${file}#/params:`)) throw new Error("The price was for something else");
      const q = readQuote(said, String(r.modelHint)), at = keep("priced-at", () => Date.now());
      if (r.status === "approved" && q.balance < q.credits) throw new Blocked(`Not enough credits: ${q.credits} needed, ${q.balance} left.`);
      ref = q.ref;
      // Higgsfield shows no expiry, so a price is only ever good for the contract's 24-hour maximum.
      return { quoteId: hash(q.ref), credits: q.credits, at: new Date(at).toISOString(), expiresAt: new Date(at + 24 * 3600_000).toISOString(), model: String(r.modelHint), params: obj(r.modelParamsHint), mediaId, prompt: String(r.ask), sourceSeconds: Number(r.duration) };
    },
    async submit(_r, q, most) {
      if (!allowSubmit) throw new Error("Submitting is off");
      if (!ref || hash(ref) !== q.quoteId || q.credits > most) throw new Error("Not the approved price");
      const jobs = [...new Set(ask("submit", "Higgsfield generate_video", { params: { ref } }, true).match(UUID) || [])];
      if (jobs.length !== 1) throw new Error("No single job in the answer");
      return { jobId: jobs[0] };
    },
    async poll(jobId) {
      const job = readJob(ask("job", "Higgsfield jobs_wait", { jobs: [{ index: 0, job_id: jobId }], timeout_seconds: 15 }), jobId);
      if (job.state === "working") return { state: "working" };
      const chargedCredits = readCharge(ask("charge", "Higgsfield transactions", { size: 50 }), making - 60_000, making + 15 * 60_000);
      return job.state === "done" ? { state: "done", url: job.url, chargedCredits } : { state: "failed", chargedCredits };
    },
    async inspect(_job, url, source) {
      const { file, ...seen } = on.look(url, dir);
      if (source.kind !== "angle") return { url, ...seen };
      // Rebuild the same excerpt to compare. If it can't be proven the same, report no check instead of a wrong one.
      let same: { file: string; sha256: string } | null = null;
      try { await p.sourceMatches({ ...doc!, id }); same = cut(doc!); } catch (e) { if (e instanceof Pause) throw e; }
      return { url, ...seen, ...(same?.sha256 === source.sourceSha256 ? { angleScreen: on.angle(same.file, file) as never } : {}) };
    },
    now: () => keep("now", () => Date.now()),
    claimId: () => keep("claim", () => randomUUID()),
  };
  let ref = "", doc: VisualDoc | null = null;
  const readDoc = p.read; p.read = async x => doc = await readDoc(x);
  let outcome: string;
  try {
    // Look first: while submitting is off, an approved request must not reach a claim.
    const peek = join(dir, "00-look.txt");
    if (!allowSubmit) {
      const first = existsSync(peek) ? sealed(readFileSync(peek, "utf8")) : (() => { throw new Pause({ tool: "Supabase execute_sql", args: { project_id: PROJECT, query: `select data::text t, md5(data::text) m from public.lab_docs where collection = 'higgsfield' and id = '${id}'` }, save: peek }); })();
      if (first && JSON.parse(first.text).status === "approved") return { outcome: "held", why: "Making source edits is switched off. Nothing was charged." };
    }
    outcome = await runVisualRequest(id, p);
    // The adapter treats any stop around the paid call as "may have gone through", so ours is read here instead.
    const paused = waiting as Pause | null; if (paused) return { need: paused.need };
  } catch (e) {
    if (e instanceof Pause) return { need: e.need };
    if (!(e instanceof Blocked)) return { outcome: status === "making" ? "reconcile" : "stopped", why: (e as Error).message };
    outcome = "blocked"; why = e.message;
  }
  // Tell him why, once, on the request itself. Its status and approval don't change.
  if (outcome === "blocked" && why && ["suggested", "approved"].includes(status) && note !== why) {
    try { const at = keep("note-at", () => new Date().toISOString()); sql("note", casSql(id, seen, { note: why, updatedAt: at })); }
    catch (e) { if (e instanceof Pause) return { need: e.need }; throw e; }
  }
  return why ? { outcome, why } : { outcome };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [id, dir, ...flags] = process.argv.slice(2);
  if (!id || !dir || flags.some(f => f !== "--allow-submit")) { console.error("Usage: visual_runner.ts <request id> <new private folder> [--allow-submit]"); process.exit(2); }
  console.log(JSON.stringify(await step(id, resolve(dir), flags.includes("--allow-submit")), null, 1));
}

