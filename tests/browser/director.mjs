// The Director's decisions on the project page, in the real Studio with the pretend Lab from lab.mjs: nothing live is
// read or changed. Covers the exact path (server says it can), today's path (a note to the Director), and layout.
// Run: LAB_PORT=5199 node tests/browser/director.mjs [folder for screenshots]
import { readFileSync } from "node:fs";
import { b, DOCS, failed, ok, open, out, LINK } from "./lab.mjs";
import { applyDecisions, endOf, putBack, stampOf, withRevision } from "../../supabase/functions/aob-ai-director/decide.ts";
const cues = [{ start: 0, end: 1.5, text: "Your credit" }, { start: 1.5, end: 9, text: "is your street rep" }], catalog = { effects: [{ id: "slam", name: "Big word slam" }, { id: "bar", name: "Highlight bar" }], visuals: ["step", "sticky", "window"].map(id => ({ id, name: id })) };
const version = name => ({ name, archetype: "hype", styleId: "s", hookFx: "slam", fxName: "Big word slam", hookWord: "credit", color: "grade", captionStyle: "Big gold words", pacing: "Fast", visuals: ["step"], higgsfield: [{ idea: "Slow push-in", prompt: "x", at: 1, seconds: 5 }],
  recipe: { look: "punchy", frame: "full", captions: "word-pop", captionSize: "large", captionColor: "gold", pace: "steady", camera: "handheld", transition: "flash" },
  edits: [{ at: 2, until: 3, type: "punch-in", why: "street" }, { at: 5, until: 6, type: "hard-punch", why: "rep" }], animations: [{ at: 1, until: 1.12, type: "flash", text: "", why: "" }], moments: [{ at: 4, until: 6, visual: "step", why: "rep" }] });
const first = { status: "ready", recommended: 0, catalog, audio: { transcript: "", signals: { speechDurationSeconds: 5.1 } }, versions: ["Hype", "Clean", "Cinematic"].map(version) };
const docs = DOCS.map(d => d.id === "video-aaaa" ? { ...d, data: { ...d.data, directorPlan: { ...first, versions: first.versions.map(v => ({ ...v, edits: [] })) } } } : d);
/** A pretend server. `exact` answers "decide" with the real rules; without it only the older actions exist. */
function server(exact, { conflict = false, stubborn = false } = {}) {
  const s = { plan: structuredClone(first), status: ["completed", "completed", "completed"], conflict };
  s.answer = a => {
    if (a.action === "render-status") return { ok: true, transcript: { text: "", cues }, renders: s.status.map((status, i) => ({ id: "job-" + i, version_index: i, version_name: s.plan.versions[i].name, status, output_url: status === "completed" ? LINK + "a.mp4" : null })),
      ...(exact ? { decide: { music: false, catalog, versions: s.plan.versions.map(v => ({ stamp: stampOf(v), end: endOf({ ...v, captionCues: cues }), version: v })) } } : {}) };
    if (a.action === "saved-plan") return { ok: true, directorPlan: s.plan };
    if (a.action === "decide" && exact) {
      const old = s.plan.versions[a.versionIndex]; if (s.conflict) { s.conflict = false; old.recipe.look = "cool"; return { error: "This version's plan changed since you opened it.", conflict: true, ok: false }; }
      if (a.stamp !== stampOf(old)) return { ok: false, error: "stale stamp" };
      const done = a.putBack ? putBack(old) : applyDecisions(old, a.changes, { ...catalog, end: 9, said: "your credit is your street rep" }), next = withRevision(old, done.version, { at: "t", note: "", asks: [], summary: done.summary });
      s.plan.versions[a.versionIndex] = next; s.status[a.versionIndex] = "queued"; return { ok: true, summary: done.summary, stamp: stampOf(next), version: next };
    }
    if (a.action === "revise") { const old = s.plan.versions[a.versionIndex], next = { ...old, recipe: stubborn ? old.recipe : { ...old.recipe, look: "film" }, revisions: [{ at: "t", summary: "Film look." }] }; s.plan.versions[a.versionIndex] = next; s.status[a.versionIndex] = "queued"; return { ok: true, summary: "Film look.", version: next }; }
  };
  return s;
}
/** Video that can be moved through, as storage serves it, and the real 409 for a conflict. */
const clip = readFileSync("app/dev/clip.webm"), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
async function media(p) { await p.route("https://media.test/**", r => { const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || ""), a = Number(m?.[1] || 0), z = m?.[2] ? Number(m[2]) : clip.length - 1;
  return r.fulfill({ status: m ? 206 : 200, headers: { ...cors, "accept-ranges": "bytes", ...(m ? { "content-range": `bytes ${a}-${z}/${clip.length}` } : {}) }, contentType: "video/webm", body: clip.subarray(a, z + 1) }); }); }
async function project(w, h, s) {
  const x = await open(w, h, { docs, answer: s.answer }); await media(x.p); await x.p.locator(".dockbar").getByRole("button", { name: "Projects" }).click(); await x.p.getByText("Your credit is your street rep").first().click(); await x.p.waitForSelector(".dd");
  await x.p.waitForFunction(() => !document.querySelector(".dd").textContent.includes("Checking the newest")); return { ...x, s, dd: x.p.locator(".dd"), tap: n => x.p.locator(".dd").getByRole("button", { name: n, exact: typeof n === "string" }).first().click() };
}
const asks = (x, action) => x.calls.filter(c => c.action === action), shot = (x, n) => out ? x.dd.screenshot({ path: `${out}/dd-${n}.png` }) : null;

async function exact() {
  const s = server(true), x = await project(390, 844, s), { p, dd, tap, calls } = x;
  ok("opens on Automatic with the server's plan, not the older card's", (await dd.textContent()).includes("2 timed edits"), await dd.textContent()); await shot(x, "auto");
  ok("every old part of the page is still there", (await p.locator(".review").textContent()).includes("Performer effects · Higgsfield") && await p.locator("#change").count() === 1 && await p.locator(".phases").count() === 1 && await p.getByText("How this version is built").count() === 1);
  await tap("Go through the decisions"); await tap("Use natural color"); await dd.locator(".dd-item", { hasText: "Zoom in" }).first().getByRole("button", { name: "Turn off" }).click(); await shot(x, "assisted");
  await tap("Professional"); ok("changes stay when the mode changes", (await dd.textContent()).includes("2 not applied"));
  await tap(/^Change Edit, Big zoom in/); await dd.getByRole("button", { name: "More" }).first().click(); await dd.locator("select").selectOption("punch-in"); await shot(x, "pro");
  ok("a changed row shows what it was", (await dd.textContent()).includes("Was: Big zoom in at 0:05 for 1 s"));
  await tap(/^Play from 0:05, Big/); await p.waitForTimeout(400); ok("tapping a time moves the player", Math.abs(await p.locator("#watch video").evaluate(v => v.currentTime) - 5) < 0.3, await p.locator("#watch video").evaluate(v => v.currentTime));
  await tap("Automatic"); ok("and stay in Automatic too", await dd.getByRole("button", { name: "Review 3 changes" }).count() === 1);
  await p.locator(".cuts button").nth(1).click(); ok("another version has its own list", !(await dd.textContent()).includes("not applied")); await p.locator(".cuts button").first().click();
  await p.reload(); await p.waitForSelector(".dockbar"); await p.locator(".dockbar").getByRole("button", { name: "Projects" }).click(); await p.getByText("Your credit is your street rep").first().click();
  await dd.getByRole("button", { name: "Review 3 changes" }).click(); const diff = await dd.locator(".dd-diff li").allInnerTexts(); await shot(x, "review");
  ok("after a reload, before and after lists all three", diff.length === 3 && diff.some(t => /Punchy, bright color[\s\S]*Natural color/.test(t)) && diff.some(t => /0:05 for 1 s[\s\S]*Zoom in at 0:05.5/.test(t)), diff);
  ok("nothing was sent yet", !asks(x, "decide").length && !asks(x, "revise").length);
  await dd.getByRole("button", { name: "Apply and render again" }).dblclick({ force: true }).catch(() => {}); await dd.getByText("Applied exactly.").waitFor(); const sent = asks(x, "decide");
  ok("a double tap sends one exact request, with no Director call", sent.length === 1 && sent[0].changes.length === 3 && !!sent[0].stamp && !asks(x, "revise").length, sent);
  ok("the page shows the new plan", (await dd.textContent()).includes("Natural color") && (await dd.textContent()).includes("1 timed edit,"), await dd.textContent()); ok("the version is in line to render, and can't be applied twice", (await p.locator(".stage-player").innerText()).includes("queued"));
  s.status[0] = "completed"; await p.locator("#more summary").first().click(); await p.getByRole("button", { name: "Check the renders again" }).click(); await tap("Put back the settings from before the last change"); await tap("Put back"); await p.waitForTimeout(300);
  ok("the old settings can be put back", asks(x, "decide")[1]?.putBack === true && (await dd.textContent()).includes("2 timed edits"), asks(x, "decide")[1]); ok("nothing is written to the Lab's documents", !x.writes.length, x.writes); await x.c.close(); void calls;
}
async function clash() {
  const x = await project(390, 844, server(true, { conflict: true })), { dd, tap } = x;
  await x.p.route("**/functions/v1/aob-ai-director", async r => { const a = r.request().postDataJSON(); if (a?.action !== "decide") return r.fallback(); x.calls.push(a); return r.fulfill({ status: 409, headers: cors, contentType: "application/json", body: JSON.stringify(x.s.answer(a)) }); }); await tap("Professional"); await tap(/^Change Look/); await dd.locator("select").selectOption("mono"); await tap("Review 1 change"); await tap("Apply and render again");
  await dd.getByText("The plan changed since you made this change").waitFor(); ok("a conflict keeps the list to read and applies nothing", (await dd.textContent()).includes("Look: Punchy, bright color to Black and white") && (await dd.textContent()).includes("Cool grade")); await shot(x, "conflict");
  await tap("Clear"); await tap(/^Change Frame/); await dd.locator("select").selectOption("border"); await tap("Reset"); ok("Reset drops the changes", !(await dd.textContent()).includes("not applied")); await tap(/^Close|^Change Hook/); await x.c.close();
}
async function refuse() {
  const x = await project(390, 844, server(true)), { dd, tap } = x; await tap("Professional"); await tap(/^Change Animation/); await dd.locator("select").selectOption("word-pop"); ok("a popped word is asked for", (await dd.textContent()).includes("Type the word that pops up"));
  await dd.getByLabel("Word, as you say it").fill("guaranteed"); ok("a word never said is refused", (await dd.textContent()).includes(`"guaranteed" isn't in what you say`)); await tap("Review 1 change"); ok("and can't be applied", await dd.getByRole("button", { name: "Apply and render again" }).isDisabled());
  await dd.getByLabel("Word, as you say it").fill("credit"); ok("a word that was said is fine", await dd.getByRole("button", { name: "Apply and render again" }).isEnabled()); await tap("Reset");
  await tap(/^Change Captions/); await tap("Remember this"); await x.p.waitForTimeout(200); const f = asks(x, "feedback")[0]; ok("Remember this uses the existing feedback", f?.event === "liked_style" && f.after.caption === "Big gold words" && Object.keys(f.after).length === 1, f); await x.c.close();
}
async function today() {
  const x = await project(390, 844, server(false)), { dd, tap } = x; await tap("Professional"); await tap(/^Change Look/); await dd.locator("select").selectOption("film"); await tap("Review 1 change"); const t = await dd.textContent(); await shot(x, "today");
  ok("without the server action it says the Director will interpret it", t.includes("It will interpret it, so the result can differ") && t.includes("no one-tap way back") && !await dd.getByRole("button", { name: "Apply and render again" }).count(), t);
  await tap("Send to the Director"); await dd.getByText("made the changes you listed").waitFor(); const r = asks(x, "revise"); ok("it sends the precise note through the existing action", r.length === 1 && r[0].note === "Make exactly these changes and nothing else: recipe look = film." && !asks(x, "decide").length, r); await x.c.close();
  const y = await project(390, 844, server(false, { stubborn: true })); await y.tap("Professional"); await y.tap(/^Change Look/); await y.dd.locator("select").selectOption("film"); await y.tap("Review 1 change"); await y.tap("Send to the Director"); await y.dd.getByText("did not follow this one: Look: Film look with grain").waitFor(); ok("and says what the Director skipped", true); await y.c.close();
  const long = server(false); long.plan.versions[0].edits = Array.from({ length: 12 }, (_, i) => ({ at: 1 + i * 0.6, until: 1.5 + i * 0.6, type: "punch-in", why: "" })); long.plan.versions[0].animations = Array.from({ length: 6 }, (_, i) => ({ at: 1 + i, until: 1.12 + i, type: "flash", text: "", why: "" })); const z = await project(390, 844, long); await z.tap("Assisted");
  for (const e of await z.dd.locator(".dd-item", { hasText: /Edit:|Flash/ }).getByRole("button", { name: "Turn off" }).all()) await e.click(); for (const n of ["Use natural color", "No captions", "Hold it steady", "Straight cuts"]) await z.tap(n); await z.tap(/^Review/);
  const over = (await z.dd.textContent()).match(/too much for one note: (\d+) of 600/); ok("a note over 600 letters is refused, not cut", Number(over?.[1]) > 600 && await z.dd.getByRole("button", { name: "Send to the Director" }).isDisabled(), over?.[0]); await z.c.close();
}
const FN = "**/functions/v1/aob-ai-director", again = async (x, n = "Your credit is your street rep") => { await x.p.reload(); await x.p.waitForSelector(".dockbar"); await x.p.locator(".dockbar").getByRole("button", { name: "Projects" }).click(); await x.p.getByText(n).first().click(); await x.p.waitForSelector(".dd"); };
/** Lost answers, a plan that can't be checked, a plan that moves under a list, and the clip's real end. */
async function rough() {
  const x = await project(390, 844, server(true)), { p, dd, tap } = x; let lose = true;
  await p.route(FN, async r => { const a = r.request().postDataJSON(); if (a?.action !== "decide" || !lose) return r.fallback(); lose = false; x.calls.push(a); x.s.answer(a); return r.abort(); });
  await tap("Professional"); await tap(/^Change Look/); await dd.locator("select").selectOption("mono"); await tap("Review 1 change"); await tap("Apply and render again"); await dd.getByText("Those changes did go through").waitFor();
  ok("a lost answer is worked out, not sent twice or called a conflict", asks(x, "decide").length === 1 && !(await dd.textContent()).includes("not applied") && !(await dd.textContent()).includes("The plan changed"), await dd.textContent()); await x.c.close();
  const y = await project(390, 844, server(false)); await y.tap("Professional"); await y.tap(/^Change Look/); await y.dd.locator("select").selectOption("film"); await y.tap(/^Close Look/); await y.tap(/^Change Frame/); await y.dd.locator("select").selectOption("border");
  let down = true; await y.p.route(FN, r => down && r.request().postDataJSON()?.action === "saved-plan" ? r.abort() : r.fallback()); await again(y); await y.dd.getByText("Couldn't check the newest plan").waitFor(); const kept = await y.dd.textContent();
  ok("when the plan can't be checked, the list is kept and not called out of date", kept.includes("2 waiting changes are kept") && !kept.includes("The plan changed"), kept);
  down = false; await again(y); await y.dd.getByRole("button", { name: "Review 2 changes" }).waitFor(); y.s.plan.versions[0].hookFx = "bar"; await again(y); await y.dd.getByText("The plan changed since you made these changes").waitFor();
  await y.tap(/^Change Look/); await y.dd.locator("select").selectOption("film"); const redo = await y.dd.textContent(); ok("an out of date list stays readable while it is made again", redo.includes("Frame: Full frame to Thin cream border") && redo.includes("1 not applied"), redo); await shot(y, "again"); await y.tap("Clear"); ok("and Clear keeps the new change", (await y.dd.textContent()).includes("1 not applied") && !(await y.dd.textContent()).includes("The plan changed"));
  await y.tap("Reset"); await y.tap(/^Close Look/); await y.tap(/^Change Edit, Big/); await y.dd.getByRole("textbox", { name: "Starts at (seconds)" }).fill("8"); await y.dd.getByRole("textbox", { name: "Starts at (seconds)" }).blur(); ok("a time near the end of what is said is allowed", !(await y.dd.textContent()).includes("past the end") && (await y.dd.textContent()).includes("0:08 for 1 s"), await y.dd.textContent()); await y.c.close();
}
/** The first render re-times the plan. A page left open has to pick that up without the server action too. */
async function retimed() {
  const s = server(false); s.status = ["rendering", "queued", "queued"]; const x = await project(390, 844, s); await x.tap("Assisted"); s.plan.versions[0].edits = [{ at: 7, until: 8, type: "mono", why: "rep" }]; s.status[0] = "completed";
  await x.dd.getByText("Edit: Black and white").waitFor({ timeout: 25000 }).catch(() => {}); const t = await x.dd.textContent(); ok("a page left open picks up the re-timed plan", t.includes("0:07") && !t.includes("Big zoom in"), t); await x.c.close();
}
async function fits(w, h) {
  const x = await project(w, h, server(true)), { p, dd, tap } = x, bad = [];
  for (const m of ["Automatic", "Assisted", "Professional"]) { await tap(m); if (m === "Assisted") { await tap("No captions"); await tap("Review 1 change"); } if (m === "Professional") await tap(/^Change Edit, Zoom/);
    const r = await dd.evaluate(e => ({ over: document.documentElement.scrollWidth > screen.width, wide: [...e.querySelectorAll("*")].filter(q => q.checkVisibility() && !q.closest(".sr-only") && (q.getBoundingClientRect().right > e.getBoundingClientRect().right + 1 || (q.matches("button") && q.scrollWidth > q.clientWidth + 1))).slice(0, 3).map(q => q.className + q.textContent.slice(0, 30)), small: [...e.querySelectorAll("button,select,input")].filter(q => q.checkVisibility() && (q.getBoundingClientRect().height < 43.5 || q.getBoundingClientRect().width < 43.5)).map(q => q.outerHTML.slice(0, 80)).slice(0, 4) }));
    if (r.over || r.wide.length || r.small.length) bad.push([m, r]); if (out && [320, 1440].includes(w) && m === "Professional") await shot(x, w); }
  ok(`${w}x${h}: fits and every control is 44px`, !bad.length, bad); await x.c.close();
}
const run = async (n, f) => { try { await f(); } catch (e) { ok(n + " ran to the end", false, e.message.slice(0, 500)); } };
await Promise.all([run("exact", exact), run("conflict", clash)]); await Promise.all([run("refuse", refuse), run("today", today)]); await Promise.all([run("rough", rough), run("retimed", retimed)]);
const list = [[320, 568], [375, 667], [430, 932], [768, 1024], [1024, 768], [1440, 900]]; while (list.length) await Promise.all(list.splice(0, 3).map(x => run("fits " + x, () => fits(...x))));
await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
