// Runs the real Studio with a pretend Lab: sign-in and every Supabase call are answered here, so nothing
// live is read or changed. Checks all five destinations, that no old screen was lost, and layout at every width.
// Run: node tests/browser/shell.mjs [folder for screenshots]   (needs `npx vite --port 5199`)
import { b, failed, ok, open, out, URL0, dock, make as sheet, part, toUpload } from "./lab.mjs";

// The old screens by their old names (lab.mjs says where each one lives now), then the new ones.
const PLACES = [["Home", ""], ["Projects", "Videos"], ["Projects", "Scripts"], ["Projects", "Post kit"], ["Projects", "Carousels"], ["Projects", "Designs"], ["Projects", "Calendar"], ["Assets", "Brand"], ["Assets", "Library"], ["Assets", "Effects"], ["Assets", "Sounds"], ["Assets", "Favorites"], ["Assets", "Templates"], ["Assets", "Presets"], ["Assets", "Fonts"], ["Assets", "This device"], ["Intelligence", "Decisions"], ["Intelligence", "Results"], ["Intelligence", "Team"], ["Intelligence", "AI clips"], ["Intelligence", "Health"],
  ["Create", "Director"], ["Create", "Hook bank"], ["Calendar", "Calendar tab"], ["Calendar", "Film day"], ["Library", "Footage"], ["Brain", "My brain"], ["Brain", "What works"], ["Brain", "Niche research"], ["Brain", "Color"]];
const goto = async (p, [d, s]) => {
  if (d === "Open project") { await dock(p, "Projects"); await part(p, "Videos"); await p.locator(".poster").first().click(); await p.waitForSelector(".review"); return; }
  if (d === "Upload") { await toUpload(p); return; }
  await dock(p, d); if (s) await part(p, s); await p.waitForFunction(() => !document.querySelector(".skel") && !/^Loading/m.test(document.querySelector(".screen")?.innerText || "")); };
async function walk() {
  const { p, c, writes } = await open(390, 844);
  // Every screen the old tabs had must still be reachable.
  const want = { "Home": ["Today", "Your numbers", "Your goal and day count", "Add a to-do", "Up next", "Next 7 days", "Road to 20K"], "Projects Videos": ["Needs you", "Being edited", "Waiting for footage", "Add a video"], "Projects Scripts": ["Film day", "Write a script from your idea", "Shoot day kit", "Hook starters", "Send Don an idea"], "Projects Post kit": ["Trial hooks", "Caption", "plan my posting week"], "Projects Carousels": ["5 letters"], "Projects Designs": ["New design", "Kept in this browser only"], "Projects Calendar": ["Content calendar", "Posting calendar", "This week's mix"],
    "Assets Brand": ["House style", "Director's mix", "Guides", "Your creator profile", "Born Peezy", "Your story bank", "Your content playbook"], "Assets Library": ["Desk, typing", "Search your library", "B-roll", "Keywords and freebies", "Old videos vault"], "Assets Effects": ["Highlight bar", "In the editor"], "Assets Sounds": ["Fast whoosh", "Use it on a video", "My short list for an editor"], "Assets Favorites": ["No favorites yet", "Phone files"], "Assets Templates": ["Photo and headline", "Split explainer", "Mix a new style"], "Assets Presets": ["Make a look from", "No looks saved yet"], "Assets Fonts": ["Barlow Condensed", "DejaVu Sans"], "Assets This device": ["Edit a video", "Nothing added yet"],
    "Intelligence Decisions": ["Decide", "From your team", "Tell your team"], "Intelligence Results": ["Save rate", "Late payments"], "Intelligence Team": ["Team check-ins", "Weekly report", "Learn from this", "Learned"], "Intelligence AI clips": ["AI clips"], "Intelligence Health": ["Team check-ins", "AI clip requests"],
    "Create Director": [], "Create Hook bank": [], "Calendar Calendar tab": [], "Calendar Film day": [], "Library Footage": ["All files", "Finished"], "Brain My brain": [], "Brain What works": [], "Brain Niche research": [], "Brain Color": [] };
  for (const x of PLACES) { await goto(p, x); const t = (await p.locator(".screen").evaluate(e => e.textContent + [...e.querySelectorAll("[placeholder]")].map(i => i.placeholder).join(" "))).toLowerCase(), miss = want[x.join(" ").trim()].filter(k => !t.includes(k.toLowerCase())); ok(`${x.join(" ").trim()}: everything that belongs here is here`, !miss.length, miss); }
  await goto(p, ["Projects", "Videos"]); await p.getByRole("button", { name: "Pipeline" }).click(); await p.getByText("Script ready to film").waitFor(); const cols = await p.locator(".board-col h3").allTextContents();
  ok("the pipeline has all six phases and counts each project once", cols.join("|") === "Plan 1|Capture 2|Create 2|Review 1|Publish 1|Grow 1", cols); if (out) await p.screenshot({ path: out + "/pipeline.png" }); await p.getByRole("button", { name: "Gallery" }).click();
  await p.locator(".poster").first().click(); await p.waitForSelector(".phases"); ok("a project opens on its current phase", await p.locator(".ph.now[aria-pressed=true]").innerText().then(t => t.startsWith("Review")));
  await p.locator(".ph").first().click(); await p.getByText("Aye, check my Peez.").waitFor(); await p.getByRole("button", { name: "Open the script" }).click(); await p.waitForTimeout(300); ok("Plan opens the project's own script", await p.locator("#script-card-script-0 .script-head[aria-expanded=true]").count() === 1);
  await p.getByRole("button", { name: "Search your Lab" }).click(); await p.keyboard.type("statement date"); await p.locator("#lab-found").getByRole("option").first().click(); await p.waitForTimeout(300);
  ok("search finds a script and opens it", await p.locator("#script-card-script-1 .script-head[aria-expanded=true]").count() === 1);
  await dock(p, "Home"); await p.waitForTimeout(1500); ok("stills come from the videos", await p.locator(".reel3 img").count() >= 3, await p.locator(".reel3 img").count());
  await p.locator(".vh-go").click(); await p.waitForSelector(".review"); ok("the next-step button opens the project", (await p.locator(".review").textContent()).includes("street rep")); await c.close();
  ok("looking around writes nothing", !writes.length, writes);
}
async function create() {
  const { p, c, writes } = await open(390, 844); const make = () => sheet(p);
  await make(); if (out) await p.screenshot({ path: out + "/create.png" });
  await p.getByPlaceholder("Or catch an idea").fill("Why landlords pull credit"); await p.locator(".make-sheet").getByRole("button", { name: "Save" }).click(); await p.getByText("Idea saved").waitFor();
  const w = JSON.parse(writes[0]); ok("an idea saves the same document as before", w.collection === "ideas" && w.data.text === "Why landlords pull credit" && w.data.status === "new" && w.data.link === "", w);
  await p.keyboard.press("Escape"); ok("Escape closes Create", await p.locator(".make-sheet").waitFor({ state: "detached", timeout: 3000 }).then(() => true, () => false));
  await make(); await p.locator(".make-sheet").getByRole("button", { name: "Close" }).click(); await p.locator(".make-sheet").waitFor({ state: "detached" }); ok("closing Create returns to its button", await p.evaluate(() => document.activeElement?.className) === "make"); await make(); await p.locator(".make-sheet").getByRole("button", { name: /^Script/ }).click(); ok("Script opens the writer", await p.locator(".create details[open]").first().waitFor({ timeout: 8000 }).then(() => true, () => false)); await p.waitForTimeout(500);
  await dock(p, "Home"); await part(p, "Scripts"); await p.locator(".create").waitFor({ state: "attached" }); await p.waitForTimeout(300); ok("and only the first time", await p.locator(".create details[open]").count() === 0);
  await make(); await p.getByRole("button", { name: /^Music video/ }).click(); ok("Music video opens upload with the song ready", await p.getByText("New music video").waitFor({ timeout: 5000 }).then(() => true, () => false)); await p.getByRole("button", { name: /Back/ }).click();
  await make(); const [pick] = await Promise.all([p.waitForEvent("filechooser"), p.getByRole("button", { name: /^Edit it myself/ }).click()]); await pick.setFiles("app/dev/clip.webm");
  await p.waitForSelector(".tl-clip"); ok("a video from the phone opens in the editor", (await p.locator(".ws-title").textContent()).includes("From this device")); await p.getByRole("button", { name: "Edit", exact: true }).click(); await p.getByRole("button", { name: "Speed", exact: true }).click(); await p.getByRole("radio", { name: "2x", exact: true }).click(); await p.waitForTimeout(300);
  await p.getByRole("button", { name: "Back", exact: true }).click(); await goto(p, ["Assets", "This device"]); await p.locator(".file").getByRole("button", { name: "Edit" }).click(); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(500);
  ok("and its edit is still there next time", (await p.locator(".ws-time").textContent()).includes("0:06.0"), await p.locator(".ws-time").textContent()); ok("editing a phone video saves nothing to the Lab", writes.length === 1, writes.length); await c.close();
}
async function starts() {
  const { p, c, writes } = await open(390, 844), make = () => sheet(p);
  await make(); await p.locator(".make-sheet").getByRole("button", { name: /^Design/ }).click(); await p.getByRole("heading", { name: "Design studio" }).waitFor(); ok("Create opens the design studio", true);
  await p.locator(".ds-home").getByRole("button", { name: "Back", exact: true }).click(); await p.locator(".dockbar").waitFor(); ok("and Back returns to the app", true);
  await make(); await p.locator(".make-sheet").getByRole("button", { name: /^Start a project/ }).click(); await p.getByRole("dialog").getByText("Start a project").first().waitFor(); await p.waitForTimeout(300); ok("Create opens Start a project, one sheet at a time", await p.locator("dialog[open]").count() === 1, await p.locator("dialog[open]").count());
  if (out) await p.screenshot({ path: out + "/start.png" }); await p.keyboard.press("Escape"); await p.locator("dialog[open]").waitFor({ state: "detached" });
  await goto(p, ["Open project", ""]); await p.locator(".ph").nth(5).click(); await p.getByRole("button", { name: "Make a campaign" }).click(); await p.getByText("Carousel").first().waitFor(); await p.waitForTimeout(600); if (out) await p.screenshot({ path: out + "/campaign.png" });
  const d = p.getByRole("button", { name: /^Design/ }).first(); if (await d.count()) { await d.click(); await p.locator(".ds-home, .ds-ed, [class*=ds-]").first().waitFor(); await p.waitForTimeout(900); if (out) await p.screenshot({ path: out + "/campaign-design.png" }); const kept = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("studio.design.v1.")).map(k => localStorage[k]).join()); ok("a campaign line opens as a real design", kept.length > 50 && !kept.includes('"text":"Your headline"'), kept.slice(0, 200)); } else ok("a campaign line opens as a real design", false, "no Design button");
  ok("opening these writes nothing to the Lab", !writes.length, writes); await c.close();
}
async function links() { for (const [h, t] of [["#inbox", "Decide"], ["#scripts", "To film"], ["#studio", "Your brand"], ["#plan", "Content calendar"], ["#upload", "New edit"]]) { const { p, c } = await open(390, 844, { hash: h === "#upload" ? "" : h }); if (h === "#upload") { await p.goto("about:blank"); await p.goto(URL0 + "#upload"); } ok(`old link ${h} still works`, await p.getByText(t).first().waitFor({ timeout: 5000 }).then(() => true, () => false)); await c.close(); } }
async function fits(w, h) {
  const { p, c } = await open(w, h), wrong = [];
  for (const x of [...PLACES, ["Open project", ""], ["Upload", ""]]) { await goto(p, x); await p.waitForTimeout(out && w === 390 ? 700 : 30); const name = x.join("-").replace(" ", "").toLowerCase();
    const r = await p.evaluate(() => { const seen = e => { const r = e.getBoundingClientRect(); return r.width && r.height && e.checkVisibility(); }; const wide = [...document.querySelectorAll(".screen *")].filter(e => { if (!seen(e)) return false; let q = e.parentElement; while (q) { if (/auto|scroll|hidden|clip/.test(getComputedStyle(q).overflowX)) return false; q = q.parentElement; } return e.getBoundingClientRect().right > screen.width + 1; }).slice(0, 2).map(e => e.className || e.tagName); return { over: document.documentElement.scrollWidth > screen.width, wide, small: [...document.querySelectorAll(".shell button")].filter(e => seen(e) && e.getBoundingClientRect().height < 43.5).map(e => (e.className + " " + e.textContent).slice(0, 40)).slice(0, 4) }; });
    if (r.over || r.wide.length || r.small.length) wrong.push([name, r]); if (out && (w === 390 || (w === 1440 && !x[1]))) await p.screenshot({ path: `${out}/s-${w}-${name}.png` }); }
  ok(`${w}x${h}: all ${PLACES.length + 2} screens fit and buttons are 44px tall`, !wrong.length, wrong); await c.close();
}
const run = async (n, f) => { try { await f(); } catch (e) { ok(n + " ran to the end", false, e.message.slice(0, 500)); } };
await Promise.all([run("walk", walk), run("create", create), run("links", links), run("starts", starts)]);
const list = [[320, 568], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900]]; while (list.length) await Promise.all(list.splice(0, 3).map(x => run("fits " + x, () => fits(...x))));
if (out) { const { p, c } = await open(390, 844, { motion: "no-preference" }); await p.waitForTimeout(500); await p.screenshot({ path: out + "/opening.png" }); await c.close(); }
await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
