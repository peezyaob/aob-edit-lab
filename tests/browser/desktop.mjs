// The computer layout: side menu, width, the project page, drag and drop, and the editor's keyboard. Pretend Lab from lab.mjs.
// Usage: node tests/browser/desktop.mjs   (needs `npx vite --port 5199`, or LAB_PORT)
import { b, DOCS, failed, ok, open, URL0 } from "./lab.mjs";
const dock = (p, n) => p.locator(".dockbar").getByRole("button", { name: n }).click(), part = (p, n) => p.locator(".parts").getByRole("button", { name: n }).click();
const box = l => l.boundingBox(), over = (a, c) => a.x < c.x + c.width - 1 && c.x < a.x + a.width - 1 && a.y < c.y + c.height - 1 && c.y < a.y + a.height - 1;
const project = async p => { await dock(p, "Projects"); await part(p, "Videos"); await p.locator(".poster").first().waitFor(); await p.locator(".poster").first().click(); await p.locator(".stage-player video").waitFor(); await p.waitForTimeout(200); };

async function layout(w, h) {
  const { p, c } = await open(w, h), at = `${w}x${h}`;
  for (const [d, s] of [["Home"], ["Projects", "Videos"], ["Projects", "Scripts"], ["Projects", "Calendar"], ["Assets", "Brand"], ["Intelligence", "Decisions"], ["Intelligence", "Results"]]) {
    await dock(p, d); if (s) await part(p, s); await p.waitForTimeout(250);
    const m = await box(p.locator(".dockbar")), x = await box(p.locator(".screen")), sw = await p.evaluate(() => document.documentElement.scrollWidth);
    ok(`${at} ${s || d}: the menu covers nothing and nothing runs off the side`, !over(m, x) && sw <= w && x.x + x.width <= w, { m, x, sw });
  }
  const first = await p.locator(".dockbar button").first().getAttribute("aria-label"); ok(`${at} Create comes first in the menu`, first === "Create", first);
  await dock(p, "Projects"); await part(p, "Videos"); await p.getByRole("button", { name: "Pipeline" }).click(); const cols = await p.locator(".board-col").evaluateAll(l => l.map(e => e.getBoundingClientRect().right));
  if (w >= 1440) ok(`${at} all ${cols.length} pipeline columns fit`, cols.length === 6 && Math.max(...cols) <= w - 20, cols); await p.getByRole("button", { name: "Gallery" }).click();
  await project(p); const v = await box(p.locator(".stage-player")), head = await box(p.locator(".review-head"));
  if (w >= 1100) {
    ok(`${at} the video sits beside the work, on the first screen`, v.x > head.x + head.width && v.y < 60 && v.y + v.height < h, { v, head });
    const use = await box(p.locator(".watch-col .cuts")); ok(`${at} the versions are on the first screen too`, use.y + use.height < h, use);
    await p.evaluate(() => scrollTo(0, 900)); await p.waitForTimeout(150); const v2 = await box(p.locator(".stage-player")); ok(`${at} and it stays there while the page scrolls`, Math.abs(v2.y - 16) < 6, v2);
  }
  await p.getByRole("button", { name: "Full screen", exact: true }).click(); await p.waitForTimeout(150); const f = await box(p.locator(".screening")), seen = await p.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".screening"), [w / 2, h / 2]);
  ok(`${at} full screen fills the window`, f && f.x === 0 && f.width >= w - 1 && f.height >= h - 1 && seen, { f, seen }); await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok(`${at} and Escape leaves it`, await p.locator(".review-head").isVisible());
  await dock(p, "Assets"); await p.locator(".parts").waitFor(); ok(`${at} the menu works from an open project`, !await p.locator(".review").count());
  await project(p); await p.locator(".dockbar .make").click(); await p.locator(".make-sheet").getByRole("button", { name: /^Script/ }).click(); await p.locator(".create").first().waitFor({ timeout: 3000 }).catch(() => 0);
  ok(`${at} Create, Script leaves the project`, !await p.locator(".review").count() && await p.locator(".create").count() > 0);
  await c.close();
}
async function search() {
  const { p, c } = await open(1440, 900); await p.locator(".today").waitFor(); await p.keyboard.press("/"); await p.locator("#lab-q").waitFor({ timeout: 2000 }).catch(() => 0);
  ok("/ opens the search", await p.locator("#lab-q").count() === 1); await p.locator("#lab-q").fill("a/b"); ok("and / can still be typed", await p.locator("#lab-q").inputValue() === "a/b"); await c.close();
}
async function dropping() {
  const { p, c, writes, calls } = await open(1440, 900); await p.locator(".quick").getByRole("button", { name: "Upload" }).click(); await p.locator(".upload").waitFor();
  const throwIn = (names, type) => p.evaluate(([l, t]) => { const d = new DataTransfer(); l.forEach((n, i) => d.items.add(new File(["x"], n, { type: t, lastModified: 1000 + i }))); const e = k => new DragEvent(k, { dataTransfer: d, bubbles: true, cancelable: true }); document.body.dispatchEvent(e("dragover")); const hint = document.querySelector(".upload").classList.contains("over"), x = e("drop"); document.body.dispatchEvent(x); return { hint, stopped: x.defaultPrevented }; }, [names, type]);
  const r = await throwIn(["one.mp4"], "video/mp4"); await p.locator(".clipQueue").waitFor({ timeout: 2000 }).catch(() => 0);
  ok("a clip dropped on the page is added", r.stopped && await p.locator(".clipQueue").getByText("one.mp4").count() === 1, r);
  await throwIn(["two.mov"], "video/quicktime"); await p.waitForTimeout(150); ok("a second one joins it", await p.locator(".clipQueue > div").count() === 2, await p.locator(".clipQueue > div").count());
  const bad = await throwIn(["notes.pdf"], "application/pdf"); await p.waitForTimeout(150); ok("a file that isn't a video is refused and the page stays", bad.stopped && await p.getByText("Drop video files only").count() === 1 && await p.locator(".clipQueue > div").count() === 2);
  await throwIn(["Trip folder"], ""); await p.waitForTimeout(150); ok("a folder, or a file of no known kind, is refused too", await p.locator(".clipQueue > div").count() === 2);
  ok("nothing is sent by dropping", !writes.length && !calls.some(a => /upload|plan|direct/.test(a.action || "")), calls); await c.close();
}
async function keys() {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.goto(URL0 + "dev/editor.html"); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(700);
  const time = async () => { const [m, s] = (await p.locator(".ws-time b").textContent()).split(":"); return m * 60 + +s; }, clips = () => p.locator(".tl-clip").count(), press = async k => { await p.keyboard.press(k); await p.waitForTimeout(180); };
  const n = await clips(); await press("Shift+ArrowRight"); await press("Shift+ArrowRight"); let t = await time(); ok("Shift and arrow moves a second", Math.abs(t - 2) < 0.06, t);
  await press("ArrowRight"); t = await time(); ok("an arrow moves one frame", t > 2 && t < 2.08, t);
  await press("s"); ok("S splits", await clips() === n + 1, await clips()); await press("Control+z"); ok("Ctrl Z undoes", await clips() === n, await clips()); await press("Control+Shift+z"); ok("Shift Ctrl Z redoes", await clips() === n + 1);
  await press("Delete"); ok("Delete with nothing picked does nothing", await clips() === n + 1); await p.locator(".tl-clip").first().click({ position: { x: 20, y: 20 } }); await p.waitForTimeout(150); await press("Delete"); ok("Delete removes the picked clip", await clips() === n, await clips());
  await press("Control+z"); await press("Escape"); await press("Home"); ok("Home goes to the start", await time() < 0.05); await press("End"); ok("End goes to the end", await time() > 11, await time()); await press("Home");
  await p.evaluate(() => document.activeElement?.blur()); await press("Space"); await p.waitForTimeout(500); const run = await p.getByRole("button", { name: "Pause", exact: true }).count(); await press("Space"); ok("Space plays and pauses", run === 1 && await p.getByRole("button", { name: "Play", exact: true }).count() === 1, run);
  const play = p.getByRole("button", { name: "Play", exact: true }); await play.focus(); await press("Space"); await p.waitForTimeout(300); ok("Space on the Play button counts once", await p.getByRole("button", { name: "Pause", exact: true }).count() === 1); await press("Space");
  await press("?"); const list = await box(p.locator(".ws-keylist")), stage = await box(p.locator(".ws-stage")); ok("? lists the shortcuts in the corner, and nothing moves", list && list.x > 1000 && list.width < 400 && stage.height > 300, { list, stage }); await press("Escape"); ok("Escape closes the list", !await p.locator(".ws-keylist").count());
  await p.locator(".ws-tools").getByRole("button", { name: "Color", exact: true }).click(); await p.waitForTimeout(250); await press("?"); const top = await p.evaluate(() => { const r = document.querySelector(".ws-keylist").getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(".ws-keylist"); }); ok("the list is on top of an open panel", top); await press("Escape"); await press("Escape"); await press("Escape");
  await p.locator(".ws-tools").getByRole("button", { name: "Text", exact: true }).click(); await p.waitForTimeout(250); const field = p.locator(".sheet textarea,.sheet input[type=text],.sheet input:not([type])").first();
  if (!await field.count()) { await p.locator(".sheet button").nth(1).click(); await p.waitForTimeout(250); }
  const many = await clips(); await field.click(); await field.fill(""); await p.keyboard.type("s m s"); await p.keyboard.press("Backspace"); await p.waitForTimeout(150);
  ok("typing in a box never edits the timeline", await clips() === many && await field.inputValue() === "s m ", { c: await clips(), v: await field.inputValue() }); await c.close();
}
async function held() {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }), p = await c.newPage(); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.goto(URL0 + "dev/editor.html"); await p.waitForSelector(".tl-clip"); await p.waitForTimeout(700); const clips = () => p.locator(".tl-clip").count();
  for (let i = 0; i < 3; i++) await p.keyboard.press("Shift+ArrowRight"); await p.waitForTimeout(150); await p.keyboard.press("s"); await p.waitForTimeout(200); const n = await clips();
  for (const k of ["Delete", "Control+z", "s"]) { const r = await box(p.locator(".tl-clip").last()); await p.mouse.move(r.x + 60, r.y + 20); await p.mouse.down(); await p.waitForTimeout(450); const up = await p.locator(".tl-clip.up").count(); await p.keyboard.press(k); await p.waitForTimeout(150); ok(`${k} while a clip is held changes nothing`, up === 1 && await clips() === n, { up, n: await clips() }); await p.mouse.up(); await p.waitForTimeout(150); }
  await p.locator(".tl-clip").first().click({ position: { x: 30, y: 20 } }); const playing = () => p.getByRole("button", { name: "Pause", exact: true }).count(); await p.keyboard.press("Space"); await p.waitForTimeout(400); ok("Space plays after a clip is clicked", await playing() === 1); await p.keyboard.press("Space"); await p.waitForTimeout(200);
  await p.locator(".ws-tools").getByRole("button", { name: "Split", exact: true }).click(); await p.waitForTimeout(200); const m = await clips(); await p.keyboard.press("Space"); await p.waitForTimeout(400); ok("Space after a click on Split plays, and doesn't split again", await clips() === m && await playing() === 1, { m, now: await clips(), playing: await playing() }); await p.keyboard.press("Space");
  const line = await p.evaluate(() => { const s = document.querySelector(".tl-strip"), h = document.querySelector(".tl-head"); return Math.abs(h.getBoundingClientRect().x + 1 - s.getBoundingClientRect().x - s.clientWidth / 2); }); ok("the playhead line sits where time is measured", line <= 1, line); await c.close();
}
async function inside() {
  const docs = JSON.parse(JSON.stringify(DOCS)), { p, c } = await open(1440, 900, { docs }); await project(p); await p.getByRole("button", { name: "Edit timeline" }).first().click(); await p.waitForSelector(".ws"); await p.waitForTimeout(500);
  let hit = 0; for (let i = 0; i < 40; i++) { await p.keyboard.press("Tab"); hit += await p.evaluate(() => +!!document.activeElement.closest(".dockbar")); } ok("Tab never lands on the menu behind the editor", !hit, hit); await p.getByRole("button", { name: "Back", exact: true }).click(); await p.locator(".review").waitFor();
  await p.locator(".dockbar .make").click(); await p.locator(".make-sheet").getByRole("button", { name: /^Start a project/ }).click(); await p.locator(".sp").getByRole("button", { name: /^Reference/ }).click(); await p.getByLabel("Link").fill("https://example.test/ref"); await p.getByLabel("What you like about it").fill("ZEBRA NOTE"); await p.waitForTimeout(300); await p.getByLabel(/^Script, if/).selectOption("script-0");
  docs.find(x => x.id === "video-aaaa").data.references = [{ url: "https://example.test/ref", link: "https://example.test/ref", note: "ZEBRA NOTE", at: new Date().toISOString() }]; await p.locator(".sp-form button.btn").click(); await p.waitForTimeout(1200);
  if (!await p.locator("#plan").evaluate(e => e.open)) await p.locator("#plan > summary").click(); await p.waitForTimeout(200);
  ok("something added to the open project shows at once", (await p.locator(".review").textContent()).includes("ZEBRA")); await c.close();
  const y = await open(1440, 900); await y.p.locator(".dockbar .make").click(); const [pick] = await Promise.all([y.p.waitForEvent("filechooser"), y.p.getByRole("button", { name: /^Edit it myself/ }).click()]); await pick.setFiles("app/dev/clip.webm"); await y.p.waitForSelector(".tl-clip"); await y.p.waitForTimeout(400); await y.p.keyboard.press("/"); await y.p.waitForTimeout(150);
  await y.p.getByRole("button", { name: "Back", exact: true }).click(); await y.p.waitForSelector(".dockbar"); await y.p.waitForTimeout(250); ok("/ in the editor doesn't open the search behind it", !await y.p.locator("#lab-q").count()); await y.c.close();
}
async function phone() {
  const { p, c } = await open(390, 844); const d = await box(p.locator(".dockbar")); ok("the phone keeps its menu at the bottom", d.y > 700 && d.width < 390, d);
  ok("Create stays in the middle", await p.locator(".dockbar button").nth(2).getAttribute("aria-label") === "Create"); await project(p);
  ok("and an open project has no menu over it", !await p.locator(".dockbar").count()); const v = await box(p.locator(".stage-player")), h = await box(p.locator(".review-head")); ok("the video stays under the title", v.y > h.y, { v, h }); await c.close();
}
const jobs = [() => layout(1440, 900), () => layout(1920, 1080), () => layout(1024, 768), search, dropping, keys, held, inside, phone];
for (let i = 0; i < jobs.length; i += 2) await Promise.all(jobs.slice(i, i + 2).map(j => j().catch(e => ok("a run finished", false, e.message.slice(0, 300)))));
await b.close(); console.log(failed() ? `${failed()} failed` : "All desktop checks passed"); process.exit(failed() ? 1 : 0);
