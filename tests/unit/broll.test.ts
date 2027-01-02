// The B-roll library: the rules, and the real lab-broll function with a pretend database, storage and AI. Nothing live is called or paid. Every clip is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { allowed, cleanRoll, cleanSorted, HOLDS, SORT_SCHEMA, sortPrompt, type Roll } from "../../supabase/functions/_shared/broll.ts";
import { counts, fitting, MOST_SAVED, pick, sift, viewOf } from "../../app/src/vault/broll.ts";
import { cleanWork, modeOf, type Shot } from "../../supabase/functions/_shared/room.ts";

const roll = (id: string, x: Partial<Roll> = {}): Roll => cleanRoll({ id, desc: "Hands typing on a laptop at night", shot: "close", scene: "desk", tags: ["laptop", "typing", "night"], fits: ["working late"], lengthSec: 8, clip: `clips/${id}.mov`, addedAt: "2026-05-01", ...x });
const shot = (text: string, x: Partial<Shot> = {}): Shot => ({ text, line: "", on: "broll", how: "", screen: "", spot: "", ...x });
const ANSWER = { desc: "Hands typing on a laptop", shot: "close", scene: "desk", move: "still", tags: ["Laptop", "laptop", "typing"], fits: ["working late"], best: 50, hold: "none" };

test("an answer is tidied, and one that can't be read is held", () => {
  const a = cleanSorted(ANSWER, 40); assert.deepEqual(a.tags, ["laptop", "typing"]); assert.equal(a.best, 10, "the best stretch always fits"); assert.equal(a.hold, "");
  const b = cleanSorted({ shot: "drone", scene: 3, hold: "what" }, 5); assert.deepEqual([b.shot, b.scene, b.hold, b.desc, b.best], ["medium", "other", "poor", "Clip", 0]);
  assert.equal(cleanSorted(null, 5).hold, "poor"); assert.equal((SORT_SCHEMA.properties as any).hold.enum.length, Object.keys(HOLDS).length + 1);
  assert.match(sortPrompt(12, [2, 6]), /kids when any child/); assert.match(sortPrompt(12, [2]), /Never name or guess who someone is/);
});
test("a held clip waits for his yes, and his no always wins", () => {
  for (const hold of Object.keys(HOLDS)) { assert.equal(allowed(roll("a", { hold })), false, hold); assert.equal(allowed(roll("a", { hold, use: "yes" })), true); assert.equal(allowed(roll("a", { hold, use: "no" })), false); }
  assert.equal(allowed(roll("a", { use: "no" })), false); assert.deepEqual([roll("a"), roll("a", { hold: "kids" }), roll("a", { use: "no" })].map(viewOf), ["all", "ask", "off"]);
  assert.equal(allowed(cleanRoll({ id: "old", desc: "Desk", lengthSec: 6 })), true, "clips saved by the older editor still count");
});
test("search, shot and scene work together", () => {
  const l = [roll("a"), roll("b", { desc: "Street at dusk", shot: "wide", scene: "street", tags: ["car"] }), roll("c", { shot: "wide", hold: "kids" })];
  assert.deepEqual(sift(l, "all", "", "wide", "").map(r => r.id), ["b"]); assert.deepEqual(sift(l, "all", "close-up late", "", "").map(r => r.id), ["a"]); assert.deepEqual(sift(l, "ask", "", "", "").map(r => r.id), ["c"]);
  assert.deepEqual(counts(l, "shot").map(x => [x[0], x[2]]), [["wide", 2], ["close", 1]]);
});
test("a new video gets his own choices first, then strong matches for what he didn't film", () => {
  const l = [roll("a"), roll("b", { desc: "Car on the highway", scene: "car", tags: ["car", "highway"] }), roll("c", { desc: "Envelope on a table", tags: ["envelope"] })];
  const shots = [shot("Typing on the laptop at night"), shot("Anything", { clip: { id: "c", name: "x" } }), shot("The car on the highway", { done: true }), shot("Typing on a laptop, again")];
  const got = pick(shots, l); assert.deepEqual(got.map(p => [p.roll.id, p.his]), [["c", true], ["a", false]], "each clip once, filmed shots left alone");
  assert.deepEqual(pick(shots, l, ["a", "c"]), []); assert.deepEqual(pick([shot("Typing laptop night")], [roll("a", { hold: "private" }), roll("b", { clip: "" }), roll("c", { use: "no" })]), [], "never held, turned off, or not in the Lab yet");
  assert.deepEqual(pick([shot("Typing laptop night", { on: "camera" }), shot("Typing laptop night", { state: "skip" })], l), []); assert.deepEqual(pick([shot("A laptop")], l), [], "one shared word isn't enough to add it by itself");
  assert.equal(pick(Array.from({ length: 12 }, () => shot("Typing laptop night")), Array.from({ length: 12 }, (_, i) => roll("r" + i))).length, MOST_SAVED);
  const many = pick([shot("Typing laptop night"), shot("Typing laptop night")], [roll("x", { lengthSec: 40 }), roll("y", { lengthSec: 40 })]); assert.equal(many.length, 2); assert.equal(fitting(many, { clips: 9, seconds: 60 }).length, 1); assert.equal(fitting(many, { clips: 0, seconds: 300 }).length, 0);
});
test("what went in and what he took out is kept on the video", () => {
  const w = cleanWork({ roll: { off: ["a", 3, ""], in: "x" } }, modeOf("cinematic")); assert.deepEqual(w.roll, { off: ["a"], in: [] }); assert.equal(cleanWork({}, modeOf("cinematic")).roll, undefined);
});

// --- the function ---
type Any = Record<string, any>;
const db = { docs: new Map<string, Any>(), files: new Map<string, number>(), reels: new Set<string>(), owner: true, asked: 0, answer: { ...ANSWER } as any, stop: "end_turn", count: 0, sent: null as any }, KEY = "made-up-key", V = "11111111-1111-4111-8111-111111111111", PIC = "A".repeat(200);
function table(name: string) {
  const f: [string, string, any][] = []; let head = false;
  const rows = () => name === "app_secrets" ? [{ name: "anthropic", value: "k" }, { name: "lab_broll_mac", value: createHash("sha256").update(KEY).digest("hex") }] : name === "content_videos" ? [{ id: V, note: "LAB room p1" }] : [...db.docs].map(([k, data]) => ({ collection: k.split("/")[0], id: k.split("/")[1], data }));
  const run = () => (rows() as Any[]).filter(r => f.every(([op, k, v]) => op === "eq" ? r[k] === v : op === "in" ? v.includes(r[k]) : true)).map(r => structuredClone(r));
  const q: any = { select: (_: string, o?: Any) => (head = !!o?.head, q), order: () => q, limit: () => q, range: () => q, eq: (k: string, v: any) => (f.push(["eq", k, v]), q), in: (k: string, v: any) => (f.push(["in", k, v]), q), gte: () => q,
    maybeSingle: async () => ({ data: run()[0] || null, error: null }), single: async () => ({ data: run()[0], error: null }), upsert: async (d: Any) => (db.docs.set(`${d.collection}/${d.id}`, structuredClone(d.data)), { data: null, error: null }),
    delete: () => ({ eq: (_: string, c: string) => ({ eq: async (_: string, id: string) => (db.docs.delete(`${c}/${id}`), { data: null, error: null }) }) }), then: (ok: any, bad: any) => Promise.resolve({ data: head ? null : run(), count: db.count, error: null }).then(ok, bad) };
  return q;
}
(globalThis as any).__roll = () => ({ from: table, rpc: async () => ({ data: db.owner, error: null }), auth: { getUser: async (t: string) => ({ data: { user: t === "owner" ? { id: "u" } : null }, error: null }) },
  storage: { from: (b: string) => { assert.equal(b, "broll"); return { createSignedUploadUrl: async (path: string) => ({ data: { path, token: "t", signedUrl: "https://x.test/" + path }, error: null }), upload: async (p: string) => (db.files.set(p, 9), { data: {}, error: null }), remove: async (l: string[]) => (l.forEach(p => db.files.delete(p)), { data: [], error: null }),
    list: async (dir: string, o: Any) => ({ data: [...db.files].filter(([p]) => p.startsWith(dir + "/") && p.includes(o.search)).map(([p, size]) => ({ name: p.slice(dir.length + 1), metadata: { size } })), error: null }), createSignedUrls: async (l: string[]) => ({ data: l.map(p => ({ signedUrl: "https://signed.test/" + p })), error: null }),
    copy: async (from: string, to: string, o: Any) => { assert.equal(o.destinationBucket, "reels"); assert.ok(db.files.has(from)); const had = db.reels.has(to); db.reels.add(to); return had ? { data: null, error: { message: "The resource already exists" } } : { data: {}, error: null }; } }; } } });
(globalThis as any).__ask = async (b: any) => { db.asked++; db.sent = b; return { stop_reason: db.stop, usage: {}, content: [{ type: "text", text: JSON.stringify(db.answer) }] }; };
let handler: (r: Request) => Promise<Response>; (globalThis as any).Deno = { env: { get: () => "x" }, serve: (h: typeof handler) => { handler = h; } };
const module = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({ resolve: (spec, ctx, next) => spec.startsWith("jsr:") ? module("export const createClient = (...a) => globalThis.__roll(...a)") : spec.startsWith("npm:@anthropic") ? module("export default class { beta = { messages: { create: b => globalThis.__ask(b) } } }") : next(spec, ctx) });
await import("../../supabase/functions/lab-broll/index.ts");
const send = async (body: Any, who: Any = { authorization: "Bearer owner" }) => { const r = await handler(new Request("https://x.test", { method: "POST", headers: who, body: JSON.stringify(body) })); return { status: r.status, ...await r.json() as Any }; }, MAC = { "x-lab-mac": KEY };
const clip = (id = "a".repeat(20), x: Any = {}) => ({ action: "sort", id, ext: "mov", seconds: 12, stills: [{ at: 6, image: PIC }], ...x });
const reset = () => { db.docs.clear(); db.files.clear(); db.reels.clear(); db.asked = 0; db.answer = { ...ANSWER }; db.stop = "end_turn"; db.owner = true; db.count = 0; };

test("one clip: sorted once, saved, and used on a video without going in twice", async () => {
  reset(); const r = await send(clip()), id = r.clip.id; assert.equal(r.status, 200); assert.equal(r.clip.scene, "desk"); assert.equal(db.sent.model, "claude-opus-5-6");
  assert.equal((await send(clip())).upload.path.startsWith(`clips/${id}-`), true); assert.equal(db.asked, 1, "a second try is never paid for again");
  assert.equal((await send({ action: "done", id, path: r.upload.path })).status, 409, "it has to be there"); db.files.set(r.upload.path, 5); assert.equal((await send({ action: "done", id, path: r.upload.path, seconds: 9 })).status, 200); assert.equal(db.docs.get("broll/" + id)!.lengthSec, 9);
  assert.equal((await send({ action: "done", id, path: "clips/other-1.mov" })).status, 404);
  const use = { action: "use", postId: "p1", videoId: V, ids: [id] }, a = await send(use), b = await send(use); assert.match(a.used[0].path, new RegExp(`^incoming/${V}/part-[a-z0-9]{16}\\.mov$`)); assert.deepEqual(a.used, b.used); assert.equal(db.reels.size, 1);
  assert.equal((await send({ ...use, postId: "p2" })).status, 404); const l = await send({ action: "links", ids: [id] }); assert.ok(l.links[id].still); assert.equal(l.links[id].clip, undefined);
  db.docs.get("broll/" + id)!.use = "no"; assert.deepEqual((await send(use)).used, []);
});
test("a deleted clip is gone with its files and never comes back by itself", async () => {
  reset(); const r = await send(clip(), MAC), id = r.clip.id; db.files.set(r.upload.path, 5); await send({ action: "done", id, path: r.upload.path }, MAC); assert.equal((await send({ action: "drop", id })).status, 200);
  assert.equal(db.files.size, 0); assert.equal(db.docs.has("broll/" + id), false); assert.equal((await send({ action: "known" }, MAC)).known[id], "done"); assert.equal((await send(clip(), MAC)).status, 409); assert.equal(db.asked, 1);
});
test("the Mac never sends a held clip's file until he says yes", async () => {
  reset(); db.answer.hold = "kids"; const r = await send(clip(), MAC), id = r.clip.id; assert.equal(r.upload, undefined); assert.equal((await send({ action: "known" }, MAC)).known[id], "held");
  db.docs.get("broll/" + id)!.use = "yes"; assert.equal((await send({ action: "known" }, MAC)).known[id], "file"); assert.ok((await send(clip(), MAC)).upload); assert.equal(db.asked, 1);
  reset(); db.stop = "refusal"; assert.equal((await send(clip(), MAC)).clip.hold, "private", "a clip the AI won't look at is held, not lost");
});
test("only he and his own Mac get in, and the Mac can only add", async () => {
  reset(); assert.equal((await send(clip(), {})).status, 401); assert.equal((await send(clip(), { "x-lab-mac": "wrong" })).status, 401); db.owner = false; assert.equal((await send(clip())).status, 403); db.owner = true;
  for (const action of ["links", "use", "drop"]) assert.equal((await send({ action, id: "x", ids: ["x"] }, MAC)).status, 403, action);
  for (const bad of [{ id: "../x" }, { ext: "exe" }, { seconds: 0 }]) assert.equal((await send(clip(undefined, bad))).status, 400); assert.equal((await send(clip(undefined, { stills: [] }))).status, 422); db.count = 250; assert.equal((await send(clip())).status, 429); assert.equal(db.asked, 0);
  db.count = 0; db.stop = "max_tokens"; assert.equal((await send(clip())).status, 502); assert.equal(db.docs.size, 0);
  await send({ action: "checked", found: 9, added: 2, left: 7 }, MAC); assert.equal(db.docs.get("broll_state/mac")!.left, 7);
});
