// Nothing Peezy wrote may be lost: a save changes only what was typed even when the team wrote to the same record a moment
// before, a document that didn't load is never written over, and words that aren't sent yet are kept. In the real app with the
// pretend Lab from lab.mjs, which here keeps what is saved: nothing live is read or changed.
// Run: LAB_PORT=5199 node tests/browser/data.mjs
import { ago, b, DOCS, failed, LINK, ok, open, plan } from "./lab.mjs";
const base = () => structuredClone([...DOCS,
  { collection: "profile", id: "todos", data: { list: [{ text: "Call Stan", p: 1, done: false, at: ago(9) }] } },
  { collection: "profile", id: "voice", data: { level: "strong", spots: "desk", samples: "", uses: "listen", never: "unlock" } },
  { collection: "profile", id: "stories", data: { list: [{ id: "s1", text: "Why I got into credit", kind: "Lesson", at: ago(99) }] } }]);
async function lab(o = {}) {
  const docs = base(); docs.find(d => d.id === "video-ffff").data.stage = "dropped"; const net = { down: false, no: "" }, x = await open(390, 844, { docs, ...o }); x.p.setDefaultTimeout(8000);
  await x.p.route(u => u.pathname.endsWith("/lab_docs"), async r => {
    const q = r.request(), u = new URL(q.url()); if (net.down || (net.no && u.href.includes("id=eq." + net.no))) return r.abort();
    if (q.method() === "DELETE") { const i = docs.findIndex(y => "eq." + y.id === u.searchParams.get("id") && "eq." + y.collection === u.searchParams.get("collection")), gone = i < 0 ? [] : docs.splice(i, 1); return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify(gone.map(d => ({ data: d.data }))) }); }
    if (q.method() === "POST") { const d = q.postDataJSON(), old = docs.find(y => y.collection === d.collection && y.id === d.id); if (old) old.data = d.data; else docs.push(d); }
    return r.fallback();
  });
  return { ...x, docs, net, doc: id => docs.find(d => d.id === id)?.data, saves: () => x.writes.filter(Boolean).map(t => JSON.parse(t)) };
}
const dock = (p, n) => p.locator(".dockbar").getByRole("button", { name: n }).click(), part = (p, n) => p.locator(".parts").getByRole("button", { name: n, exact: true }).click(), go = async (p, d, n) => { await dock(p, d); await part(p, n); };
const wait = (l, o) => l.waitFor(o).then(() => true, () => false), box = (p, t) => p.locator("details", { has: p.locator("summary", { hasText: t }) }).last();

async function lists() {
  const x = await lab(), { p } = x; await p.getByText("Call Stan").waitFor();
  x.doc("todos").list.push({ text: "From the other phone", p: 2, done: false, at: ago(0) });
  await p.locator("#td-in").fill("Film two"); await p.locator("#td-in").press("Enter"); await p.getByText("From the other phone").waitFor(); ok("a new to-do keeps the one another phone added", x.doc("todos").list.map(t => t.text).join() === "Call Stan,From the other phone,Film two", x.doc("todos").list);
  await p.getByRole("button", { name: "Mark done" }).evaluateAll(l => l.slice(0, 2).forEach(e => e.click())); await p.waitForTimeout(500); ok("two quick ticks both stick", x.doc("todos").list.filter(t => t.done).length === 2, x.doc("todos").list);
  x.net.down = true; await p.locator("#td-in").fill("Lost one"); await p.locator("#td-in").press("Enter"); ok("one that fails says so and comes back in the box", await wait(p.getByText("Your to-do did not save")) && await p.locator("#td-in").inputValue() === "Lost one"); x.net.down = false;
  await go(p, "Assets", "Brand"); await p.locator("summary", { hasText: "Add a rule" }).click(); x.doc("style").rules.push({ label: "Learned", value: "From a lesson" }); const add = box(p, "Add a rule");
  await add.getByLabel("Short name").fill("Pace"); await add.getByLabel("The rule").fill("No dead air"); await add.getByRole("button", { name: "Save rule" }).click(); await p.getByText("Rule saved.").waitFor(); ok("a new rule keeps the one a lesson added", x.doc("style").rules.map(r => r.label).join() === "Captions,Learned,Pace", x.doc("style").rules);
  x.doc("voice").uses = "run it up"; await p.locator("summary", { hasText: "Your creator profile" }).click(); await p.getByLabel("Words you never use").fill("journey"); await box(p, "Your creator profile").getByRole("button", { name: /^Save/ }).click(); await p.getByText("Saved your creator profile.").waitFor();
  ok("a profile save changes only the box that was typed in", x.doc("voice").uses === "run it up" && x.doc("voice").never === "journey" && x.doc("voice").level === "strong", x.doc("voice"));
  await go(p, "Assets", "Library"); await p.getByText("LETTER").first().waitFor(); x.doc("keywords").list.unshift({ keyword: "NEW" }); x.doc("keywords").list[1].leads = 4; await p.getByRole("button", { name: "I tested it" }).first().click(); await wait(p.getByText("Tested", { exact: true }).first());
  const k = x.doc("keywords").list; ok("Tested marks the right keyword and keeps its new leads", k.length === 2 && k[0].keyword === "NEW" && !k[0].verified && k[1].verified && k[1].leads === 4, k); await x.c.close();
}
async function unread() {
  const x = await lab(), { p } = x; x.net.no = "stories"; await go(p, "Assets", "Brand"); await p.locator("summary", { hasText: "Your story bank" }).click(); await p.getByText("Your story bank didn't load").waitFor();
  await p.getByLabel("Add a story").fill("My first denial"); ok("a story bank that didn't load can't be saved over", await p.getByRole("button", { name: "Save this story" }).isDisabled() && x.doc("stories").list.length === 1);
  x.net.no = ""; await box(p, "Your story bank").getByRole("button", { name: "Try again" }).click(); await p.getByText("Why I got into credit").waitFor(); ok("Try again reads it and the words are still there", await p.getByLabel("Add a story").inputValue() === "My first denial");
  x.net.down = true; await p.getByRole("button", { name: "Save this story" }).click(); ok("a story that fails to save says so and stays in the box", await wait(p.getByText("That did not save"), { timeout: 15000 }) && await p.getByLabel("Add a story").inputValue() === "My first denial"); x.net.down = false;
  await p.getByRole("button", { name: "Save this story" }).click(); await p.getByText("Saved to your story bank.").waitFor(); ok("then it is added to the others", x.doc("stories").list.map(s => s.text).join("|") === "Why I got into credit|My first denial"); await x.c.close();
}
async function notes() {
  const x = await lab(), { p } = x; await dock(p, "Projects"); await p.locator(".poster", { hasText: "street rep" }).click(); await p.locator("summary", { hasText: "Edit settings and notes" }).click();
  x.doc("video-aaaa").notes = [{ t: 3, text: "Team note", at: ago(1) }]; await p.getByLabel("Time in the video").fill("0:07"); await p.getByLabel("Note", { exact: true }).fill("Cut this"); await p.locator(".addnote").getByRole("button", { name: "Add" }).click(); await p.locator(".notes").getByText("Team note").waitFor();
  const v = x.doc("video-aaaa"); ok("a note keeps the one the team just added", v.notes.map(n => n.text).join() === "Team note,Cut this", v.notes); await x.c.close();
}
async function words() {
  const x = await lab(), { p } = x; await p.locator("#qi-in").fill("Why banks say no"); await p.reload(); await p.waitForSelector("#qi-in"); ok("an idea not sent yet is still there after a reload", await p.locator("#qi-in").inputValue() === "Why banks say no");
  await dock(p, "Projects"); await p.locator(".poster", { hasText: "street rep" }).click(); const ask = async () => { const d = p.locator("#change"); if (!await d.evaluate(e => e.open)) await d.locator("summary").first().click(); return d.locator("textarea").first(); };
  await (await ask()).fill("Use the second take"); await p.getByRole("button", { name: /All videos/ }).click(); await p.locator(".poster", { hasText: "street rep" }).click(); ok("a change request not sent yet is kept", await (await ask()).inputValue() === "Use the second take");
  await p.getByRole("button", { name: /All videos/ }).click(); await p.locator(".poster", { hasText: "Business credit from zero" }).click(); await p.locator(".ph", { hasText: "Capture" }).click(); await p.getByRole("button", { name: "Upload footage" }).first().click(); ok("Upload footage goes to that project", await wait(p.getByText("This footage goes to Business credit from zero.")) && !await p.getByPlaceholder("Your credit is your street rep").count());
  await p.getByRole("button", { name: /Back|Close|videos/ }).first().click(); ok("and Back returns to it", await wait(p.locator(".review").getByText("Business credit from zero").first())); ok("nothing was sent", !x.saves().length, x.saves());
  await p.getByRole("button", { name: /All videos/ }).click(); await p.getByRole("button", { name: "Create", exact: true }).click(); await p.locator(".make-sheet").getByRole("button", { name: /^Start a project/ }).click(); await p.locator(".sp").getByRole("button", { name: /^Commercial/ }).click(); await p.getByLabel("Video title").fill("Long title"); await p.mouse.click(195, 4); await p.locator("dialog.sp").evaluate(e => e.click()); await p.waitForTimeout(300); ok("a tap beside a form with words in it doesn't close it", await p.getByLabel("Video title").inputValue() === "Long title"); await x.c.close();
}
async function pick() {
  const answer = a => a.action === "saved-plan" ? { ok: true, directorPlan: { ...plan, recommended: 1, chosenAt: ago(1) } } : a.action === "render-status" ? { ok: true, renders: plan.versions.map((v, i) => ({ id: "job-" + i, version_index: i, version_name: v.name, status: i === 2 ? "failed" : "completed", error: i === 2 ? "Out of memory" : undefined, output_url: i === 2 ? null : LINK + "a.mp4" })) } : undefined;
  const x = await lab({ answer }), { p } = x; await dock(p, "Projects"); await p.locator(".poster", { hasText: "street rep" }).click(); ok("a version already picked is not asked for again", await wait(p.locator(".review").getByText("Version chosen, not posted yet").first()), x.calls.map(c => c.action));
  await p.locator(".review .cut", { hasText: "Cinematic" }).first().click(); await p.getByRole("button", { name: "See it in Health" }).click(); ok("a version that failed leads to Health", await wait(p.getByRole("heading", { name: "Health", exact: true }).first())); await x.c.close();
}
async function calm() { // what loads late never pushes down what is already there
  const x = await lab(), { p } = x; let let1; const gate = new Promise(z => let1 = z); await p.route(u => u.pathname.endsWith("/lab_docs") && u.search.includes("scripts"), async r => { await gate; return r.fallback(); });
  await p.evaluate(() => 0); await p.reload(); await p.waitForSelector(".dockbar"); await go(p, "Projects", "Scripts"); await p.getByText("Loading your scripts").waitFor(); ok("what sits under a loading list waits for it", !await p.getByText("Send Don an idea").isVisible()); let1(); ok("and shows once it is there", await wait(p.getByText("Send Don an idea"))); await x.c.close();
}
async function learn() { // several lessons go into one record; none may push another out
  const items = [["script", "Open on the price"], ["edit", "Cut on the breath"], ["film", "Film by a window"], ["hook", "Nobody tells you"]].map(([target, x]) => ({ target, data: target === "hook" ? { name: x, template: x } : { rule: x, why: "Test" } }));
  const x = await lab({ answer: (a, u) => u.pathname.endsWith("lab-learn") ? { ok: true, kind: "Post", summary: "Four lessons", source: "Test post", items } : undefined }), { p } = x; x.docs.push({ collection: "profile", id: "playbook", data: { don: [{ rule: "Old one" }], editor: [], film: [], run: 4 } });
  await go(p, "Intelligence", "Team"); await p.getByLabel("Paste the caption or text (optional)").fill("Words"); await p.getByRole("button", { name: "Read it" }).click(); await p.getByRole("button", { name: "Add to my Lab" }).click(); await p.getByText("Added 4 lessons").waitFor();
  const all = () => ["don", "editor", "film"].map(k => x.doc("playbook")[k].map(r => r.rule).join("+")).join("|"); ok("four lessons from one post are all saved", all() === "Old one+Open on the price|Cut on the breath|Film by a window" && x.doc("hooks2027").list.length === 1 && x.doc("playbook").run === 4, x.doc("playbook"));
  await p.locator("summary", { hasText: "What your Lab has learned" }).click(); await p.getByRole("button", { name: "Remove what this added" }).click(); await p.getByRole("button", { name: "Tap again to remove it" }).click(); await p.getByText("Removed.", { exact: true }).waitFor(); ok("and taking them back out leaves the older ones", all() === "Old one||" && !x.doc("hooks2027").list.length, x.doc("playbook")); await x.c.close();
}
async function back() { // what comes back after a mistake, and what says so when it doesn't save
  const x = await lab(), { p } = x; x.docs.find(d => d.collection === "carousels").data.versions[0].pickUrl = "https://pick.test/a"; await go(p, "Projects", "Scripts"); await p.getByText("Why landlords check your score").waitFor(); Object.assign(x.doc("idea-1"), { status: "working", scriptId: "script-9" });
  await p.locator("li,div,article", { hasText: "Why landlords check your score" }).last().locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Remove']][1]").getByRole("button", { name: "Remove" }).first().click(); await p.getByRole("button", { name: "Undo" }).first().click(); await p.waitForTimeout(500); ok("Undo puts an idea back as it was deleted, script and all", x.doc("idea-1")?.scriptId === "script-9" && x.doc("idea-1").status === "working", x.doc("idea-1"));
  await part(p, "Carousels"); const post = p.getByRole("link", { name: "Post this one" }).first(); await post.waitFor(); await post.evaluate(e => e.addEventListener("click", v => v.preventDefault())); x.net.down = true; await post.click(); ok("a pick that didn't save says so", await wait(p.getByText("That did not save. Check your connection"), { timeout: 15000 }) && !x.doc("car-aaaa").pickedVersion); x.net.down = false; await x.c.close();
}
async function sort() { // sorting a stuck video doesn't make it look fresh
  const x = await lab(), { p } = x, was = x.doc("video-bbbb").updatedAt = ago(200); await dock(p, "Projects"); await p.getByRole("button", { name: "Organize" }).click(); await p.getByLabel("Type of Stop paying collections first").selectOption("podcast"); await p.waitForTimeout(500);
  ok("picking a type keeps the date the stuck checks count from", x.doc("video-bbbb").projectType === "podcast" && x.doc("video-bbbb").updatedAt === was, x.doc("video-bbbb")); await x.c.close();
}
async function search() { // closing the search while an idea is on its way would lose the words
  const x = await lab(), { p } = x, find = p.getByRole("button", { name: "Search your Lab" }); await p.route(u => u.pathname.endsWith("/lab_docs"), async r => { if (r.request().method() !== "POST") return r.fallback(); await new Promise(z => setTimeout(z, 1200)); return r.abort(); });
  await find.click(); await p.locator("#lab-q").fill("idea: why banks say no"); await p.getByRole("option").filter({ hasText: /idea/i }).first().click(); const words = p.locator("textarea").first(); await words.waitFor(); await p.getByRole("button", { name: /^(Save|Send)/ }).first().click(); await find.click(); ok("the search stays open and keeps the words when an idea fails to save", await wait(p.getByText("Your words are still here"), { timeout: 15000 }) && /banks say no/.test(await words.inputValue())); await x.c.close();
}
async function empty() { // a Lab with no house rules yet
  const x = await lab(), { p } = x; x.docs.splice(x.docs.findIndex(d => d.id === "style"), 1); await go(p, "Assets", "Brand"); ok("Brand opens when no house rules were ever saved", await wait(p.locator("summary", { hasText: "Add a rule" })) && await wait(p.locator("summary", { hasText: "Your creator profile" }))); await x.c.close();
}
async function landed() { // the upload itself is played by the test; what happens around it is real
  const x = await lab(), { p } = x; await p.route("**/src/lib/upload.ts*", async r => { const f = await r.fetch(); return r.fulfill({ response: f, body: (await f.text()).replace("export async function uploadAndDirect(", "export async function uploadAndDirect(i) { return window.landed(i.title); }\nasync function _real(") }); });
  await p.exposeFunction("landed", t => { const v = x.docs.find(d => d.collection === "videos" && d.data.title === t); Object.assign(v.data, { upload: { id: "up-f", done: true, name: "clip.webm" }, directorStatus: "analyzing" }); return { videoId: v.id, analyzed: true }; }); await p.reload(); await p.waitForSelector(".dockbar");
  await dock(p, "Projects"); await p.locator(".poster", { hasText: "Business credit from zero" }).click(); await p.locator(".ph", { hasText: "Capture" }).click(); await p.getByRole("button", { name: "Upload footage" }).first().click(); await p.locator(".upload input[type=file]").first().setInputFiles("app/dev/clip.webm"); await p.locator(".upload button.primary").last().click(); await p.getByText("Upload saved").waitFor();
  await p.getByRole("button", { name: /^Back/ }).click(); ok("Back after an upload shows the project with its footage in", await wait(p.locator(".review").getByText("AI Director planning").first())); 
  await p.locator(".ph", { hasText: "Capture" }).click(); ok("and doesn't ask for the same footage again", !await p.getByRole("button", { name: "Upload footage" }).count()); await x.c.close();
}
const run = async (n, f) => { try { await f(); } catch (e) { ok(n + " ran to the end", false, e.message.slice(0, 600)); } };
await Promise.all([run("lists", lists), run("unread", unread), run("notes", notes)]); await Promise.all([run("words", words), run("pick", pick), run("calm", calm)]);
await Promise.all([run("learn", learn), run("back", back), run("sort", sort)]); await Promise.all([run("search", search), run("empty", empty), run("landed", landed)]);
await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
