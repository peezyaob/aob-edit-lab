// The pretend Lab shared by the browser tests: signs in and answers every Supabase call here, so nothing live is
// read or changed. `open()` gives a page, the lab_docs writes and the function calls it made. `answer(body, url)`
// can reply to a function call for one test. Needs `npx vite --port 5199` (or LAB_PORT).
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const { chromium } = createRequire(import.meta.url)("playwright");
export const PORT = process.env.LAB_PORT || 5199, URL0 = `http://localhost:${PORT}/`;
export const out = process.argv[2];
const clip = readFileSync("app/dev/clip.webm"); let bad = 0;
export const failed = () => bad;
export const ok = (n, pass, got) => { console.log(`${pass ? "ok  " : "FAIL"} ${n}${pass ? "" : "  got " + JSON.stringify(got)}`); if (!pass) bad++; };
// The brand fonts, when this machine can reach them, so widths match a phone's.
const fontCache = process.env.LAB_FONT_CACHE;
if (fontCache) mkdirSync(fontCache, { recursive: true });
const fonts = new Map(), curl = u => {
  const key = fontCache && fontCache + "/" + createHash("sha256").update(u).digest("hex");
  if (key) try { return readFileSync(key); } catch { /* fetch on first use */ }
  const data = execFileSync("curl", ["-sfm", "8", "-A", "Mozilla/5.0", u]);
  if (key) writeFileSync(key, data);
  return data;
}, css = readFileSync("app/index.html", "utf8").match(/https:\/\/fonts\.googleapis\.com\/css2[^"]+/)[0];
try { const t = curl(css); fonts.set(css, t); for (const u of new Set(String(t).match(/https:[^)]+/g))) fonts.set(u, curl(u)); } catch { console.log("note: brand fonts not reachable, using fallbacks"); }
export const now = Date.now(), ago = h => new Date(now - h * 36e5).toISOString(), LINK = "https://media.test/";
const adsThrough = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.parse(ago(2)));
const adsDay = offset => new Date(Date.parse(adsThrough + "T00:00:00Z") + offset * 864e5).toISOString().slice(0, 10);
export const plan = { status: "ready", versions: ["Signature", "Viral", "Cinematic"].map(name => ({ name, why: "Test plan" })), recommended: 0 };
export const vid = (id, title, x, h = 5) => ({ collection: "videos", id, data: { title, source: "business", upload: { id: "up-" + id, done: true, name: "a.mov" }, createdAt: ago(h + 9), updatedAt: ago(h), ...x } });
export const DOCS = [
  vid("video-aaaa", "Your credit is your street rep", { scriptId: "script-0", stage: "review", turn: "you", directorStatus: "ready", directorPlan: plan, link: LINK + "a.mp4" }, 1),
  vid("video-bbbb", "Stop paying collections first", { directorStatus: "analyzing" }, 2), vid("video-cccc", "What 30% utilization really does to a score that was already hurting", { stage: "variants", link: LINK + "b.mp4", variants: [{ name: "Signature" }] }, 90),
  vid("video-dddd", "Three letters to send this week", { directorStatus: "needs_retry" }, 100), vid("video-eeee", "Late payments", { stage: "posted", link: LINK + "c.mp4", debrief: { views: 1200, saves: 40, shares: 12, follows: 9, at: ago(60) } }, 200), vid("video-ffff", "Business credit from zero", { upload: { done: false } }, 20),
  ...["The myth about closing cards", "Pay before the statement date"].map((title, i) => ({ collection: "scripts", id: "script-" + i, data: { title, status: "new", hook: "Aye, check my Peez.", body: ["Line one.", "Line two."], topic: "Credit", createdAt: ago(i + 3), approved: i === 1 } })),
  { collection: "carousels", id: "car-aaaa", data: { title: "5 letters", createdAt: ago(5), versions: [{ label: "A", slides: [], caption: "Hi" }, { label: "B", slides: [] }] } },
  { collection: "inbox", id: "msg-aaaa", data: { title: "Two scripts are ready", from: "Don", at: ago(2), lines: ["Both are under 40 seconds."] } },
  { collection: "ads", id: "current", data: { at: ago(2), through: adsThrough, spans: [{ from: adsDay(-5), to: adsDay(-3), spent: 60, leads: 6 }, { from: adsDay(-2), to: adsThrough, spent: 40, leads: 0 }], sales: { count: 1, money: 100, allTime: 2, allTimeMoney: 200 },
    campaigns: [{ name: "Spring leads", on: true, kind: "leads", budget: 15, spent: 100, shown: 2000, taps: 50, results: 6 }, { name: "Old leads", on: false, kind: "leads", budget: 15, spent: 200, shown: 3000, taps: null, results: 6 }, { name: "Chats", on: false, kind: "messages", budget: 5, spent: 30, shown: 900, taps: 9, results: 0 }],
    ads: [{ id: "1", name: "Blue door", set: "Set one", on: true, spent: 40, shown: 900, leads: 4 }, { id: "2", name: "Long letter", set: "Set one", on: true, spent: 55, shown: 1000, leads: 0 }, { id: "3", name: "Desk", set: "Set two", on: true, spent: 5, shown: 100, leads: 0 }], fixes: [{ id: "a", title: "Try a new picture", why: "The old one stopped working.", by: "2026-05-20", done: "" }] } },
  { collection: "ideas", id: "idea-1", data: { text: "Why landlords check your score", status: "new", createdAt: ago(6) } },
  { collection: "broll", id: "br-1", data: { desc: "Desk, typing", lengthSec: 6 } }, { collection: "vault", id: "va-1", data: { title: "Old one" } },
  { collection: "profile", id: "goal", data: { label: "0 to 20K followers", days: 90, postsPerWeek: 4, startDate: new Date(now - 12 * 864e5).toISOString().slice(0, 10) } },
  { collection: "profile", id: "style", data: { rules: [{ label: "Captions", value: "Three words at most", group: "Captions" }] } }, { collection: "profile", id: "keywords", data: { list: [{ keyword: "LETTER", freebie: "Dispute letter" }] } },
  { collection: "calendar", id: "current", data: { upcoming: [{ at: new Date(now + 2 * 864e5).toISOString(), title: "Letters", job: "trust" }], updatedAt: ago(4) } }, { collection: "health", id: "don", data: { ok: true, at: ago(3) } },
];
export const b = await chromium.launch({ executablePath: process.env.LAB_CHROMIUM_PATH || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
export async function open(w, h, { hash = "", motion = "reduce", docs = DOCS, answer, clock, persistWrites = false } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, reducedMotion: motion }), writes = [], calls = [];
  await c.addInitScript(() => location.host && localStorage.setItem("sb-fdcaugbezpkwortcfeph-auth-token", JSON.stringify({ access_token: "x.eyJleHAiOjQxMDI0NDQ4MDB9.x", refresh_token: "r", token_type: "bearer", expires_in: 999999, expires_at: 4102444800, user: { id: "u1", aud: "authenticated", email: "test@example.test" } })));
  await c.route(u => !u.href.startsWith(URL0), async r => {
    const q = r.request(), u = new URL(q.url()), head = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" }, json = x => r.fulfill({ status: 200, headers: head, contentType: "application/json", body: JSON.stringify(x) });
    if (q.method() === "OPTIONS") return r.fulfill({ status: 200, headers: head });
    if (u.host.startsWith("fonts.")) { const f = fonts.get(u.href) || fonts.get(decodeURIComponent(u.href)); return f ? r.fulfill({ status: 200, headers: head, contentType: u.host.includes("googleapis") ? "text/css" : "font/ttf", body: f }) : r.abort(); }
    if (u.host === "media.test") return r.fulfill({ status: 200, headers: head, contentType: "video/webm", body: clip });
    if (u.pathname.endsWith("/lab_docs")) {
      if (q.method() !== "GET") {
        writes.push(q.postData());
        if (persistWrites && q.method() === "POST") {
          const body = JSON.parse(q.postData()), rows = Array.isArray(body) ? body : [body];
          for (const next of rows) { const i = docs.findIndex(d => d.collection === next.collection && d.id === next.id); if (i < 0) docs.push(next); else docs[i] = next; }
        }
        return json([]);
      }
      const g = k => u.searchParams.get(k), col = g("collection")?.slice(3), id = g("id"); let l = docs.filter(d => d.collection === col);
      if (id?.startsWith("eq.")) { l = l.filter(d => d.id === id.slice(3)); return json(q.headers().accept?.includes("object") ? l[0] || null : l); } if (id?.startsWith("gt.")) l = l.filter(d => d.id > id.slice(3));
      return json(l);
    }
    if (u.pathname.includes("/functions/")) { const a = JSON.parse(q.postData() || "{}"); calls.push(a); const own = answer?.(a, u); if (own) return json(own); return json(a.action === "source-url" ? { ok: true, sourceUrl: LINK + "src.mp4" } : a.action === "render-status" ? { ok: true, renders: plan.versions.map((v, i) => ({ id: "job-" + i, version_index: i, version_name: v.name, status: "completed", output_url: LINK + "a.mp4" })) } : { ok: true }); }
    if (u.pathname.includes("/auth/")) return json({ id: "u1", aud: "authenticated" });
    if (u.pathname.includes("/rest/")) return json([]);
    return r.abort();
  });
  const p = await c.newPage(); if (clock) await p.clock.setFixedTime(clock); p.on("pageerror", e => ok("no page errors", false, e.message)); await p.goto(URL0 + hash); await p.waitForSelector(".dockbar"); return { p, c, writes, calls };
}
/** Where every screen from before the five places lives now (Creator Vault). A test may name a screen by its old name:
 *  if a screen were ever lost, the click here would fail. */
const DOCKS = { Home: "Home", Projects: "Create", Assets: "Library", Intelligence: "Brain" };
const PARTS = { Videos: ["Create", "Projects"], Scripts: ["Create", "Scripts"], "Post kit": ["Create", "Post kit"], Carousels: ["Create", "Carousels"], Designs: ["Create", "Designs"], Templates: ["Create", "Templates"], Calendar: ["Calendar", "Posting plan"], "Calendar tab": ["Calendar", "Calendar"],
  Brand: ["Brain", "Voice and preferences"], Library: ["Library", "Footage"], Effects: ["Library", "Effects"], Sounds: ["Library", "Sounds"], Favorites: ["Library", "Favorites"], Presets: ["Library", "Presets"], Fonts: ["Library", "Fonts"], "This device": ["Library", "This device"],
  Decisions: ["Brain", "Decisions"], Results: ["Brain", "Growth"], Team: ["Brain", "Team"], "AI clips": ["Brain", "AI clips"], Health: ["Brain", "Health"] };
export const tab = (p, n) => p.locator(".dockbar .tab", { hasText: new RegExp(`^${DOCKS[n] || n}$`) }), dock = (p, n) => tab(p, n).click();
export async function part(p, n) {
  const [place, name] = PARTS[n] || [null, n], at = p.locator(".parts button", { hasText: new RegExp(`^${name}(\\d+\\+?)?$`) });
  if (place && await tab(p, place).getAttribute("aria-current") !== "page" || !await at.count()) await dock(p, place);
  await at.click();
  if (n === "Library") { await p.locator(".lib-more > summary").click(); await p.locator(".lib-more .sec, .lib-more section, .lib-more details").first().waitFor(); } // the old Library is behind this line
  if (n === "Effects") await p.getByRole("button", { name: "The Director's" }).click(); // next to the 100 Reel effects
}
/** The New button, which opens the Create sheet. */
export const make = async p => { if (!await p.locator(".page-top .make").count()) { const back = p.getByRole("button", { name: /^All (videos|projects)$/ }); if (await back.count()) await back.first().click(); await dock(p, "Create"); } await p.locator(".page-top .make").click(); };
/** The one way a new video starts: Upload my clips, from the Create sheet. */
export const toNew = async p => { await make(p); await p.locator(".make-sheet").getByRole("button", { name: /^Upload my clips/ }).click(); await p.locator(".new-video").waitFor(); };
/** DOCS with one more project, which an upload can fill. */
export const WAITS = [...DOCS, vid("video-wait", "Birthday vlog", { stage: "dropped", code: "AB12", upload: null }, 300)];
/** The older upload screen, for a project that already waits for its footage. */
export const toUpload = async (p, title = "Birthday vlog") => { if (!await p.locator(".dockbar").count()) await p.getByRole("button", { name: /Back/ }).first().click(); await part(p, "Videos"); await p.locator(".poster, .board-col").first().waitFor(); if (!await p.locator(".poster").count()) await p.getByRole("button", { name: "Gallery" }).click(); await p.locator(".poster", { hasText: title }).first().click(); await p.locator(".ph", { hasText: "Capture" }).click(); await p.getByRole("button", { name: "Upload footage" }).first().click(); await p.locator(".upload").first().waitFor(); };
/** The other styles sit behind one line on the project page. */
export const openStyles = p => p.locator(".other-styles").evaluate(d => { d.open = true; });
/** The to-do box on Home sits behind one line. */
export const openTodos = p => p.locator(".vh-today details").evaluate(d => { d.open = true; });
