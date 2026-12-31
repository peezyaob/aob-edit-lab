// Runs the real room-cut function with a pretend database, storage and sign-in: putting raw clips on a video. Nothing live is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

type Row = Record<string, any>;
const V = "11111111-1111-4111-8111-111111111111", clip = (n: number, ext = "mov") => `incoming/${V}/part-${String(n).padStart(16, "a")}.${ext}`;
const db: { videos: Row[]; jobs: Row[]; files: string[]; owner: boolean; docs: Row[]; signed: string[] } = { videos: [], jobs: [], files: [], owner: true, docs: [], signed: [] };
function table(name: string) {
  const rows = () => name === "content_videos" ? db.videos : name === "director_render_jobs" ? db.jobs : db.docs;
  const tests: ((r: Row) => boolean)[] = []; let patch: Row | null = null;
  const run = () => { const hit = rows().filter(r => tests.every(t => t(r))); if (patch) hit.forEach(r => Object.assign(r, patch)); return hit.map(r => ({ ...r })); };
  const q: any = { select: () => q, order: () => q, limit: () => q, update: (p: Row) => (patch = p, q), insert: async (r: Row) => (rows().push(r), { data: null, error: null }),
    eq: (k: string, v: any) => (tests.push(r => r[k] === v), q), is: (k: string, v: any) => (tests.push(r => (r[k] ?? null) === v), q), in: (k: string, v: any[]) => (tests.push(r => v.includes(r[k])), q), maybeSingle: async () => ({ data: run()[0] || null, error: null }), then: (ok: any, bad: any) => Promise.resolve({ data: run(), error: null }).then(ok, bad) };
  return q;
}
(globalThis as any).__room = () => ({ from: table, rpc: async () => ({ data: db.owner, error: null }), auth: { getUser: async () => ({ data: { user: { id: "u" } }, error: null }) },
  storage: { from: () => ({ createSignedUrl: async (path: string) => { db.signed.push(path); return {data:{signedUrl:"https://example.test/"+path},error:null}; }, list: async (dir: string) => ({ data: db.files.filter(f => f.startsWith(dir + "/")).map(f => ({ name: f.slice(dir.length + 1), metadata: { size: 9 } })), error: null }) }) } });
let handler: (r: Request) => Promise<Response>;
(globalThis as any).Deno = { env: { get: () => "x" }, serve: (h: typeof handler) => { handler = h; } };
const module = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({ resolve: (spec, ctx, next) => spec.startsWith("jsr:") ? module("export const createClient = (...a) => globalThis.__room(...a)") : spec.startsWith("npm:@anthropic") ? module("export default class { static APIError = class {} }") : next(spec, ctx) });
await import("../../supabase/functions/room-cut/index.ts");
const send = async (paths: string[], postId = "p1") => { const r = await handler(new Request("https://x.test", { method: "POST", headers: { authorization: "Bearer owner" }, body: JSON.stringify({ action: "clips", postId, videoId: V, title: "Test", paths }) })); return { status: r.status, ...await r.json() as Row }; };
const reset = () => { db.videos = []; db.jobs = []; db.files = []; db.owner = true; db.signed = []; db.docs = [{ collection: "room_posts", id: "p1", data: { mode: "cinematic" } }]; };
const request = async (action:string, body:Row = {}) => {
  const r = await handler(new Request("https://x.test", {method:"POST",headers:{authorization:"Bearer owner"},body:JSON.stringify({action,postId:"p1",videoId:V,...body})}));
  return {status:r.status,...await r.json() as Row};
};
const look = (id:string,data:Row) => db.docs.push({collection:"room_looks",id,data});
const post = (id:string,mode:string,work:Row) => { db.docs = db.docs.filter(d=>d.collection!=="room_posts"||d.id!==id);db.docs.push({collection:"room_posts",id,data:{mode,work:{[mode]:work}}}); };

test("one clip makes the video, and more join it in order", async () => {
  reset(); db.files = [1, 2, 3].map(n => clip(n));
  const one = await send([clip(1)]); assert.equal(one.n, 1); assert.deepEqual(one.paths,[clip(1)]); assert.equal(db.videos[0].source_path, clip(1)); assert.equal(db.videos[0].source_parts, null); assert.equal(db.videos[0].note, "LAB room p1");
  const more = await send([clip(2), clip(3)]); assert.equal(more.n, 3); assert.deepEqual(more.paths,[clip(1),clip(2),clip(3)]); assert.deepEqual(db.videos[0].source_parts, [clip(1), clip(2), clip(3)]); assert.equal(db.videos[0].source_path, `incoming/${V}/joined.mp4`);
  const retry = await send([clip(2), clip(3)]); assert.equal(retry.n, 3, "saying it twice adds nothing"); assert.deepEqual(retry.paths,more.paths); assert.equal(db.videos.length, 1);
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

test("Cinematic queues three independent frozen v2 color snapshots, only with a confirmed conversion", async () => {
  reset();db.files=[clip(1),clip(2)];await send(db.files);
  const sources=[{path:clip(1),name:"log.mov",profile:"dlogm"},{path:clip(2),name:"normal.mov",profile:"rec709",balance:false}];
  post("p1","cinematic",{clips:{id:V,n:2,sources},lut:"look"});
  look("look",{log:false});
  const missing=await request("start");assert.equal(missing.status,422);assert.match(missing.error,/D-Log M to Rec.709/);assert.equal(db.jobs.length,0);
  look("camera",{profile:"dlogm",lut:"official"});
  const queued=await request("start");assert.equal(queued.status,200);assert.deepEqual(db.jobs.map(j=>j.version_index),[0,1,2]);
  for(const j of db.jobs)assert.deepEqual(j.plan_snapshot.clipColor,{camera:"official",look:"look",log:false,version:2,cameraProfile:"dlogm",profiles:["dlogm","rec709"],balance:[true,false],inspector:1});
  const preview=await request("grade-sources",{indices:[0,1]});assert.equal(preview.status,200);assert.deepEqual(db.signed,[clip(1),clip(2)]);
  const again=await request("start");assert.equal(again.status,200);assert.equal(db.jobs.length,3);
});

test("Yap keeps one full legacy-color cut; its free Reel can only see and start its own cut", async () => {
  reset();db.files=[clip(1)];await send(db.files);
  const clips={id:V,n:1};post("p1","yap",{clips,cuss:"keep"});
  look("camera",{profile:"dlogm",lut:"official"});
  assert.equal((await request("start",{cut:1})).status,400);
  assert.equal((await request("start")).status,200);assert.equal(db.jobs.length,1);assert.equal(db.jobs[0].version_index,0);
  assert.deepEqual(db.jobs[0].plan_snapshot.clipColor,{camera:"official",look:"",log:false});
  Object.assign(db.jobs[0],{id:"j0",status:"completed",output_path:"full.mp4",completed_at:"full-at"});
  const plan={rows:[{start:0,end:2}],touches:{effects:[],sounds:[]}};
  db.videos[0].director_plan={...db.videos[0].director_plan,reels:{1:{name:"Free reel",why:"Its own story",plan,told:plan.rows,seconds:2}}};
  post("child","yap",{clips,cuss:"keep",from:{post:"p1",cut:1}});
  assert.equal((await request("start",{postId:"child",cut:0})).status,400);
  assert.equal((await request("start",{postId:"child",cut:1})).status,200);assert.equal(db.jobs.length,2);
  assert.equal(db.jobs[1].plan_snapshot.room,"child");assert.deepEqual(db.jobs[1].plan_snapshot.rows,plan.rows);assert.equal(db.jobs[1].version_index,1);
  Object.assign(db.jobs[1],{id:"j1",status:"completed",output_path:"reel.mp4",completed_at:"reel-at"});
  db.signed=[];const status=await request("status",{postId:"child"});assert.equal(status.status,200);
  assert.equal(status.cuts[0].state,"none");assert.equal(status.cuts[1].state,"done");assert.deepEqual(db.signed,["reel.mp4"]);
  assert.equal((await request("inspect-color",{postId:"child",cut:0,at:"full-at"})).status,400);
  assert.equal((await request("grade-sources",{postId:"child",indices:[0]})).status,409);
});
