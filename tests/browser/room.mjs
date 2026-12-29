// The new Lab at /new/ on a pretend, working copy of the storage (nothing live is read or changed).
// Run `LAB_PORT=5199 npx vite --port 5199`, then `node tests/browser/room.mjs [folder for pictures]`.
import { b, failed, ok, out, URL0 } from "./lab.mjs";
import { execFileSync } from "node:child_process";
const curl = u => { try { return execFileSync("curl", ["-sfm", "8", "-A", "Mozilla/5.0", u]); } catch { return null; } }, fonts = new Map();
const pad = n => String(n).padStart(2, "0"), ymd = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const post = (id, title, mode, stage, postDate, h, x = {}) => [id, { title, mode, stage, postDate, asks: [], createdAt: new Date(Date.now() - h * 36e5).toISOString(), updatedAt: "", ...x }];
const FULL = () => [post("p1", "The night my card got declined", "cinematic", "cut", ymd(1), 5), post("p2", "Stop closing old cards", "yap", "script", ymd(3), 6, { later: "kept" }), post("p3", "Out the mud", "music", "filmed", ymd(9), 7),
  post("p4", "The two dates on your bill", "yap", "idea", "", 8), post("p5", "What my first denial letter taught me about waiting", "cinematic", "idea", "", 9), post("p6", "Pay it before the statement", "yap", "posted", ymd(-4), 90)];

async function room(w, h, { docs = [], hash = "", signedIn = true, db = new Map(docs) } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, deviceScaleFactor: out ? 2 : 1 }), touched = new Set(), state = { fail: false };
  if (signedIn) await c.addInitScript(() => location.host && localStorage.setItem("sb-fdcaugbezpkwortcfeph-auth-token", JSON.stringify({ access_token: "x.eyJleHAiOjQxMDI0NDQ4MDB9.x", refresh_token: "r", token_type: "bearer", expires_in: 999999, expires_at: 4102444800, user: { id: "u1", aud: "authenticated", email: "test@example.test" } })));
  await c.route(u => !u.href.startsWith(URL0), async r => {
    const q = r.request(), u = new URL(q.url()), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (q.method() === "OPTIONS") return r.fulfill({ status: 200, headers });
    if (u.protocol === "blob:") return r.continue();
    if (u.host.startsWith("fonts.")) { if (!fonts.has(u.href)) fonts.set(u.href, curl(u.href)); const f = fonts.get(u.href); return f ? r.fulfill({ status: 200, headers, contentType: u.host.includes("googleapis") ? "text/css" : "font/ttf", body: f }) : r.abort(); }
    if (!u.pathname.endsWith("/lab_docs")) return r.fulfill({ status: 200, headers, json: {} });
    if (state.fail) return r.fulfill({ status: 500, headers, json: { message: "down" } });
    const g = k => u.searchParams.get(k)?.replace(/^\w+\./, ""), rows = () => [...db].map(([id, data]) => ({ id, data }));
    if (q.method() === "POST") { for (const d of [].concat(q.postDataJSON())) { touched.add(d.collection); db.set(d.id, d.data); } return r.fulfill({ status: 201, headers, json: [] }); }
    touched.add(g("collection"));
    if (q.method() === "DELETE") { const l = rows().filter(x => x.id === g("id")); db.delete(g("id")); return r.fulfill({ status: 200, headers, json: l }); }
    let l = rows(); if (u.searchParams.get("id")?.startsWith("eq.")) l = l.filter(x => x.id === g("id")); else if (g("id")) l = l.filter(x => x.id > g("id"));
    return r.fulfill({ status: 200, headers, json: q.headers().accept?.includes("object") ? l[0] || null : l });
  });
  const p = await c.newPage(); p.setDefaultTimeout(6000); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.goto(URL0 + "new/" + hash); await p.waitForSelector("h1:visible"); await p.evaluate(() => document.fonts.ready); return { p, c, db, touched, state };
}
const shot = async (p, name) => { if (out) await p.screenshot({ path: `${out}/${name}.png`, fullPage: true }); };
const wide = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const small = p => p.evaluate(() => [...document.querySelectorAll("button,a,textarea,input:not([type=file])")].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map(e => (e.getAttribute("aria-label") || e.textContent).slice(0, 30) + " " + Math.round(e.getBoundingClientRect().width) + "x" + Math.round(e.getBoundingClientRect().height)));
const until = async (name, f) => { let v; for (let i = 0; i < 40; i++) { v = await f(); if (v) break; await new Promise(r => setTimeout(r, 50)); } ok(name, !!v, v); };

for (const [size, w, h] of [["phone", 390, 844], ["small-phone", 320, 640], ["tablet", 820, 1100], ["computer", 1440, 900]]) {
  for (const [name, hash] of [["home", "#home"], ["calendar", "#calendar"], ["edit", "#edit/p1"], ["pick", "#edit"]]) for (const docs of [FULL(), []]) {
    if (!docs.length && name === "edit") continue;
    const { p, c } = await room(w, h, { docs, hash }), kind = docs.length ? "" : "-empty";
    ok(`${size} ${name}${kind}: nothing runs off the side`, await wide(p) <= 0, await wide(p));
    const l = (await small(p)).filter(x => name !== "calendar" || size !== "small-phone" || !/^\w+day,/.test(x)); ok(`${size} ${name}${kind}: everything is big enough to tap`, !l.length, l);
    if (size !== "small-phone" && size !== "tablet") await shot(p, `${size}-${name}${kind}`); await c.close();
  }
}
{ // From nothing: an idea on Home, a date on the calendar, then the way to posted.
  const { p, c, db, touched, state } = await room(390, 844);
  await p.click("text=Yap"); await p.fill("#new-idea", "Why your limit matters"); state.fail = true; await p.click("text=Start >> nth=-1");
  await until("a failed save says so", async () => (await p.textContent(".toast")).includes("didn't save")); ok("and keeps the words", await p.inputValue("#new-idea") === "Why your limit matters");
  await p.reload(); await p.waitForSelector("text=didn't load"); ok("a failed load offers no Save", !await p.$("#new-idea")); state.fail = false; await p.click("text=Try again");
  await p.click("text=Yap"); ok("words survive a reload", await p.inputValue("#new-idea") === "Why your limit matters"); await p.click(".idea .gold");
  await p.waitForSelector(".desk"); const id = [...db.keys()][0], now = () => db.get(id); ok("it saves as an idea with no date", now().stage === "idea" && now().postDate === "" && now().mode === "yap", now());
  await p.click("nav >> text=Calendar"); await p.click(`.strip button >> nth=8`); ok("a day alone asks for the idea first", (await p.textContent(".toast")).includes("Tap an idea first"));
  await p.click(".ideas button"); await p.click(".strip button >> nth=8"); await until("an idea lands on the tapped day", () => /^\d{4}-/.test(now().postDate)); await p.waitForSelector(".soon a");
  ok("and leaves the ideas", !await p.$(".ideas button")); await p.click(".soon a"); await p.waitForSelector(".desk");
  await p.click(".parts button >> nth=2"); await p.click("text=Fewer effects"); await until("a quick change saves on its part", () => now().asks[0]?.part === "proof");
  await p.fill("#note", "Show the bill"); await p.click("text=Add >> nth=-1"); await until("own words save too", () => now().asks[1]?.text === "Show the bill"); ok("and the box clears", await p.inputValue("#note") === "");
  await p.click("text=Fewer effects"); await until("a second tap takes it back", () => now().asks.length === 1);
  await p.click(".modes >> text=Cinematic"); await until("the mode changes and locks new parts", async () => now().mode === "cinematic" && (await p.textContent(".parts")).includes("The object")); ok("the other mode's changes are kept, not shown", now().asks.length === 1 && !(await p.textContent(".asks")).includes("Show the bill"));
  for (const s of ["script", "filmed", "cut", "approved", "posted"]) { await p.click(".gold.big"); await until("stage " + s, async () => now().stage === s); await p.waitForFunction(x => document.querySelector(".now").textContent.includes(x), { script: "script ready", filmed: "filmed", cut: "cut ready", approved: "approved", posted: "posted" }[s]); }
  ok("posted has no next step", !await p.$(".gold.big")); await p.click("text=Back a step"); await until("a step can be undone", () => now().stage === "approved");
  await p.setInputFiles("input[type=file]", "app/dev/clip.webm"); await p.waitForFunction(() => document.querySelector("video")?.readyState > 0); await p.click(".parts button >> nth=3"); ok("a video plays from the device", await p.evaluate(() => document.querySelector("video").currentTime) >= 0);
  const saved = JSON.stringify(now()); await p.click("text=Delete this video"); ok("one tap does not delete", db.size === 1); await p.click("text=Tap again to delete"); await until("two taps delete", () => db.size === 0);
  await p.click("text=Undo"); await until("Undo brings it back exactly", () => JSON.stringify(db.get(id)) === saved);
  ok("only its own records are read or saved", [...touched].join() === "room_posts", [...touched]); await c.close();
}
{ // The computer calendar, and a second device.
  const { p, c, db } = await room(1440, 900, { docs: FULL(), hash: "#calendar" });
  await p.click(".ideas button >> nth=0"); await p.click(".cell.today .pick"); await until("computer: idea to day", () => db.get("p4").postDate === ymd(0));
  db.set("p2", { ...db.get("p2"), title: "Changed elsewhere" }); await p.goto(URL0 + "new/#edit/p2"); await p.fill("input[type=date]", ymd(5)); await until("another device's change and unknown fields stay", () => db.get("p2").postDate === ymd(5) && db.get("p2").title === "Changed elsewhere" && db.get("p2").later === "kept");
  await p.focus("input[type=date]"); await p.keyboard.type("02142027"); await until("a typed date saves whole", () => db.get("p2").postDate === "2027-02-14");
  await p.fill("textarea", "A longer title that needs a second line to show all of it"); await p.keyboard.press("Enter"); await until("renaming saves", () => db.get("p2").title.startsWith("A longer title")); ok("a long title shows whole", await p.evaluate(() => { const t = document.querySelector("textarea"); return t.scrollHeight <= t.clientHeight + 1; }));
  await c.close();
}
{ const { p, c } = await room(390, 844, { signedIn: false }); ok("signed out shows only sign in", !!await p.$("input[type=email]") && !await p.$("nav")); await shot(p, "phone-signin"); await c.close(); }
await b.close(); process.exit(failed() ? 1 : 0);
