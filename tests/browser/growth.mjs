// Runs Results (growth center) and Campaign against the pretend Lab: what is shown matches the records, what is
// saved is only a pick or a note, and both fit every width. Run: LAB_PORT=5199 node tests/browser/growth.mjs [folder for screenshots]
import { ago, b, failed, ok, open, out, plan, vid } from "./lab.mjs";
const sort = l => l.sort((a, c) => a.id < c.id ? -1 : 1); // the real server pages by id
const days = d => ago(d * 24), bf = (views, saves, shares, x = {}) => ({ views, saves, shares, follows: 3, comments: 7, source: "Instagram", at: days(4), ...x });
const post = (id, title, debrief, x) => vid(id, title, { stage: "posted", debrief, ...x }, 99);
const cues = ["Aye, check my Peez.", "Your report has two dates on every account.", "Never pay a collection before you check both of them.", "And that is where people slip.", "Pull all 3 reports and read them side by side.", "The office was quiet that whole morning.",
  "Comment LETTER and I will send it to you.", "Do not call the collector first, send the letter first.", "We guarantee your score goes up 40 points."].map((text, i) => ({ start: i * 5, end: i * 5 + 4.8, text }));
const main = vid("v-main", "Your credit is your street rep", { directorStatus: "ready", directorPlan: plan, stage: "variants", scriptId: "s-main", link: "https://media.test/a.mp4", other: "keep me",
  variants: [{ name: "Signature", label: "Signature", caption: "Read both dates.", coverPath: "c/one.jpg" }, { name: "Viral" }], stories: [{ url: "https://media.test/st.png", text: "One" }] }, 2);
const docs = sort([main, vid("v-bare", "W".repeat(150), { upload: { done: false } }, 3), vid("v-home", "Family day", { source: "personal" }, 4),
  post("p-1", "Read this first", bf(1000, 60, 20), { scriptId: "s-main", lengthSec: 24 }), post("p-2", "Two dates", bf(2000, 80, 40), { scriptId: "s-main", lengthSec: 28 }), post("p-3", "Check the balance", bf(1000, 50, 10), { scriptId: "s-main", lengthSec: 21 }),
  post("p-4", "Business credit from zero", bf(3000, 30, 0), { scriptId: "s-biz", lengthSec: 44 }), post("p-5", "Your first vendor", bf(1000, 5, 5, { comments: null }), { scriptId: "s-biz", lengthSec: 48 }), post("p-6", "What a DUNS number is, and why a brand new business needs one before anything else", bf(2000, 20, 10), { scriptId: "s-biz", lengthSec: 51 }),
  post("p-none", "Posted, no numbers", undefined), post("p-old", "Old one", bf(900, 9, 1, { at: days(80) })),
  { collection: "scripts", id: "s-main", data: { title: "Street rep", pillar: "report", hookType: "Warning", hook: "Aye.", body: ["Two dates."], status: "filmed", closer: { part2: "The letter that gets both dates fixed" }, createdAt: ago(9) } },
  { collection: "scripts", id: "s-biz", data: { title: "Biz", pillar: "business", hookType: "Myth", hook: "Hi", body: ["x"], createdAt: ago(9) } },
  { collection: "carousels", id: "c-one", data: { title: "Two dates, five slides", from: "Your credit is your street rep", createdAt: ago(5), versions: [{ label: "A", slides: [], caption: "Swipe." }] } },
  { collection: "profile", id: "keywords", data: { list: [{ keyword: "LETTER", leads: 12 }, { keyword: "PLAN" }], updatedAt: days(2) } }, { collection: "reports", id: "2026-12-14", data: { title: "Week of Dec 14", leads: ["9 new people wrote in"] } }]);
const answer = a => a.action === "render-status" ? { ok: true, transcript: { text: cues.map(c => c.text).join(" "), cues }, renders: [{ id: "j0", version_index: 0, status: "completed", output_url: "https://media.test/a.mp4" }] } : null;
/** Like the real server, what is saved is there on the next read. */
const go = async (w, h, q, x = {}) => {
  const mine = structuredClone(x.docs || docs), r = await open(w, h, { hash: "dev/growth.html" + q, answer, ...x, docs: mine });
  r.writes.push = t => { const d = JSON.parse(t), i = mine.findIndex(y => y.collection === d.collection && y.id === d.id); if (i < 0) sort(mine.splice(mine.length, 0, d) && mine); else mine[i] = d; return Array.prototype.push.call(r.writes, t); };
  return { ...r, docs: mine };
};
const text = (p, s) => p.locator(s).innerText(), card = (p, name) => p.locator(".gr-card").filter({ has: p.getByRole("heading", { name, exact: true }) }), piece = (p, id) => p.locator("#piece-" + id);
const saved = writes => writes.map(x => JSON.parse(x));

async function growth() {
  const { p, c, writes } = await go(390, 844, ""); await card(p, "What to do next").waitFor(); const f = card(p, "Followers");
  ok("no follower count is said plainly, with no progress shown", /No follower count is recorded/.test(await f.innerText()) && !await f.locator(".gr-bar").count(), await f.innerText());
  const box = p.getByLabel("Followers on Instagram today"), rec = p.getByRole("button", { name: "Record it" });
  await box.fill("12.4K"); ok("a rounded count is refused with the reason", await rec.isDisabled() && /Use the full number/.test(await f.innerText()));
  await box.fill("5,000"); await rec.click(); await f.getByText("of 20,000").waitFor(); const w = saved(writes);
  ok("recording sends one normal note to Joan", w.length === 1 && w[0].collection === "notes" && w[0].data.to === "joan" && w[0].data.text === "Followers: 5,000 on Instagram." && w[0].data.status === "new" && Object.keys(w[0].data).length === 4, w);
  ok("and progress comes from it", /5,000 of 20,000/.test(await f.innerText()) && /15,000 to go\. 25\.0%/.test(await f.innerText()) && /Recorded .*from your note to Joan/.test(await f.innerText()), await f.innerText());
  const each = card(p, "Each video"), rows = () => each.locator(".gr-bars li").allInnerTexts().then(l => l.map(t => t.replace(/\s+/g, " ")));
  ok("saves per video, highest first, with the rate", (await rows()).slice(0, 2).join("|") === "Two dates 80 4.0%|Read this first 60 6.0%" && (await rows()).length === 6, await rows());
  await each.getByRole("radio", { name: "Comments" }).click(); ok("a missing number is counted, not drawn as zero", (await rows()).length === 5 && /1 video has no comments recorded/.test(await each.innerText()), await each.innerText());
  const same = await card(p, "What your better videos share").innerText();
  ok("a pattern gives both rates and both counts", same.includes("Read Your Report: 6.5% of views saved or shared, against 1.2% for the rest. 3 videos against 3, and 3 of the 3 beat the middle one of those 6."), same);
  ok("hook and length too, and version says there isn't enough", /Warning: 6\.5%/.test(same) && /Under 30 seconds: 6\.5%/.test(same) && /Not enough videos yet\. 0 of 7 have a picked version/.test(same), same);
  const next = await card(p, "What to do next").innerText(); ok("next steps follow from the records", /Reuse “Read this first”/.test(next) && /1 posted video has no numbers/.test(next) && !/Record your follower count/.test(next), next);
  const leads = await card(p, "Leads").innerText(); ok("leads are per keyword and from the report, never per video", /doesn't record leads per video/.test(leads) && /LETTER\s*12/.test(leads) && !/PLAN/.test(leads) && /9 new people wrote in/.test(leads), leads);
  await p.getByText("Where each number comes from").click(); ok("every video lists its source and date", (await p.locator(".gr-src li").allInnerTexts()).every(t => /From Instagram · 48h window · read \w+ \d+, \d{4}/.test(t)) && await p.locator(".gr-src li").count() === 7);
  const all = await text(p, ".results"); ok("everything Results showed is still here", ["Save rate", "Share rate", "Follow rate", "Views per post, oldest to newest", "Next experiment.", "vs usual", "SCOREBOARD", "7 days", "90 days"].every(t => all.toLowerCase().includes(t.toLowerCase())), all.slice(0, 600));
  if (out) await p.screenshot({ path: out + "/growth.png", fullPage: true });
  await p.getByRole("radio", { name: "90 days" }).click(); ok("the window still works", (await text(p, ".result-grid")).startsWith("Posts\n7"), await text(p, ".result-grid"));
  await card(p, "What to do next").getByRole("button", { name: "Open the video" }).click(); ok("a step opens its video", await p.title() === 'open "p-1"', await p.title()); ok("nothing else was written", writes.length === 1); await c.close();
}
async function empty() {
  const { p, c, writes } = await go(320, 568, "", { docs: [] }); await card(p, "What to do next").waitFor(); const t = await text(p, ".results");
  ok("an empty Lab shows no numbers and no findings", /No recorded results/.test(t) && (t.match(/Not enough videos yet/g) || []).length === 4 && !/\d%/.test(t), t); ok("and writes nothing", !writes.length); await c.close();
  const e = await go(390, 844, "", { docs }); await e.c.route(/lab_docs.*collection=eq\.(notes|scripts)/, r => r.abort()); await e.p.reload(); await card(e.p, "What to do next").waitFor({ timeout: 20000 });
  const s = await text(e.p, ".results"); ok("a failed load is not shown as nothing recorded", /Couldn't load your recorded counts/.test(s) && !/No follower count is recorded/.test(s) && /scripts didn't load/.test(s), s.slice(0, 500)); await e.c.close();
}
async function campaign() {
  const { p, c, writes, calls } = await go(390, 844, "?video=v-main"); await p.locator(".cp-count").waitFor(); const says = id => piece(p, id).locator(".cp-state").innerText().then(t => t.replace(/\s+/g, " "));
  ok("each piece shows its real status", (await says("reel")).startsWith("Waiting Finished versions") && (await says("cover")) === "Made 1 cover made." && /Waiting 1 carousel: 1 waiting/.test(await says("carousel")) && /Made 1 frame/.test(await says("story")) && /Made 1 caption/.test(await says("caption")) && /^Not known 6 lines/.test(await says("quote")) && /^Not known/.test(await says("followup")) && /names a part 2/.test(await says("followup")), await p.locator(".cp-state").allInnerTexts());
  ok("nothing is picked for Peezy", /No pieces picked yet/.test(await text(p, ".cp-count")));
  for (const n of ["Quote posts", "Carousel", "Cover", "Carousel"]) await p.getByRole("button", { name: "I want this: " + n }).click();
  await p.getByText("Your picks are saved on this video.").waitFor(); const w = saved(writes), last = w[w.length - 1];
  ok("picks save one new field and keep the rest", w.every(x => x.collection === "videos" && x.id === "v-main") && last.data.campaignPieces.join() === "quote,cover" && last.data.other === "keep me" && last.data.stage === "variants" && last.data.turn === undefined, last);
  ok("the count follows", /You want 2 of 8 pieces\. 1 is made\./.test(await text(p, ".cp-count")), await text(p, ".cp-count"));
  const q = piece(p, "quote"); await q.locator("summary").click(); const l = await q.locator(".cp-quote").allInnerTexts();
  ok("lines come from the transcript by the shown rules", /not by AI/.test(await q.innerText()) && l.includes("Never pay a collection before you check both of them.") && !l.some(x => /^And|LETTER/.test(x)), l);
  ok("a line that could be a promise is flagged and last", /guarantee/.test(l[l.length - 1]) && await q.locator(".cp-warn").count() === 1, l);
  await c.grantPermissions(["clipboard-read", "clipboard-write"]); await q.getByRole("button", { name: "Copy" }).first().click(); await q.getByRole("button", { name: "Copied" }).waitFor(); ok("Copy copies that line", await p.evaluate(() => navigator.clipboard.readText()) === l[0]);
  await q.getByRole("button", { name: "Design this" }).first().click(); const de = JSON.parse((await p.title()).slice(7)); ok("Design gets the line and its time", de.kind === "quote" && de.text === l[0] && de.videoId === "v-main" && de.end > de.start, de);
  const cut = piece(p, "cutdown"); await cut.locator("summary").click(); await cut.getByRole("button", { name: "Open in editor" }).first().click(); const ed = JSON.parse((await p.title()).slice(5)); ok("the editor gets a 12 to 30 second range", ed.end - ed.start >= 12 && ed.end - ed.start <= 30 && cues.some(x => x.start === ed.start) && cues.some(x => x.end === ed.end), ed);
  await piece(p, "carousel").getByRole("button", { name: "Open it" }).click(); ok("Open goes to that carousel", await p.title() === 'carousel "c-one"', await p.title()); await piece(p, "followup").getByRole("button", { name: "Open this video's script" }).click(); ok("and to that script", await p.title() === 'script "s-main"', await p.title());
  const n = writes.length; await q.getByRole("button", { name: "Ask Stan for this" }).click(); ok("the draft note names the lines, not the risky one", /two dates/.test(await q.locator("textarea").inputValue()) && !/guarantee/.test(await q.locator("textarea").inputValue()) && writes.length === n);
  if (out) await p.screenshot({ path: out + "/campaign.png", fullPage: true });
  await q.getByRole("button", { name: "Send to Stan" }).click(); await q.getByText("Note sent.").waitFor(); const note = saved(writes)[n];
  ok("sending adds one normal note", writes.length === n + 1 && note.collection === "notes" && note.data.to === "stan" && note.data.status === "new" && note.data.text.startsWith("Campaign, Quote posts. From “Your credit is your street rep” (video v-main).\n") && note.data.text.length <= 800, note);
  ok("and the piece shows it was asked for", /Asked Stan on .*Not seen yet\./.test(await q.innerText()) && await q.getByRole("button", { name: "Send Stan another note" }).count() === 1, await q.innerText());
  ok("no render, no AI Director run, nothing posted", calls.every(x => x.action === "render-status"), calls.map(x => x.action)); await c.close();
}
async function picks() {
  const { p, c, writes, docs: lab } = await go(390, 844, "?video=v-main"); await p.locator(".cp-count").waitFor(); const v = lab.find(x => x.id === "v-main"), want = n => p.getByRole("button", { name: "I want this: " + n });
  v.data = { ...v.data, campaignPieces: ["story"] }; await want("Cover").click(); await p.getByText("Your picks are saved").waitFor();
  ok("picks made on another phone are kept", saved(writes).at(-1).data.campaignPieces.join() === "story,cover" && await piece(p, "story").getByRole("button", { pressed: true }).count() === 1, saved(writes).at(-1).data.campaignPieces);
  await want("Reel").evaluate(e => { e.click(); }); for (let i = 0; i < 2; i++) await want("Reel").evaluate(e => e.click()); await p.waitForTimeout(500);
  ok("quick taps end on the last one", lab.find(x => x.id === "v-main").data.campaignPieces.join() === "story,cover,reel" && await piece(p, "reel").getByRole("button", { pressed: true }).count() === 1, lab.find(x => x.id === "v-main").data.campaignPieces); await c.close();
  // A failed load offers Try again. A pick made while that is still running must not be put back by it.
  const a = await go(390, 844, "?video=v-main"); let slow = false; await a.c.route(/lab_docs.*collection=eq\.carousels/, async r => { if (!slow) return r.abort(); await new Promise(z => setTimeout(z, 1500)); return r.fallback(); }); await a.p.reload();
  await a.p.getByText("Couldn't load carousels").waitFor({ timeout: 20000 }); ok("a carousel that couldn't be checked isn't called not made", /^Not known/.test(await piece(a.p, "carousel").locator(".cp-state").innerText()));
  slow = true; await a.p.getByRole("button", { name: "Try again" }).click(); await a.p.getByRole("button", { name: "I want this: Cover" }).click(); await a.p.getByText("Your picks are saved").waitFor(); await a.p.getByText("Couldn't load").waitFor({ state: "detached" });
  ok("a pick made during a reload stays", await piece(a.p, "cover").getByRole("button", { pressed: true }).count() === 1); await a.c.close();
}
async function odd() {
  const lines = d => d.map(x => x.id === "v-main" ? { ...x, data: { ...x.data, campaignPieces: ["story", "podcast"] } } : x), a = await go(390, 844, "?video=v-main&bare", { docs: lines(docs) }); await a.p.locator(".cp-count").waitFor();
  ok("saved picks come back", /You want 1 of 8/.test(await text(a.p, ".cp-count")) && await piece(a.p, "story").getByRole("button", { pressed: true }).count() === 1);
  for (const s of await a.p.locator(".cp-fold summary").all()) await s.click(); ok("with nowhere to go there is no button for it", !await a.p.getByRole("button", { name: /Design this|Open in editor|Open it|Open the editor|Open this video's script/ }).count());
  await a.c.route(/lab_docs/, r => r.request().method() === "GET" ? r.fallback() : r.abort()); await a.p.getByRole("button", { name: "I want this: Cover" }).click(); await a.p.getByText("That didn't save").waitFor({ timeout: 20000 });
  ok("a pick that didn't save is put back", await piece(a.p, "cover").getByRole("button", { pressed: true }).count() === 0 && await piece(a.p, "story").getByRole("button", { pressed: true }).count() === 1);
  await piece(a.p, "cover").getByRole("button", { name: /^Ask/ }).click(); await piece(a.p, "cover").getByRole("button", { name: /^Send to/ }).click(); await a.p.getByText("That did not send").waitFor({ timeout: 20000 }); ok("a note that didn't send keeps its words and isn't called sent", (await piece(a.p, "cover").locator("textarea").inputValue()).length > 5 && !/Note sent/.test(await text(a.p, ".campaign"))); await a.c.close();
  const h = await go(390, 844, "?video=v-home"); ok("a personal video gets no campaign", /personal video/.test(await text(h.p, ".campaign")) && !await h.p.locator(".cp-piece").count()); await h.c.close();
}
async function fits(w, h) {
  for (const [name, q] of [["growth", ""], ["campaign", "?video=v-main"], ["campaign-bare", "?video=v-bare"]]) {
    const { p, c } = await go(w, h, q); await (q ? p.locator(".cp-count") : card(p, "What to do next")).waitFor(); if (q) { for (const x of await p.locator(".cp-link").all()) await p.locator(".cp-link").first().click(); }
    await p.evaluate(() => document.querySelectorAll("details").forEach(d => { d.open = true; }));
    const r = await p.evaluate(() => { const vis = e => e.checkVisibility() && e.getBoundingClientRect().width, inScroll = e => { while ((e = e.parentElement)) if (/auto|scroll|hidden/.test(getComputedStyle(e).overflowX)) return true; return false; };
      return { over: document.documentElement.scrollWidth > screen.width, wide: [...document.querySelectorAll(".screen *")].filter(e => vis(e) && !e.closest(".sr-only") && !inScroll(e) && e.getBoundingClientRect().right > screen.width + 1).map(e => e.className || e.tagName).slice(0, 4),
        small: [...document.querySelectorAll(".screen :is(button,summary,textarea,input,a.btn)")].filter(e => vis(e) && !e.closest("table") && e.getBoundingClientRect().height < 43.5).map(e => e.innerText).slice(0, 4) }; });
    ok(`${w}x${h} ${name}: fits and targets are 44px tall`, !r.over && !r.wide.length && !r.small.length, r); if (out) await p.screenshot({ path: `${out}/${name}-${w}.png`, fullPage: true }); await c.close();
  }
}
const run = async (n, f) => { try { await f(); } catch (e) { ok(n + " ran to the end", false, e.message.slice(0, 600)); } };
await run("growth", growth); await run("empty", empty); await run("campaign", campaign); await run("picks", picks); await run("odd", odd);
for (const [w, h] of [[320, 568], [390, 844], [430, 932], [768, 1024], [1440, 900]]) await run("fits " + w, () => fits(w, h));
await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
