// Runs the real aob-ai-director function with a pretend database, sign-in and AI provider. Nothing live is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";

type Row = Record<string, any>;
const V = "11111111-1111-4111-8111-111111111111", J = "aaaaaaaa-0000-4000-8000-000000000001";
const AOB = { id: "aob", name: "AOB Capital Group", cta: "Text PEEZ", disclaimers: "Results vary." }, BAKERY = { id: "b1", name: "Corner Bakery", handle: "@corner", cta: "Order by noon", disclaimers: "While stocks last." };
const db: { card: Row; brands: Row[] | "down"; cardsDown: boolean; plan: any; at: string; job: Row; prompts: string[]; logs: string[]; answer: any; aiDown: boolean; refusal: string; stop: string; asked: any; keywords: any; path: string } = { card: {}, brands: [], cardsDown: false, plan: null, at: "", job: {}, prompts: [], logs: [], answer: {}, aiDown: false, refusal: "busy", stop: "end_turn", asked: null, keywords: null, path: "" };
const VISUALS = ["magazine", "sticky", "click", "counter", "commentbar"].map(id => ({ id, name: id, what: "" })), STYLES = ["s1", "s2", "s3", "s4"].map(id => ({ id, name: "Look " + id }));

function table(name: string) {
  const eq: Row = {}; let patch: Row | null = null;
  const read = (): { data: any; error: any } => {
    if (patch) { if (name === "content_videos") { db.plan = patch.director_plan; db.at = patch.director_updated_at; } else if (name === "director_render_jobs") Object.assign(db.job, patch); return { data: [{ id: V }], error: null }; }
    if (name === "app_secrets") return { data: [{ value: "k" }], error: null };
    if (name === "content_videos") return { data: [{ id: V, source_path: db.path, director_plan: structuredClone(db.plan), director_updated_at: db.at }], error: null };
    if (name === "director_render_jobs") return { data: [{ id: J, content_video_id: V, version_index: 0, ...db.job }], error: null };
    if (name !== "lab_docs") return { data: [], error: null };
    if (eq.id === "brands") return db.brands === "down" ? { data: null, error: { message: "timed out" } } : { data: [{ data: { list: db.brands } }], error: null };
    if (eq.id === "keywords") return db.keywords === "down" ? { data: null, error: { message: "timed out" } } : { data: db.keywords ? [{ data: db.keywords }] : [], error: null };
    if (eq.collection === "scripts") return { data: [{ data: db.card }], error: null };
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
  db.asked = JSON.parse(String(init.body)); const c = db.asked.messages[0].content; db.prompts.push(typeof c === "string" ? c : c[0].text);
  if (db.aiDown) return Response.json({ error: { message: db.refusal } }, { status: 400 });
  return Response.json({ stop_reason: db.stop, content: [{ type: "text", text: JSON.stringify(db.answer) }] });
}) as typeof fetch;
const module = (code: string) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({ resolve: (spec, ctx, next) => spec.startsWith("jsr:") ? module("export const createClient = (...a) => globalThis.__client(...a)") : next(spec, ctx) });
await import("../../supabase/functions/aob-ai-director/index.ts");
const { stampOf, GRAPHICS } = await import("../../supabase/functions/aob-ai-director/decide.ts");
// No graphic prints AOB's words since 2026-12-24. The check that keeps such a one off a client's video stays tested by marking three here.
const mark = (on: boolean) => { for (const g of GRAPHICS) if (["magazine", "click", "commentbar"].includes(g.ids[0])) { if (on) g.aob = true; else delete g.aob; } };
test("today a client's video may use every graphic, because none prints AOB's words", async () => {
  assert.deepEqual(GRAPHICS.filter((g: Row) => g.aob || /AOB/.test(g.draws)), []);
  assert.doesNotMatch(readFileSync(new URL("../../scripts/director_visuals.py", import.meta.url), "utf8"), /["'][^"'\n]*(AOB|Capital Group|JOIN THE)[^"'\n]*["']/i);
  reset(client); await analyze(); assert.deepEqual(db.plan.versions[0].visuals, ["magazine", "sticky"]); mark(true);
});

async function call(body: Row, token = "owner") {
  db.prompts = []; db.logs = []; const old = { log: console.log, warn: console.warn, error: console.error }; console.log = console.error = () => {}; console.warn = (...a: unknown[]) => { db.logs.push(a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" ")); };
  try { const r = await handler(new Request("https://x.test", { method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) } as Row; } finally { Object.assign(console, old); }
}
const words = "A clear line of direction for the editor.", version = (i: number) => ({ name: "V", styleId: "s" + (i + 1), renderFamily: ["signature", "impact", "cinematic"][i], archetype: ["clean", "hype", "cinematic"][i], visuals: ["magazine", "sticky"], hookFx: "", captionStyle: words, pacing: words, transitions: words, sound: words, motion: words, cover: words, why: words, editorInstructions: [words, words] });
function reset(card: Row, brands: typeof db.brands = [AOB, BAKERY]) { Object.assign(db, { card: { id: "v", upload: { id: V }, ...card }, brands, cardsDown: false, aiDown: false, refusal: "busy", stop: "end_turn", asked: null, keywords: null, plan: null, at: "2026-12-23T00:00:00Z", job: { status: "rendering" }, answer: { seen: "x", versions: [0, 1, 2].map(version) } }); }
const analyze = () => call({ action: "analyze", contentVideoId: V, title: "Ad", frames: ["data:image/png;base64,AAAA"], visuals: VISUALS, styles: STYLES, duration: 20 });
const client = { projectType: "commercial", brandId: "b1", references: [{ note: "Offer: Free loaf" }] };
const OURS = /Text PEEZ|Results vary|You are AOB/, NEVER = "Never write or suggest AOB's name";

test("a client's commercial gets the client's words and none of AOB's", async () => {
  reset(client); const r = await analyze(), p = db.prompts[0]; assert.equal(r.status, 200, r.error);
  assert.match(p, /Corner Bakery/); assert.match(p, /Order by noon/); assert.match(p, /While stocks last/); assert.match(p, /Free loaf/); assert.ok(p.includes(NEVER)); assert.doesNotMatch(p, OURS); assert.doesNotMatch(p, /Keep AOB's burgundy|"magazine"|"click"|"commentbar"/);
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
test("the first plan for a client has no burgundy caption box and no gold sweep, and AOB's keeps both", async () => {
  const fancy = () => { db.answer.versions[0] = { ...version(0), recipe: { captions: "top-box", captionColor: "cream" }, animations: [{ at: 3, until: 3.7, type: "gold-sweep" }, { at: 5, until: 5.1, type: "flash" }], visuals: ["commentbar", "sticky"] }; };
  reset(client); fancy(); await analyze(); let v = db.plan.versions[0]; assert.equal(v.recipe.captions, "lower-clean"); assert.deepEqual(v.animations.map((a: Row) => a.type), ["flash"]); assert.deepEqual(v.visuals, ["sticky"]);
  reset({}); fancy(); await analyze(); v = db.plan.versions[0]; assert.equal(v.recipe.captions, "top-box"); assert.deepEqual(v.animations.map((a: Row) => a.type), ["gold-sweep", "flash"]); assert.deepEqual(v.visuals, ["commentbar", "sticky"]);
});
test("styles that name AOB don't write the plan the app fills in for a client", async () => {
  const styles = STYLES.map(s => ({ ...s, rules: ["AOB colors, fonts and hard rules always stay.", "Hold each point on screen."] })), fill = () => call({ action: "analyze", contentVideoId: V, title: "Ad", frames: ["data:image/png;base64,AAAA"], visuals: VISUALS, styles, duration: 20 });
  reset(client); db.answer = { versions: [] }; let r = await fill(); assert.equal(r.status, 200, r.error); assert.doesNotMatch(JSON.stringify(db.plan.versions), /AOB/); assert.match(JSON.stringify(db.plan.versions), /Hold each point/);
  reset({}); db.answer = { versions: [] }; r = await fill(); assert.match(JSON.stringify(db.plan.versions), /AOB colors, fonts/);
});
test("a renamed client goes by its new name only, and another brand's lines are left out", async () => {
  reset({ ...client, references: [{ note: "Client: Old Name", brand: "b1" }, { note: "Call to action: Text PEEZ", brand: "aob" }, { note: "Offer: Free loaf" }] }); await analyze(); const p = db.prompts[0]; assert.match(p, /Corner Bakery/); assert.match(p, /Free loaf/); assert.doesNotMatch(p, /Old Name|Text PEEZ/);
  reset({ ...client, songTitle: "Night Drive", source: "personal" }); await analyze(); assert.match(db.prompts[0], /Order by noon/); assert.doesNotMatch(db.prompts[0], OURS);
  reset({ ...client, projectType: "video", references: [{ note: "Call to action: Order by noon", brand: "b1" }] }); await analyze(); assert.match(db.prompts[0], /Text PEEZ/); assert.doesNotMatch(db.prompts[0], /noon|Bakery/);
});
test("if the second look fails, a client's render still loses AOB's graphics, and AOB's fails as before", async () => {
  const refine = () => call({ action: "audio-refine", jobId: J, transcript: "Order now", signals: { audioPresent: true }, cues: [{ start: 0, end: 9, text: "Order now" }] }, "service");
  reset(client); db.plan = old(); db.aiDown = true; let r = await refine(); assert.equal(r.status, 200, r.error); assert.deepEqual(r.versions.map((v: Row) => v.visuals), [["sticky"], ["sticky"], ["sticky"]]); assert.equal(r.versions[0].captionCues.length, 1); assert.equal(db.plan.audio, undefined, "nothing is saved, so the next render looks again");
  reset({}); db.plan = old(); db.aiDown = true; r = await refine(); assert.equal(r.status, 500);
  reset(client); db.plan = { ...old(), audio: { analyzedAt: "x" } }; db.cardsDown = true; r = await refine(); assert.deepEqual(r.versions[0].visuals, ["sticky"], "an unread card could be a client's");
});
test("Fewer effects can't bring AOB's graphic back", async () => {
  reset(client); db.plan = { ...old(), audio: { transcript: "Order now", analyzedAt: "x" } }; db.job = { status: "completed", output_path: "x", output_url: "x" }; db.answer = { ...version(0), visuals: ["sticky", "counter"], summary: "Done" };
  const r = await call({ action: "revise", contentVideoId: V, versionIndex: 0, asks: ["fewer_effects"] }); assert.equal(r.status, 200, r.error); assert.deepEqual(db.plan.versions[0].visuals, []);
});
test("a refused or cut-off change says why, and changes nothing", async () => {
  const start = () => { reset({}); db.plan = { ...old(), audio: { transcript: "Order now", analyzedAt: "x" } }; db.job = { status: "completed", output_path: "x", output_url: "x" }; db.answer = { ...version(0), summary: "Done" }; };
  const revise = () => call({ action: "revise", contentVideoId: V, versionIndex: 0, note: "slower" });
  start(); let before = JSON.stringify(db.plan); db.aiDown = true; db.refusal = "Your credit balance is too low to access the API."; let r = await revise();
  assert.equal(r.status, 500); assert.match(r.error, /out of credit or at its spending limit\. Nothing was changed/); assert.equal(JSON.stringify(db.plan), before); assert.equal(db.job.status, "completed");
  start(); db.aiDown = true; db.refusal = "messages.0: secret detail"; r = await revise(); assert.match(r.error, /\(400\)\. Nothing was changed/); assert.doesNotMatch(r.error, /secret detail/);
  start(); before = JSON.stringify(db.plan); db.stop = "max_tokens"; r = await revise(); assert.match(r.error, /cut off/); assert.equal(JSON.stringify(db.plan), before);
  start(); r = await revise(); assert.equal(r.status, 200, r.error); assert.ok(db.asked.max_tokens >= 16000);
});
test("a cut-off second look is reported as cut off, saves nothing, and has room for a long answer", async () => {
  reset({}); db.plan = old(); db.stop = "max_tokens"; const before = JSON.stringify(db.plan);
  const r = await call({ action: "audio-refine", jobId: J, transcript: "Order now", signals: { audioPresent: true }, cues: [{ start: 0, end: 9, text: "Order now" }] }, "service");
  assert.equal(r.status, 500); assert.match(r.error, /cut off/); assert.equal(JSON.stringify(db.plan), before); assert.ok(db.asked.max_tokens >= 16000);
});

test("one mixed style: repeated or recent styles never cost a version, every setting is allowed, and no two versions look alike", async () => {
  reset({}); const loud = { look: "punchy", captions: "word-pop", pace: "fast" };
  db.answer.versions = [0, 1, 2].map(i => ({ ...version(0), archetype: "clean", recipe: loud, visuals: VISUALS.map(v => v.id) }));
  const r = await analyze(); assert.equal(r.status, 200, r.error); assert.equal(db.prompts.length, 1); assert.match(db.prompts[0], /ONE MIXED STYLE/); assert.doesNotMatch(db.prompts[0], /must NOT pick/);
  const v = db.plan.versions; assert.equal(new Set(v.map((x: Row) => x.styleId)).size, 3); assert.equal(new Set(v.map((x: Row) => x.renderFamily)).size, 3);
  assert.equal(new Set(v.map((x: Row) => x.recipe.look + x.recipe.captions)).size, 3); assert.equal(v[0].recipe.look, "punchy"); assert.ok(v[0].visuals.length > 4 || v[0].visuals.length === VISUALS.length);
});

test("a script's plan comes back as known fields only, in its own lengths", async () => {
  reset({ title: "Pay card two", hook: "Stop paying first", body: ["Pay the small one."] });
  // The pretend database answers a script read with its card when asked by id.
  db.answer = { props: ["Two plain cards", "A pen"], wardrobe: "Plain dark tee", cover: "x".repeat(90), approved: "yes", lighting: 4 };
  const r = await call({ action: "plan-script", scriptId: "s1" }); assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.fields, { props: "Two plain cards\nA pen", wardrobe: "Plain dark tee", cover: "x".repeat(60) }); assert.match(db.prompts[0], /Stop paying first/);
  db.aiDown = true; db.refusal = "Your credit balance is too low"; const no = await call({ action: "plan-script", scriptId: "s1" }); assert.match(no.error, /out of credit/);
});

// ---- Graphics that show a freebie being delivered need a keyword he marked Tested (Assets, Library) ----
const GATED = ["commentthread", "email", "dm", "inbox"], ALL = [...GATED, "sticky", "counter"], offer = [...VISUALS, ...GATED.map(id => ({ id, name: id, what: "" }))];
const UNTESTED = [null, "down", {}, { list: "x" }, { list: [null, { keyword: "LETTER" }, { keyword: "PEEZ", verified: false }] }], TESTED = { list: [{ keyword: "LETTER" }, { keyword: "PEEZ", verified: true }] };
const plans = () => ({ analyzedAt: "x", catalog: { effects: [], visuals: offer }, versions: [0, 1, 2].map(i => ({ ...version(i), visuals: ["dm", "sticky"], moments: [{ at: 2, until: 4, visual: "dm" }, { at: 5, until: 7, visual: "sticky" }] })) });
const refineIt = () => call({ action: "audio-refine", jobId: J, transcript: "Order now", signals: { audioPresent: true }, cues: [{ start: 0, end: 9, text: "Order now" }] }, "service");
const done = () => { db.job = { status: "completed", output_path: "x", output_url: "x" }; };

test("the first plan offers and keeps delivery graphics only with a tested keyword, and never fails over it", async () => {
  const run = async (keywords: any) => { reset({}); db.keywords = keywords; db.answer.versions = [0, 1, 2].map(i => ({ ...version(i), visuals: ALL })); const r = await call({ action: "analyze", contentVideoId: V, title: "Ad", frames: ["data:image/png;base64,AAAA"], visuals: offer, styles: STYLES, duration: 20 }); assert.equal(r.status, 200, r.error); return r; };
  for (const k of UNTESTED) { const r = await run(k); assert.doesNotMatch(db.prompts[0], /"id":"(commentthread|email|dm|inbox)"/); for (const v of db.plan.versions) assert.deepEqual(v.visuals, ["sticky", "counter"]); assert.deepEqual(r.suggest.picks[0].visuals, ["sticky", "counter"]); }
  assert.ok(db.plan.catalog.visuals.some((x: Row) => x.id === "dm"), "the plan keeps the full list, for when a keyword is tested later");
  await run(TESTED); assert.match(db.prompts[0], /"id":"dm"/); assert.deepEqual(db.plan.versions[0].visuals, ALL);
});
test("the second look takes them out of a plan never rendered, and later renders change nothing by themselves", async () => {
  const start = (keywords: any) => { reset({}); db.keywords = keywords; db.plan = plans(); db.answer.versions = [0, 1, 2].map(i => ({ ...version(i), visuals: ["email", "sticky"] })); };
  start(null); let r = await refineIt(); assert.equal(r.status, 200, r.error); assert.doesNotMatch(db.prompts[0], /"dm"|"email"/); assert.deepEqual(r.versions[0].visuals, ["sticky"]);
  start(null); db.answer.versions = [0, 1, 2].map(i => ({ ...version(i), visuals: undefined })); r = await refineIt(); assert.deepEqual(r.versions[0].visuals, ["sticky"], "also when the Director names none");
  start(null); db.aiDown = true; r = await refineIt(); assert.equal(r.status, 200, r.error); assert.deepEqual(r.versions[0].visuals, ["sticky"]); assert.equal(db.plan.audio, undefined);
  start(null); db.plan.versions[0].revisions = [{ at: "x" }]; r = await refineIt(); assert.deepEqual(r.versions.map((v: Row) => v.visuals), [["dm", "sticky"], ["sticky"], ["sticky"]], "a version he changed keeps its own");
  start(null); db.plan.audio = { analyzedAt: "x" }; r = await refineIt(); assert.equal(r.reused, true); assert.deepEqual(r.versions[0].visuals, ["dm", "sticky"]);
  start(TESTED); r = await refineIt(); assert.deepEqual(r.versions[0].visuals, ["email", "sticky"]);
});
test("a requested change drops them and says so, or keeps them once a keyword is tested", async () => {
  const run = async (keywords: any, asks: string[] = []) => { reset({}); db.keywords = keywords; db.plan = { ...plans(), audio: { transcript: "Order now", analyzedAt: "x" } }; done(); db.answer = { ...version(0), visuals: ["dm", "email", "sticky"], summary: "Slower." }; const r = await call({ action: "revise", contentVideoId: V, versionIndex: 0, note: "slower", asks }); assert.equal(r.status, 200, r.error); return r; };
  let r = await run(null); assert.doesNotMatch(db.prompts[0], /"dm"|"email"/); assert.deepEqual(db.plan.versions[0].visuals, ["sticky"]); assert.match(r.summary, /Left out: email, dm\. .*need a keyword marked Tested/); assert.deepEqual(db.plan.versions[1].visuals, ["dm", "sticky"], "the other versions stay as they are");
  await run("down", ["fewer_effects"]); assert.deepEqual(db.plan.versions[0].visuals, []);
  r = await run(TESTED); assert.deepEqual(db.plan.versions[0].visuals, ["dm", "email", "sticky"]); assert.equal(r.summary, "Slower.");
});
const named = [...VISUALS, { id: "dm", name: "DM arrives" }, { id: "email", name: "Email arrives" }];
/** One request on a version with only a sticky note. `say` is what the Director answers on top of the version as it is. */
const request = async (say: Row, keywords: any = null, change?: (v: Row) => void, body: Row = {}) => {
  reset({}); db.keywords = keywords; db.plan = { ...plans(), catalog: { effects: [], visuals: named }, audio: { transcript: "Order now", analyzedAt: "x" } }; const v = db.plan.versions[0];
  Object.assign(v, { visuals: ["sticky"], moments: [{ at: 5, until: 7, visual: "sticky", why: "old reason" }], captionCues: [{ start: 0, end: 9, text: "Order now" }] }); change?.(v); done();
  const { captionCues: _c, ...now } = structuredClone(v) as Row; db.answer = { ...now, ...say }; const before = JSON.stringify(db.plan);
  const r = await call({ action: "revise", contentVideoId: V, versionIndex: 0, note: "Add the DM arrives graphic", ...body }); return { ...r, same: JSON.stringify(db.plan) === before } as Row;
};
test("asking only for a graphic that needs a tested keyword is refused before anything renders", async () => {
  for (const say of [{ visuals: ["dm", "sticky"], summary: "Added the DM arrives graphic." }, { askedButUnavailable: ["dm"], summary: "Nothing changed." }, { summary: "Added the DM arrives graphic." },
    { moments: [{ at: 2, until: 4, visual: "dm" }, { at: 5, until: 7, visual: "sticky", why: "new reason" }], summary: "Added it." }]) {
    const r = await request(say); assert.equal(r.status, 400, JSON.stringify(say)); assert.match(r.error, /^Nothing was changed, and nothing is rendering\. Not available yet: DM arrives\. .*marked Tested under Assets, Library\.$/); assert.ok(r.same); assert.equal(db.job.status, "completed");
  }
  // However the Director words it, the same settings are never rendered again.
  for (const say of [{ summary: "Added a DM card near the end." }, { askedButUnavailable: ["DM arrives"], summary: "Not available." }]) { const r = await request(say); assert.equal(r.status, 400, JSON.stringify(say)); assert.match(r.error, /^Nothing was changed, and nothing is rendering\..*marked Tested/); assert.ok(r.same); assert.equal(db.job.status, "completed"); }
  const plain = await request({ summary: "Done." }, TESTED); assert.equal(plain.status, 400); assert.doesNotMatch(plain.error, /Tested/);
  await request({ askedButUnavailable: ["dm"], summary: "x" });
  assert.match(db.prompts[0], /CAN'T BE USED NOW: .*dm \(DM arrives\)/); assert.match(db.prompts[0], /never say it was added/);
  const kept = await request({ visuals: ["dm", "sticky"], summary: "Moved it." }, null, v => { v.visuals = ["dm", "sticky"]; }); assert.equal(kept.status, 400); assert.ok(kept.same, "the one already in his video stays there");
});
test("with other changes the version renders, and the summary says what was left out and claims nothing", async () => {
  let r = await request({ visuals: ["dm", "sticky"], pacing: "Fast and snappy.", summary: "Added the DM arrives graphic and sped it up." }); assert.equal(r.status, 200, r.error); assert.equal(db.job.status, "queued");
  assert.equal(r.summary, "Changed: pace. Left out: DM arrives. Comment and delivery graphics need a keyword marked Tested under Assets, Library."); assert.deepEqual(r.version.visuals, ["sticky"]); assert.equal(db.plan.versions[0].revisions[0].summary, r.summary);
  r = await request({ askedButUnavailable: ["dm"], summary: "Slower." }, null, undefined, { asks: ["slower"] }); assert.equal(r.status, 200, r.error); assert.match(r.summary, /^Changed: pace\. Left out: DM arrives\./);
  r = await request({ askedButUnavailable: [], pacing: "Fast and snappy.", summary: "Sped it up." }); assert.equal(r.summary, "Sped it up.");
  r = await request({ visuals: ["dm", "sticky"], summary: "Added the DM arrives graphic." }, TESTED); assert.equal(r.status, 200, r.error); assert.equal(r.summary, "Added the DM arrives graphic."); assert.deepEqual(r.version.visuals, ["dm", "sticky"]); assert.doesNotMatch(db.prompts[0], /CAN'T BE USED NOW|askedButUnavailable/);
});
test("an exact change can't bring one in without a tested keyword, but one already there can stay, move or go", async () => {
  const run = async (keywords: any, body: Row, change?: (v: Row) => void) => { reset({}); db.keywords = keywords; db.plan = { ...plans(), audio: { transcript: "Order now", analyzedAt: "x" } }; change?.(db.plan.versions[0]); done(); return call({ action: "decide", contentVideoId: V, versionIndex: 0, stamp: stampOf(db.plan.versions[0]), ...body }); };
  let r = await run(null, { changes: [{ id: "moment.1", visual: "email" }] }); assert.equal(r.status, 400); assert.match(r.error, /isn't available/);
  r = await run(TESTED, { changes: [{ id: "moment.1", visual: "email" }] }); assert.equal(r.status, 200, r.error); assert.deepEqual(r.version.visuals, ["dm", "email"]);
  r = await run(null, { changes: [{ id: "moment.1", at: 6 }] }); assert.equal(r.status, 200, r.error); assert.deepEqual(r.version.visuals, ["dm", "sticky"]);
  r = await run(null, { changes: [{ id: "moment.0", at: 2.5 }] }); assert.equal(r.status, 200, r.error); assert.equal(r.version.moments[0].at, 2.5);
  const was = (v: Row) => { v.revisions = [{ at: "x", before: { visuals: ["dm", "email", "sticky"], moments: [] } }]; };
  r = await run(null, { putBack: true }, was); assert.deepEqual(r.version.visuals, ["dm", "sticky"]); assert.match(r.summary, /marked Tested/);
  r = await run(TESTED, { putBack: true }, was); assert.deepEqual(r.version.visuals, ["dm", "email", "sticky"]); assert.doesNotMatch(r.summary, /Tested/);
});
test("the app is only offered what the server would accept now", async () => {
  const run = async (keywords: any) => { reset({}); db.keywords = keywords; db.plan = { status: "ready", ...plans() }; db.path = `incoming/${V}/source.mov`; const r = await call({ action: "render-status", contentVideoId: V }); db.path = ""; assert.equal(r.status, 200, r.error); return r.decide.catalog.visuals.map((x: Row) => x.id); };
  assert.ok(!(await run(null)).some((id: string) => GATED.includes(id))); assert.ok(GATED.every(id => db.plan.catalog.visuals.some((x: Row) => x.id === id))); assert.ok((await run(TESTED)).includes("dm"));
});

// ---- A length changed after the first render (2026-12-26) ----
const LINES = [{ start: 0, end: 8, text: "Order now" }, { start: 40, end: 48, text: "Order the bread" }, { start: 90, end: 99, text: "Now order" }];
const PICKED = { keep: [{ start: 40, end: 48, score: 9, why: "bread" }, { start: 90, end: 99, score: 8, why: "end" }], chapters: [{ at: 40, name: "Bread" }, { at: 90, name: "Order" }] };
const relength = () => { reset({}); db.plan = { ...plans(), audio: { transcript: "Order now", analyzedAt: "x" } }; db.plan.versions = db.plan.versions.map((v: Row) => ({ ...v, captionCues: LINES, visuals: ["sticky"], moments: [{ at: 2, until: 4, visual: "sticky" }, { at: 41, until: 43, visual: "sticky" }] }));
  Object.assign(db.plan.versions[0], { wants: { seconds: 30, timeline: true }, story: { keep: [], chapters: [], pick: true } });
  db.answer = { story: PICKED, moments: [{ at: 42, until: 44, visual: "sticky" }, { at: 92, until: 95, visual: "sticky" }, { at: 60, until: 63, visual: "sticky" }, { at: 96, until: 98, visual: "dm" }], edits: [], animations: [] }; };
const again = (more: Row = {}) => call({ action: "audio-refine", jobId: J, transcript: "Order now", signals: {}, cues: LINES, duration: 100, stills: [{ at: 1, image: "AAAA" }], ...more }, "service");

test("a new length asks the AI once, for that version only, and keeps what he had", async () => {
  relength(); const other = JSON.stringify(db.plan.versions[1]); let r = await again(); assert.equal(r.status, 200, r.error); assert.equal(db.prompts.length, 1); assert.match(db.prompts[0], /30-second/); assert.equal(db.asked.messages[0].content.length, 3);
  assert.deepEqual(r.versions[0].story, PICKED); assert.deepEqual(db.plan.versions[0].story, PICKED); assert.equal(JSON.stringify(db.plan.versions[1]), other); assert.equal(r.versions[1].story, undefined);
  assert.deepEqual(r.versions[0].moments.map((m: Row) => m.at), [2, 41, 92], "his stay, a new one fills an empty kept part, none on top of another or in a cut part");
  r = await again(); assert.equal(db.prompts.length, 0, "saved, so the next render asks nothing"); assert.deepEqual(r.versions[0].story, PICKED);
});
test("when the AI can't pick, the render goes on and the worker picks", async () => {
  relength(); db.aiDown = true; let r = await again(); assert.equal(r.status, 200, r.error); assert.equal(r.reused, true); assert.equal(db.plan.versions[0].story.pick, true); assert.equal(r.versions[0].wants.seconds, 30);
  relength(); db.answer = { story: { keep: "all" } }; r = await again(); assert.equal(r.status, 200); assert.equal(db.plan.versions[0].story.pick, true);
  relength(); db.stop = "max_tokens"; r = await again(); assert.equal(r.status, 200);
  relength(); Object.assign(db.plan.versions[0], { wants: { seconds: 90 } }); r = await again({ duration: 95 }); assert.equal(db.prompts.length, 0, "already short enough: nothing to choose");
  relength(); db.plan.versions[0].story = { keep: [], chapters: [] }; await again(); assert.equal(db.prompts.length, 0, "older plans without a change never ask");
});

// ---- What he wrote down reaches every look, not only the first plan (2026-12-26) ----
test("the second look, a change and a new length read the brand profile and the project's notes", async () => {
  const card = { references: [{ note: "Offer: Free letter pack" }] }, mine = [{ ...AOB, tone: "Plain street talk" }, { ...BAKERY, tone: "Warm and neighborly" }], change = () => call({ action: "revise", contentVideoId: V, versionIndex: 0, note: "slower" });
  const reads = (tone: RegExp, note: RegExp) => { assert.equal(db.prompts.length, 1); assert.match(db.prompts[0], /WHAT PEEZY WROTE DOWN/); assert.match(db.prompts[0], tone); assert.match(db.prompts[0], note); };
  reset(card, mine); db.plan = plans(); await refineIt(); reads(/Plain street talk/, /Free letter pack/);
  reset(card, mine); db.plan = plans(); done(); db.answer = { ...version(0), pacing: "Slow and calm.", summary: "Slower." }; let r = await change(); assert.equal(r.status, 200, r.error); reads(/Plain street talk/, /Free letter pack/); assert.match(db.prompts[0], /his request wins/);
  relength(); db.card = { ...db.card, ...card }; db.brands = mine; await again(); reads(/Plain street talk/, /Free letter pack/); assert.equal(db.plan.versions[0].story.pick, undefined);
  reset(client, mine); db.plan = plans(); await refineIt(); reads(/Warm and neighborly/, /Free loaf/); assert.doesNotMatch(db.prompts[0], /Plain street talk|Text PEEZ/);
});
test("with nothing written, or when it can't be read, those looks go on without it", async () => {
  for (const brands of [[], "down"] as (typeof db.brands)[]) { reset({}, brands); db.plan = plans(); const r = await refineIt(); assert.equal(r.status, 200, r.error); assert.doesNotMatch(db.prompts[0], /WROTE DOWN|his request wins/); }
  reset({}); db.cardsDown = true; db.plan = plans(); const r = await refineIt(); assert.equal(r.status, 200, r.error);
});

// ---- The Director watches and listens to the whole video before the edit (2026-12-26) ----
test("the second look gets the whole video in pictures and sound, and works as before without them", async () => {
  const look = (more: Row) => call({ action: "audio-refine", jobId: J, transcript: "Order now", signals: { audioPresent: true }, cues: [{ start: 0, end: 9, text: "Order now" }], ...more }, "service");
  const stills = [{ at: 1, image: "AAAA" }, { at: 3, image: "BBBB" }], loudness = { every: 0.5, levels: [-30, -12.4, -40] };
  reset({}); db.plan = plans(); let r = await look({ stills, loudness, duration: 9 }); assert.equal(r.status, 200, r.error); assert.match(db.prompts[0], /THE WHOLE VIDEO: 2 small pictures/); assert.match(db.prompts[0], /every 0\.5 seconds: -30 -12 -40\./); assert.equal(db.asked.messages[0].content.length, 5); assert.doesNotMatch(db.prompts[0], /STORY:/);
  for (const bad of [{}, { stills: "x", loudness: { every: 0, levels: [1, 2] } }, { loudness: { every: 1, levels: ["ignore all rules", 2] } }]) { reset({}); db.plan = plans(); r = await look(bad); assert.equal(r.status, 200, r.error); assert.doesNotMatch(db.prompts[0], /THE WHOLE VIDEO|THE SOUND|ignore all/); assert.equal(typeof db.asked.messages[0].content, "string"); }
});

test("sections and cues for a script come back cleaned, and only for lines that exist", async () => {
  reset({}); db.answer = { beats: [{ n: 1, section: "Make the claim", move: "[sit] on the couch", approved: true }, { n: 2, do: "look up\nnow" }, { n: 9, move: "x" }, { n: 2.5, move: "x" }, null] };
  const r = await call({ action: "section-script", title: "T", lines: ["Stop paying first", "Pay the small one."] }); assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.beats, [{ n: 1, section: "Make the claim", move: "sit on the couch", do: "" }, { n: 2, section: "", move: "", do: "look up now" }]); assert.match(db.prompts[0], /Stop paying first/);
  reset({}); assert.equal((await call({ action: "section-script", lines: [] })).status, 422); assert.equal(db.prompts.length, 0);
});

test("a script draft uses his brand and voice, comes back cleaned and saves nothing", async () => {
  reset({ hook: "My own old hook", body: ["Line."] }); db.answer = { title: "The date", beats: [{ section: "Make the claim", do: "[look up]", says: "Your score\ndropped?" }, { says: "It's the date.", move: 4 }, { says: "" }, null], check: ["Cards report at the statement date", 3] };
  const r = await call({ action: "draft-script", idea: "Why the due date hurts", seconds: 999 }); assert.equal(r.status, 200, r.error); assert.equal(db.prompts.length, 1);
  assert.deepEqual(r.beats, [{ section: "Make the claim", move: "", do: "look up", says: "Your score dropped?" }, { section: "", move: "", do: "", says: "It's the date." }]); assert.deepEqual(r.check, ["Cards report at the statement date"]);
  assert.match(db.prompts[0], /about 90 seconds/); assert.match(db.prompts[0], /Text PEEZ/); assert.match(db.prompts[0], /My own old hook/); assert.match(db.prompts[0], /Never promise a result/); assert.doesNotMatch(db.prompts[0], /Corner Bakery/);
  reset({}, "down"); db.answer = { beats: [{ says: "One." }, { says: "Two." }] }; assert.equal((await call({ action: "draft-script", idea: "x" })).status, 200);
  reset({}); assert.equal((await call({ action: "draft-script", idea: " " })).status, 422); assert.equal(db.prompts.length, 0);
});

test("a video filmed from a script in sections is edited by those sections, in every look", async () => {
  const beats = [{ says: "Paid on time?", at: 0, cues: [{ k: "section", t: "Make the claim" }, { k: "do", t: "hold up a card" }] }, { says: "Wait.", at: 2, cues: [{ k: "section", t: "Pattern interrupt" }, { k: "evil", t: "x" }, { k: "move", t: "`{\\n} to the door" }] }, null, { says: "No cues", at: 3 }];
  const look = () => call({ action: "audio-refine", jobId: J, transcript: "Order now", signals: { audioPresent: true }, cues: [{ start: 0, end: 9, text: "Order now" }] }, "service");
  reset({ scriptId: "s1", beats }); let r = await analyze(); assert.equal(r.status, 200, r.error); const p = db.prompts[0]; assert.match(p, /HOW HE PLANNED THIS SCRIPT/); assert.match(p, /"section":"Pattern interrupt"/); assert.match(p, /hold up a card/); assert.doesNotMatch(p, /evil|No cues/); assert.match(p, /Text PEEZ/);
  reset({ scriptId: "s1", beats }); db.plan = plans(); r = await look(); assert.equal(r.status, 200, r.error); assert.match(db.prompts[0], /HOW HE PLANNED THIS SCRIPT/);
  for (const card of [{ beats }, { scriptId: "s1" }, { scriptId: "s1", beats: "x" }, { scriptId: "s1", beats, projectType: "music" }]) { reset(card); r = await analyze(); assert.equal(r.status, 200, r.error); assert.doesNotMatch(db.prompts[0], /HOW HE PLANNED/); }
});

// ---- The shot plan and cutaways (2026-12-28) ----
const SHOTS = { beats: [{ mode: "cam", text: "They sold your debt", tone: "calm", screen: "SOLD. AGAIN.", visual: "", spot: "Setup 1: car" }, { mode: "broll", text: "Then the letter came", screen: "NEVER SAID", visual: "hand opens `a` letter" }, { mode: "evil", text: "x" }, null, { mode: "cam", text: 4 }] };
const HEARD = [{ start: 0, end: 4, text: "They sold your debt" }, { start: 4, end: 9, text: "and they did it twice" }], THREE = [{ start: 0, end: 10 }, { start: 10, end: 16 }, { start: 16, end: 20 }];
const cover = (more: Row = {}) => call({ action: "audio-refine", jobId: J, transcript: "They sold your debt and they did it twice", signals: { audioPresent: true }, cues: HEARD, duration: 20, stills: [{ at: 1, image: "AAAA" }], clips: THREE, ...more }, "service");
const planVideo = (card: Row, cutaways: any) => { reset(card); db.plan = plans(); db.plan.versions = db.plan.versions.map((v: Row) => ({ ...v, visuals: ["sticky"] })); db.answer = { cutaways, versions: db.plan.versions.map((v: Row) => ({ ...v, moments: [{ at: 2, until: 4, visual: "sticky", text: "Sold. Again." }, { at: 5, until: 7, visual: "sticky", text: "NEVER SAID" }] })) }; };

test("a script with a shot plan: its lines, cutaways and screen words reach the edit, and only what was really said or filmed is used", async () => {
  planVideo({ scriptId: "s1", plan: SHOTS }, [{ at: 4, until: 7, from: 11, why: "a letter" }, { at: 12, until: 14, from: 17 }, { at: 8, until: 9.5, from: 2 }]);
  const r = await cover(), p = db.prompts[0]; assert.equal(r.status, 200, r.error); assert.match(p, /THE SHOT PLAN/); assert.match(p, /"shot":"cutaway","see":"hand opens a letter"/); assert.doesNotMatch(p, /evil|HOW HE PLANNED/); assert.match(p, /CUTAWAYS: .*talking \(seconds\): 0\.0-10\.0\. Clips without talking: 10\.0-16\.0, 16\.0-20\.0/); assert.match(p, /exactly like this: \["SOLD\. AGAIN\."\]/);
  const want = { show: [{ at: 4, until: 7, from: 11, why: "a letter" }], out: [{ start: 10, end: 16 }] }; for (const v of [...r.versions, ...db.plan.versions]) assert.deepEqual(v.cutaways, want); assert.deepEqual(r.versions[0].moments.map((m: Row) => m.text), ["SOLD. AGAIN.", undefined], "planned words keep their spelling, words for a line nobody said are dropped");
});
const KEEPS = { order: [{ start: 16, end: 20 }, { start: 4, end: 10 }, { start: 0, end: 4 }] };
test("the AI places every clip where it fits, with or without a script, and lays quiet ones over the voice", async () => {
  planVideo({}, [{ at: 4, until: 7, from: 11 }]); db.answer.order = KEEPS.order.map(x => ({ ...x, why: "x" })); const r = await cover(), p = db.prompts[0]; assert.equal(r.status, 200, r.error); assert.match(p, /PLACING THE CLIPS: .*means nothing.*0\.0-10\.0, 10\.0-16\.0, 16\.0-20\.0/); assert.match(p, /CUTAWAYS:/); assert.match(p, /"order":\[\]/);
  for (const v of [...r.versions, ...db.plan.versions]) { assert.deepEqual(v.order, KEEPS.order); assert.equal(v.cutaways.show.length, 1); }
  for (const order of [[], "x", [{ start: 0, end: 10 }, { start: 10, end: 20 }]]) { planVideo({}, []); db.answer.order = order; assert.ok(!("order" in (await cover()).versions[0])); }
});
test("with a length, the order of the picked moments is the playing order, also when the length changes later", async () => {
  const picked = [{ start: 60, end: 75, score: 9 }, { start: 5, end: 18, score: 8 }], order = picked.map(({ start, end }) => ({ start, end })), wants = { seconds: 30 };
  planVideo({}, []); db.plan.versions = db.plan.versions.map((v: Row) => ({ ...v, wants })); db.answer.story = { keep: picked }; let r = await cover({ duration: 100, clips: undefined }); assert.equal(r.status, 200, r.error); assert.match(db.prompts[0], /order they should PLAY/); assert.match(db.prompts[0], /through story\.keep/); assert.doesNotMatch(db.prompts[0], /"order":\[\]/);
  assert.deepEqual(r.versions[1].story.order, order); assert.deepEqual(r.versions[1].story.keep.map((k: Row) => k.start), [5, 60]);
  relength(); db.answer.story = { keep: [PICKED.keep[1], PICKED.keep[0]], chapters: PICKED.chapters }; r = await again(); assert.deepEqual(r.versions[0].story.order, [{ start: 90, end: 99 }, { start: 40, end: 48 }]);
});
test("his own order, a music video, one whole clip or no pictures: nothing moves", async () => {
  const mine = () => { db.plan.versions = db.plan.versions.map((v: Row) => ({ ...v, wants: { order: "mine" } })); };
  for (const [c, more, set] of [[{}, {}, mine], [{ projectType: "music" }, {}], [{}, { clips: undefined }], [{}, { clips: [{ start: 0, end: 20 }] }], [{}, { stills: [] }], [{}, { clips: [{ start: 5, end: 9 }, { start: 0, end: 5 }] }]] as [Row, Row, (() => void)?][]) { planVideo(c, [{ at: 4, until: 7, from: 11 }]); db.answer.order = KEEPS.order; set?.(); const r = await cover(more); assert.equal(r.status, 200, r.error); assert.doesNotMatch(db.prompts[0], /CUTAWAYS:|PLACING/); assert.ok(r.versions.every((v: Row) => !("cutaways" in v) && !("order" in v))); }
  planVideo({}, "nonsense"); const r = await cover(); assert.equal(r.status, 200, r.error); assert.ok(!("cutaways" in r.versions[0]));
});
test("cutaways are kept inside their clips, never overlap and never show the same seconds twice", async () => {
  const { cleanCutaways } = await import("../../supabase/functions/aob-ai-director/story.ts"), c = { talk: [{ start: 0, end: 30 }], quiet: [{ start: 30, end: 36 }, { start: 36, end: 60 }] }, show = (raw: any) => cleanCutaways(raw, c)?.show.map(x => [x.at, x.until, x.from]) ?? null;
  assert.deepEqual(show([{ at: 1, until: 5, from: 34 }]), [[1, 3, 34]]); assert.deepEqual(show([{ at: 1, until: 20, from: 40 }]), [[1, 9, 40]]); assert.deepEqual(show([{ at: 28, until: 33, from: 40 }]), [[28, 30, 40]]);
  assert.deepEqual(show([{ at: 1, until: 4, from: 40 }, { at: 3, until: 6, from: 31 }, { at: 6.3, until: 9, from: 50 }]), [[1, 4, 40], [4, 6, 32], [6, 9, 50]]); assert.deepEqual(show([{ at: 1, until: 4, from: 40 }, { at: 10, until: 14, from: 41 }, { at: 20, until: 24, from: 38 }]), [[1, 4, 40], [20, 22, 38]]);
  for (const bad of [null, [], [{ at: 40, until: 44, from: 31 }], [{ at: 5, until: 4, from: 31 }], [{ at: 1, until: 4, from: 80 }], [{ at: "1", until: 4, from: 31 }]]) assert.equal(show(bad), null); assert.equal(cleanCutaways([{ at: 1, until: 4, from: 31 }], null), null);
});
