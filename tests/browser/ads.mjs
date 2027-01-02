// Brain, Ads: Direction C states with made-up numbers, at phone and computer sizes, and the tick.
// `node tests/browser/ads.mjs <folder>` also saves a picture of each state. Needs `npx vite --port 5199`.
import { b, DOCS, failed, ok, open, out } from "./lab.mjs";
// Keep report fixtures stable even if a slow test run crosses midnight.
const today = new Date("2026-05-11T18:00:00Z"), at = h => new Date(+today - h * 36e5).toISOString(), iso = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map(x => String(x).padStart(2, "0")).join("-");
const reportDay = h => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.parse(at(h)));
const shift = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const camp = (spent, shown, taps, results, old) => [{ name: "Credit Leads", on: true, kind: "leads", budget: 40, spent, shown, taps, results }, { name: "Last season", on: false, kind: "leads", budget: 20, spent: old, shown: 9000, taps: null, results: 30 }, { name: "Chats", on: false, kind: "messages", budget: 5, spent: 30, shown: 900, taps: 9, results: 4 }];
const ad = (id, name, spent, leads, on = true) => ({ id, name, set: "Credit Leads", on, spent, shown: 1000, leads }), span = (spent, leads, day = reportDay(0)) => [{ from: shift(day, -2), to: day, spent, leads }], fix = (id, title, why, by = "", done = "") => ({ id, title, why, by, done });
const sales = count => ({ count, money: 0, allTime: 18, allTimeMoney: 1800 });
const good = { at: at(0), through: reportDay(0), campaigns: camp(120, 12000, 480, 24, 366), ads: [ad("1", "Apartment Approval", 75.6, 18), ad("2", "Car Approval", 44.4, 6)], spans: span(120, 24), sales: sales(3), fixes: [fix("a b", "Review the best ad's budget", "Low cost per lead.", iso), fix("b", "Check Car Approval", "Keep the current budget for now.", "", at(1))] };
const STATES = {
  mismatch: { ...good, ads: [ad("1", "Impossible reported totals", 200, 30)] },
  yesterday: { ...good, through: shift(reportDay(0), -1), spans: span(120, 24, shift(reportDay(0), -1)) },
  good, bad: { ...good, campaigns: camp(120, 8000, 160, 0, 150), ads: [ad("1", "Apartment Approval", 12, 0), ad("2", "Car Approval", 108, 0)], spans: span(120, 0), sales: sales(0), fixes: [fix("a", "Test the lead form", "Confirm it works from a phone.", iso), fix("b", "Review Car Approval", "No leads were recorded.")] },
  stale: { ...good, at: at(50), through: reportDay(50), spans: span(120, 24, reportDay(50)), fixes: [fix("a", "Raise the budget now", "Old checklist task.")] },
  noads: { ...good, campaigns: camp(0, 0, 0, 0, 366).map(c => ({ ...c, on: false })), ads: [ad("1", "Apartment Approval", 75.6, 18, false)], spans: span(0, 0), sales: sales(0), fixes: [fix("a", "Review paused campaigns", "Confirm any remaining planned work.")] },
  partial: { ...good, spans: [{ from: good.through, to: good.through, spent: 120, leads: 24 }] },
  zeroSales: { ...good, sales: sales(0), fixes: [fix("z", "Raise the budget now", "Old checklist task.")] },
  unloaded: null,
};
const SAYS = {
  mismatch: ["Wait for complete data.", "No advice", "totals don’t match"],
  yesterday: ["May 8 – May 10", "Review a small budget increase.", "lead to sale"],
  good: ["Last read today at", "Review a small budget increase.", "No more than 20 percent.", "$5.00", "$120", "2 running", "Strong ad", "$4.20", "Keep", "$7.40", "12,000", "4.0%", "5.0%", "12.5%", "lead to sale", "May 9 – May 11", "Saved tasks · check first"],
  bad: ["Hold the budget.", "Turn off 1 ad.", "$120 and 0 leads", "—", "Watch", "Turn off", "2.0%", "0.0%"], stale: ["Numbers are old", "Last known values shown.", "Wait for current data.", "Do not change budgets based on this snapshot.", "Last 3 days · Last known", "Ads running · Last read", "Last known", "$5.00", "No advice", "Saved tasks · check first"],
  noads: ["Check your campaigns.", "Confirm whether your ads should be paused.", "0 running", "No ads are running. Review all campaigns below.", "$0", "18"], partial: ["Wait for complete data.", "Keep budgets unchanged.", "Need all 3 days", "No advice", "Saved tasks · check first"], zeroSales: ["Hold the budget.", "Check lead follow-up.", "0.0%", "Saved tasks · check first"], unloaded: ["No successful read yet", "Waiting for data.", "Ad data is not available yet.", "No checklist available yet.", "—"],
};
const NEVER = { mismatch: ["Review a small budget increase.", "Strong ad", "Turn off"], bad: ["$0.00", "NaN", "Infinity"], stale: ["running\n", "Review a small budget increase", "Raise", "Strong ad", "Turn off", "Last read today"], partial: ["Review a small budget increase", "Raise", "Strong ad", "Turn off"], zeroSales: ["Review a small budget increase.", "Raise the budget now"], noads: ["Raise", "NaN"], unloaded: ["$0", "0 running", "NaN"] };
const docs = x => [...DOCS.filter(d => d.collection !== "ads"), ...(x ? [{ collection: "ads", id: "current", data: x }] : [])], show = async (w, h, x, o = {}) => { const s = await open(w, h, { hash: "#brain/ads", docs: docs(x), clock: today, persistWrites: true, ...o }); await s.p.locator(".ad-read:not(:text('Reading')),.ad-old").first().waitFor(); s.p.setDefaultTimeout(10000); await s.p.evaluate(() => document.fonts.ready); return s; };
const wide = p => p.evaluate(() => { const r = [...document.querySelectorAll(".ad *")].filter(e => e.checkVisibility()).filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).display !== "inline").map(e => (e.className || e.tagName) + ": " + e.textContent.trim().slice(0, 50)); if (document.documentElement.scrollWidth > screen.width) r.push("page " + document.documentElement.scrollWidth); return r; });
const SIZES = [[320, 640], [375, 667], [390, 844], [430, 932], [768, 1024], [844, 390], [1024, 768], [1440, 900]];
await Promise.all(Object.entries(STATES).map(async ([name, x]) => {
  const bad = []; let s;
  for (const [w, h] of SIZES) {
    s = await show(w, h, x); const text = await s.p.locator(".ad").innerText(), low = text.toLowerCase();
    for (const t of SAYS[name]) if (!low.includes(t.toLowerCase())) bad.push(`${w}: no "${t}"`); for (const t of NEVER[name] || []) if (low.includes(t.toLowerCase())) bad.push(`${w}: shows "${t}"`);
    bad.push(...(await wide(s.p)).map(e => `${w}: ${e} is too wide`));
    if (await s.p.locator("#ad-all").isVisible()) bad.push(w + ": campaigns are open");
    if (w === 390) { const fold = await s.p.evaluate(() => [document.querySelector(".ad-perf").getBoundingClientRect().bottom, document.querySelector(".dockbar").getBoundingClientRect().top]); if (fold[0] > fold[1]) bad.push("first screen stops before the three days " + fold); }
    if (out && (w === 390 || w === 1440)) { if (w === 390) await s.p.screenshot({ path: `${out}/phone-${name}-first-screen.png` }); await s.p.setViewportSize({ width: w, height: w === 390 ? await s.p.evaluate(() => document.querySelector(".shell").scrollHeight) : h }); await s.p.screenshot({ path: `${out}/${w === 390 ? "phone" : "desktop"}-${name}.png` }); await s.p.setViewportSize({ width: w, height: h }); }
    await s.p.evaluate(() => scrollTo(0, 1e6)); const end = await s.p.evaluate(() => [document.querySelector(".ad-all").getBoundingClientRect().bottom, document.querySelector(".dockbar").getBoundingClientRect()].map(r => r.top ?? r)); if (w < 1024 && end[0] > end[1]) bad.push(w + ": the menu covers the last row");
    if (s.writes.length || s.calls.length) bad.push(w + ": it saved or called something by itself"); await s.c.close();
  }
  ok(`${name}: says the right thing and fits at ${SIZES.length} sizes`, !bad.length, bad);
}));
{ // the tick, and the same tap to take it back
  const { p, c, writes } = await show(390, 844, good), row = p.getByRole("checkbox", { name: "Review the best ad's budget" }); await p.getByText("Saved tasks · check first").tap(); const box = await row.boundingBox();
  ok("the whole row is the target", box.height >= 44 && box.width > 300, box); await row.focus(); await p.keyboard.press("Space"); await p.locator("[role=checkbox][aria-checked=true]").nth(1).waitFor();
  const sent = JSON.parse(writes.at(-1)), f = (Array.isArray(sent) ? sent[0] : sent).data; ok("a tick saves only that fix's done", !!f.fixes[0].done && f.fixes[1].done === good.fixes[1].done && JSON.stringify({ ...f, fixes: 0 }) === JSON.stringify({ ...good, fixes: 0 }), f);
  ok("the ticked row stays in place", await p.getByRole("checkbox").first().getAttribute("aria-checked") === "true"); await row.tap(); await p.locator("[role=checkbox]").first().and(p.locator("[aria-checked=false]")).waitFor(); ok("the same row takes it back", JSON.stringify(writes.at(-1)).includes('\\"done\\":\\"\\"') );
  await c.close();
}
{ // the folded campaigns
  const { p, c, calls } = await show(390, 844, good), all = p.getByRole("button", { name: "All campaigns" }); await all.click(); const text = await p.locator("#ad-all").innerText(); ok("campaigns open in place, paused ones too", await all.getAttribute("aria-expanded") === "true" && ["Credit Leads", "Last season", "Off", "Chats", "4 chats", "Daily budget", "$40", "Ads Manager"].every(t => text.includes(t)) && !(await wide(p)).length, text);
  if (out) await p.screenshot({ path: `${out}/phone-good-campaigns-open.png`, fullPage: true }); await all.click(); ok("and fold again", !await p.locator("#ad-all").isVisible());
  ok("nothing here can change an ad", await p.locator(".ad input, .ad select, .ad a").count() === 0 && await p.locator(".ad button").count() === 4 && !calls.length); await c.close();
}
{ // all five labels, long names, holes in the record
  const { p, c } = await show(320, 640, { ...good, campaigns: undefined, sales: {}, ads: [ad("1", "A very long ad name that keeps going about apartments and approvals", 75.6, 18), ad("2", "Nobody read this one", null, null)], fixes: undefined }), t = await p.locator(".ad").innerText(); ok("a hole shows a dash, and long names wrap", !/NaN|\$0|None/.test(t) && t.includes("No advice") && t.includes("keeps going about apartments") && !(await wide(p)).length, [t, await wide(p)]); await c.close();
  const five = await show(390, 844, { ...good, campaigns: camp(170, 12000, 480, 24, 366), ads: [ad("1", "One", 75.6, 18), ad("2", "Two", 44.4, 6), ad("3", "Three", 12, 0), ad("4", "Four", 30, 0), ad("5", "Five", 2, 0)] }); ok("all five labels", (await five.p.locator(".ad-say").allInnerTexts()).join() === "Strong ad,Keep,Turn off,Watch,Too early", await five.p.locator(".ad-say").allInnerTexts()); await five.c.close();
  const part = await show(390, 844, { sales: { allTime: 18 }, fixes: good.fixes }); ok("without a read, what is known still shows", (await part.p.locator(".ad-sales").innerText()).includes("18") && await part.p.locator(".ad-saved [role=checkbox]").count() === 2 && !await part.p.locator(".ad-saved [role=checkbox]").first().isVisible() && (await part.p.locator(".ad").innerText()).includes("Waiting for data.")); await part.c.close();
}
{ // stale checklist remains accessible as history, never current advice
  const { p, c, writes, calls } = await show(390, 844, STATES.stale);
  const task = p.getByRole("checkbox", { name: "Raise the budget now" });
  ok("stale tasks are folded and ad labels neutral", !await task.isVisible() && (await p.locator(".ad-say").allInnerTexts()).every(t => t === "No advice"));
  await p.getByText("Saved tasks · check first").click();
  ok("saved checklist is still available with a warning", await task.isVisible() && await p.getByText("May be from an older report.", { exact: false }).isVisible() && !writes.length && !calls.length);
  await c.close();
}
{ // open dashboard crosses 36h while still visible, without any new live read or write
  const clock = new Date("2026-05-11T23:59:58Z");
  const snapshot = { ...good, at: "2026-05-10T12:00:00Z", through: "2026-05-10", spans: span(120, 24, "2026-05-10") };
  const { p, c, writes, calls } = await show(390, 844, snapshot, { clock });
  ok("page starts with current advice", (await p.locator(".ad-call").innerText()).includes("Review a small budget increase."));
  // Move only the wall clock. The app still observes expiry through its real timer.
  await p.clock.setFixedTime(new Date(+clock + 4000));
  await p.getByText("Wait for current data.").waitFor();
  ok("open page removes current advice after expiry", (await p.locator(".ad-say").allInnerTexts()).every(t => t === "No advice") && !writes.length && !calls.length);
  await c.close();
}
{ // it didn't load
  const s = await open(390, 844, { docs: docs(good), clock: today }); let down = true; await s.c.route(u => u.href.includes("collection=eq.ads"), r => down ? r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: "{}" }) : r.fallback());
  await s.p.evaluate(() => { location.hash = "#brain/ads"; }); await s.p.getByText("Ad data is unavailable.").waitFor({ timeout: 20000 }); ok("a failed load says so and makes nothing up", (await s.p.locator(".ad").innerText()).includes("Waiting for data.")); down = false; await s.p.getByRole("button", { name: "Try again" }).click(); ok("Try again reads it", await s.p.getByText("Last read today").waitFor().then(() => true)); await s.c.close();
}
{ // refresh loads saved report, never calls Meta or writes; stale → fresh and failed refresh clear advice.
  const fixture = docs(STATES.stale), { p, c, writes, calls } = await show(390, 844, STATES.stale, { docs: fixture });
  const record = fixture.find(d => d.collection === "ads");
  record.data = good;
  await p.getByRole("button", { name: "Refresh" }).tap();
  await p.getByText("Review a small budget increase.").waitFor();
  ok("refresh reads the new saved report and never writes or invokes a function", !writes.length && !calls.length);
  await c.route(u => u.href.includes("collection=eq.ads"), r => r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: "{}" }));
  await p.getByRole("button", { name: "Refresh" }).tap();
  await p.getByText("Ad data is unavailable.").waitFor();
  ok("failed refresh clears active advice", !await p.getByText("Review a small budget increase.").isVisible() && !writes.length);
  await c.close();
}
{ // missing or duplicate IDs never become writeable tasks, and another device's change is not overwritten
  const fixture = docs({ ...good, fixes: [fix("a", "Task one", "First"), fix("a", "Task duplicate", "Second"), fix("", "Task with no ID", "Third"), fix("z", "Valid task", "Check this")] });
  const { p, c, writes } = await show(320, 640, good, { docs: fixture });
  await p.getByText("Saved tasks · check first").tap();
  ok("invalid checklist IDs are disabled", await p.getByRole("checkbox", { name: "Task one" }).isDisabled() && await p.getByRole("checkbox", { name: "Task duplicate" }).isDisabled() && await p.getByRole("checkbox", { name: "Task with no ID" }).isDisabled());
  fixture.find(d => d.collection === "ads").data.fixes[3].done = at(1);
  await p.getByRole("checkbox", { name: "Valid task" }).tap();
  await p.getByText("That didn’t save. Refresh and try again.").waitFor();
  ok("another device's task change cannot be overwritten", !writes.length);
  await c.close();
}
{ // exact advertised sort, and long names, money and badges at 200% text on a narrow phone.
  const x = { ...good, ads: [ad("1", "Lots of leads", 90, 18), ad("2", "Lower cost per lead with a very long ad name", 20, 6)] };
  const { p, c } = await show(320, 640, x);
  ok("lowest lead cost appears first", (await p.locator(".ad-list .ad-who b").first().innerText()).startsWith("Lower cost"));
  await p.evaluate(() => document.documentElement.style.fontSize = "200%");
  await p.getByText("Saved tasks · check first").tap();
  await p.getByRole("button", { name: "All campaigns" }).tap();
  ok("320px large text with all Ads panels open has no overflow", !(await wide(p)).length, await wide(p));
  const targets = await p.locator(".ad button:visible, .ad summary:visible").evaluateAll(es => es.filter(e => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map(e => e.textContent));
  ok("all enlarged-text controls remain at least 44px", !targets.length, targets);
  await c.close();
}
await b.close(); console.log(failed() ? failed() + " failed" : "all ok"); process.exit(failed() ? 1 : 0);
