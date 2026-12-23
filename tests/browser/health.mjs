// Runs the Health screen against the pretend Lab: every state, retry only when the server offers it, how often it
// asks, and layout at every width. Run: LAB_PORT=5199 node tests/browser/health.mjs [folder for screenshots]
import { ago, b, failed, ok, open, out, plan, vid } from "./lab.mjs";
const up = (id, title, x, h) => vid(id, title, { directorStatus: "ready", directorPlan: plan, stage: "review", ...x }, h), min = m => ago(m / 60);
const row = (id, i, x) => ({ id, version_index: i, version_name: plan.versions[i].name, status: "completed", output_url: "https://media.test/a.mp4", attempts: 1, ...x });
const docs = [
  up("v-fail", "Your credit is your street rep", {}, 1), up("v-run", "Stop paying collections first", {}, 2), up("v-stuck", "What 30% utilization really does to a score that was already hurting", {}, 3), up("v-gone", "Old idea", {}, 4),
  vid("v-plan", "Three letters to send", { directorStatus: "needs_retry", directorError: "Reading the clip took too long." }, 5), up("v-err", "Late payments", {}, 6), up("v-seven", "Seventh", {}, 7), up("v-eight", "Eighth", {}, 8),
  up("v-posted", "Already posted", { stage: "posted" }, 9), vid("v-none", "Not uploaded", { upload: { done: false } }, 10),
  { collection: "health", id: "don", data: { ok: true, at: ago(3), note: "Two scripts." } }, { collection: "health", id: "editor", data: { ok: true, at: ago(40) } },
  { collection: "higgsfield", id: "c1", data: { title: "Gold light sweep", status: "done", credits: 14, approvedCredits: 14, result: { url: "https://media.test/c.mp4" }, updatedAt: ago(9) } }, { collection: "higgsfield", id: "c2", data: { title: "Night city", status: "suggested", at: ago(2) } },
  { collection: "profile", id: "higgsfield", data: { status: { credits: 310 } } } ].sort((a, c) => a.id < c.id ? -1 : 1); // the real server pages by id
const base = () => ({ "up-v-fail": [row("f0", 0), row("f1", 1, { status: "failed", output_url: null, attempts: 3, error: "ffmpeg timed out after 900s" }), row("f2", 2)],
  "up-v-run": [row("r0", 0, { status: "rendering", output_url: null, stage: "cutting", stage_at: min(4) }), row("r1", 1, { status: "queued", output_url: null, attempts: 0 }), row("r2", 2)],
  "up-v-stuck": [row("s0", 0, { status: "rendering", output_url: null, stage: "waiting", stage_at: min(150), attempts: 2 })], "up-v-gone": [row("g0", 0, { status: "failed", output_url: null, error: "Removed by owner." })] });
const server = (state, { kit = true, broken = [] } = {}) => a => a.action === "render-status" ? broken.includes(a.contentVideoId) ? { ok: false, error: "That Edit Lab upload was not found" } : { ok: true, renders: state[a.contentVideoId] || [row("x-" + a.contentVideoId, 0)] }
  : a.action === "owner-check" && kit ? { ok: true, canRetry: true, jobs: (state[a.contentVideoId] || []).map(r => ({ id: r.id, retry: r.status === "failed", updated_at: min(12) })) }
  : a.action === "owner-retry" ? (Object.assign(state[a.contentVideoId].find(r => r.id === a.jobId), { status: "queued", attempts: 0, error: null }), { ok: true, queued: true }) : null;
const go = (w, h, answer, more) => open(w, h, { hash: "dev/health.html", docs, answer, ...more });
const settled = p => p.getByRole("button", { name: "Check again" }).waitFor(), text = (p, s) => p.locator(s).evaluateAll(l => l.map(e => e.innerText).join("\n"));
const group = (p, name) => p.locator(".hl-group").filter({ has: p.getByRole("heading", { name: new RegExp("^" + name) }) });
const asks = calls => calls.filter(c => c.action === "render-status").map(c => c.contentVideoId);

async function reads() {
  const state = base(), { p, c, calls, writes } = await go(390, 844, server(state, { broken: ["up-v-err"] })); await settled(p);
  ok("it asks about six videos first, never a posted or missing one", asks(calls).length === 6 && !asks(calls).some(x => /posted|none/.test(x)), asks(calls));
  ok("the counts match the records", (await text(p, ".hl-sum")).replace(/\s+/g, " ").toLowerCase() === "rendering 1 waiting 1 stuck 1 failed 2", await text(p, ".hl-sum"));
  const bad = await group(p, "Failed").innerText(); ok("a failure says why, with the exact message", bad.includes("15 minute limit") && bad.includes("ffmpeg timed out after 900s") && bad.includes("All 3 tries"), bad);
  ok("a failed plan points to the button that fixes it", bad.includes("Try the AI Director again") && bad.includes("Reading the clip took too long."), bad);
  ok("a silent render is called stuck, with what happens next", /2 hr 30 min[\s\S]*After 3 hours/.test(await group(p, "Stuck").innerText()), await group(p, "Stuck").innerText());
  ok("removed on purpose is not a problem to fix", !bad.includes("Old idea") && (await text(p, ".health")).includes("1 version was removed on purpose"));
  ok("a video it couldn't check is said to be unchecked", (await group(p, "Couldn't check").innerText()).includes("Late payments") && !await p.locator(".hl-none").count());
  ok("check-ins and clips show only recorded facts", await text(p, ".hl-list").then(t => /Late, last 40 hr ago/.test(t) && t.includes("No check-in recorded") && t.includes("Price on record: 14 credits, you approved 14 credits") && t.includes("No price recorded")), await text(p, ".hl-list"));
  if (out) await p.screenshot({ path: out + "/health.png", fullPage: true });
  await p.getByRole("button", { name: "Check 2 more" }).click(); await settled(p); ok("the rest are checked on request, once each", asks(calls).length === 8 && new Set(asks(calls)).size === 8, asks(calls));
  await group(p, "Failed").getByRole("button", { name: "Open the video" }).first().click(); ok("Open goes to that video", await p.title() === "open v-fail", await p.title());
  await p.getByRole("button", { name: "Render again" }).click(); await p.waitForFunction(() => !document.body.innerText.includes("ffmpeg timed out"));
  const sent = calls.filter(x => x.action === "owner-retry"); ok("Render again asks the queue once, for that version only", sent.length === 1 && sent[0].jobId === "f1" && sent[0].contentVideoId === "up-v-fail", sent);
  ok("and the version moves to Waiting", (await group(p, "Waiting").innerText()).includes("street rep")); ok("nothing on this screen writes to the Lab or runs the AI Director", !writes.length && calls.every(x => ["render-status", "owner-check", "owner-retry"].includes(x.action)), [writes, calls.map(x => x.action)]); await c.close();
}
async function old() {
  const { p, c, calls } = await go(390, 844, server(base(), { kit: false })); await settled(p);
  ok("without the server update there is no retry button, and it says why", !await p.getByRole("button", { name: "Render again" }).count() && (await group(p, "Failed").innerText()).includes("needs a server update that isn't live yet"));
  ok("and it stops asking after the first no", calls.filter(x => x.action === "owner-check").length <= 2, calls.length); ok("it says the wait can't be measured", (await group(p, "Waiting").innerText()).includes("isn't told how long")); await c.close();
}
// The live server today: it answers 401 and its browser rules allow only these headers.
async function live() {
  const { p, c } = await go(390, 844, server(base())), sent = [];
  await c.route(/aob-director-render/, async r => { if (r.request().method() === "POST") sent.push(Object.keys(await r.request().allHeaders())); await r.fulfill({ status: r.request().method() === "POST" ? 401 : 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type" }, contentType: "application/json", body: '{"error":"unauthorized"}' }); });
  await settled(p); await p.getByRole("button", { name: "Check again" }).click(); await p.getByText("needs a server update that isn't live yet").waitFor({ timeout: 8000 }).catch(() => {}); await settled(p);
  ok("today's server is recognised as needing an update", (await group(p, "Failed").innerText()).includes("needs a server update that isn't live yet") && !await p.getByRole("button", { name: "Render again" }).count(), await group(p, "Failed").innerText());
  ok("and only headers it accepts are sent", sent.length > 0 && sent.every(h => !h.some(x => /^x-/.test(x))), sent); await c.close();
}
// Stop before the list arrives, a plan that was only just started, a refused retry, and hostile text.
async function odd() {
  const long = "W".repeat(180), more = [vid("v-new", "Fresh upload", { directorStatus: "analyzing", updatedAt: ago(1 / 60) }, 0), vid("v-never", long, { updatedAt: ago(3) }, 3)];
  const state = base(); state["up-v-new"] = state["up-v-never"] = []; let tries = 0;
  const { p, c } = await go(320, 568, server(state), { docs: [...docs.filter(d => !["v-err", "v-gone"].includes(d.id)), ...more].sort((a, d) => a.id < d.id ? -1 : 1) });
  await c.route(/aob-director-render/, r => { if (!r.request().postData()?.includes("owner-retry")) return r.fallback(); tries++; return r.fulfill({ status: 409, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: '{"error":"This version changed a moment ago. Check again."}' }); });
  await settled(p); ok("a video that was never planned is not passed over", (await group(p, "Can't tell").innerText()).includes("hasn't planned this video"));
  ok("a very long title fits at 320", await p.evaluate(() => document.documentElement.scrollWidth <= screen.width)); if (out) await p.screenshot({ path: out + "/health-odd.png", fullPage: true });
  await p.getByRole("button", { name: "Render again" }).evaluate(e => { e.click(); e.click(); }); await p.getByRole("alert").waitFor();
  ok("a double tap asks once, and a refusal is shown", tries === 1 && /changed a moment ago/.test(await p.getByRole("alert").innerText()), tries);
  await p.clock.install(); await p.getByRole("button", { name: "Check again" }).click(); await settled(p); await p.clock.runFor(5 * 60000); await p.waitForTimeout(300);
  ok("an old copy of the card can't turn a running plan into a stuck one", !(await text(p, ".health")).includes("plan is taking too long")); await c.close();
  const s = await go(390, 844, server(base())); await settled(s.p); await s.p.getByRole("button", { name: "Leave" }).click(); let free; const held = new Promise(r => { free = r; });
  await s.c.route(/lab_docs.*videos/, async r => { await held; await r.fallback(); }); await s.p.waitForTimeout(100); await s.p.evaluate(() => { const n = Date.now; Date.now = () => n() + 60000; });
  await s.p.getByRole("button", { name: "Leave" }).click(); await s.p.getByRole("button", { name: "Stop checking" }).click(); free(); await s.p.waitForTimeout(300);
  ok("stopping early doesn't leave it saying Loading", !(await text(s.p, ".health > .meta")).includes("Loading") && (await text(s.p, ".health")).includes("Stopped before"), await text(s.p, ".health > .meta")); await s.c.close();
}
async function pace() {
  const { p, c, calls } = await go(390, 844, server(base())); await settled(p); await p.clock.install(); await p.getByRole("button", { name: "Check again" }).click(); await p.waitForFunction(() => /Checked/.test(document.querySelector(".health .meta").textContent)); 
  let n = asks(calls).length; const since = () => asks(calls).slice(n);
  await p.clock.runFor(29000); await p.waitForTimeout(150); ok("no new questions for 30 seconds", !since().length, since());
  await p.clock.runFor(2500); await p.waitForTimeout(300); ok("then only the videos that are moving", since().sort().join() === "up-v-run,up-v-stuck", since());
  await p.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); }); n = asks(calls).length;
  await p.clock.runFor(120000); await p.waitForTimeout(150); ok("nothing while the screen is hidden", !since().length, since());
  await p.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: false }); document.dispatchEvent(new Event("visibilitychange")); }); await p.clock.runFor(100); await p.waitForTimeout(200); ok("and it catches up when you come back", since().length === 2, since());
  await p.getByRole("button", { name: "Leave" }).click(); n = asks(calls).length; await p.clock.runFor(120000); await p.waitForTimeout(150); ok("leaving stops it", !since().length, since()); await c.close();
}
async function quiet() {
  const { p, c } = await go(390, 844, server({}), { docs: docs.filter(d => d.id !== "v-plan") }); await settled(p); const says = () => p.locator(".hl-none").textContent();
  ok("no all-clear past what it checked", await says() === "Nothing failed or stuck in the 6 checked so far.", await text(p, ".health"));
  await p.getByRole("button", { name: "Check 1 more" }).click(); await settled(p); ok("and a full one once it has", await says() === "Nothing failed or stuck in the 7 videos checked.", await says()); await c.close();
}
async function fits(w, h) {
  const { p, c } = await go(w, h, server(base(), { broken: ["up-v-err"] })); await settled(p);
  const r = await p.evaluate(() => ({ over: document.documentElement.scrollWidth > screen.width, wide: [...document.querySelectorAll(".health *")].filter(e => e.getBoundingClientRect().right > screen.width + 1).map(e => e.className).slice(0, 3), small: [...document.querySelectorAll(".health button")].filter(e => e.getBoundingClientRect().height < 43.5).length }));
  ok(`${w}x${h}: fits and buttons are 44px tall`, !r.over && !r.wide.length && !r.small, r); if (out && w !== 390) await p.screenshot({ path: `${out}/health-${w}.png`, fullPage: true }); await c.close();
}
const run = async (n, f) => { try { await f(); } catch (e) { ok(n + " ran to the end", false, e.message.slice(0, 500)); } };
await Promise.all([run("reads", reads), run("old server", old)]); await Promise.all([run("pace", pace), run("quiet", quiet)]); await Promise.all([run("live server", live), run("odd", odd)]);
for (const [w, h] of [[320, 568], [375, 667], [430, 932], [768, 1024], [1024, 768], [1440, 900]]) await run("fits " + w, () => fits(w, h));
await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
