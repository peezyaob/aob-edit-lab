// The Lab search and ask box, on the pretend Lab in lab.mjs. Needs `npx vite --port 5199` (or LAB_PORT).
// Usage: node tests/browser/assistant.mjs [screenshot folder]
import { ago, b, DOCS, failed, ok, open, out, plan } from "./lab.mjs";
const start = async (w = 390, h = 844, o = {}) => { const x = await open(w, h, o); await x.p.getByRole("button", { name: "Search your Lab" }).click(); await x.p.waitForSelector(".ask-tries"); return x; };
const ask = async (p, q) => { await p.locator("#lab-q").fill(q); await p.waitForTimeout(80); return p.locator("#lab-found [role=option]").allInnerTexts(); };
const shot = (p, n) => out ? p.screenshot({ path: `${out}/ask-${n}.png` }) : null;

{ // reading: examples, answers and places
  const { p, writes, calls } = await start(390, 844, { answer: a => a.action === "render-status" && a.contentVideoId === "up-video-aaaa" ? { ok: true, renders: [{ id: "j", version_index: 0, version_name: "Signature", status: "rendering", stage: "rendering", stage_at: ago(0.05), attempts: 1 }] } : null });
  ok("it says nothing is sent without a press", (await p.locator("#lab-how").innerText()).includes("Nothing is sent or changed until you press"));
  const tries = await p.locator(".ask-tries button").allInnerTexts();
  ok("the examples name real things in this Lab", tries.some(t => t.includes("Your credit is your street rep")) && tries.some(t => t.includes("Pay before the statement date") || t.includes("The myth about")), tries); await shot(p, "start");
  await p.getByRole("button", { name: "What needs me?" }).click(); await p.waitForTimeout(80);
  const needs = await p.locator("#lab-found [role=option]").allInnerTexts(), saying = await p.locator(".ask-lab [role=status]").innerText();
  ok("what needs me lists the real decisions", needs.length >= 5 && /waiting on you/.test(saying), [needs, saying]); await shot(p, "needs");
  const before = calls.length; await ask(p, "what failed"); await p.waitForFunction(() => /failed or got stuck/.test(document.querySelector(".ask-lab [role=status]")?.textContent || ""), null, { timeout: 5000 }).catch(() => 0);
  const bad = await p.locator("#lab-found [role=option]").allInnerTexts(); ok("what failed names the plan that stopped and the one that is stuck", bad.length === 2 && bad[0].includes("taking too long") && bad[1].includes("Three letters to send this week"), bad);
  ok("and only asked for render status", calls.length > before && calls.slice(before).every(c => c.action === "render-status"), calls.slice(before));
  const making = await ask(p, "what's rendering"); ok("what's rendering names the video being rendered", making.length === 1 && making[0].includes("Your credit is your street rep") && making[0].includes("Signature"), making); await shot(p, "making");
  ok("an unknown word says so", (await ask(p, "zebra")).length === 0 && /No clips, scripts, or notes match/.test(await p.locator(".ask-lab [role=status]").innerText()));
  await ask(p, "open the calendar"); await p.keyboard.press("Enter"); await p.waitForTimeout(300);
  ok("Enter opens the calendar", await p.getByRole("button", { name: "Calendar" }).getAttribute("aria-current") === "page" && !await p.locator(".ask-lab").count());
  ok("none of this wrote to the Lab", !writes.length, writes); await p.context().close();
}
{ // keyboard
  const { p } = await start(1024, 768), at = () => p.evaluate(() => { const i = document.querySelector("#lab-q"); return document.getElementById(i.getAttribute("aria-activedescendant"))?.querySelector("b")?.textContent; });
  await ask(p, "what needs me"); const one = await at(); await p.keyboard.press("ArrowDown"); const two = await at(); await p.keyboard.press("ArrowUp");
  ok("arrows move the choice and focus stays in the box", one && two && one !== two && await at() === one && await p.evaluate(() => document.activeElement.id) === "lab-q", [one, two]);
  ok("exactly one choice is marked", await p.locator("#lab-found [aria-selected=true]").count() === 1);
  await p.keyboard.press("Escape"); ok("Escape clears first", await p.locator("#lab-q").inputValue() === "" && await p.locator(".ask-lab").count() === 1);
  await p.keyboard.press("Escape"); ok("then closes and returns to the button", !await p.locator(".ask-lab").count() && await p.evaluate(() => document.activeElement.getAttribute("aria-label")) === "Search your Lab"); await p.context().close();
}
{ // a change opens the project's own box, filled in, and sends nothing
  const { p, writes, calls } = await start(); await ask(p, "make the captions bigger on street rep"); await shot(p, "change"); await p.keyboard.press("Enter");
  await p.waitForSelector("#change[open]", { timeout: 8000 }); await p.waitForTimeout(300);
  ok("the change box is open with the words in it", await p.locator("#change-note").inputValue() === "make the captions bigger" && await p.evaluate(() => document.activeElement.id) === "change-note");
  ok("it says nothing is sent yet", (await p.locator("#change").innerText()).includes("Tap Redo this version to send them")); await shot(p, "change-open");
  ok("and nothing was", !writes.length && !calls.some(c => /revise|render-start|queue/.test(String(c.action))), [writes, calls.map(c => c.action)]);
  ok("the button for it is ready", await p.locator("#change button.wide").isEnabled()); await p.context().close();
}
{ // notes and ideas wait for their own button
  const { p, writes } = await start(320, 568); const l = await ask(p, "no more car topics this week"); ok("words it doesn't know become an offer", l.length === 2 && l[0].includes("Send this to Don") && l[1].includes("Save this idea"), l); await shot(p, "note-offer");
  await p.keyboard.press("Enter"); await p.waitForSelector(".ask-form"); ok("Enter only opens the note to check", !writes.length); await shot(p, "note");
  await p.getByLabel("Who is it for").selectOption("joan"); await p.getByRole("button", { name: "Send note" }).click(); await p.waitForTimeout(200);
  const n = JSON.parse(writes[0] || "{}"); ok("the note is the same document as Tell your team", writes.length === 1 && n.collection === "notes" && n.data.to === "joan" && n.data.text === "no more car topics this week" && n.data.status === "new" && Object.keys(n.data).length === 4, n);
  ok("and it says when they read it", (await p.locator(".ask-lab [role=status]").innerText()).includes("start of their next run"));
  await ask(p, "idea: landlords pull a different score"); await p.keyboard.press("Enter"); await p.getByRole("button", { name: "Save idea" }).click(); await p.waitForTimeout(200);
  const i = JSON.parse(writes[1] || "{}"); ok("an idea is the same document as the idea box", i.collection === "ideas" && i.data.text === "landlords pull a different score" && i.data.status === "new" && i.data.link === "", i); await p.context().close();
}
{ // a slow or failed save, and a form that is being edited
  const { p, c, writes } = await start(); let hold, mode = "slow"; await c.route(u => u.pathname.endsWith("/lab_docs"), async r => { if (r.request().method() === "GET") return r.fallback(); if (mode === "fail") return r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: "{}" }); await new Promise(x => { hold = x; }); return r.fallback(); });
  await ask(p, "tell joan one two three"); await p.keyboard.press("Enter"); await p.getByLabel("Your note").fill("my longer words"); await p.locator("#lab-q").focus(); await p.keyboard.press("Enter");
  ok("Enter in the search box never replaces a note being written", await p.getByLabel("Your note").inputValue() === "my longer words");
  mode = "fail"; await p.getByRole("button", { name: "Send note" }).click(); await p.getByText("That did not save").waitFor({ timeout: 9000 }).catch(() => 0); ok("a failed save says so and keeps the words", await p.getByLabel("Your note").inputValue() === "my longer words" && await p.getByText("That did not save").count() === 1);
  mode = "slow"; await p.locator(".ask-form .btn:not(.ghost)").evaluate(e => { e.click(); e.click(); }); await p.waitForTimeout(150);
  ok("a note on its way can't be cancelled or typed over", await p.getByRole("button", { name: "Cancel" }).isDisabled() && !await p.locator("#lab-q").isEditable()); hold(); await p.waitForTimeout(300);
  ok("two taps send one note, and focus goes back to the box", writes.length === 1 && await p.evaluate(() => document.activeElement.id) === "lab-q", writes); await c.close();
}
{ // the filled-in words are for one visit, and show even when the renders can't be checked
  const { p, c } = await start(390, 844); await ask(p, "make the captions bigger on street rep"); await p.keyboard.press("Enter"); await p.waitForSelector("#change[open]", { timeout: 8000 });
  await p.locator("#change-note").fill(""); await p.locator(".ph").nth(5).click(); await p.getByRole("button", { name: "Make a campaign" }).first().click(); await p.getByRole("button", { name: /^Design/ }).first().waitFor({ state: "attached" });
  await p.evaluate(() => document.querySelectorAll("details").forEach(d => { d.open = true; })); await p.getByRole("button", { name: /^Design (this|from)/ }).first().click();
  await p.getByRole("button", { name: "Back", exact: true }).first().click(); await p.getByRole("button", { name: /^Design (this|from)/ }).first().waitFor({ state: "attached" }); ok("Back from a design made in a campaign returns to that campaign", !await p.locator("#change").count());
  await p.getByRole("button", { name: /^Back/ }).first().click(); await p.waitForSelector("#change", { state: "attached", timeout: 5000 }); await p.waitForTimeout(400);
  ok("coming back from the design studio doesn't fill the request in again", await p.locator("#change-note").inputValue() === ""); await c.close();
}
{ const { p, c } = await start(); await c.route(u => u.pathname.includes("/functions/"), r => r.request().method() === "OPTIONS" ? r.fallback() : r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: "{}" })); await ask(p, "make the captions bigger on street rep"); await p.keyboard.press("Enter");
  ok("the words show even when the renders can't be checked", await p.waitForSelector("#change[open]", { timeout: 8000 }).then(() => p.locator("#change-note").inputValue(), () => "closed") === "make the captions bigger"); await c.close();
}
{ // awkward data and small screens
  const wide = [...DOCS.filter(d => d.collection !== "videos"), { collection: "videos", id: "video-zzzz", data: { title: "Averyveryveryverylongwordthatneverbreaks" + "x".repeat(60) + " street", stage: "review", turn: "you", directorStatus: "ready", directorPlan: plan, upload: { id: "z", done: true }, createdAt: ago(2), updatedAt: ago(1) } }];
  for (const [w, h] of [[320, 568], [390, 844], [844, 390], [1440, 900]]) {
    const { p } = await start(w, h, { docs: wide.sort((a, c) => a.id < c.id ? -1 : 1) }), over = () => p.evaluate(() => document.documentElement.scrollWidth - screen.width), a = await over(); await ask(p, "street"); const c = await over(); await ask(p, "tell don something new about this"); await p.keyboard.press("Enter"); const e = await over();
    const small = await p.evaluate(() => [...document.querySelectorAll(".ask-lab :is(button,input,select,textarea)")].filter(x => x.offsetParent && x.getBoundingClientRect().height < 43.5).map(x => x.textContent));
    ok(`${w}x${h}: it fits and everything is 44px tall`, a <= 0 && c <= 0 && e <= 0 && !small.length, [a, c, e, small]); await p.context().close();
  }
}
await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
