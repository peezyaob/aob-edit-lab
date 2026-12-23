// Runs the real aob-ai-director function with a pretend database, sign-in and AI provider. Nothing live is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

type Row = Record<string, any>;
const V = "11111111-1111-4111-8111-111111111111", J = "aaaaaaaa-0000-4000-8000-000000000001";
const AOB = { id: "aob", name: "AOB Capital Group", cta: "Text PEEZ", disclaimers: "Results vary." }, BAKERY = { id: "b1", name: "Corner Bakery", handle: "@corner", cta: "Order by noon", disclaimers: "While stocks last." };
const db: { card: Row; brands: Row[] | "down"; cardsDown: boolean; plan: any; at: string; job: Row; prompts: string[]; logs: string[]; answer: any } = { card: {}, brands: [], cardsDown: false, plan: null, at: "", job: {}, prompts: [], logs: [], answer: {} };
const VISUALS = ["magazine", "sticky", "click", "counter"].map(id => ({ id, name: id, what: "" })), STYLES = ["s1", "s2", "s3", "s4"].map(id => ({ id, name: "Look " + id }));

function table(name: string) {
  const eq: Row = {}; let patch: Row | null = null;
  const read = (): { data: any; error: any } => {
    if (patch) { if (name === "content_videos") { db.plan = patch.director_plan; db.at = patch.director_updated_at; } else if (name === "director_render_jobs") Object.assign(db.job, patch); return { data: [{ id: V }], error: null }; }
    if (name === "app_secrets") return { data: [{ value: "k" }], error: null };
    if (name === "content_videos") return { data: [{ id: V, director_plan: structuredClone(db.plan), director_updated_at: db.at }], error: null };
    if (name === "director_render_jobs") return { data: [{ id: J, content_video_id: V, version_index: 0, ...db.job }], error: null };
    if (name !== "lab_docs") return { data: [], error: null };
    if (eq.id === "brands") return db.brands === "down" ? { data: null, error: { message: "timed out" } } : { data: [{ data: { list: db.brands } }], error: null };
    if (eq["data->upload->>id"]) return db.cardsDown ? { data: null, error: { message: "timed out" } } : { data: [{ data: db.card }], error: null };
    return { data: [], error: null };
  };
  const one = async () => { const r = read(); return { data: r.data?.[0] ?? null, error: r.error }; };
  const q: any = { eq: (k: string, v: any) => (eq[k] = v, q), update: (p: Row) => (patch = p, q), upsert: async () => ({ error: null }), insert: async () => ({ error: null }), maybeSingle: one, single: one, then: (ok: any, bad: any) => Promise.resolve(read()).then(ok, bad) };
  for (const k of ["delete", "select", "order", "limit", "in", "is", "neq", "gte", "lt"]) q[k] = () => q;
  return q;
}
(globalThis as any).__client = () => ({ from: table, rpc: async () => ({ data: true, error: null }), auth: { getUser: async () => ({ data: { user: { id: "u", email: "test@example.test" } }, error: null }) } });
const env: Row = { SUPABASE_URL: "https://x.test", SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon" };
let handler: (r: Request) => Promise<Response>;
(globalThis as any).Deno = { env: { get: (k: string) => env[k] }, serve: (h: typeof handler) => { handler = h; } };
globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
  if (!init?.body || !String(init.body).includes("messages")) return new Response("{}", { status: 503 });
  const c = JSON.parse(String(init.body)).messages[0].content; db.prompts.push(typeof c === "string" ? c : c[0].text);
  return Response.json({ content: [{ type: "text", text: JSON.stringify(db.answer) }] });
}) as typeof fetch;
const module = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({ resolve: (spec, ctx, next) => spec.startsWith("jsr:") ? module("export const createClient = (...a) => globalThis.__client(...a)") : next(spec, ctx) });
await import("../../supabase/functions/aob-ai-director/index.ts");
const { stampOf } = await import("../../supabase/functions/aob-ai-director/decide.ts");

async function call(body: Row, token = "owner") {
  db.prompts = []; db.logs = []; const old = { log: console.log, warn: console.warn, error: console.error }; console.log = console.error = () => {}; console.warn = (...a: unknown[]) => { db.logs.push(a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" ")); };
  try { const r = await handler(new Request("https://x.test", { method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) } as Row; } finally { Object.assign(console, old); }
}
const words = "A clear line of direction for the editor.", version = (i: number) => ({ name: "V", styleId: "s" + (i + 1), renderFamily: ["signature", "impact", "cinematic"][i], archetype: ["clean", "hype", "cinematic"][i], visuals: ["magazine", "sticky"], hookFx: "", captionStyle: words, pacing: words, transitions: words, sound: words, motion: words, cover: words, why: words, editorInstructions: [words, words] });
function reset(card: Row, brands: typeof db.brands = [AOB, BAKERY]) { Object.assign(db, { card: { id: "v", upload: { id: V }, ...card }, brands, cardsDown: false, plan: null, at: "2026-12-23T00:00:00Z", job: { status: "rendering" }, answer: { seen: "x", versions: [0, 1, 2].map(version) } }); }
const analyze = () => call({ action: "analyze", contentVideoId: V, title: "Ad", frames: ["data:image/png;base64,AAAA"], visuals: VISUALS, styles: STYLES, duration: 20 });
const client = { projectType: "commercial", brandId: "b1", references: [{ note: "Offer: Free loaf" }] };
const OURS = /Text PEEZ|Results vary|You are AOB/, NEVER = "Never write or suggest AOB's name";

test("a client's commercial gets the client's words and none of AOB's", async () => {
  reset(client); const r = await analyze(), p = db.prompts[0]; assert.equal(r.status, 200, r.error);
  assert.match(p, /Corner Bakery/); assert.match(p, /Order by noon/); assert.match(p, /While stocks last/); assert.match(p, /Free loaf/); assert.ok(p.includes(NEVER)); assert.doesNotMatch(p, OURS); assert.doesNotMatch(p, /Keep AOB's burgundy|"magazine"|"click"/);
  for (const v of db.plan.versions) { assert.deepEqual(v.visuals, ["sticky"]); assert.equal(v.recipe.captionColor, "white"); assert.notEqual(v.recipe.frame, "border"); }
  assert.deepEqual(db.plan.catalog.visuals.map((x: Row) => x.id), ["sticky", "counter"]); assert.deepEqual(db.logs.filter(x => /brand/.test(x)), []);
});
test("AOB's own videos keep today's prompt, also with no brand picked", async () => {
  for (const card of [{}, { projectType: "commercial" }, { projectType: "commercial", brandId: "aob" }]) {
    reset(card); await analyze(); const p = db.prompts[0]; assert.match(p, /^You are AOB's autonomous short-form video creative director for AOB Capital Group\. Analyze/); assert.match(p, /Text PEEZ/); assert.match(p, /Keep AOB's burgundy\/cream\/gold identity present but do not make/); assert.ok(!p.includes(NEVER)); assert.deepEqual(db.plan.versions[0].visuals, ["magazine", "sticky"]);
  }
});
test("a client whose brand is gone or can't be read gets no brand words, and it is logged", async () => {
  reset(client, [AOB]); await analyze(); assert.doesNotMatch(db.prompts[0], OURS); assert.doesNotMatch(db.prompts[0], /Brand profile/); assert.match(db.prompts[0], /Free loaf/); assert.ok(db.prompts[0].includes(NEVER)); assert.ok(db.logs.some(x => /client's brand is gone/.test(x)), String(db.logs));
  reset(client, "down"); await analyze(); assert.doesNotMatch(db.prompts[0], OURS); assert.match(db.prompts[0], /Free loaf/); assert.ok(db.logs.some(x => /brand notes skipped/.test(x)));
  reset(client); db.cardsDown = true; await analyze(); assert.doesNotMatch(db.prompts[0], OURS); assert.ok(db.prompts[0].includes(NEVER)); assert.ok(db.logs.some(x => /skipped/.test(x)));
});
const old = () => ({ analyzedAt: "x", catalog: { effects: [], visuals: VISUALS }, versions: [0, 1, 2].map(i => ({ ...version(i), moments: [{ at: 2, until: 4, visual: "magazine" }, { at: 5, until: 7, visual: "sticky" }] })) });
test("a render of a plan made before the client was picked drops the graphic with AOB's name", async () => {
  const refine = () => call({ action: "audio-refine", jobId: J, transcript: "Order now", signals: { audioPresent: true }, cues: [{ start: 0, end: 9, text: "Order now" }] }, "service");
  reset(client); db.plan = { ...old(), audio: { analyzedAt: "x" } }; let r = await refine(); assert.equal(r.reused, true, r.error); for (const v of r.versions) { assert.deepEqual(v.visuals, ["sticky"]); assert.deepEqual(v.moments.map((m: Row) => m.visual), ["sticky"]); }
  reset(client); db.plan = old(); r = await refine(); assert.equal(r.status, 200, r.error); assert.doesNotMatch(db.prompts[0], OURS); assert.doesNotMatch(db.prompts[0], /magazine/); assert.ok(db.prompts[0].includes(NEVER)); assert.deepEqual(r.versions[0].visuals, ["sticky"]);
  reset({}); db.plan = { ...old(), audio: { analyzedAt: "x" } }; r = await refine(); assert.deepEqual(r.versions[0].visuals, ["magazine", "sticky"]);
});
test("changes to a client's version can't bring that graphic back", async () => {
  reset(client); db.plan = { ...old(), audio: { transcript: "Order now", analyzedAt: "x" } }; db.job = { status: "completed", output_path: "x", output_url: "x" }; db.answer = { ...version(0), visuals: ["magazine", "counter"], summary: "Done" };
  const r = await call({ action: "revise", contentVideoId: V, versionIndex: 0, note: "Add a graphic" }); assert.equal(r.status, 200, r.error); assert.doesNotMatch(db.prompts[0], OURS); assert.doesNotMatch(db.prompts[0], /magazine/); assert.deepEqual(db.plan.versions[0].visuals, ["counter"]);
  reset(client); db.plan = { ...old(), audio: { analyzedAt: "x" } }; db.job = { status: "completed" };
  const d = await call({ action: "decide", contentVideoId: V, versionIndex: 0, base: stampOf(db.plan.versions[0]), stamp: stampOf(db.plan.versions[0]), changes: [{ id: "visual.sticky", value: "click" }] }); assert.notEqual(d.status, 200); assert.match(d.error, /isn't available/);
});
