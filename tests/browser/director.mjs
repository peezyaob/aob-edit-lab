// The Director's decisions on the project page, in the real Studio with the pretend Lab from lab.mjs: nothing live is
// read or changed. Covers the exact path (server says it can), today's path (a note to the Director), and layout.
// Run: LAB_PORT=5199 node tests/browser/director.mjs [folder for screenshots]
import { readFileSync } from "node:fs";
import { b, DOCS, failed, ok, open, openStyles, out, LINK, dock } from "./lab.mjs";
import { applyDecisions, endOf, putBack, stampOf, withRevision } from "../../supabase/functions/aob-ai-director/decide.ts";
const cues = [{ start: 0, end: 1.5, text: "Your credit" }, { start: 1.5, end: 9, text: "is your street rep" }], catalog = { effects: [{ id: "slam", name: "Big word slam" }, { id: "bar", name: "Highlight bar" }], visuals: ["step", "sticky", "window"].map(id => ({ id, name: id })) };
const version = name => ({ name, archetype: "hype", styleId: "s", hookFx: "slam", fxName: "Big word slam", hookWord: "credit", color: "grade", captionStyle: "Big gold words", pacing: "Fast", visuals: ["step"], higgsfield: [{ idea: "Slow push-in", prompt: "x", at: 1, seconds: 5 }],
  recipe: { look: "punchy", frame: "full", captions: "word-pop", captionSize: "large", captionColor: "gold", pace: "steady", camera: "handheld", transition: "flash" },
  edits: [{ at: 2, until: 3, type: "punch-in", why: "street" }, { at: 5, until: 6, type: "hard-punch", why: "rep" }], animations: [{ at: 1, until: 1.12, type: "flash", text: "", why: "" }], moments: [{ at: 4, until: 6, visual: "step", why: "rep" }] });
const first = { status: "ready", recommended: 0, catalog, audio: { transcript: "", signals: { speechDurationSeconds: 5.1 } }, versions: ["Hype", "Clean", "Cinematic"].map(version) };
const docs = DOCS.map(d => d.id === "video-aaaa" ? { ...d, data: { ...d.data, directorPlan: { ...first, versions: first.versions.map(v => ({ ...v, edits: [] })) } } } : d);
/** A pretend server. `exact` answers "decide" with the real rules; without it only the older actions exist. */
function server(exact, { conflict = false, stubborn = false, lengths = false, music = false } = {}) {
  const s = { plan: structuredClone(first), status: ["completed", "completed", "completed"], conflict };
  s.answer = a => {
    if (a.action === "render-status") return { ok: true, transcript: { text: "", cues }, renders: s.status.map((status, i) => ({ id: "job-" + i, version_index: i, version_name: s.plan.versions[i].name, status, output_url: status === "completed" ? LINK + "a.mp4" : null })),
      ...(exact ? { decide: { music, ...(lengths ? { lengths: true } : {}), catalog, versions: s.plan.versions.map(v => ({ stamp: stampOf(v), end: endOf({ ...v, captionCues: cues }), version: v })) } } : {}) };
    if (a.action === "saved-plan") return { ok: true, directorPlan: s.plan };
    if (a.action === "decide" && exact) {
      const old = s.plan.versions[a.versionIndex]; if (s.conflict) { s.conflict = false; old.recipe.look = "cool"; return { error: "This version's plan changed since you opened it.", conflict: true, ok: false }; }
      if (a.stamp !== stampOf(old)) return { ok: false, error: "stale stamp" };
      const done = a.putBack ? putBack(old) : applyDecisions(old, a.changes, { ...catalog, wants: lengths, end: 9, said: "your credit is your street rep" }), next = withRevision(old, done.version, { at: "t", note: "", asks: [], summary: done.summary });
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
  const x = await open(w, h, { docs, answer: s.answer }); await media(x.p); await dock(x.p, "Projects"); await x.p.getByText("Your credit is your street rep").first().click(); await x.p.waitForSelector(".dd");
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
  await openStyles(p); await p.locator(".cuts button").nth(1).click(); ok("another version has its own list", !(await dd.textContent()).includes("not applied")); await p.locator(".cuts button").first().click();
  await p.reload(); await p.waitForSelector(".review");
  await dd.getByRole("button", { name: "Review 3 changes" }).click(); const diff = await dd.locator(".dd-diff li").allInnerTexts(); await shot(x, "review");
  ok("after a reload, before and after lists all three", diff.length === 3 && diff.some(t => /Punchy, bright color[\s\S]*Natural color/.test(t)) && diff.some(t => /0:05 for 1 s[\s\S]*Zoom in at 0:05.5/.test(t)), diff);
  ok("nothing was sent yet", !asks(x, "decide").length && !asks(x, "revise").length);
  await dd.getByRole("button", { name: "Apply and render again" }).dblclick({ force: true }).catch(() => {}); await dd.getByText("Applied exactly.").waitFor(); const sent = asks(x, "decide");
  ok("a double tap sends one exact request, with no Director call", sent.length === 1 && sent[0].changes.length === 3 && !!sent[0].stamp && !asks(x, "revise").length, sent);
  ok("the page shows the new plan", (await dd.textContent()).includes("Natural color") && (await dd.textContent()).includes("1 timed edit,"), await dd.textContent()); ok("the version is in line to render, and can't be applied twice", (await p.locator(".stage-player").innerText()).includes("In line to render"));
  s.status[0] = "completed"; await p.locator("#more summary").first().click(); await p.getByRole("button", { name: "Check the renders again" }).click(); await tap("Put back the settings from before the last change"); await tap("Put back"); await p.waitForTimeout(300);
  ok("the old settings can be put back", asks(x, "decide")[1]?.putBack === true && (await dd.textContent()).includes("2 timed edits"), asks(x, "decide")[1]); ok("nothing is written to the Lab's documents", !x.writes.length, x.writes); await x.c.close(); void calls;
}
async function lengths() {
  for (const w of [390, 1280]) {
    const s = server(true, { lengths: true }), x = await project(w, 844, s), { dd, tap } = x;
    ok(`${w}: length, framing and timeline show without opening anything`, await dd.getByRole("group", { name: "Length" }).getByRole("button").count() === 4 && await dd.getByRole("button", { name: "Full", exact: true }).getAttribute("aria-pressed") === "true");
    await tap("30 sec"); await dd.getByLabel("Keep my framing, no zoom").check(); await dd.getByLabel("Story timeline with chapter names").check(); await dd.getByLabel("Story timeline with chapter names").uncheck(); await shot(x, "length-" + w);
    ok("going back takes a change out, and nothing is sent yet", (await dd.textContent()).includes("2 not applied") && !asks(x, "decide").length);
    await tap("Review 2 changes"); ok("before and after say it in words", /Full length[\s\S]*30 seconds/.test(await dd.textContent())); await dd.getByRole("button", { name: "Apply and render again" }).click(); await dd.getByText("Applied exactly.").waitFor();
    ok("one exact request", asks(x, "decide")[0].changes.map(c => c.id + "=" + c.value).join() === "want.seconds=30,want.framing=whole", asks(x, "decide")[0]); ok("the new length shows as picked", await dd.getByRole("button", { name: "30 sec" }).getAttribute("aria-pressed") === "true");
    ok("no sideways scroll", await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await x.c.close();
  }
  for (const o of [{}, { lengths: true, music: true }]) { const x = await project(390, 844, server(true, o)); ok(o.music ? "a music video has no length choice" : "an older server shows no length choice", !await x.dd.getByRole("group", { name: "Length" }).count()); await x.c.close(); }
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
/** What choosing does, and everything the page says around it. */
async function choose() {
  const s = server(true), x = await project(390, 844, s), { p } = x, spot = p.locator("#choice"), page = p.locator(".review"), pic = n => out ? p.screenshot({ path: `${out}/choose-${n}.png`, fullPage: true }) : null;
  const tabs = p.locator(".cuts [role=tab]"), styles = () => p.locator(".other-styles > summary").click();
  ok("one video, and the other styles wait behind one line", await p.locator(".review video").count() === 1 && !await tabs.first().isVisible() && await p.getByText("Try another style").count() === 1 && !/Choose/.test(await page.innerText()), await page.innerText());
  ok("no scores and no safety check on the page", !/\d\/100|Safety check/.test(await page.textContent())); await pic("before");
  const src = await p.locator("#watch video").getAttribute("src"); ok("it says this is the finished video, with nothing to choose first", (await spot.textContent()).includes("This is your finished video.") && !asks(x, "choose").length);
  ok("then the real next steps, in order", (await spot.locator(".next-acts b").allInnerTexts()).join("|") === "Post it|Edit it myself|Change something|Save to phone", await spot.locator(".next-acts b").allInnerTexts());
  await styles(); ok("every style says its state", (await tabs.allInnerTexts()).map(t => t.split("\n").pop()).join() === "Your video,Ready to watch,Ready to watch", await tabs.allInnerTexts());
  await tabs.nth(1).click(); ok("looking at another one changes nothing", await spot.getByRole("button", { name: "Use Clean instead" }).count() === 1 && (await spot.textContent()).includes("Hype is your video now") && !asks(x, "choose").length, await spot.textContent()); await pic("other");
  await spot.getByRole("button", { name: "Back to your video" }).click(); ok("and there is a way back", await tabs.first().getAttribute("aria-selected") === "true");
  await tabs.nth(1).click(); await spot.getByRole("button", { name: "Use Clean instead" }).click(); await spot.getByText("It's the Clean style").waitFor(); ok("another style can be his video instead", asks(x, "choose").length === 1 && asks(x, "choose")[0].versionIndex === 1);
  await tabs.first().click(); await spot.getByRole("button", { name: "Use Hype instead" }).click(); await spot.getByText("It's the Hype style").waitFor(); await pic("after");
  ok("each pick is sent once and nothing renders", asks(x, "choose").length === 2 && asks(x, "choose")[1].versionIndex === 0 && !asks(x, "revise").length && !asks(x, "decide").length && !asks(x, "make").length);
  await p.waitForTimeout(300); const card = x.writes.map(w => JSON.parse(w)).map(w => (Array.isArray(w) ? w[0] : w).data).pop(); ok("the card keeps the choice with its plan untouched", card?.directorPlan.recommended === 0 && !!card.directorPlan.chosenAt && card.directorPlan.versions.length === 3 && !card.approved, card);
  ok("the tab and the next step agree", (await tabs.first().innerText()).includes("Your video") && (await p.locator(".next-step").textContent()).includes("Hype is chosen and finished"));
  { const u = new URL(await spot.getByRole("link", { name: /^Save to phone/ }).getAttribute("href")), name = u.searchParams.get("download"); u.searchParams.delete("download"); ok("Save to phone downloads the finished file where there is no share sheet", u.href === new URL(src).href && /\.(mp4|webm)$/.test(name), [u.href, src, name]); }
  await spot.getByRole("button", { name: /^Post it/ }).click(); await p.getByText("Nothing here posts").waitFor(); ok("Post it opens the existing Prepare to post", true); await p.getByRole("button", { name: /Back/ }).first().click(); await spot.waitFor();
  await spot.getByRole("button", { name: /^Change something/ }).click(); ok("Change something opens the existing request and says it renders again", await p.locator("#change[open]").count() === 1 && (await p.locator("#change").textContent()).includes("Only Hype renders again, about 25–40 minutes"));
  await p.locator("#change textarea").fill("Film look please"); const not = p.locator(".not-yet"); ok("typed words not sent are said near the player", (await not.textContent()).includes("isn't sent yet, so this is still the old version")); await pic("typed");
  await x.tap("Professional"); await x.tap(/^Change Look/); await x.dd.locator("select").selectOption("mono"); ok("and so are changes not applied", (await not.textContent()).includes("1 change isn't applied yet")); await not.getByRole("button", { name: "Review and apply" }).click(); await p.waitForTimeout(200); ok("its button goes there", await x.dd.evaluate(e => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }));
  await x.tap("Reset"); await p.locator("#change").getByRole("button", { name: "Redo this version" }).click(); await p.getByText("The new video replaces the old one here when it's done").waitFor(); await p.waitForFunction(() => document.querySelector(".cuts [role=tab]").textContent.includes("in line"));
  ok("while it renders again nothing offers the old file", !await spot.locator(".next-acts").count() && (await p.locator(".next-step").textContent()).includes("Nothing to do: Hype is rendering again"), await p.locator(".next-step").textContent()); await pic("again");
  s.status[0] = "completed"; await p.getByText("What changed: Film look.").first().waitFor({ timeout: 25000 }).catch(() => {}); ok("when it's done the page says what changed", (await page.textContent()).includes("Hype is done, and this is the new video. What changed: Film look.") && (await spot.textContent()).includes("It's the Hype style")); await pic("done"); await x.c.close();
}
/** A new upload has one video on its way. Another style is made only when he asks, and it's free. */
async function one() {
  const s = server(true); s.status = ["completed"]; const was = s.answer; s.answer = a => a.action === "make" ? (s.status[a.versionIndex] = "queued", { ok: true }) : was(a)?.renders ? { ...was(a), renders: was(a).renders.filter(Boolean) } : was(a);
  const x = await project(390, 844, s), { p } = x, spot = p.locator("#choice"), tabs = p.locator(".cuts [role=tab]"); await spot.getByText("This is your finished video.").waitFor();
  await p.getByRole("button", { name: "Full-screen review" }).click(); ok("the full-screen review has no versions to pick from", await p.locator("dialog.rt .rt-tabs").count() === 0 && await p.locator("dialog.rt video").count() === 1); await p.keyboard.press("Escape"); await p.locator("dialog.rt").waitFor({ state: "detached" });
  await openStyles(p); ok("the others say they aren't made", (await tabs.allInnerTexts()).slice(1).every(t => t.includes("Not made yet")), await tabs.allInnerTexts());
  await tabs.nth(2).click(); ok("nothing is made by looking, and it says it's free", !asks(x, "make").length && (await spot.textContent()).includes("Free: the Director already planned it") && (await p.locator("#watch").textContent()).includes("Cinematic isn't made yet"), await spot.textContent()); if (out) await p.screenshot({ path: `${out}/one-other.png`, fullPage: true });
  await spot.getByRole("button", { name: "Make the Cinematic style" }).dblclick({ force: true }).catch(() => {}); await p.getByText("Cinematic is in line to be made").waitFor(); ok("one tap makes that one, once, with no Director call", asks(x, "make").length === 1 && asks(x, "make")[0].versionIndex === 2 && !asks(x, "revise").length && !asks(x, "analyze").length, asks(x, "make"));
  await spot.getByRole("button", { name: "Back to your video" }).click(); ok("his video is still there to post", await p.locator("#watch video").count() === 1 && (await spot.textContent()).includes("This is your finished video.")); ok("nothing runs off the side", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await x.c.close();
  const t = server(true); t.status = ["rendering"]; const y = await project(390, 844, t); ok("while the only one is being made there is nothing to do or choose", (await y.p.locator(".next-step").textContent()).includes("your video is being made") && !/Choose|Use .* instead/.test(await y.p.locator(".watch-col").innerText()), await y.p.locator(".watch-col").innerText()); if (out) await y.p.screenshot({ path: `${out}/one-making.png`, fullPage: true }); await y.c.close();
}
async function choose2() {
  const x = await project(390, 844, server(true)), { p } = x; await p.getByRole("button", { name: "Full-screen review" }).click(); const rt = p.locator("dialog.rt"); await rt.getByText("This is your finished video.").waitFor();
  const fits = await rt.evaluate(e => e.scrollWidth <= e.clientWidth && [...e.querySelectorAll("button,a")].filter(q => q.checkVisibility()).every(q => q.getBoundingClientRect().height >= 43.5)); if (out) await p.screenshot({ path: `${out}/choose-theater.png` });
  ok("the full-screen review shows the same next steps", (await rt.locator(".next-acts b").allInnerTexts()).join("|") === "Post it|Edit it myself|Change something|Save to phone" && fits);
  await rt.getByRole("button", { name: /^Change something/ }).click(); ok("Change something opens the request there", await rt.getByText("Request changes to Hype").count() === 1); await rt.getByRole("button", { name: "Not now" }).click();
  await rt.getByRole("button", { name: /^Post it/ }).click(); await p.getByText("Nothing here posts").waitFor(); ok("Post it leaves the review for Prepare to post", !await rt.count()); ok("and posting it is what keeps it as his choice", asks(x, "choose").length === 1 && asks(x, "choose")[0].versionIndex === 0, asks(x, "choose")); await x.c.close();
  const own = docs.map(d => d.id === "video-aaaa" ? { ...d, data: { ...d.data, source: "personal" } } : d), y = await open(390, 844, { docs: own, answer: server(true).answer }); await media(y.p); await dock(y.p, "Projects"); await y.p.getByText("Your credit is your street rep").first().click();
  await y.p.locator("#choice").getByText("This is your finished video.").waitFor(); ok("a personal video is never offered for posting", !(await y.p.locator(".review").textContent()).includes("Post it") && await y.p.getByRole("button", { name: "Prepare to post" }).count() === 0); await y.c.close();
}
const cardOf = x => x.writes.map(w => JSON.parse(w)).map(w => (Array.isArray(w) ? w[0] : w)).filter(w => w.collection === "videos").pop()?.data;
/** The server's pick wins over an older one on the card, and a card that didn't save says so. */
async function picks() {
  const mine = structuredClone(docs), s = server(true), plan = mine.find(d => d.id === "video-aaaa").data.directorPlan; Object.assign(plan, { recommended: 0, chosenAt: "2026-12-20T00:00:00.000Z" }); Object.assign(s.plan, { recommended: 1, chosenAt: "2026-12-21T00:00:00.000Z" });
  const go = async p => { await media(p); await dock(p, "Projects"); await p.getByText("Your credit is your street rep").first().click(); await p.waitForSelector(".dd"); };
  const x = await open(390, 844, { docs: mine, answer: s.answer }), { p } = x; await go(p); await p.locator(".next-step", { hasText: "Clean is chosen and finished" }).waitFor({ timeout: 8000 }).catch(() => {});
  await openStyles(p); const tabs = await p.locator(".cuts [role=tab]").allInnerTexts(); ok("the server's pick wins over an older one on the card", tabs[1].includes("Your video") && !tabs[0].includes("Your video") && (await p.locator("#choice").textContent()).includes("It's the Clean style"), tabs);
  await p.waitForTimeout(400); const c = cardOf(x); ok("and the card is put right without a word, and keeps its own date", !!c?.updatedAt && c.updatedAt === mine.find(d => d.id === "video-aaaa").data.updatedAt && c?.directorPlan.recommended === 1 && c.directorPlan.chosenAt === s.plan.chosenAt && c.directorPlan.versions.length === 3 && !await p.locator(".watch-col .say").count(), [c?.updatedAt, c?.directorPlan]); await x.c.close();
  Object.assign(plan, { recommended: 1, chosenAt: s.plan.chosenAt }); const y = await open(390, 844, { docs: mine, answer: s.answer }); await y.p.route(u => u.pathname.endsWith("/lab_docs"), r => r.request().method() === "POST" ? r.fulfill({ status: 500, headers: cors, contentType: "application/json", body: "{}" }) : r.fallback());
  await go(y.p); await y.p.locator("#choice").getByText("It's the Clean style").waitFor(); await y.p.waitForTimeout(400); ok("a card that already agrees is not written again", !cardOf(y), y.writes);
  await openStyles(y.p); await y.p.locator(".cuts [role=tab]").nth(2).click(); await y.p.getByRole("button", { name: "Use Cinematic instead" }).click(); await y.p.getByText("Cinematic is chosen. Your project list didn't get it").waitFor({ timeout: 8000 }).then(() => ok("a card that didn't save says so, and the choice stands", true), e => ok("a card that didn't save says so, and the choice stands", false, e.message.slice(0, 200)));
  ok("the page still shows the new choice", (await y.p.locator("#choice").textContent()).includes("It's the Cinematic style")); await y.c.close();
}
/** Edit settings on a planned video sends him to the list that really renders, and other videos keep the picks by hand. */
async function settings() {
  const x = await project(390, 844, server(true)), { p, dd } = x, v = p.locator(".vset"); await v.locator("summary").first().click(); const t = await v.textContent();
  ok("a planned video has no hand picks that do nothing", !/Choose myself|Hook effect, first 3|Visuals for this edit|Hook effect:|Visuals:/.test(t) && t.includes("To add a graphic, use Request changes"), t.slice(0, 900)); if (out) await v.screenshot({ path: `${out}/settings-planned.png` });
  await v.getByRole("button", { name: "What the Director decided" }).click(); await p.waitForTimeout(400); const spot = await dd.evaluate(e => e.getBoundingClientRect().top);
  ok("its button opens the Director's list with everything changeable", spot > -5 && spot < 400 && await dd.getByRole("button", { name: "Professional" }).getAttribute("aria-pressed") === "true" && (await dd.textContent()).includes("To add one, use Request changes"), spot);
  await dd.getByRole("button", { name: /^Change Hook effect/ }).click(); await dd.locator("select").selectOption("bar"); await dd.getByRole("button", { name: /^Close Hook/ }).click(); await dd.getByRole("button", { name: /^Change Graphic/ }).first().click(); await dd.locator("select").selectOption("sticky"); await shot(x, "from-settings");
  await dd.getByRole("button", { name: "Review 2 changes" }).click(); await dd.getByRole("button", { name: "Apply and render again" }).click(); await dd.getByText("Applied exactly.").waitFor(); const n = x.s.plan.versions[0];
  ok("a new hook effect and graphic go in and that version renders", n.hookFx === "bar" && n.visuals.join() === "sticky" && x.s.status[0] === "queued", n); await x.c.close();
  const bare = docs.map(d => d.id === "video-aaaa" ? { ...d, data: { ...d.data, directorPlan: undefined, directorStatus: "" } } : d), y = await open(390, 844, { docs: bare, answer: a => a.action === "saved-plan" ? { ok: true, directorPlan: null } : undefined }); await dock(y.p, "Projects"); await y.p.getByText("Your credit is your street rep").first().click();
  await y.p.locator(".vset summary").first().click(); await y.p.getByText("Choose myself").click(); const own = await y.p.locator(".vset").textContent(); ok("a video without a plan keeps them, and says who uses them", own.includes("Hook effect, first 3 seconds") && own.includes("it makes its own choices") && own.includes("only once a keyword is marked Tested"), own.slice(0, 600)); if (out) await y.p.locator(".vset").screenshot({ path: `${out}/settings-bare.png` }); await y.c.close();
}
/** Old hand picks beside a plan aren't compared, a graphic he can't have yet is refused in words, and an old long graphic shows its real length. */
async function leftovers() {
  const s = server(true); s.plan.versions[0].visuals = ["statement"]; s.plan.versions[0].moments = [{ at: 4, until: 10, visual: "statement", why: "rep" }];
  const mine = docs.map(d => d.id === "video-aaaa" ? { ...d, data: { ...d.data, hookFx: "bar", visuals: ["sticky"], draft: { hookFx: "slam", visuals: [], layout: "full", skipped: [{ what: "Chat", why: "too long" }] } } } : d);
  const x = await open(390, 844, { docs: mine, answer: s.answer }), { p } = x, dd = p.locator(".dd"), no = "Nothing was changed, and nothing is rendering. Not available yet: DM arrives. Comment and delivery graphics need a keyword marked Tested under Assets, Library."; await media(p);
  await dock(p, "Projects"); await p.getByText("Your credit is your street rep").first().click(); await p.waitForSelector(".dd"); await p.waitForFunction(() => !document.querySelector(".dd").textContent.includes("Checking the newest"));
  await p.locator(".vset summary").first().click(); const t = await p.locator(".vset").textContent(); ok("old hand picks he can't see are not compared, and what was left out still shows", !/match your picks|use your picks|You changed these|every pick/.test(t) && t.includes("What the Editor left out") && t.includes("Left out: Chat. Why: too long"), t.slice(0, 700)); if (out) await p.locator(".vset").screenshot({ path: `${out}/settings-left-out.png` });
  await dd.getByRole("button", { name: "Professional" }).click(); await dd.getByRole("button", { name: /^Change Graphic/ }).first().click(); const long = dd.getByRole("textbox", { name: "Lasts (seconds)" }); const was = await long.inputValue(); await dd.getByRole("group", { name: "Lasts (seconds)" }).getByRole("button", { name: "Less" }).click();
  ok("a full-screen graphic shows the 4 seconds it gets, and Less works", was === "4" && await long.inputValue() === "3.5" && !await dd.locator(".dd-bad").count(), [was, await long.inputValue()]); await dd.getByRole("button", { name: "Reset" }).click();
  await p.route("**/functions/v1/aob-ai-director", r => r.request().postDataJSON()?.action === "revise" ? r.fulfill({ status: 400, headers: cors, contentType: "application/json", body: JSON.stringify({ error: no }) }) : r.fallback());
  if (!await p.locator("#change[open]").count()) await p.locator("#change summary").first().click(); await p.locator("#change textarea").fill("Add the DM arrives graphic"); await p.locator("#change").getByRole("button", { name: "Redo this version" }).click(); await p.getByText(no).first().waitFor({ timeout: 8000 }).catch(() => {});
  ok("a graphic he can't have yet is refused in plain words, his text stays, and nothing renders", await p.getByText(no).count() > 0 && await p.locator("#change textarea").inputValue() === "Add the DM arrives graphic" && s.status[0] === "completed" && !(await p.locator(".cuts [role=tab]").first().innerText()).includes("line")); await x.c.close();
}
const FN = "**/functions/v1/aob-ai-director", again = async (x, n = "Your credit is your street rep") => { await x.p.reload(); await x.p.waitForSelector(".review"); if (!(await x.p.locator(".review").textContent()).includes(n)) throw new Error("the address opened another project"); await x.p.waitForSelector(".dd"); }; // the address opens the same project again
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
  await y.tap(/^Change Look/); await y.dd.locator("select").selectOption("film"); const redo = await y.dd.textContent(); ok("an out of date list stays readable while it is made again", redo.includes("Frame: Full frame to Thin border") && redo.includes("1 not applied"), redo); await shot(y, "again"); await y.tap("Clear"); ok("and Clear keeps the new change", (await y.dd.textContent()).includes("1 not applied") && !(await y.dd.textContent()).includes("The plan changed"));
  await y.tap("Reset"); await y.tap(/^Close Look/); await y.tap(/^Change Edit, Big/); await y.dd.getByRole("textbox", { name: "Starts at (seconds)" }).fill("8"); await y.dd.getByRole("textbox", { name: "Starts at (seconds)" }).blur(); ok("a time near the end of what is said is allowed", !(await y.dd.textContent()).includes("past the end") && (await y.dd.textContent()).includes("0:08 for 1 s"), await y.dd.textContent()); await y.c.close();
}
/** The first render re-times the plan. A page left open has to pick that up without the server action too. */
async function retimed() {
  const s = server(false); s.status = ["rendering", "queued", "queued"]; const x = await project(390, 844, s); await x.tap("Assisted"); s.plan.versions[0].edits = [{ at: 7, until: 8, type: "mono", why: "rep" }]; s.status[0] = "completed";
  await x.dd.getByText("Edit: Black and white").waitFor({ timeout: 25000 }).catch(() => {}); const t = await x.dd.textContent(); ok("a page left open picks up the re-timed plan", t.includes("0:07") && !t.includes("Big zoom in"), t); await x.c.close();
}
async function fits(w, h) {
  const x = await project(w, h, server(true, { lengths: true })), { p, dd, tap } = x, bad = [];
  for (const m of ["Automatic", "Assisted", "Professional"]) { await tap(m); if (m === "Assisted") { await tap("No captions"); await tap("Review 1 change"); } if (m === "Professional") await tap(/^Change Edit, Zoom/);
    const r = await dd.evaluate(e => ({ over: document.documentElement.scrollWidth > screen.width, wide: [...e.querySelectorAll("*")].filter(q => q.checkVisibility() && !q.closest(".sr-only") && (q.getBoundingClientRect().right > e.getBoundingClientRect().right + 1 || (q.matches("button") && q.scrollWidth > q.clientWidth + 1))).slice(0, 3).map(q => q.className + q.textContent.slice(0, 30)), small: [...e.querySelectorAll("button,select,input")].map(q => q.type === "checkbox" ? q.closest("label") : q).filter(q => q.checkVisibility() && (q.getBoundingClientRect().height < 43.5 || q.getBoundingClientRect().width < 43.5)).map(q => q.outerHTML.slice(0, 80)).slice(0, 4) }));
    if (r.over || r.wide.length || r.small.length) bad.push([m, r]); if (out && [320, 1440].includes(w) && m === "Professional") await shot(x, w); }
  ok(`${w}x${h}: fits and every control is 44px`, !bad.length, bad); await x.c.close();
}
const run = async (n, f) => { try { await f(); } catch (e) { ok(n + " ran to the end", false, e.message.slice(0, 500)); } };
await run("lengths", lengths); await Promise.all([run("exact", exact), run("conflict", clash)]); await Promise.all([run("refuse", refuse), run("today", today)]); await Promise.all([run("rough", rough), run("retimed", retimed)]); await Promise.all([run("choose", choose), run("choose in review", choose2), run("one video", one)]); await Promise.all([run("picks", picks), run("settings", settings), run("leftovers", leftovers)]);
const list = [[320, 568], [375, 667], [430, 932], [768, 1024], [1024, 768], [1440, 900]]; while (list.length) await Promise.all(list.splice(0, 3).map(x => run("fits " + x, () => fits(...x))));
await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
