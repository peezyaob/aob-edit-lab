// Runs the real room-cut function with a pretend database, storage and sign-in: putting raw clips on a video. Nothing live is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

type Row = Record<string, any>;
const V = "11111111-1111-4111-8111-111111111111", clip = (n: number, ext = "mov") => `incoming/${V}/part-${String(n).padStart(16, "a")}.${ext}`;
const db: { videos: Row[]; jobs: Row[]; files: string[]; owner: boolean; post: Row } = { videos: [], jobs: [], files: [], owner: true, post: { mode: "cinematic" } };
function table(name: string) {
  const rows = () => name === "content_videos" ? db.videos : name === "director_render_jobs" ? db.jobs : [{ collection: "room_posts", id: "p1", data: db.post }];
  const tests: ((r: Row) => boolean)[] = []; let patch: Row | null = null;
  const run = () => { const hit = rows().filter(r => tests.every(t => t(r))); if (patch) hit.forEach(r => Object.assign(r, patch)); return hit.map(r => ({ ...r })); };
  const q: any = { select: () => q, order: () => q, limit: () => q, update: (p: Row) => (patch = p, q), insert: async (r: Row) => (rows().push(r), { data: null, error: null }),
    eq: (k: string, v: any) => (tests.push(r => r[k] === v), q), maybeSingle: async () => ({ data: run()[0] || null, error: null }), then: (ok: any, bad: any) => Promise.resolve({ data: run(), error: null }).then(ok, bad) };
  return q;
}
(globalThis as any).__room = () => ({ from: table, rpc: async () => ({ data: db.owner, error: null }), auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) },
  storage: { from: () => ({ list: async (dir: string) => ({ data: db.files.filter(f => f.startsWith(dir + "/")).map(f => ({ name: f.slice(dir.length + 1), metadata: { size: 9 } })), error: null }) }) } });
let handler: (r: Request) => Promise<Response>;
(globalThis as any).Deno = { env: { get: () => "x" }, serve: (h: typeof handler) => { handler = h; } };
const module = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({ resolve: (spec, ctx, next) => spec.startsWith("jsr:") ? module("export const createClient = (...a) => globalThis.__room(...a)") : spec.startsWith("npm:@anthropic") ? module("export default class { static APIError = class {} }") : next(spec, ctx) });
await import("../../supabase/functions/room-cut/index.ts");
const send = async (paths: string[], postId = "p1") => { const r = await handler(new Request("https://x.test", { method: "POST", headers: { authorization: "Bearer owner" }, body: JSON.stringify({ action: "clips", postId, videoId: V, title: "Test", paths }) })); return { status: r.status, ...await r.json() as Row }; };
const reset = () => { db.videos = []; db.jobs = []; db.files = []; db.owner = true; db.post = { mode: "cinematic" }; };

test("one clip makes the video, and more join it in order", async () => {
  reset(); db.files = [1, 2, 3].map(n => clip(n));
  assert.equal((await send([clip(1)])).n, 1); assert.equal(db.videos[0].source_path, clip(1)); assert.equal(db.videos[0].source_parts, null); assert.equal(db.videos[0].note, "LAB room p1");
  assert.equal((await send([clip(2), clip(3)])).n, 3); assert.deepEqual(db.videos[0].source_parts, [clip(1), clip(2), clip(3)]); assert.equal(db.videos[0].source_path, `incoming/${V}/joined.mp4`);
  assert.equal((await send([clip(2), clip(3)])).n, 3, "saying it twice adds nothing"); assert.equal(db.videos.length, 1);
});
test("thirty clips fit and thirty-one don't", async () => {
  reset(); db.files = Array.from({ length: 31 }, (_, i) => clip(i + 1));
  assert.equal((await send(db.files.slice(0, 30))).n, 30); const no = await send([db.files[30]]); assert.equal(no.status, 400); assert.equal(db.videos[0].source_parts.length, 30);
});
test("clips that aren't there, aren't his or belong elsewhere are refused", async () => {
  reset(); db.files = [clip(1)];
  assert.equal((await send([clip(2)])).status, 409); assert.equal((await send(["incoming/other/source.mp4"])).status, 400); assert.equal((await send([])).status, 400); assert.equal(db.videos.length, 0);
  await send([clip(1)]); db.videos[0].note = "LAB room p2"; assert.equal((await send([clip(1)])).status, 404); db.owner = false; assert.equal((await send([clip(1)])).status, 403);
});
test("nothing is added once a cut has started", async () => {
  reset(); db.files = [clip(1), clip(2)]; await send([clip(1)]); db.jobs = [{ id: "j", content_video_id: V }];
  assert.equal((await send([clip(2)])).status, 409); assert.equal(db.videos[0].source_parts, null);
});

const status = async () => { const r = await handler(new Request("https://x.test", { method: "POST", headers: { authorization: "Bearer owner" }, body: JSON.stringify({ action: "status", postId: "p1", videoId: V }) })); assert.equal(r.status, 200); return await r.json() as Row; };
const caption = { version: 1, duration: 5, cues: [{ start: 1, end: 2, text: "Sample caption" }] };
const stamp = "2026-12-30T00:00:00.000Z";

test("visual status exposes caption protection only for an exact completed Cinematic render", async () => {
  reset(); db.videos = [{ id: V, note: "LAB room p1", director_plan: { cuts: { 0: { rows: [] } } } }];
  db.jobs = [{ id: "sample-job", content_video_id: V, version_index: 0, status: "completed", completed_at: stamp, plan_snapshot: { visualRows: [], roomCaptionMap: { at: stamp, map: caption } } }];
  assert.deepEqual((await status()).cuts[0].captionMap, caption);
  db.jobs[0].completed_at = "2026-12-30T00:00:01.000Z";
  assert.equal((await status()).cuts[0].captionMap, null, "stale report is never reused");
  db.jobs[0].completed_at = stamp; db.jobs[0].status = "rendering";
  assert.equal((await status()).cuts[0].captionMap, null, "a working cut cannot offer a protection map");
});
test("Yap keeps its own full cut and Reel recommendations, not Cinematic visual placement", async () => {
  reset(); db.post = { mode: "yap", work: { yap: {} } };
  db.videos = [{ id: V, note: "LAB room p1", director_plan: { cuts: { 0: { name: "Sample talk", text: "Sample words", at: stamp } }, reels: { 1: { name: "Sample Reel", why: "Sample reason", seconds: 12 } } } }];
  db.jobs = [0,1].map(i => ({ id: "sample-"+i, content_video_id: V, version_index: i, status: "completed", completed_at: stamp, plan_snapshot: { visualRows: [{ part: "sample" }], roomCaptionMap: { at: stamp, map: caption } } }));
  const r = await status();
  assert.equal(r.cuts[0].text, "Sample words");
  assert.equal(r.cuts[0].captionMap, null);
  assert.deepEqual(r.cuts[0].visualRows, []);
  assert.equal(r.cuts[1].state, "none");
  assert.deepEqual(r.reels, [{ index: 1, name: "Sample Reel", why: "Sample reason", seconds: 12 }]);
});
