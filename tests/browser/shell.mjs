// Runs the real Studio with a pretend Lab: sign-in and every Supabase call are answered here, so nothing
// live is read or changed. Checks all five destinations, that no old screen was lost, and layout at every width.
// Run: node tests/browser/shell.mjs [folder for screenshots]   (needs `npx vite --port 5199`)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2], clip = readFileSync("app/dev/clip.webm"); let bad = 0;
const ok = (n, pass, got) => { console.log(`${pass ? "ok  " : "FAIL"} ${n}${pass ? "" : "  got " + JSON.stringify(got)}`); if (!pass) bad++; };
// The brand fonts, when this machine can reach them, so widths match a phone's.
const fonts = new Map(), curl = u => execFileSync("curl", ["-sfm", "8", "-A", "Mozilla/5.0", u]), css = readFileSync("app/index.html", "utf8").match(/https:\/\/fonts\.googleapis\.com\/css2[^"]+/)[0];
try { const t = curl(css); fonts.set(css, t); for (const u of new Set(String(t).match(/https:[^)]+/g))) fonts.set(u, curl(u)); } catch { console.log("note: brand fonts not reachable, using fallbacks"); }
const now = Date.now(), ago = h => new Date(now - h * 36e5).toISOString(), LINK = "https://media.test/";
const plan = { status: "ready", versions: ["Signature", "Viral", "Cinematic"].map(name => ({ name, why: "Test plan" })), recommended: 0 };
const vid = (id, title, x, h = 5) => ({ collection: "videos", id, data: { title, source: "business", upload: { id: "up-" + id, done: true, name: "a.mov" }, createdAt: ago(h + 9), updatedAt: ago(h), ...x } });
const DOCS = [
  vid("video-aaaa", "Your credit is your street rep", { scriptId: "script-0", stage: "review", turn: "you", directorStatus: "ready", directorPlan: plan, link: LINK + "a.mp4" }, 1),
  vid("video-bbbb", "Stop paying collections first", { directorStatus: "analyzing" }, 2), vid("video-cccc", "What 30% utilization really does to a score that was already hurting", { stage: "variants", link: LINK + "b.mp4", variants: [{ name: "Signature" }] }, 90),
  vid("video-dddd", "Three letters to send this week", { directorStatus: "needs_retry" }, 100), vid("video-eeee", "Late payments", { stage: "posted", link: LINK + "c.mp4", debrief: { views: 1200, saves: 40, shares: 12, follows: 9, at: ago(60) } }, 200), vid("video-ffff", "Business credit from zero", { upload: { done: false } }, 20),
  ...["The myth about closing cards", "Pay before the statement date"].map((title, i) => ({ collection: "scripts", id: "script-" + i, data: { title, status: "new", hook: "Aye, check my Peez.", body: ["Line one.", "Line two."], topic: "Credit", createdAt: ago(i + 3), approved: i === 1 } })),
  { collection: "carousels", id: "car-aaaa", data: { title: "5 letters", createdAt: ago(5), versions: [{ label: "A", slides: [], caption: "Hi" }, { label: "B", slides: [] }] } },
  { collection: "inbox", id: "msg-aaaa", data: { title: "Two scripts are ready", from: "Don", at: ago(2), lines: ["Both are under 40 seconds."] } },
  { collection: "ideas", id: "idea-1", data: { text: "Why landlords check your score", status: "new", createdAt: ago(6) } },
  { collection: "broll", id: "br-1", data: { desc: "Desk, typing", lengthSec: 6 } }, { collection: "vault", id: "va-1", data: { title: "Old one" } },
  { collection: "profile", id: "goal", data: { label: "0 to 20K followers", days: 90, postsPerWeek: 4, startDate: new Date(now - 12 * 864e5).toISOString().slice(0, 10) } },
  { collection: "profile", id: "style", data: { rules: [{ label: "Captions", value: "Three words at most", group: "Captions" }] } }, { collection: "profile", id: "keywords", data: { list: [{ keyword: "LETTER", freebie: "Dispute letter" }] } },
  { collection: "calendar", id: "current", data: { upcoming: [{ at: new Date(now + 2 * 864e5).toISOString(), title: "Letters", job: "trust" }], updatedAt: ago(4) } }, { collection: "health", id: "don", data: { ok: true, at: ago(3) } },
];
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
async function open(w, h, { hash = "", motion = "reduce" } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, reducedMotion: motion }), writes = [];
  await c.addInitScript(() => location.host && localStorage.setItem("sb-fdcaugbezpkwortcfeph-auth-token", JSON.stringify({ access_token: "x.eyJleHAiOjQxMDI0NDQ4MDB9.x", refresh_token: "r", token_type: "bearer", expires_in: 999999, expires_at: 4102444800, user: { id: "u1", aud: "authenticated", email: "test@example.test" } })));
  await c.route(u => !u.href.startsWith("http://localhost:5199/"), async r => {
    const q = r.request(), u = new URL(q.url()), head = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" }, json = x => r.fulfill({ status: 200, headers: head, contentType: "application/json", body: JSON.stringify(x) });
    if (q.method() === "OPTIONS") return r.fulfill({ status: 200, headers: head });
    if (u.host.startsWith("fonts.")) { const f = fonts.get(u.href) || fonts.get(decodeURIComponent(u.href)); return f ? r.fulfill({ status: 200, headers: head, contentType: u.host.includes("googleapis") ? "text/css" : "font/ttf", body: f }) : r.abort(); }
    if (u.host === "media.test") return r.fulfill({ status: 200, headers: head, contentType: "video/webm", body: clip });
    if (u.pathname.endsWith("/lab_docs")) {
      if (q.method() !== "GET") { writes.push(q.postData()); return json([]); }
      const g = k => u.searchParams.get(k), col = g("collection")?.slice(3), id = g("id"); let l = DOCS.filter(d => d.collection === col);
      if (id?.startsWith("eq.")) { l = l.filter(d => d.id === id.slice(3)); return json(q.headers().accept?.includes("object") ? l[0] || null : l); } if (id?.startsWith("gt.")) l = l.filter(d => d.id > id.slice(3));
      return json(l);
    }
    if (u.pathname.includes("/functions/")) { const a = JSON.parse(q.postData() || "{}"); return json(a.action === "source-url" ? { ok: true, sourceUrl: LINK + "src.mp4" } : a.action === "render-status" ? { ok: true, renders: plan.versions.map((v, i) => ({ id: "job-" + i, version_index: i, version_name: v.name, status: "completed", output_url: LINK + "a.mp4" })) } : { ok: true }); }
    if (u.pathname.includes("/auth/")) return json({ id: "u1", aud: "authenticated" });
    if (u.pathname.includes("/rest/")) return json([]);
    return r.abort();
  });
  const p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message)); await p.goto("http://localhost:5199/" + hash); await p.waitForSelector(".dockbar"); return { p, c, writes };
}
const dock = (p, n) => p.locator(".dockbar").getByRole("button", { name: n }).click(), part = (p, n) => p.locator(".parts").getByRole("button", { name: n }).click();
const PLACES = [["Home", ""], ["Projects", "Videos"], ["Projects", "Scripts"], ["Projects", "Carousels"], ["Projects", "Calendar"], ["Assets", "Brand"], ["Assets", "Library"], ["Assets", "Effects"], ["Assets", "This phone"], ["Intelligence", "Decisions"], ["Intelligence", "Results"], ["Intelligence", "Team"], ["Intelligence", "AI clips"]];
const goto = async (p, [d, s]) => {
  if (d === "Open project") { await dock(p, "Projects"); await part(p, "Videos"); await p.locator(".poster").first().click(); await p.waitForSelector(".review"); return; }
  if (d === "Upload") { await p.getByRole("button", { name: /All videos/ }).click(); await dock(p, "Home"); await p.locator(".quick").getByRole("button", { name: "Upload" }).click(); return; }
  await dock(p, d); if (s) await part(p, s); await p.waitForFunction(() => !document.querySelector(".skel") && !/^Loading/m.test(document.querySelector(".screen")?.innerText || "")); };
async function walk() {
  const { p, c, writes } = await open(390, 844);
  // Every screen the old tabs had must still be reachable.
  const want = { "Home": ["Up next", "Your goal and day count", "Add a to-do", "Recent projects", "In production"], "Projects Videos": ["Needs you", "Being edited", "Waiting for footage", "Add a video"], "Projects Scripts": ["Film day", "Write a script from your idea", "Shoot day kit", "Hook starters", "Send Don an idea"], "Projects Carousels": ["5 letters"], "Projects Calendar": ["Content calendar", "Posting calendar", "This week's mix"],
    "Assets Brand": ["House style", "Style rotation", "Guides", "Your creator profile", "Your story bank", "Your content playbook"], "Assets Library": ["B-roll library", "Keywords and freebies", "Old videos vault"], "Assets Effects": ["Highlight bar", "In the editor"], "Assets This phone": ["Edit a video", "Nothing added yet"],
    "Intelligence Decisions": ["Decide", "From your team", "Tell your team"], "Intelligence Results": ["Save rate", "Late payments"], "Intelligence Team": ["Team check-ins", "Weekly report", "Learn from this", "Learned"], "Intelligence AI clips": ["AI clips"] };
  for (const x of PLACES) { await goto(p, x); const t = (await p.locator(".screen").evaluate(e => e.textContent + [...e.querySelectorAll("[placeholder]")].map(i => i.placeholder).join(" "))).toLowerCase(), miss = want[x.join(" ").trim()].filter(k => !t.includes(k.toLowerCase())); ok(`${x.join(" ").trim()}: everything that belongs here is here`, !miss.length, miss); }
  await goto(p, ["Projects", "Videos"]); await p.getByRole("button", { name: "Pipeline" }).click(); await p.getByText("Script ready to film").waitFor(); const cols = await p.locator(".board-col h3").allTextContents();
  ok("the pipeline has all six phases and counts each project once", cols.join("|") === "Plan 1|Capture 2|Create 2|Review 1|Publish 1|Grow 1", cols); if (out) await p.screenshot({ path: out + "/pipeline.png" }); await p.getByRole("button", { name: "Gallery" }).click();
  await p.locator(".poster").first().click(); await p.waitForSelector(".phases"); ok("a project opens on its current phase", await p.locator(".ph.now[aria-pressed=true]").innerText().then(t => t.startsWith("Review")));
  await p.locator(".ph").first().click(); await p.getByText("Aye, check my Peez.").waitFor(); await p.getByRole("button", { name: "Open the script" }).click(); await p.waitForTimeout(300); ok("Plan opens the project's own script", await p.locator("#script-card-script-0 .script-head[aria-expanded=true]").count() === 1);
  await dock(p, "Home"); await p.waitForTimeout(1500); ok("stills come from the videos", await p.locator(".lead img, .rail img").count() >= 3, await p.locator(".lead img, .rail img").count());
  await p.locator(".lead").click(); await p.waitForSelector(".review"); ok("the big card opens the project", (await p.locator(".review").textContent()).includes("street rep")); await c.close();
  ok("looking around writes nothing", !writes.length, writes);
}
async function create() {
  const { p, c, writes } = await open(390, 844); const make = () => p.getByRole("button", { name: "Create", exact: true }).click();
  await make(); if (out) await p.screenshot({ path: out + "/create.png" });
  await p.getByPlaceholder("Or catch an idea").fill("Why landlords pull credit"); await p.locator(".make-sheet").getByRole("button", { name: "Save" }).click(); await p.getByText("Idea saved").waitFor();
  const w = JSON.parse(writes[0]); ok("an idea saves the same document as before", w.collection === "ideas" && w.data.text === "Why landlords pull credit" && w.data.status === "new" && w.data.link === "", w);
  await p.keyboard.press("Escape"); ok("Escape closes Create", !await p.locator(".make-sheet").count()); await make(); await p.getByRole("button", { name: /^Script/ }).click(); await p.waitForTimeout(500); ok("Script opens the writer", await p.locator(".create details[open]").count() === 1);
  await make(); await p.getByRole("button", { name: /^Music video/ }).click(); ok("Music video opens upload with the song ready", await p.getByText("New music video").waitFor({ timeout: 5000 }).then(() => true, () => false)); await p.getByRole("button", { name: /Back/ }).click();
  await make(); const [pick] = await Promise.all([p.waitForEvent("filechooser"), p.getByRole("button", { name: /^Edit it myself/ }).click()]); await pick.setFiles("app/dev/clip.webm");
  await p.waitForSelector(".tl-clip"); ok("a video from the phone opens in the editor", (await p.locator(".ws-title").textContent()).includes("From this phone")); await p.getByRole("button", { name: "Edit", exact: true }).click(); await p.getByRole("button", { name: "Speed", exact: true }).click(); await p.getByRole("radio", { name: "2x", exact: true }).click(); await p.waitForTimeout(300);
  await p.getByRole("button", { name: "Back", exact: true }).click(); await goto(p, ["Assets", "This phone"]); await p.locator(".file").getByRole("button", { name: "Edit" }).click(); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(500);
  ok("and its edit is still there next time", (await p.locator(".ws-time").textContent()).includes("0:06.0"), await p.locator(".ws-time").textContent()); ok("editing a phone video saves nothing to the Lab", writes.length === 1, writes.length); await c.close();
}
async function links() { for (const [h, t] of [["#inbox", "Decide"], ["#scripts", "To film"], ["#studio", "Your brand"], ["#plan", "Content calendar"], ["#upload", "New edit"]]) { const { p, c } = await open(390, 844, { hash: h === "#upload" ? "" : h }); if (h === "#upload") { await p.goto("about:blank"); await p.goto("http://localhost:5199/#upload"); } ok(`old link ${h} still works`, await p.getByText(t).first().waitFor({ timeout: 5000 }).then(() => true, () => false)); await c.close(); } }
async function fits(w, h) {
  const { p, c } = await open(w, h), wrong = [];
  for (const x of [...PLACES, ["Open project", ""], ["Upload", ""]]) { await goto(p, x); await p.waitForTimeout(out && w === 390 ? 700 : 30); const name = x.join("-").replace(" ", "").toLowerCase();
    const r = await p.evaluate(() => { const seen = e => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility(); }; const wide = [...document.querySelectorAll(".screen *")].filter(e => { if (!seen(e)) return false; let q = e.parentElement; while (q) { if (/auto|scroll|hidden/.test(getComputedStyle(q).overflowX)) return false; q = q.parentElement; } return e.getBoundingClientRect().right > innerWidth + 1; }).slice(0, 2).map(e => e.className || e.tagName); return { over: document.documentElement.scrollWidth > innerWidth, wide, small: [...document.querySelectorAll(".shell button")].filter(e => seen(e) && e.getBoundingClientRect().height < 43.5).map(e => (e.className + " " + e.textContent).slice(0, 40)).slice(0, 4) }; });
    if (r.over || r.wide.length || r.small.length) wrong.push([name, r]); if (out && (w === 390 || (w === 1440 && !x[1]))) await p.screenshot({ path: `${out}/s-${w}-${name}.png` }); }
  ok(`${w}x${h}: all 15 screens fit and buttons are 44px tall`, !wrong.length, wrong); await c.close();
}
const run = async (n, f) => { try { await f(); } catch (e) { ok(n + " ran to the end", false, e.message.slice(0, 500)); } };
await Promise.all([run("walk", walk), run("create", create), run("links", links)]);
const list = [[320, 568], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900]]; while (list.length) await Promise.all(list.splice(0, 3).map(x => run("fits " + x, () => fits(...x))));
if (out) { const { p, c } = await open(390, 844, { motion: "no-preference" }); await p.waitForTimeout(500); await p.screenshot({ path: out + "/opening.png" }); await c.close(); }
await b.close(); console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
