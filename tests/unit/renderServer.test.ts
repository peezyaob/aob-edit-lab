// Runs the real aob-director-render function with a pretend database, storage and sign-in. Nothing live is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

type Row = Record<string, any>;
const V = "11111111-1111-4111-8111-111111111111", V2 = "22222222-2222-4222-8222-222222222222";
const J = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
const db: { jobs: Row[]; videos: Row[]; files: Set<string>; admin: boolean; user: boolean; onRead?: () => void; cards: Row[]; brands: Row[]; down: string } = { jobs: [], videos: [], files: new Set(), admin: true, user: true, cards: [], brands: [], down: "" };

function table(name: string) {
  const rows = () => name === "director_render_jobs" ? db.jobs : name === "content_videos" ? db.videos : name === "lab_docs" ? [...db.cards.map(c => ({ collection: "videos", "data->upload->>id": V, data: c })), { collection: "profile", id: "brands", data: { list: db.brands } }] : [];
  const tests: ((r: Row) => boolean)[] = []; let patch: Row | null = null, max = Infinity;
  const run = () => {
    const hit = rows().filter(r => tests.every(t => t(r))).slice(0, max);
    if (patch) hit.forEach(r => Object.assign(r, patch)); 
    const data = hit.map(r => ({ ...r }));
    if (!patch) db.onRead?.();
    return data;
  };
  const q: any = {
    select: () => q, order: () => q, limit: (n: number) => (max = n, q), update: (p: Row) => (patch = p, q),
    eq: (k: string, v: any) => (tests.push(r => r[k] === v), q), lt: (k: string, v: any) => (tests.push(r => r[k] < v), q), gte: (k: string, v: any) => (tests.push(r => r[k] >= v), q),
    maybeSingle: async () => { const data = run()[0] || null; return data?.collection && data.collection === db.down ? { data: null, error: { message: "timed out" } } : { data, error: null }; },
    then: (ok: any, bad: any) => Promise.resolve({ data: run(), error: null }).then(ok, bad),
  };
  return q;
}
(globalThis as any).__client = () => ({
  from: table,
  rpc: async () => ({ data: db.admin, error: null }),
  auth: { getUser: async () => ({ data: { user: db.user ? { id: "u", email: "test@example.test" } : null }, error: null }) },
  storage: { from: () => ({
    list: async (dir: string, { search }: Row) => ({ data: db.files.has(`${dir}/${search}`) ? [{ name: search }] : [], error: null }),
    createSignedUrl: async (path: string) => path.startsWith("director") || db.files.has(path) ? { data: { signedUrl: "https://x.test/" + path }, error: null } : { data: null, error: new Error("Object not found") },
    createSignedUploadUrl: async (path: string) => ({ data: { signedUrl: "https://x.test/up/" + path }, error: null }),
  }) },
});
const env: Row = { SUPABASE_URL: "https://x.test", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon", DIRECTOR_WORKER_KEY: "w".repeat(40) };
let handler: (r: Request) => Promise<Response>;
(globalThis as any).Deno = { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h; } };
const module = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({ resolve: (spec, ctx, next) => spec.startsWith("jsr:") ? module("export const createClient = (...a) => globalThis.__client(...a)")
  : spec.startsWith("npm:jose") ? module("export const createRemoteJWKSet = () => 0; export const jwtVerify = async () => { throw new Error('no') }") : next(spec, ctx) });
await import("../../supabase/functions/aob-director-render/index.ts");
const quiet = async <T>(f: () => Promise<T>) => { const e = console.error; console.error = () => {}; try { return await f(); } finally { console.error = e; } };
const call = async (body: Row, token = "owner") => { const r = await handler(new Request("https://x.test", { method: "POST", headers: token ? { authorization: "Bearer " + token } : {}, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) } as Row; };

const done = { audio: { analyzedAt: "2026-12-20T00:00:00Z" } }, src = `incoming/${V}/source.mp4`;
function reset(job: Row = {}, plan: unknown = done, files = [src]) {
  db.jobs = [{ id: J(1), content_video_id: V, version_index: 0, status: "failed", error: "ffmpeg timed out after 900s", attempts: 3, plan_snapshot: { name: "A" }, created_at: "2026-12-20T00:00:00Z", updated_at: "2026-12-20T01:00:00Z", ...job }];
  db.videos = [{ id: V, source_path: src, source_parts: null, song_path: null, director_plan: plan }];
  db.files = new Set(files); db.admin = db.user = true; db.onRead = undefined;
}
const retry = () => call({ action: "owner-retry", contentVideoId: V, jobId: J(1) });

test("a failed render goes back in line once, with the same plan", async () => {
  reset();
  const check = await call({ action: "owner-check", contentVideoId: V });
  assert.equal(check.canRetry, true); assert.equal(check.jobs[0].retry, true); assert.equal(check.jobs[0].plan_snapshot, undefined);
  assert.equal(db.jobs[0].status, "failed", "checking changes nothing");
  assert.equal((await retry()).status, 200);
  assert.equal(db.jobs[0].status, "queued"); assert.equal(db.jobs[0].attempts, 0); assert.deepEqual(db.jobs[0].plan_snapshot, { name: "A" });
  assert.equal((await retry()).status, 409, "a second tap is refused");
});
test("a render that changed between the check and the write is left alone", async () => {
  reset();
  let reads = 0; db.onRead = () => { if (++reads === 2) Object.assign(db.jobs[0], { status: "rendering" }); };
  assert.equal((await retry()).status, 409); assert.equal(db.jobs[0].status, "rendering");
});
test("retry refuses anything unsafe", async () => {
  for (const [job, plan, files, why] of [
    [{ status: "rendering" }, done, [src], /already/], [{ status: "completed" }, done, [src], /finished/], [{ error: "Removed by owner." }, done, [src], /on purpose/],
    [{}, done, [], /no longer in storage/], [{}, { audio: { analyzed: true } }, [src], /paid AI/],
  ] as [Row, unknown, string[], RegExp][]) {
    reset(job, plan, files); const before = { ...db.jobs[0] }, r = await retry();
    assert.equal(r.status, 409); assert.match(r.error, why); assert.deepEqual(db.jobs[0], before);
  }
  reset({}, { audio: { analyzed: true, note: "No source audio detected." } }); assert.equal((await retry()).status, 200, "silent footage costs nothing to look at again");
  const two = [`incoming/${V}/part-01.mp4`, `incoming/${V}/part-02.mp4`];
  reset({}, done, two); db.videos[0].source_parts = two; assert.equal((await retry()).status, 200, "clips that were never joined still count");
  reset({}, done, [`incoming/${V}/part-01.mp4`]); Object.assign(db.videos[0], { source_parts: [`incoming/${V}/part-01.mp4`], song_path: `incoming/${V}/song.mp3` }); assert.equal((await retry()).status, 409, "a missing song stops it");
});
test("retry looks for the same file the worker will be given", async () => {
  const claim = () => quiet(() => call({ action: "claim" }, env.DIRECTOR_WORKER_KEY)), one = [`incoming/${V}/part-01.mp4`], two = [...one, `incoming/${V}/part-02.mp4`];
  // One clip is never joined, so without the original there is nothing to open.
  reset({}, done, one); db.videos[0].source_parts = one; assert.equal((await retry()).status, 409);
  // A match grade renders from a graded copy, built from the clips. The plain join alone is not enough.
  const graded = { ...done, grade: { parts: [{ lut: 1 }] } };
  reset({}, graded, [src]); db.videos[0].source_parts = two; assert.equal((await retry()).status, 409);
  reset({}, graded, two); db.videos[0].source_parts = two; assert.equal((await retry()).status, 200);
  const r = await claim(); assert.equal(r.jobs.length, 1); assert.equal(r.jobs[0].source.join.parts.length, 2);
});
test("the Lab's own page is allowed to call it", async () => {
  const r = await handler(new Request("https://x.test", { method: "OPTIONS" })), allowed = r.headers.get("access-control-allow-headers")!.split(/,\s*/);
  for (const h of ["authorization", "x-client-info", "apikey", "content-type"]) assert.ok(allowed.includes(h), h);
});
test("only the signed-in Lab owner gets in", async () => {
  reset(); assert.equal((await call({ action: "owner-check", contentVideoId: V }, "")).status, 401);
  db.user = false; assert.equal((await retry()).status, 401);
  reset(); db.admin = false; assert.equal((await retry()).status, 403); assert.equal(db.jobs[0].status, "failed");
  reset(); assert.equal((await call({ action: "owner-retry", contentVideoId: V2, jobId: J(1) })).status, 404);
  assert.equal((await call({ action: "claim" })).status, 401, "a sign-in still can't act as the worker");
});
test("one clip that can't be opened does not take the other claimed renders with it", async () => {
  reset({ status: "queued", attempts: 0 });
  db.jobs.push({ ...db.jobs[0], id: J(2), content_video_id: V2 }); db.videos.push({ id: V2, source_path: `incoming/${V2}/source.mp4` }); // its file is missing
  const r = await quiet(() => call({ action: "claim" }, env.DIRECTOR_WORKER_KEY));
  assert.equal(r.status, 200); assert.deepEqual(r.jobs.map((j: Row) => j.id), [J(1)]);
  assert.equal(db.jobs[1].status, "rendering"); assert.match(db.jobs[1].error, /open the saved clip/);
});
test("only a client's commercial brings colors to the renderer, and never AOB's", async () => {
  const claim = async (card: Row | null, brands: Row[] = [], down = "") => {
    reset({ status: "queued", attempts: 0 }); db.cards = card ? [card] : []; db.brands = brands; db.down = down;
    const r = await quiet(() => call({ action: "claim", limit: 1 }, "w".repeat(40))); db.cards = []; db.brands = []; db.down = "";
    assert.equal(r.status, 200, r.error); assert.equal(r.jobs.length, 1); return r.jobs[0].source;
  };
  const client = { projectType: "commercial", brandId: "b1" }, plain = { accent: "#D9D9D9", main: "#444444", text: "#FFFFFF" };
  for (const card of [null, {}, { projectType: "commercial" }, { projectType: "commercial", brandId: "aob" }, { projectType: "video", brandId: "b1" }])
    assert.equal("palette" in await claim(card), false, "AOB's own renders are sent exactly as before");
  assert.deepEqual((await claim(client, [{ id: "b1", name: "Corner Bakery", colors: { accent: "#2e9bff", main: "0b3", bg: "#000000" } }])).palette, { accent: "#2E9BFF", main: "#00BB33", text: "#FFFFFF" });
  assert.deepEqual((await claim(client, [{ id: "b1", name: "Corner Bakery", colors: { accent: "gold;drawbox" } }])).palette, plain, "a bad code never reaches the renderer");
  assert.deepEqual((await claim(client)).palette, plain, "a client with no saved brand"); assert.deepEqual((await claim(client, [], "profile")).palette, plain, "brands that can't be read");
});
