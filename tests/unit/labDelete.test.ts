// Runs the real lab-delete function with a pretend database, storage and sign-in. Nothing live is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

type Row = Record<string, any>;
const V = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
let db: Record<string, Row[]> = {}, files: Record<string, Set<string>> = {}, user = true;

function reset() {
  user = true;
  db = {
    lab_admins: [{ email: "owner@example.com" }],
    lab_docs: [{ collection: "videos", id: "card1", data: { engineId: V } }, { collection: "cuts", id: "card1", data: {} }, { collection: "scripts", id: "card1", data: {} }, { collection: "videos", id: "card2", data: { engineId: OTHER } }],
    content_videos: [{ id: V, status: "done", source_path: `incoming/${V}/source.mp4` }, { id: OTHER, status: "done", source_path: `incoming/${OTHER}/source.mp4` }],
    content_queue: [], director_fx_jobs: [],
    director_render_jobs: [{ id: "a", content_video_id: V, status: "completed" }, { id: "b", content_video_id: V, status: "queued" }, { id: "c", content_video_id: OTHER, status: "queued" }],
  };
  files = {
    reels: new Set([`incoming/${V}/source.mp4`, `versions/${V}/lab/view.mp4`, `personal/${V}/edit.mp4`, `incoming/${OTHER}/source.mp4`]),
    "director-renders": new Set([`director-outputs/${V}/a.mp4`, `director-outputs/${V}/resolve.fcpxml`, `fx-outputs/${V}/x.mp4`, `director-outputs/${OTHER}/c.mp4`]),
  };
}

function table(name: string) {
  const tests: ((r: Row) => boolean)[] = []; let patch: Row | null = null, del = false;
  const run = () => {
    const hit = db[name].filter(r => tests.every(t => t(r)));
    if (del) db[name] = db[name].filter(r => !hit.includes(r));
    if (patch) hit.forEach(r => Object.assign(r, patch));
    return hit.map(r => ({ ...r }));
  };
  const q: any = {
    select: () => q, update: (p: Row) => (patch = p, q), delete: () => (del = true, q),
    eq: (k: string, v: any) => (tests.push(r => r[k] === v), q), ilike: (k: string, v: any) => (tests.push(r => r[k] === v), q),
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (ok: any, bad: any) => Promise.resolve({ data: run(), error: null }).then(ok, bad),
  };
  return q;
}
const bucket = (b: string) => ({
  list: async (p: string) => {
    const seen = new Map<string, Row>();
    for (const f of files[b]) if (f.startsWith(p + "/")) { const [head, ...rest] = f.slice(p.length + 1).split("/"); seen.set(head, { name: head, id: rest.length ? null : f }); }
    return { data: [...seen.values()], error: null };
  },
  remove: async (l: string[]) => { l.forEach(f => files[b].delete(f)); return { error: null }; },
});
(globalThis as any).__labDelete = () => ({ from: table, storage: { from: bucket }, auth: { getUser: async () => ({ data: { user: user ? { email: "owner@example.com" } : null }, error: null }) } });

let handler: (r: Request) => Promise<Response>;
(globalThis as any).Deno = { env: { get: () => "x" }, serve: (h: any) => { handler = h; } };
registerHooks({
  resolve: (s, c, next) => s.startsWith("jsr:@supabase/supabase-js") ? { url: "data:text/javascript,export const createClient=()=>globalThis.__labDelete()", shortCircuit: true } : next(s, c),
});
await import("../../supabase/functions/lab-delete/index.ts");
const del = async (cardId = "card1") => { const r = await handler(new Request("https://x.test", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ cardId }) })); return { status: r.status, body: await r.json() }; };

test("Delete removes the clip, the edits and the Director's private copies, and nothing of another video", async () => {
  reset();
  const r = await del();
  assert.deepEqual(r, { status: 200, body: { ok: true, removed: 6 } });
  assert.deepEqual([...files.reels], [`incoming/${OTHER}/source.mp4`]);
  assert.deepEqual([...files["director-renders"]], [`director-outputs/${OTHER}/c.mp4`]);
  assert.deepEqual(db.lab_docs.map(d => d.collection + "/" + d.id), ["scripts/card1", "videos/card2"]);
  assert.deepEqual(db.director_render_jobs.map(j => j.status), ["completed", "failed", "queued"]);
  assert.equal(db.director_render_jobs[1].error, "Removed by owner.");
});

test("Delete waits while a version or an effect is being made, and changes nothing", async () => {
  for (const [t, status] of [["director_render_jobs", "rendering"], ["director_fx_jobs", "running"]]) {
    reset(); db[t].push({ id: "z", content_video_id: V, status });
    const before = JSON.stringify([db, [...files.reels], [...files["director-renders"]]]);
    const r = await del();
    assert.equal(r.status, 400); assert.match(r.body.error, /being made right now/);
    assert.equal(JSON.stringify([db, [...files.reels], [...files["director-renders"]]]), before);
  }
});

test("Scheduled posts and a missing sign-in still stop a delete", async () => {
  reset(); db.content_queue.push({ video_id: V, status: "scheduled" });
  assert.equal((await del()).status, 400); assert.equal(files["director-renders"].size, 4);
  reset(); user = false;
  assert.equal((await del()).status, 401); assert.equal(files.reels.size, 4);
});
