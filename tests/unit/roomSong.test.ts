// Runs the real room-cut function on a music video, with a pretend database, storage, sign-in and Director. Nothing live is called or paid.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { registerHooks } from "node:module";

type Row = Record<string, any>;
const V = "11111111-1111-4111-8111-111111111111", SONG = "incoming/22222222-2222-4222-8222-222222222222/song-aaaaaaaaaaaaaaaa.mp3", clip = (n: number) => `incoming/${V}/part-${String(n).padStart(16, "a")}.mov`;
const uid = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;
const db: { videos: Row[]; jobs: Row[]; docs: Row[]; files: string[] } = { videos: [], jobs: [], docs: [], files: [] }; let asked: Row[] = [];
function table(name: string) {
  const rows = () => name === "content_videos" ? db.videos : name === "director_render_jobs" ? db.jobs : name === "app_secrets" ? [{ name: "anthropic", value: "x" }] : db.docs, tests: ((r: Row) => boolean)[] = []; let patch: Row | null = null;
  const run = () => { const hit = rows().filter(r => tests.every(t => t(r))); if (patch) hit.forEach(r => Object.assign(r, structuredClone(patch))); return structuredClone(hit); }, one = async () => ({ data: run()[0] || null, error: null });
  const q: any = { select: () => q, order: () => q, limit: () => q, update: (p: Row) => (patch = p, q), insert: async (r: Row) => (rows().push({ ...(name === "director_render_jobs" ? { id: uid(db.jobs.length + 1) } : {}), ...structuredClone(r) }), { data: null, error: null }),
    eq: (k: string, v: any) => (tests.push(r => r[k] === v), q), is: (k: string) => (tests.push(r => r[k] == null), q), in: (k: string, v: any[]) => (tests.push(r => v.includes(r[k])), q), maybeSingle: one, single: one, then: (ok: any, bad: any) => Promise.resolve({ data: run(), error: null }).then(ok, bad) };
  return q;
}
(globalThis as any).__room = () => ({ from: table, rpc: async () => ({ data: true, error: null }), auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) },
  storage: { from: () => ({ createSignedUrl: async (p: string) => ({ data: { signedUrl: "https://x.test/" + p } }), list: async (dir: string) => ({ data: db.files.filter(f => f.startsWith(dir + "/")).map(f => ({ name: f.slice(dir.length + 1), metadata: { size: 9 } })), error: null }) }) } });
const ANSWER = { drop: 8, sections: [{ bar: 1, part: "title", pace: "steady", takes: [], away: "lots", why: "" }, { bar: 5, part: "verse1", pace: "steady", takes: [1, 2], away: "some", why: "" }, { bar: 13, part: "hook", pace: "fast", takes: [2, 1], away: "some", why: "" }], rolls: [], hard: [1], reel: { bar: 13, until: 18, why: "It hits." }, look: "dark", effects: [{ effect: "whip", at: 16, word: "", why: "The hook lands." }, { effect: "grain", at: 0, word: "", why: "" }], note: "Made.", missing: "" };
(globalThis as any).__ask = async (r: Row) => { asked.push(r); return { stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: JSON.stringify(ANSWER) }] }; };
let handler: (r: Request) => Promise<Response>;
(globalThis as any).Deno = { env: { get: () => "x" }, serve: (h: typeof handler) => { handler = h; } };
const module = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({ resolve: (spec, ctx, next) => spec.startsWith("jsr:") ? module("export const createClient = (...a) => globalThis.__room(...a)") : spec.startsWith("npm:@anthropic") ? module("export default class { static APIError = class {}; beta = { messages: { create: r => globalThis.__ask(r) } } }") : next(spec, ctx) });
await import("../../supabase/functions/room-cut/index.ts");
const post = async (body: Row, token = "owner") => { const r = await handler(new Request("https://x.test", { method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify(body) })); return { code: r.status, ...await r.json() as Row }; };
const mine = (action: string, x: Row = {}) => post({ action, postId: "p1", videoId: V, ...x });
const pass = (jobId: string) => { const b = Buffer.from(JSON.stringify({ aud: "aob-director-render", repo: "peezyaob/aob-edit-lab", jobId, exp: Date.now() / 1000 + 60 })).toString("base64url"); return b + "." + createHmac("sha256", "x").update(b).digest("base64url"); };
const beats = Array.from({ length: 96 }, (_, i) => i / 2), HEARD = { song: { seconds: 48, beats, bars: beats.filter((_, i) => i % 4 === 0), energy: [], drops: [8], lines: [{ text: "Made up words", cues: [{ start: 9, end: 10, text: "Made up words" }] }], heard: [] },
  clips: [{ seconds: 50, fps: 24, tall: false, spans: [{ start: 1, end: 49, at: 0 }] }, { seconds: 50, fps: 24, tall: false, spans: [{ start: 1, end: 49, at: 0 }] }, { seconds: 20, fps: 60, tall: false, spans: [] }], stills: [{ clip: 1, at: 12, image: "aaaa" }, { clip: 3, at: 2, image: "aaaa" }] };
/** The worker takes a job and asks for its cut. */
const cut = async (i: number) => { const j = db.jobs.find(j => j.version_index === i)!; j.status = "rendering"; return post({ action: "cut", jobId: j.id, ...HEARD }, pass(j.id)); };
const job = (i: number) => db.jobs.find(j => j.version_index === i)!, song = (x: Row) => { const s = db.docs[0].data.work.music.song; Object.assign(s, x); };
async function ready(n = 3) {
  asked = []; db.videos = []; db.jobs = []; db.files = [SONG, ...Array.from({ length: n }, (_, i) => clip(i + 1))];
  db.docs = [{ collection: "room_posts", id: "p1", data: { title: "Test", mode: "music", asks: [], work: { music: { song: { path: SONG, name: "a.mp3", artist: "Test Artist", title: "Test song", words: "Made up words", show: "all" } } } } }];
  return mine("clips", { title: "Test", paths: db.files.slice(1) });
}

test("a music video keeps its clips apart, and holds forty", async () => {
  assert.equal((await ready(1)).n, 1); assert.deepEqual(db.videos[0].source_parts, [clip(1)]); assert.equal(db.videos[0].source_path, `incoming/${V}/joined.mp4`);
  assert.equal((await ready(40)).n, 40); assert.equal((await ready(41)).code, 400);
});
test("nothing starts until the song, its names and its lyrics are there", async () => {
  await ready(); song({ artist: "" }); assert.match((await mine("start")).error, /artist/); song({ artist: "A", words: "" }); assert.match((await mine("start")).error, /lyrics/);
  song({ words: "x" }); db.files = db.files.slice(1); assert.equal((await mine("start")).code, 409); assert.equal(db.jobs.length, 0); assert.equal(asked.length, 0);
});
test("one answer makes the full video and its Reel, and a second tap pays nothing", async () => {
  await ready(); assert.equal((await mine("start")).ok, true); assert.equal((await mine("start")).ok, true);
  assert.equal(db.jobs.length, 1); assert.equal(db.jobs[0].version_name, "Full video"); assert.equal(db.videos[0].song_path, SONG); assert.equal(db.jobs[0].plan_snapshot.lyrics, "Made up words");
  const r = await cut(0); assert.equal(r.code, 200, r.error); assert.equal(asked.length, 1); assert.equal(r.plan.size, "wide"); assert.equal(r.plan.rows[0].start, 0); assert.equal(r.plan.room, "p1");
  const told = JSON.stringify(asked[0].messages); assert.ok(told.includes("Clip 1, 12.0s, Take 1") && told.includes("Clip 3, 2.0s, Roll "), "each picture says what it is");
  assert.equal(job(1).status, "queued"); assert.equal(job(1).plan_snapshot.size, "tall"); assert.ok(job(1).plan_snapshot.rows.length);
  assert.equal((await cut(1)).plan.size, "tall"); assert.equal(asked.length, 1, "the Reel is free");
  job(0).status = job(1).status = "completed"; const s = await mine("status"); assert.deepEqual(s.cuts.map((c: Row) => [c.state, c.free]), [["done", false], ["done", true], ["none", false]], "no other style until he asks"); assert.deepEqual([s.spare, s.another], [[true, true], null]); assert.equal(s.cuts[0].note, "Made.");
  await mine("start"); assert.equal(job(0).status, "completed", "nothing left to make");
});
test("a change is paid for that one video, and leaves the other alone", async () => {
  await ready(); await mine("start"); await cut(0); job(0).status = job(1).status = "completed"; const reel = structuredClone(job(1));
  await mine("start", { cut: 0 }); assert.equal(job(0).plan_snapshot.rows, undefined); await cut(0); assert.equal(asked.length, 2); assert.deepEqual(job(1), reel); job(0).status = "completed";
  await mine("start", { cut: 1 }); const r = await cut(1); assert.equal(r.plan.size, "tall"); assert.equal(asked.length, 3); assert.ok(JSON.stringify(asked[2].messages).includes("for the Reel only")); assert.equal(db.jobs.length, 2); job(1).status = "completed";
  assert.equal((await mine("status")).cuts[1].free, false);
});
test("a video that fails after its answer was paid for is made again free, unless the song changed", async () => {
  await ready(); await mine("start"); await cut(0); job(0).status = "failed"; assert.equal((await mine("status")).cuts[0].free, true);
  await mine("start", { cut: 0 }); assert.equal(job(0).status, "queued"); await cut(0); assert.equal(asked.length, 1);
  job(0).status = "failed"; const other = SONG.replace("song-a", "song-b"); db.files.push(other); song({ path: other }); assert.equal((await mine("status")).cuts[0].free, false); await mine("start", { cut: 0 }); await cut(0); assert.equal(asked.length, 2);
});
test("an effect he takes off is made again free, on that video only, and can come back", async () => {
  await ready(); await mine("start"); await cut(0); job(0).status = job(1).status = "completed"; const list = (await mine("status")).cuts[0].touches; assert.deepEqual(list.map((t: Row) => [t.name, t.off]).sort(), [["Film grain", false], ["Whip", false]]); assert.equal(list.find((t: Row) => t.name === "Whip").why, "The hook lands.");
  const key = list.find((t: Row) => t.name === "Whip").key, rows = structuredClone(job(0).plan_snapshot.rows), reel = structuredClone(job(1)); assert.equal((await mine("touches", { cut: 0, off: [key] })).ok, true); assert.equal(job(0).status, "queued"); assert.deepEqual(job(0).plan_snapshot.rows, rows); assert.deepEqual(job(0).plan_snapshot.fx.filter((e: Row) => e.off).map((e: Row) => e.id), ["whip"]); assert.deepEqual(job(1), reel);
  await cut(0); assert.equal(asked.length, 1, "nothing is paid"); job(0).status = "completed"; assert.equal((await mine("status")).cuts[0].touches.find((t: Row) => t.key === key).off, true); await mine("touches", { cut: 0, off: [] }); assert.ok(job(0).plan_snapshot.fx.every((e: Row) => !e.off));
});

test("another style of the same song is free, until he asks for a change", async () => {
  await ready(); await mine("start"); const first = (await cut(0)).plan; job(0).status = job(1).status = "completed";
  const again = (style: string) => Object.assign(job(0), { status: "queued", plan_snapshot: { ...structuredClone(first), rows: undefined, fx: undefined, style } });
  again("hype"); const r = await cut(0); assert.equal(r.code, 200, r.error); assert.equal(asked.length, 1, "nothing is paid"); assert.equal(r.plan.style, "hype"); assert.equal(r.plan.look, "dark"); assert.ok(r.plan.rows.length > first.rows.length);
  db.docs[0].data.asks = [{ at: "2999-01-01T00:00:00Z", mode: "music", part: "watch", text: "More B-roll", cut: 0 }]; again("clean"); await cut(0); assert.equal(asked.length, 2, "a change needs the Director");
});
test("he asks for another style: it gets a place of its own, free, and his two videos stay", async () => {
  await ready(); await mine("start"); assert.equal((await mine("start", { cut: 2, style: "hype", of: 0 })).code, 409, "not before the video is done"); await cut(0); job(0).status = job(1).status = "completed"; const two = structuredClone([job(0), job(1)]);
  assert.equal((await mine("start", { cut: 2 })).code, 400); assert.equal((await mine("start", { cut: 2, style: "neon", of: 0 })).code, 400); assert.equal(db.jobs.length, 2);
  assert.equal((await mine("start", { cut: 2, style: "hype", of: 0 })).ok, true); assert.equal(job(2).version_name, "Hype, full video"); assert.equal(job(2).plan_snapshot.lyrics, "Made up words"); await mine("start", { cut: 2, style: "clean", of: 0 }); assert.equal(job(2).plan_snapshot.style, "hype", "one on its way is left alone");
  const r = await cut(2); assert.equal(r.code, 200, r.error); assert.deepEqual([r.plan.style, r.plan.size, asked.length], ["hype", "wide", 1]); assert.deepEqual([job(0), job(1)], two); job(2).status = "completed"; const s = await mine("status"); assert.equal(s.another.name, "Hype, full video"); assert.equal(s.cuts[2].state, "done");
  await mine("start"); assert.equal(job(2).status, "completed", "a plain start never makes it again");
  await mine("start", { cut: 2, style: "clean", of: 1 }); const t = await cut(2); assert.deepEqual([t.plan.style, t.plan.size, asked.length, job(2).version_name], ["clean", "tall", 1, "Clean & premium, Reel"]); job(2).status = "completed";
  db.docs[0].data.asks = [{ at: "2999-01-01T00:00:00Z", mode: "music", part: "watch", text: "More B-roll", cut: 2 }]; assert.deepEqual((await mine("status")).spare, [false, false]); await mine("start", { cut: 2 }); const u = await cut(2); assert.deepEqual([u.plan.style, u.plan.size, asked.length], ["clean", "tall", 2], "a change is paid, and stays in that style");
});
