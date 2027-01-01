import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { applyDecisions, canPutBack, endOf, graphicOf, putBack, settingsOf, slim, stampOf, summaryOf, withRevision, DecideError, GRAPHICS, aiMay, pickOnly } from "../../supabase/functions/aob-ai-director/decide.ts";
import { catalog } from "../../app/src/lib/catalog.ts";
import { contextOf, decisionsOf, edit, lengthOf, missed, noteFor, playAt, savedPending, split, summary } from "../../app/src/lib/decisions.ts";

const cat = { effects: [{ id: "slam", name: "Big word slam" }, { id: "bar", name: "Highlight bar" }], visuals: ["step", "sticky", "scribble", "papercut", "window", "click"].map(id => ({ id, name: id })) };
const cues = [{ start: 0, end: 4, text: "Your credit is your street rep" }, { start: 4, end: 20, text: "Pay it before the statement date" }];
const make = () => ({ name: "Hype", archetype: "hype", styleId: "s1", hookFx: "slam", fxName: "Big word slam", hookWord: "credit", color: "grade", visuals: ["step", "papercut"],
  recipe: { look: "punchy", frame: "full", captions: "word-pop", captionSize: "large", captionColor: "gold", pace: "fast", camera: "handheld", transition: "flash" },
  edits: [{ at: 2, until: 3, type: "punch-in", why: "credit" }, { at: 5, until: 6.5, type: "hard-punch", why: "" }],
  animations: [{ at: 1, until: 1.12, type: "flash", text: "", why: "" }, { at: 4, until: 5, type: "word-pop", text: "credit", why: "" }],
  moments: [{ at: 6, until: 9, visual: "step", why: "pay" }], captionStyle: "Big", pacing: "Fast", transitions: "Flash", motion: "Bold zooms", sound: "Voice clarity" });
const ctx = { ...cat, end: 20, said: cues.map(c => c.text).join(" ") };
const go = (changes: unknown, v = make()) => applyDecisions(v, changes, ctx);
const no = (changes: unknown, msg: RegExp, v = make()) => assert.throws(() => go(changes, v), (e: unknown) => e instanceof DecideError && msg.test(e.message));

test("several changes land together and the original stays as it was", () => {
  const v = make(), kept = JSON.stringify(v);
  const out = applyDecisions(v, [{ id: "recipe.look", value: "natural" }, { id: "hook", value: "bar" }, { id: "edit.0", at: 3, len: 1.5, type: "hard-punch" }, { id: "anim.0", off: true }], ctx);
  assert.equal(JSON.stringify(v), kept);
  assert.equal(out.version.recipe.look, "natural"); assert.equal(out.version.color, "original");
  assert.deepEqual([out.version.hookFx, out.version.fxName], ["bar", "Highlight bar"]);
  assert.deepEqual(out.version.edits.map(e => [e.at, e.until, e.type]), [[3, 4.5, "hard-punch"], [5, 6.5, "hard-punch"]]);
  assert.deepEqual(out.version.animations.map(a => a.type), ["word-pop"]);
  assert.equal(out.version.styleId, "s1"); assert.deepEqual(out.version.recipe.pace, "fast");
  assert.deepEqual(out.rows.map(r => [r.before, r.after]), [["Punchy, bright color", "Natural color"], ["Big word slam", "Highlight bar"], ["Zoom in at 0:02 for 1 s", "Big zoom in at 0:03 for 1.5 s"], ["Flash at 0:01", "Off"]]);
});
test("one bad change refuses them all, with the reason", () => {
  no([], /no changes/); no([{ id: "recipe.look", value: "neon" }], /isn't one the renderer has/); no([{ id: "recipe.look", value: "punchy" }], /already set/);
  no([{ id: "styleId", value: "x" }], /isn't something/); no([{ id: "recipe.constructor", value: "x" }], /isn't one/); no([{ id: "hook", value: "nope" }], /isn't available/);
  no([{ id: "edit.0", at: 0.5 }], /can't start before 0:01/); no([{ id: "edit.0", at: "x" }], /can't start/); no([{ id: "edit.0", len: 9 }], /0.4 to 8 seconds/); no([{ id: "edit.0", at: 40 }], /past the end/);
  no([{ id: "edit.0", at: 4.5 }], /overlap/); no([{ id: "edit.7", off: true }], /any more/); no([{ id: "edit.0", at: 3 }, { id: "edit.0", off: true }], /twice/);
  no([{ id: "edit.0", type: "flash" }], /renderer makes/); no([{ id: "anim.0", type: "shake", len: 2 }], /0.2 to 1.2/);
  no([{ id: "anim.1", text: "guaranteed" }], /isn't in what you say/); no([{ id: "anim.0", type: "word-pop" }], /Type the word/);
  no([{ id: "moment.0", visual: "window", at: 1 }], /1.5|0:01/); no([{ id: "moment.0", visual: "email" }], /isn't available/); no([{ id: "moment.0", visual: "papercut" }], /already in this version/);
  no([{ id: "color", value: "grade" }], /look decides/);
});
test("moving keeps the length, and a new kind keeps it when it fits", () => {
  assert.deepEqual(go([{ id: "edit.1", at: 10 }]).version.edits[1], { at: 10, until: 11.5, type: "hard-punch", why: "" });
  assert.deepEqual(go([{ id: "anim.1", type: "gold-sweep" }]).version.animations[1], { at: 4, until: 5, type: "gold-sweep", text: "", why: "" });
  assert.equal(go([{ id: "anim.1", type: "flash" }]).version.animations[1].until, 4.12);
});
test("a graphic leaves with its last moment", () => {
  assert.deepEqual(go([{ id: "moment.0", off: true }]).version.visuals, ["papercut"]);
  assert.deepEqual(go([{ id: "moment.0", visual: "window" }]).version.visuals, ["papercut", "window"]);
  const two = { ...make(), moments: [...make().moments, { at: 12, until: 14, visual: "step", why: "" }] };
  assert.deepEqual(go([{ id: "moment.0", off: true }], two).version.visuals, ["step", "papercut"]);
  assert.deepEqual(go([{ id: "visual.papercut", off: true }]).version.visuals, ["step"]);
  assert.deepEqual(go([{ id: "visual.papercut", visual: "sticky" }]).version.visuals, ["step", "sticky"]);
  const always = { ...make(), visuals: ["step", "sticky"] };
  no([{ id: "moment.0", visual: "sticky" }], /already in this version/, always);
});
test("every graphic is its own decision, and one without a time shows once", () => {
  const two = { ...make(), visuals: ["window", "click"], moments: [] as ReturnType<typeof make>["moments"] };
  assert.deepEqual(decisionsOf(two, ctx, false).filter(d => d.name === "Graphic").map(d => d.id), ["visual.window", "visual.click"]);
  const off = go([{ id: "visual.window", off: true }], two); assert.deepEqual(off.version.visuals, ["click"]); assert.match(off.rows[0].before, /once for a few seconds/);
  assert.deepEqual(go([{ id: "visual.window", visual: "sticky" }], two).version.visuals, ["sticky", "click"]);
  no([{ id: "visual.window", visual: "click" }], /already in this version/, two); no([{ id: "visual.window", visual: "window" }], /already set/, two);
  assert.deepEqual(go([{ id: "moment.0", visual: "papercut" }], { ...make(), visuals: ["step"] }).version.visuals, ["papercut"]);
});
test("two graphics can't share the screen, and a full-screen one stays short", () => {
  const two = { ...make(), visuals: ["step", "sticky"], moments: [...make().moments, { at: 12, until: 14, visual: "sticky", why: "" }] };
  no([{ id: "moment.0", at: 11 }], /Two graphics overlap/, two); assert.equal(go([{ id: "moment.0", at: 9 }], two).version.moments[0].until, 12);
  const old = { ...two, moments: [...two.moments, { at: 13, until: 16, visual: "step", why: "" }] };
  assert.equal(go([{ id: "moment.0", at: 7 }], old).version.moments.length, 3); // an overlap an older plan already had doesn't block another change
  const wide = { ...ctx, visuals: [...cat.visuals, { id: "statement", name: "Statement" }] }, long = { ...make(), moments: [{ at: 6, until: 12, visual: "step", why: "" }] };
  const out = applyDecisions(long, [{ id: "moment.0", visual: "statement" }], wide); assert.equal(out.version.moments[0].until, 10); assert.match(out.rows[0].after, /for 4 s/);
  assert.throws(() => applyDecisions(long, [{ id: "moment.0", visual: "statement", len: 6 }], wide), /4 seconds at most/);
});
test("a full-screen graphic an older plan saved too long is over after 4 seconds, for the overlap check too", () => {
  const v = { ...make(), visuals: ["statement", "step"], moments: [{ at: 4, until: 10, visual: "statement", why: "" }, { at: 12, until: 15, visual: "step", why: "" }] };
  assert.deepEqual(go([{ id: "moment.1", at: 8.5 }], v).version.moments.map(m => m.at), [4, 8.5]); assert.equal(go([{ id: "moment.1", at: 8 }], v).version.moments[1].at, 8);
  no([{ id: "moment.1", at: 7.5 }], /Two graphics overlap/, v);
});
test("words sent for a graphic stay with it", () => {
  const v = { ...make(), moments: [{ at: 6, until: 9, visual: "step", why: "", text: "Pay it", items: ["before"] }] };
  assert.deepEqual(go([{ id: "moment.0", at: 7 }], v).version.moments[0], { at: 7, until: 10, visual: "step", why: "", text: "Pay it", items: ["before"] });
});
test("a moment the renderer skips stays unseen when another one changes", () => {
  const v = { ...make(), visuals: ["step"], moments: [...make().moments, { at: 12, until: 14, visual: "sticky", why: "" }] };
  assert.deepEqual(go([{ id: "moment.0", at: 7 }], v).version.visuals, ["step"]);
});
test("broken data doesn't take the page or the render check down", () => {
  assert.doesNotThrow(() => stampOf(null as never));
  assert.doesNotThrow(() => decisionsOf({ ...make(), edits: [null], animations: [null], moments: [null], visuals: "step" } as never, ctx, false));
  const keep = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => JSON.stringify({ 0: { base: "a", changes: [null, { id: 4 }] }, 1: { base: "b", changes: [null, { id: "hook", value: "bar" }], lines: "x" }, 2: { base: "c", old: ["Look: a to b"] } }) };
  assert.deepEqual(savedPending("x"), { 1: { base: "b", changes: [{ id: "hook", value: "bar" }], lines: [] }, 2: { base: "c", changes: [], lines: [], old: ["Look: a to b"] } });
  (globalThis as { localStorage?: unknown }).localStorage = keep;
});
test("every graphic the app offers is one the renderer draws, listed once", () => {
  for (const v of catalog.visuals) assert.ok(graphicOf(v.id), v.id);
  const ids = GRAPHICS.flatMap(g => g.ids); assert.equal(new Set(ids).size, ids.length); assert.deepEqual([...ids].sort(), catalog.visuals.map(v => v.id).sort());
  assert.equal(new Set(GRAPHICS.map(g => g.draws)).size, GRAPHICS.length); assert.ok(!GRAPHICS.some(g => g.aob || g.always));
});
test("the stamp ignores key order and history, and moves with any setting", () => {
  const v = make(), flipped = Object.fromEntries(Object.entries(v).reverse()) as typeof v;
  assert.equal(stampOf(v), stampOf(flipped)); assert.equal(stampOf(v), stampOf(JSON.parse(JSON.stringify(v)))); assert.equal(stampOf(v), stampOf({ ...v, revisions: [{ at: "x" }] }));
  assert.notEqual(stampOf(v), stampOf(go([{ id: "edit.0", at: 2.5 }]).version)); assert.notEqual(stampOf(v), stampOf(go([{ id: "recipe.camera", value: "steady" }]).version));
});
test("history keeps five, one set of old settings, and putting back works both ways", () => {
  let v = make() as ReturnType<typeof make> & { revisions?: { before?: unknown }[] }; const first = stampOf(v);
  for (const at of [2.1, 2.2, 2.3, 2.4, 2.5, 2.6]) v = withRevision(v, go([{ id: "edit.0", at }], v).version, { at: "t", note: "", asks: [], summary: String(at) });
  assert.equal(v.revisions!.length, 5); assert.equal(v.revisions!.filter(r => r.before).length, 1); assert.ok(!JSON.stringify(slim(v)).includes("before"));
  const changed = stampOf(v), back = withRevision(v, putBack(v).version, { at: "t", note: "", asks: [], summary: "back" });
  assert.equal(back.edits[0].at, 2.5); assert.notEqual(stampOf(back), first); assert.equal(stampOf(putBack(back).version), changed);
  assert.equal(canPutBack(make()), false); assert.throws(() => putBack(make()), DecideError);
});
test("a long summary says how many, never half a list", () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ id: "x" + i, what: "Edit", before: "Zoom in at 0:02 for 1 s", after: "Off" }));
  assert.equal(summaryOf(rows), "9 exact changes: edit."); assert.equal(endOf({ captionCues: cues, edits: [{ until: 22 }] }), 22); assert.equal(endOf({ edits: [{ until: 22 }] }), 0);
});

// ---- The list on the phone ----
const yes = () => true;
test("the list holds every decision and offers only what renders", () => {
  const t = make(), c = contextOf(cat, 20, ctx.said, (_k, id) => id !== "click"), list = decisionsOf(t, c, false), of = (id: string) => list.find(d => d.id === id)!;
  assert.deepEqual(list.map(d => d.id), ["recipe.look", "recipe.frame", "recipe.captions", "recipe.captionSize", "recipe.captionColor", "recipe.pace", "recipe.camera", "recipe.transition", "hook", "visual.papercut", "edit.0", "edit.1", "anim.0", "anim.1", "moment.0"]);
  assert.equal(of("hook").off, undefined); assert.equal(of("anim.0").time!.len, undefined); assert.equal(of("recipe.frame").off, undefined);
  assert.ok(!of("moment.0").options!.some(o => o.value === "click"));
  assert.deepEqual(split(list).timed.map(d => d.id), ["anim.0", "edit.0", "anim.1", "edit.1", "moment.0"]);
  assert.equal(summary(list), "Punchy, bright color. One big word at a time. Fast, pauses cut and a little quicker. Handheld sway. Opens with: Big word slam. 2 timed edits, 2 animations, 2 graphics.");
});
test("settings the renderer ignores aren't offered", () => {
  const t = make(), c = contextOf(cat, 20, ctx.said, yes), after = go([{ id: "recipe.captions", value: "top-box" }]).version;
  assert.equal(decisionsOf(t, c, false, after).find(d => d.id === "recipe.captionColor")!.options, undefined);
  assert.equal(decisionsOf(t, c, true).find(d => d.id === "recipe.pace")!.options, undefined);
  const { recipe: _r, ...old } = make(), ids = decisionsOf(old, c, false).map(d => d.id);
  assert.deepEqual(ids, ["color", "hook", "visual.papercut", "moment.0"]);
  assert.equal(decisionsOf(t, contextOf(undefined, 20, "", yes), false).find(d => d.id === "hook")!.options, undefined);
});
test("tapping back to the plan's own value takes the change out", () => {
  const d = decisionsOf(make(), ctx, false).find(x => x.id === "edit.0")!; let l = edit([], d, { at: 2.5 });
  assert.deepEqual(l, [{ id: "edit.0", at: 2.5 }]); l = edit(l, d, { type: "mono" }); assert.deepEqual(l, [{ id: "edit.0", at: 2.5, type: "mono" }]);
  assert.deepEqual(edit(edit(l, d, { at: 2 }), d, { type: "punch-in" }), []); assert.deepEqual(edit(l, d, { off: true }), [{ id: "edit.0", off: true }]); assert.deepEqual(edit(l, d, null), []);
});
test("the length box shows how long a full-screen graphic really lasts, and one tap on Less works", () => {
  const v = { ...make(), visuals: ["statement"], moments: [{ at: 4, until: 10, visual: "statement", why: "" }] }, d = decisionsOf(v, ctx, false).find(x => x.id === "moment.0")!;
  assert.deepEqual(lengthOf(d), { now: 4, min: 1, max: 4 }); const less = edit([], d, { len: 3.5 }); assert.equal(go(less, v).version.moments[0].until, 7.5); assert.deepEqual(edit(less, d, { len: 4 }), [], "back to what it shows is no change");
  const step = { ...make(), moments: [{ at: 6, until: 9, visual: "step", why: "" }] }, s = decisionsOf(step, ctx, false).find(x => x.id === "moment.0")!; assert.deepEqual(lengthOf(s), { now: 3, min: 1, max: 8 });
  const swap = edit(edit([], s, { len: 6 }), s, { visual: "statement" }); assert.deepEqual(swap, [{ id: "moment.0", visual: "statement" }]); assert.deepEqual(lengthOf(s, swap[0]), { now: 3, min: 1, max: 4 });
  assert.equal(lengthOf(decisionsOf(make(), ctx, false).find(x => x.id === "anim.0")!), null);
});
test("the note names each change in the renderer's own words", () => {
  const ch = [{ id: "recipe.look", value: "film" }, { id: "edit.0", off: true }, { id: "anim.1", at: 6 }, { id: "moment.0", off: true }], out = go(ch);
  assert.equal(noteFor(make(), out.version, ch), 'Make exactly these changes and nothing else: recipe look = film; remove the punch-in edit at 2s; make the word-pop animation at 4s a word-pop "credit" from 6s to 7s; remove the step moment at 6s; visuals = ["papercut"].');
});
test("what the Director skipped is named", () => {
  const ch = [{ id: "recipe.look", value: "film" }, { id: "edit.0", off: true }, { id: "edit.1", at: 8 }], out = go(ch), t = make();
  assert.deepEqual(missed(t, out.version, out.version, out.rows), []);
  assert.deepEqual(missed(t, out.version, { ...t, recipe: { ...t.recipe, look: "film" } }, out.rows), ["Edit: Off", "Edit: Big zoom in at 0:08 for 1.5 s"]);
  assert.ok(Math.abs(playAt(10.7, t, false) - 10) < 1e-9); assert.equal(playAt(10.7, t, true), 10.7);
});

// ---- The server action, run in node with a pretend database ----
const VID = "11111111-1111-4111-8111-111111111111";
type Rowx = Record<string, any>;
const db: { videos: Rowx[]; jobs: Rowx[]; fx?: Rowx[]; admin: boolean; hook?: (table: string, patch: Rowx) => void } = { videos: [], jobs: [], admin: true };
class Query {
  tests: ((r: Rowx) => boolean)[] = []; patch: Rowx | null = null; one = false; table: string;
  constructor(table: string) { this.table = table; }
  select() { return this; } order() { return this; } maybeSingle() { this.one = true; return this; } single() { return this.maybeSingle(); }
  update(p: Rowx) { this.patch = p; return this; }
  eq(k: string, v: unknown) { this.tests.push(r => r[k] === v); return this; }
  upsert(l: Rowx[], o: Rowx) { assert.equal(o.ignoreDuplicates, true); for (const x of l) if (!db.jobs.some(j => j.content_video_id === x.content_video_id && j.version_index === x.version_index)) db.jobs.push(structuredClone(x)); this.tests.push(() => false); return this; }
  is(k: string, v: unknown) { this.tests.push(r => (r[k] ?? null) === v); return this; }
  gte(k: string, v: string) { this.tests.push(r => r[k] >= v); return this; }
  in(k: string, v: unknown[]) { this.tests.push(r => v.includes(r[k])); return this; }
  then(done: (x: unknown) => void) {
    const all = this.table === "content_videos" ? db.videos : this.table === "app_secrets" ? [{ name: "anthropic", value: "pretend" }] : this.table === "director_fx_jobs" ? db.fx || [] : db.jobs;
    if (this.patch) db.hook?.(this.table, this.patch);
    const hit = all.filter(r => this.tests.every(f => f(r))); if (this.patch) for (const r of hit) Object.assign(r, structuredClone(this.patch));
    done({ data: structuredClone(this.one ? hit[0] ?? null : hit), error: null });
  }
}
let answer: (() => Response) | null = null;
let handler: (r: Request) => Promise<Response>;
const fetched: string[] = [];
async function call(body: Rowx) {
  if (!handler) {
    const g = globalThis as Rowx;
    g.Deno = { env: { get: (k: string) => k === "DIRECTOR_CLOUD_WORKER" ? "1" : k.startsWith("SUPABASE") ? "https://x.test" : undefined }, serve: (h: typeof handler) => { handler = h; } };
    g.__client = () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1", email: "a@b.test" } }, error: null }) }, rpc: async () => ({ data: db.admin, error: null }), from: (t: string) => new Query(t),
      storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://media.test/a.mp4" }, error: null }) }) } });
    g.fetch = async (u: string) => { if (answer) return answer(); fetched.push(String(u)); throw new Error("no network in tests"); };
    const loader = `export async function resolve(s,c,n){return s.startsWith("jsr:")?{url:"data:text/javascript,export const createClient=(...a)=>globalThis.__client(...a)",shortCircuit:true}:n(s,c)}`;
    register("data:text/javascript," + encodeURIComponent(loader));
    await import("../../supabase/functions/aob-ai-director/index.ts");
  }
  const r = await handler(new Request("https://x.test", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify(body) }));
  return { status: r.status, body: await r.json() as Rowx };
}
function reset(job = "completed", others = "completed") {
  const v = { ...make(), captionCues: cues };
  db.admin = true; db.hook = undefined;
  db.videos = [{ id: VID, source_path: `incoming/${VID}/source.mov`, song_path: null, status: "x", director_updated_at: "2026-12-22T00:00:00.123456+00:00", director_plan: { status: "ready", seen: "s", recommended: 0, catalog: cat, audio: { transcript: ctx.said, analyzedAt: "x" }, versions: [v, { ...v, name: "B" }, { ...v, name: "C" }] } }];
  db.jobs = [job, others, others].map((status, i) => ({ id: "j" + i, content_video_id: VID, version_index: i, status, output_path: "o" + i, attempts: 2 }));
}
const decide = (x: Rowx) => call({ action: "decide", contentVideoId: VID, versionIndex: 0, ...x });
const look = [{ id: "recipe.look", value: "film" }];

test("server: render-status says exact changes are possible and hands over the plan with its stamp", async () => {
  reset(); const { body } = await call({ action: "render-status", contentVideoId: VID });
  assert.equal(body.decide.versions.length, 3); assert.equal(body.decide.versions[0].stamp, stampOf(make())); assert.equal(body.decide.versions[0].end, 20);
  assert.equal(body.decide.music, false); assert.equal(body.decide.versions[0].version.captionCues, undefined); assert.equal(body.renders.length, 3);
});
test("server: decide saves, keeps history and captions, and queues only that version, with no AI call", async () => {
  reset(); const { status, body } = await decide({ stamp: stampOf(make()), changes: look }), plan = db.videos[0].director_plan;
  assert.equal(status, 200); assert.equal(plan.versions[0].recipe.look, "film"); assert.deepEqual(plan.versions[0].captionCues, cues); assert.equal(plan.versions[1].recipe.look, "punchy"); assert.equal(plan.recommended, 0);
  assert.deepEqual(db.jobs.map(j => j.status), ["queued", "completed", "completed"]); assert.equal(db.jobs[0].plan_snapshot.recipe.look, "film"); assert.equal(db.jobs[0].attempts, 0);
  assert.equal(plan.versions[0].revisions[0].summary, "Look: Punchy, bright color to Film look with grain."); assert.equal(body.stamp, stampOf(plan.versions[0])); assert.deepEqual(fetched, []);
  db.jobs[0].status = "completed"; const back = await decide({ stamp: body.stamp, putBack: true });
  assert.equal(back.status, 200); assert.equal(stampOf(db.videos[0].director_plan.versions[0]), stampOf(make())); assert.equal(db.jobs[0].status, "queued");
});
test("server: a double tap applies once", async () => {
  reset(); const ask = { stamp: stampOf(make()), changes: look }, both = await Promise.all([decide(ask), decide(ask)]);
  assert.deepEqual(both.map(x => x.status).sort(), [200, 409]); assert.equal(db.videos[0].director_plan.versions[0].revisions.length, 1);
});
test("server: an old stamp, a busy render, a missing job or a bad change saves nothing", async () => {
  const kept = () => assert.equal(db.videos[0].director_plan.versions[0].recipe.look, "punchy");
  reset(); let r = await decide({ stamp: "old", changes: look }); assert.equal(r.status, 409); assert.equal(r.body.conflict, true); kept();
  reset("rendering"); r = await decide({ stamp: stampOf(make()), changes: look }); assert.equal(r.status, 409); assert.match(r.body.error, /already rendering/); kept();
  reset(); db.jobs = []; r = await decide({ stamp: stampOf(make()), changes: look }); assert.match(r.body.error, /hasn.t been made yet/); kept();
  reset(); r = await decide({ stamp: stampOf(make()), changes: [{ id: "recipe.look", value: "neon" }] }); assert.equal(r.status, 400); assert.equal(db.jobs[0].status, "completed"); kept();
  reset("completed", "rendering"); delete db.videos[0].director_plan.audio.analyzedAt; r = await decide({ stamp: stampOf(make()), changes: look }); assert.match(r.body.error, /second look/); kept();
  reset(); r = await decide({ contentVideoId: "nope", stamp: "x", changes: look }); assert.equal(r.status, 400); r = await decide({ versionIndex: 3, stamp: "x", changes: look }); assert.equal(r.status, 400);
  db.admin = false; r = await decide({ stamp: stampOf(make()), changes: look }); assert.equal(r.status, 403); kept();
});
test("server: someone else's save in between wins, and a render that just started takes the save back", async () => {
  reset(); db.hook = t => { if (t === "content_videos") { db.videos[0].director_updated_at = "later"; db.hook = undefined; } };
  let r = await decide({ stamp: stampOf(make()), changes: look }); assert.equal(r.status, 409); assert.equal(r.body.conflict, true); assert.equal(db.videos[0].director_plan.versions[0].recipe.look, "punchy");
  reset(); db.hook = t => { if (t === "director_render_jobs") db.jobs[0].status = "rendering"; };
  r = await decide({ stamp: stampOf(make()), changes: look }); assert.equal(r.status, 409); assert.equal(stampOf(db.videos[0].director_plan.versions[0]), stampOf(make())); assert.equal(settingsOf(db.videos[0].director_plan.versions[0]).recipe!.look, "punchy");
});
test("server: a note revision still works, can be put back, and gives way to a change made while the Director was thinking", async () => {
  const said = () => Response.json({ content: [{ type: "text", text: JSON.stringify({ recipe: { look: "cool" }, summary: "Cooler color." }) }] }), revise = () => call({ action: "revise", contentVideoId: VID, versionIndex: 0, note: "cooler", asks: [] });
  reset(); answer = said; let r = await revise(); const v = db.videos[0].director_plan.versions[0];
  assert.equal(r.status, 200); assert.equal(r.body.summary, "Cooler color."); assert.equal(v.recipe.look, "cool"); assert.deepEqual([v.revisions[0].note, v.revisions[0].summary], ["cooler", "Cooler color."]); assert.equal(db.jobs[0].status, "queued"); assert.ok(canPutBack(v)); assert.deepEqual(v.captionCues, cues);
  reset(); answer = () => { db.videos[0].director_plan.versions[0].recipe.look = "film"; return said(); };
  r = await revise(); answer = null; assert.equal(r.status, 409); assert.equal(db.videos[0].director_plan.versions[0].recipe.look, "film"); assert.equal(db.jobs[0].status, "completed");
});
test("server: a pick made during someone's change keeps that change", async () => {
  reset(); db.hook = t => { if (t === "content_videos") { db.hook = undefined; db.videos[0].director_plan.versions[0].recipe.look = "film"; db.videos[0].director_updated_at = "later"; } };
  const r = await call({ action: "choose", contentVideoId: VID, versionIndex: 2 }), plan = db.videos[0].director_plan;
  assert.equal(r.status, 200); assert.equal(plan.recommended, 2); assert.ok(plan.chosenAt); assert.equal(plan.versions[0].recipe.look, "film");
});
test("server: a note revision that can't be queued takes its save back", async () => {
  reset(); answer = () => Response.json({ content: [{ type: "text", text: JSON.stringify({ recipe: { look: "cool" }, summary: "Cooler." }) }] });
  db.hook = t => { if (t === "director_render_jobs") db.jobs[0].status = "rendering"; };
  const r = await call({ action: "revise", contentVideoId: VID, versionIndex: 0, note: "cooler", asks: [] }); answer = null;
  assert.equal(r.status, 409); assert.equal(stampOf(db.videos[0].director_plan.versions[0]), stampOf(make()));
});
test("server: approved effects still waiting count toward the monthly cap, even when approved together", async () => {
  const now = new Date().toISOString(), id = (n: number) => `22222222-2222-4222-8222-22222222222${n}`;
  const quotes = () => { db.fx = [1, 2, 3].map(n => ({ id: id(n), content_video_id: VID, provider: "runway", model: "aleph2", prompt: "rain", quote_usd: 8.4, status: "quoted", created_at: now, charged: false })); };
  const yes = (n: number) => call({ action: "fx-confirm", quoteId: id(n), usd: 8.4 });
  reset(); quotes(); assert.deepEqual([(await yes(1)).status, (await yes(2)).status, (await yes(3)).status], [200, 200, 402]);
  assert.deepEqual(db.fx!.map(r => r.status), ["confirmed", "confirmed", "quoted"]);
  quotes(); await Promise.all([yes(1), yes(2), yes(3)]);
  assert.ok(db.fx!.filter(r => r.status === "confirmed").length * 8.4 <= 20, "never over the cap");
});

// ---- Length, framing and timeline after the first render (2026-12-26) ----
const lctx = { ...ctx, wants: true };
test("length, framing and timeline change exactly, and a plan without them keeps its stamp", () => {
  const v = make(), out = applyDecisions(v, [{ id: "want.seconds", value: "30" }, { id: "want.framing", value: "whole" }, { id: "want.timeline", value: "on" }], lctx), n = out.version as any;
  assert.deepEqual(n.wants, { seconds: 30, framing: "whole", timeline: true }); assert.deepEqual(n.story, { keep: [], chapters: [], pick: true }); assert.notEqual(stampOf(n), stampOf(v));
  assert.equal(out.summary, "Length: Full length to 30 seconds. Framing: Fills the screen to Your framing, no zoom. Story timeline: Off to On."); assert.equal(stampOf({ ...v, wants: undefined }), stampOf(v));
  no([{ id: "want.seconds", value: "30" }], /The song sets/);
  for (const [id, value, msg] of [["want.seconds", "45", /isn't one/], ["want.seconds", "0", /already/], ["want.framing", "fill", /already/], ["want.x", "1", /isn't something/]] as const) assert.throws(() => applyDecisions(v, [{ id, value }], lctx), msg);
});
test("only a new length or a missing timeline asks for a new pick", () => {
  const story = { keep: [{ start: 0, end: 4, score: 9, why: "" }], chapters: [{ at: 0, name: "One" }, { at: 40, name: "Two" }] }, v = { ...make(), wants: { seconds: 60, framing: "whole", timeline: true }, story };
  const to = (id: string, value: string) => (applyDecisions(v, [{ id, value }], lctx).version as any).story;
  assert.deepEqual(to("want.framing", "fill"), story); assert.deepEqual(to("want.timeline", "off"), story); assert.equal(to("want.seconds", "90").pick, true); assert.deepEqual(to("want.seconds", "0"), { keep: [], chapters: story.chapters });
});
test("putting back restores the length, and settings saved before this never remove one", () => {
  const v = { ...make(), wants: { seconds: 60 }, story: { keep: [{ start: 0, end: 4, score: 9, why: "" }], chapters: [] } }, next = withRevision(v, applyDecisions(v, [{ id: "want.seconds", value: "0" }], lctx).version, { at: "t", note: "", asks: [], summary: "" }) as any;
  assert.equal(next.wants, undefined); const back = putBack(next).version as any; assert.deepEqual([back.wants, back.story], [v.wants, v.story]);
  const old = { ...v, revisions: [{ at: "t", before: settingsOf(make()) }] } as any; assert.deepEqual((putBack(old).version as any).wants, { seconds: 60 });
});
test("server: a new length is saved and only that version renders again, and a music video refuses it", async () => {
  reset(); let r = await decide({ stamp: stampOf(make()), changes: [{ id: "want.seconds", value: "60" }] }); assert.equal(r.status, 200, r.body.error);
  assert.deepEqual(db.jobs[0].plan_snapshot.wants, { seconds: 60 }); assert.equal(db.jobs[0].plan_snapshot.story.pick, true); assert.deepEqual(db.jobs.map(j => j.status), ["queued", "completed", "completed"]); assert.equal(db.videos[0].director_plan.versions[1].wants, undefined); assert.deepEqual(fetched, []);
  reset(); db.videos[0].song_path = "x"; r = await decide({ stamp: stampOf(make()), changes: [{ id: "want.seconds", value: "60" }] }); assert.equal(r.status, 400); assert.match(r.body.error, /song sets/); assert.equal(db.jobs[0].status, "completed");
  reset(); r = await call({ action: "render-status", contentVideoId: VID }); assert.equal(r.body.decide.lengths, true);
});

test("neon, glitch and rewind are his to pick: the AI is never offered them unless he names one or the version has it", () => {
  const all = catalog.visuals, ids = (x: { id?: unknown }[]) => x.map(v => String(v.id));
  assert.deepEqual(ids(all.filter(v => pickOnly(v.id))).sort(), ["glitchcut", "neonsign", "vhsrewind"]);
  assert.equal(aiMay(all).length, all.length - 3);
  assert.ok(ids(aiMay(all, [], "Put a neon sign behind me")).includes("neonsign") && !ids(aiMay(all, [], "Put a neon sign behind me")).includes("glitchcut"));
  assert.ok(ids(aiMay(all, ["vhsrewind"])).includes("vhsrewind"));
  assert.equal(graphicOf("glitchcut")!.max, 1); assert.equal(graphicOf("storydeck")!.max, 4); assert.equal(graphicOf("orbit")!.max, undefined);
});
test("server: another style is made once, from the plan he already has, with no AI call", async () => {
  reset(); db.jobs = db.jobs.slice(0, 1); const ask = (versionIndex: number) => call({ action: "make", contentVideoId: VID, versionIndex }), before = fetched.length;
  let r = await ask(2); assert.deepEqual([r.status, r.body], [200, { ok: true }]); assert.deepEqual(db.jobs.map(j => [j.version_index, j.status]), [[0, "completed"], [2, "queued"]]);
  assert.equal(db.jobs[1].version_name, "C"); assert.equal(fetched.slice(before).filter(u => /anthropic/.test(u)).length, 0);
  r = await ask(2); assert.equal(r.body.already, true); r = await ask(0); assert.equal(r.body.already, true); assert.equal(db.jobs.length, 2); assert.equal(db.jobs[0].status, "completed");
  assert.equal((await ask(3)).status, 400); db.videos[0].director_plan = null; assert.equal((await ask(1)).status, 409); db.admin = false; assert.equal((await ask(1)).status, 403);
});
