// Accessibility and motion audit of every screen outside the editor, on the pretend Lab in lab.mjs. It measures:
// text contrast against the real pixels behind it, text under 12px, 44px targets, names, heading order, visible focus,
// dialogs (focus kept in, Escape, focus returned), 200% text, landscape, and what keeps moving.
// Usage: node tests/browser/a11y.mjs [screens|dialogs|motion]   (needs `npx vite --port 5199`, or LAB_PORT)
import { readdirSync, readFileSync } from "node:fs";
import { b, failed, ok, open, URL0, dock, make, part, toNew, toUpload, WAITS } from "./lab.mjs";
const only = process.argv[2] || "", run = n => !only || only === n;

const sheet = (p, n) => p.locator(".make-sheet").getByRole("button", { name: n }).click();
const settle = p => p.waitForFunction(() => !document.querySelector(".skel") && !/^Loading/m.test(document.querySelector(".screen")?.innerText || ""), null, { timeout: 6000 }).catch(() => 0).then(() => p.waitForTimeout(120));
const at = (d, s) => async p => { await dock(p, d); if (s) await part(p, s); };
const project = async p => { await at("Projects", "Videos")(p); if (!await p.locator(".poster").count()) await p.getByRole("button", { name: "Gallery" }).click(); await p.locator(".poster").first().click(); await p.waitForSelector(".review #watch"); await p.evaluate(() => document.querySelectorAll(".review details").forEach(d => { d.open = true; })); await p.waitForTimeout(250); };
const phase = i => async p => { await project(p); await p.locator(".ph").nth(i).click(); await p.waitForTimeout(150); };
const SCREENS = [["Home", at("Home")], ["Videos", at("Projects", "Videos")], ["Pipeline", async p => { await at("Projects", "Videos")(p); await p.getByRole("button", { name: "Pipeline" }).click(); }], ["Scripts", at("Projects", "Scripts")],
  ["Script open", async p => { await at("Projects", "Scripts")(p); await p.locator(".script-head").first().click(); await p.waitForTimeout(300); }], ["Post kit", at("Projects", "Post kit")], ["Sounds", at("Assets", "Sounds")], ["Carousels", at("Projects", "Carousels")], ["Designs", at("Projects", "Designs")], ["Favorites", at("Assets", "Favorites")], ["Templates", at("Assets", "Templates")], ["Presets", async p => { await p.evaluate(() => localStorage.setItem("studio.color.looks.v1", JSON.stringify([{ id: "c", name: "Gold hour", fx: { color: { contrast: 0.3 } } }]))); await at("Assets", "Presets")(p); await p.getByRole("button", { name: "Rename color look Gold hour" }).waitFor(); }], ["Fonts", at("Assets", "Fonts")], ["Calendar", at("Projects", "Calendar")], ["Brand", at("Assets", "Brand")], ["Library", at("Assets", "Library")], ["Effects", at("Assets", "Effects")], ["This device", at("Assets", "This device")],
  ["Decisions", at("Intelligence", "Decisions")], ["Results", at("Intelligence", "Results")], ["Team", at("Intelligence", "Team")], ["AI clips", at("Intelligence", "AI clips")], ["Health", at("Intelligence", "Health")],
  ["Director", at("Create", "Director")], ["Hook bank", at("Create", "Hook bank")], ["Month", at("Calendar", "Calendar tab")], ["Film day", at("Calendar", "Film day")], ["Footage", at("Library", "Footage")], ["My brain", at("Brain", "My brain")], ["Ads", at("Brain", "Ads")], ["What works", at("Brain", "What works")], ["Niche research", at("Brain", "Niche research")], ["Color", at("Brain", "Color")],
  ["Ask", async p => { await at("Home")(p); await p.getByRole("button", { name: "Search your Lab" }).click(); await p.waitForSelector(".ask-tries"); await p.locator("#lab-q").fill("street"); }], ["Project", project], ["Project, publish", phase(4)],
  ["Campaign", async p => { await phase(5)(p); await p.getByRole("button", { name: "Make a campaign" }).click(); await p.waitForTimeout(500); }],
  ["New video", async p => { await toNew(p); await p.waitForTimeout(200); }], ["Upload", async p => { await toUpload(p); await p.waitForTimeout(200); }], ["Design", async p => { await make(p); await sheet(p, /^Design/); await p.getByRole("heading", { name: "Design studio" }).waitFor(); }],
  ["Script writer", async p => { await make(p); await sheet(p, /^Script/); await p.locator(".create details[open]").waitFor(); }], ["Brand open", async p => { await at("Assets", "Brand")(p); await p.locator(".brand-open").first().click(); await p.waitForTimeout(300); }],
  ["Prepare to post", async p => { await project(p); await p.getByRole("button", { name: /^Post it/ }).click(); await p.waitForTimeout(400); }]];
const DIALOGS = [["Create", async p => { await make(p); }], ["Start a project", async p => { await make(p); await sheet(p, /^Start a project/); await p.locator("dialog.sp").waitFor(); }],
  ["Review theater", async p => { await project(p); await p.getByRole("button", { name: "Full-screen review" }).first().click(); await p.locator("dialog.rt").waitFor({ timeout: 3000 }); }],
  ["Teleprompter", async p => { await at("Projects", "Scripts")(p); await p.locator(".screen").getByRole("button", { name: /Teleprompter/i }).first().click(); await p.locator(".tp").waitFor({ timeout: 3000 }); }]];

/** Runs in the page: every visible text run with its color and box, and the simple rules. `root` limits it to a dialog. */
const scan = root => {
  const top = document.querySelector(root), texts = [], small = [], targets = [], unnamed = [], heads = [], vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const label = e => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).join(".") : ""} "${(e.textContent || e.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 28)}"`;
  const hiddenText = e => { for (let q = e; q && q !== document.body; q = q.parentElement) { const s = getComputedStyle(q); if (s.clipPath === "inset(50%)" || s.clip === "rect(0px, 0px, 0px, 0px)") return true; } return false; };
  const alpha = e => { let a = 1; for (let q = e; q; q = q.parentElement) a *= +getComputedStyle(q).opacity; return a; }, off = e => !!e.closest(":disabled,[aria-disabled=true],[aria-hidden=true]");
  const walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement; if (!n.data.trim() || /^(STYLE|SCRIPT|OPTION|VIDEO)$/.test(e.tagName) || !vis(e) || hiddenText(e)) continue;
    const s = getComputedStyle(e), px = parseFloat(s.fontSize), g = document.createRange(); g.selectNodeContents(n); if (px < 12) small.push(px + "px " + label(e));
    if (off(e)) continue; const clip = e.closest(".parts,.rail,.library-filters,.chips.scroll,.st-tabs,.board")?.getBoundingClientRect(), boxes = [...g.getClientRects()].filter(r => r.width > 1 && (!clip || (r.left > clip.left + 14 && r.right < clip.right - 22))).slice(0, 4).map(r => [r.x + scrollX, r.y + scrollY, r.width, r.height]);
    if (boxes.length) texts.push({ who: label(e), color: s.color, a: alpha(e), big: px >= 24 || (px >= 18.66 && +s.fontWeight >= 700), boxes });
  }
  for (const e of top.querySelectorAll("input,textarea")) if (vis(e) && e.placeholder && !e.value && !off(e)) { const s = getComputedStyle(e, "::placeholder"), r = e.getBoundingClientRect(); texts.push({ who: "placeholder " + label(e), color: s.color, a: alpha(e) * +s.opacity, big: false, boxes: [[r.x + scrollX + 14, r.y + scrollY + 12, Math.min(120, r.width - 28), 18]] }); }
  for (const e of top.querySelectorAll("button,a[href],input,select,textarea,summary,[role=button],[role=tab],[tabindex='0']")) {
    if (e.type === "file" || e.type === "hidden" || !vis(e) || hiddenText(e)) continue; const hit = /checkbox|radio/.test(e.type) ? e.closest("label") || e : e, r = hit.getBoundingClientRect(), inText = (e.tagName === "A" || e.classList.contains("link")) && e.parentElement.closest("p,li") && e.parentElement.textContent.trim().length > e.textContent.trim().length + 8;
    if (!inText && (r.height < 43.5 || r.width < 43.5)) targets.push(`${Math.round(r.width)}x${Math.round(r.height)} ${label(e)}`);
    const by = (e.getAttribute("aria-labelledby") || "").split(" ").map(i => document.getElementById(i)?.textContent || "").join(""), name = e.getAttribute("aria-label") || by || [...e.labels || []].map(l => l.textContent).join("") || (/INPUT|SELECT|TEXTAREA/.test(e.tagName) ? "" : e.textContent + [...e.querySelectorAll("img")].map(i => i.alt).join("")) || e.title;
    if (!name.trim()) unnamed.push(label(e)); if (e.tabIndex > 0) unnamed.push("tabindex above 0 " + label(e));
  }
  for (const e of top.querySelectorAll(".ph span,.dockbar span,.btn,.chip,.seg button,.parts button")) if (vis(e) && !hiddenText(e) && getComputedStyle(e).overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1) targets.push("name cut short " + label(e));
  for (const i of top.querySelectorAll("img:not([alt])")) unnamed.push("no alt " + label(i));
  // (The script writer shows a sentence as it is typed; announcing each letter would be worse.)
  let last = 0; for (const h of top.querySelectorAll("h1,h2,h3,h4,h5,h6")) { if (!h.checkVisibility() || h.closest("dialog:not([open])")) continue; const l = +h.tagName[1]; if (last ? l > last + 1 : l > 2) heads.push(`h${last || "none"} then ${label(h)}`); last = l; }
  if (root === "body" && document.querySelectorAll("h1").length !== 1) heads.push(document.querySelectorAll("h1").length + " h1");
  const ids = [...document.querySelectorAll("[id]")].map(e => e.id), twice = ids.filter((x, i) => ids.indexOf(x) !== i); if (twice.length) unnamed.push("same id twice " + twice.slice(0, 3));
  for (const e of top.querySelectorAll(".say:not(.create .say)")) if (vis(e) && !e.closest("[role=status],[role=alert],[aria-live]")) unnamed.push("not announced " + label(e));
  return { texts, small, targets, unnamed, heads, w: document.documentElement.scrollWidth, h: Math.max(document.documentElement.scrollHeight, innerHeight) };
};
// Contrast: the same screen is pictured with its text made invisible, and each text box is compared with the pixels there.
const eye = await (await b.newContext()).newPage(), HIDE = "*,*:before,*:after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;caret-color:transparent!important}*::placeholder{color:transparent!important}";
async function contrast(p, texts, full) {
  // A picture of the window alone starts where the page is scrolled to; the boxes are measured from the top of the page.
  if (!full) { const [sx, sy] = await p.evaluate(() => [scrollX, scrollY]); texts = texts.map(t => ({ ...t, boxes: t.boxes.map(([x, y, w, h]) => [x - sx, y - sy, w, h]) })); }
  const tag = await p.addStyleTag({ content: HIDE }); await p.waitForTimeout(30); const png = await p.screenshot({ fullPage: full, scale: "css" }); await tag.evaluate(e => e.remove());
  return eye.evaluate(async ([src, list]) => {
    const im = new Image(); im.src = src; await im.decode(); const c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0);
    const lum = ([r, gg, bb]) => { const f = v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(r) + .7152 * f(gg) + .0722 * f(bb); }, bad = [];
    for (const t of list) {
      const m = t.color.match(/[\d.]+/g).map(Number), a = (m[3] ?? 1) * t.a, seen = [];
      for (const [x, y, w, h] of t.boxes) { const X = Math.max(0, Math.round(x)), Y = Math.max(0, Math.round(y)), W = Math.min(im.width - X, Math.round(w)), H = Math.min(im.height - Y, Math.round(h)); if (W < 1 || H < 1) continue; const d = g.getImageData(X, Y, W, H).data;
        for (let i = 0; i < 48; i++) { const k = 4 * (Math.floor((i % 12 + .5) / 12 * W) + W * Math.floor((Math.floor(i / 12) + .5) / 4 * H)), bg = [d[k], d[k + 1], d[k + 2]], fg = bg.map((v, j) => m[j] * a + v * (1 - a)), [l, s] = [lum(fg), lum(bg)].sort((p, q) => q - p); seen.push((l + .05) / (s + .05)); } }
      if (!seen.length) continue; seen.sort((p, q) => p - q); const low = seen[Math.floor(seen.length * .1)], need = t.big ? 3 : 4.5; if (low < need - .02) bad.push(`${low.toFixed(2)} of ${need} ${t.who}`);
    }
    return bad;
  }, ["data:image/png;base64," + png.toString("base64"), texts]);
}
/** 200% text: every size on the screen doubled, the way the phone's own text size does it. */
const doubled = root => {
  const top = document.querySelector(root), all = [...top.querySelectorAll("*")].filter(e => !e.closest("svg,video")), was = all.map(e => parseFloat(getComputedStyle(e).fontSize)); all.forEach((e, i) => e.style.setProperty("font-size", was[i] * 2 + "px", "important"));
  const cut = [], walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement; if (!n.data.trim() || /^(STYLE|OPTION|SELECT|TEXTAREA)$/.test(e.tagName) || e.closest("[aria-hidden=true]") || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(); if (r.width < 2) continue;
    for (let q = e; q && q !== document.documentElement; q = q.parentElement) { const s = getComputedStyle(q); if (s.position === "fixed" && q !== e) break; if (s.clipPath === "inset(50%)" || s.clip === "rect(0px, 0px, 0px, 0px)") break; const b = q.getBoundingClientRect(), x = /hidden|clip/.test(s.overflowX), y = /hidden|clip/.test(s.overflowY); if (/auto|scroll/.test(s.overflowX + s.overflowY)) break;
      if (s.textOverflow === "ellipsis" || +s.webkitLineClamp) break; if ((x && r.right > b.right + 2) || (y && r.bottom > b.bottom + 4)) { cut.push(`${q.className || q.tagName}: "${n.data.trim().slice(0, 28)}"`); break; } }
  }
  const over = document.documentElement.scrollWidth - screen.width, wide = over > 1 ? [...top.querySelectorAll("*")].filter(e => { for (let q = e.parentElement; q; q = q.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(q).overflowX)) return false; return e.getBoundingClientRect().right > screen.width + 1; }).slice(-3).map(e => `${e.tagName}.${e.className}`) : [];
  all.forEach(e => e.style.removeProperty("font-size")); return { cut: [...new Set(cut)], over: over > 1 ? [over + "px too wide", ...wide] : [] };
};
/** Tabs through and checks that each stop shows a ring, is on screen, and comes after the one before it. */
async function tabs(p, most, inside) {
  const bad = []; let last = null, stops = 0;
  for (let i = 0; i < most; i++) {
    await p.keyboard.press("Tab");
    const r = await p.evaluate(inside => { const e = document.activeElement; if (!e || e === document.body) return { none: true }; const s = getComputedStyle(e), q = e.getBoundingClientRect(), ringOf = x => { const c = getComputedStyle(x); return c.outlineStyle !== "none" && parseFloat(c.outlineWidth) >= 2; }, ring = ringOf(e) || (e.parentElement && ringOf(e.parentElement)), who = `${e.tagName.toLowerCase()}.${e.className} "${(e.getAttribute("aria-label") || e.textContent).trim().slice(0, 24)}"`;
      const x = Math.min(innerWidth - 2, Math.max(1, q.x + q.width / 2)), y = q.y + Math.min(q.height / 2, 30), hit = document.elementFromPoint(x, y), under = q.width > 2 && hit && !e.contains(hit) && !hit.contains(e) && !e.closest(".dockbar");
      const before = window.__at && window.__at.isConnected && !!(window.__at.compareDocumentPosition(e) & 2) && !window.__at.contains(e); window.__at = e; return { who, ring, under, before, own: e.type === "date" || e.tagName === "VIDEO", out: inside ? !e.closest(inside) : false, size: q.width }; }, inside);
    if (r.none) { last = null; if (!inside && stops) break; continue; } stops++;
    if (!r.ring && r.size > 2 && !r.own) bad.push("no ring " + r.who); if (r.under) bad.push("covered " + r.who); if (r.out) bad.push("left the dialog " + r.who); if (r.before && last && !inside) bad.push("jumps back to " + r.who); last = r.who;
  }
  return { bad: [...new Set(bad)], stops };
}
const say = (n, l) => ok(n, !l.length, l.length > 14 && !process.env.ALL ? [...l.slice(0, 14), `and ${l.length - 14} more`] : l), found = { contrast: [], small: [], targets: [], unnamed: [], heads: [], big: [], ring: [] };
const put = (k, w, n, l) => { for (const x of new Set(l)) { const y = `${n}: ${x}`; if (!found[k].some(z => z.endsWith(y))) found[k].push(`${w} ${y}`); } };
async function fresh(w, h, o) { const x = await open(w, h, { docs: WAITS, ...o }); await x.p.addStyleTag({ content: "video{background:#000!important}" }); return x; }

if (run("screens")) {
  const lane = async (w, h, list) => { const { p, c } = await fresh(w, h, {});
    for (const [n, go] of list) { try {
      if (!await p.locator(".dockbar").count()) { await p.goto("about:blank"); await p.goto(URL0); await p.waitForSelector(".dockbar"); } await go(p); await settle(p); await p.evaluate(() => scrollTo(0, 0));
      const r = await p.evaluate(scan, "body"); put("small", w, n, r.small); put("targets", w, n, r.targets); put("unnamed", w, n, r.unnamed); put("heads", w, n, r.heads);
      // The dock floats over the page, so it is pictured by itself and the page without it.
      const inDock = t => /dockbar|\bmake\b/.test(t.who), dockTexts = n === "Home" ? await p.evaluate(scan, ".dockbar") : null; if (dockTexts) put("contrast", w, "Dock", await contrast(p, dockTexts.texts, false));
      const no = await p.addStyleTag({ content: ".dockbar{visibility:hidden!important}" }), page = await p.evaluate(scan, "body"); put("contrast", w, n, await contrast(p, page.texts.filter(t => !inDock(t)), true)); await no.evaluate(e => e.remove());
      if (w === 390) { const t = await p.evaluate(doubled, "body"); put("big", w, n, [...t.cut, ...t.over]); const f = await tabs(p, 16); put("ring", w, n, f.bad); if (!f.stops) put("ring", w, n, ["nothing takes focus"]); }
      if (await p.locator(".ask-lab").count()) await p.getByRole("button", { name: "Search your Lab" }).click();
    } catch (e) { put("unnamed", w, n, ["did not run: " + e.message.slice(0, 160)]); } } await c.close(); };
  const half = SCREENS.length / 2; await Promise.all([lane(320, 568, SCREENS.slice(0, half)), lane(320, 568, SCREENS.slice(half)), lane(390, 844, SCREENS.slice(0, half)), lane(390, 844, SCREENS.slice(half))]);
  // These screens previously widened the page at larger text sizes. Check the narrower and wider phone widths too.
  const reflow = SCREENS.filter(([n]) => ["Home", "Color", "Ask"].includes(n));
  const widths = [[320, 568], [375, 667], [430, 932]];
  await Promise.all(widths.map(async ([w, h]) => {
    const { p, c } = await fresh(w, h, {});
    try {
      for (const [n, go] of reflow) {
        await go(p); await settle(p); await p.evaluate(() => scrollTo(0, 0));
        const t = await p.evaluate(doubled, "body"); put("big", w, n, [...t.cut, ...t.over]);
        if (await p.locator(".ask-lab").count()) await p.getByRole("button", { name: "Search your Lab" }).click();
      }
    } finally { await c.close(); }
  }));
  say("text contrast is 4.5 to 1, or 3 to 1 for large text", found.contrast); say("no text under 12px", found.small); say("everything to tap is 44px and shows its whole name", found.targets); say("every control has a name, and messages are announced", found.unnamed); say("headings go in order, with one h1", found.heads); say("200% text: nothing is cut off or too wide", found.big); say("keyboard: every stop shows a ring, uncovered, in order", found.ring);
}
if (run("dialogs")) {
  for (const k in found) found[k] = [];
  for (const [w, h] of [[320, 568], [390, 844], [844, 390]]) for (const [n, go] of DIALOGS) { const { p, c } = await fresh(w, h, {}); try {
    await go(p); await p.waitForTimeout(200); const root = await p.locator("dialog[open]").count() ? "dialog[open]" : "[role=dialog]", box = await p.locator(root).boundingBox(), r = await p.evaluate(scan, root);
    put("small", w, n, r.small); put("targets", w, n, r.targets); put("unnamed", w, n, r.unnamed); put("heads", w, n, r.heads.filter(x => !/none/.test(x))); if (w < 844) put("contrast", w, n, await contrast(p, r.texts.filter(t => t.boxes.every(x => x[1] - 0 >= 0 && x[1] + x[3] <= h)), false));
    put("big", w, n, box.x < -1 || box.y < -1 || box.x + box.width > w + 1 || box.y + box.height > h + 1 ? ["does not fit " + JSON.stringify(box)] : []);
    if (w === 390) { const t = await p.evaluate(doubled, root); put("big", w, n, [...t.cut, ...t.over]); }
    if (w === 390) { const f = await tabs(p, 24, root); put("ring", w, n, f.bad); await p.keyboard.press("Escape"); await p.waitForTimeout(450); if (await p.locator(root).count()) put("ring", w, n, ["Escape did not close it"]); else if (await p.evaluate(() => document.activeElement === document.body)) put("ring", w, n, ["focus is lost after closing"]); }
  } catch (e) { put("unnamed", w, n, ["did not run: " + e.message.slice(0, 200)]); } await c.close(); }
  say("dialogs: contrast", found.contrast); say("dialogs: no text under 12px", found.small); say("dialogs: 44px targets", found.targets); say("dialogs: names", found.unnamed); say("dialogs: headings", found.heads); say("dialogs: they fit, also sideways and at 200% text", found.big); say("dialogs: focus stays in, Escape closes, focus comes back", found.ring);
  // Sideways: every screen fits the width and its last line can be scrolled clear of the dock.
  const { p, c } = await fresh(844, 390, {}), side = []; for (const [n, go] of SCREENS.slice(0, 16)) { await go(p); await settle(p); const r = await p.evaluate(() => { scrollTo(0, 1e6); const l = [...document.querySelectorAll(".screen :is(p,button,input,li,h2,h3)")].filter(e => e.checkVisibility() && e.getBoundingClientRect().height > 1), low = Math.max(...l.map(e => e.getBoundingClientRect().bottom)); return { over: document.documentElement.scrollWidth - screen.width, gap: document.querySelector(".dockbar").getBoundingClientRect().top - low }; }); if (r.over > 0 || r.gap < 0) side.push([n, r]); await p.evaluate(() => scrollTo(0, 0)); } say("sideways phone: every screen fits and clears the dock", side); await c.close();
}
if (run("motion")) {
  const css = ["app/src/styles.css", "app/src/theme.css", "app/src/access.css", "app/src/motion.css", ...readdirSync("app/src/screens").filter(f => /\.css$/.test(f) && !/^(editor|directorRail)/.test(f)).map(f => "app/src/screens/" + f)].map(f => [f.split("/").pop(), readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")]);
  const moves = css.flatMap(([f, t]) => [...t.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].flatMap(m => [...m[2].matchAll(/([a-z-]+)\s*:/g)].map(x => x[1]).filter(x => !/^(opacity|transform|scale|translate|rotate|animation-timing-function)$/.test(x)).map(x => `${f} ${m[1]} moves ${x}`)));
  say("animations only move transform and opacity", [...new Set(moves)]);
  say("full-height boxes use dvh", css.flatMap(([f, t]) => [...t.matchAll(/[^{};]*height:[^;}]*?\b(100|9\d)vh/g)].map(m => f + " " + m[0].trim())));
  const { p, c } = await fresh(390, 844, { motion: "no-preference" }), wrong = [], blur = []; await p.waitForTimeout(2200);
  const live = () => p.evaluate(() => { const seen = e => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0 && e.checkVisibility(); }, on = document.getAnimations().filter(a => a.playState === "running" && a.effect?.getComputedTiming().iterations === Infinity); return { off: on.filter(a => a.effect.target && !seen(a.effect.target)).map(a => `${a.animationName} on ${a.effect.target.className || a.effect.target.parentElement?.className}`), on: on.length, blur: [...document.querySelectorAll("body *")].filter(e => { const s = getComputedStyle(e); return seen(e) && ((s.backdropFilter && s.backdropFilter !== "none") || /blur/.test(s.filter)); }).map(e => e.className) }; });
  for (const [n, go] of SCREENS) { if (!await p.locator(".dockbar").count()) { await p.goto("about:blank"); await p.goto(URL0); await p.waitForSelector(".dockbar"); } await go(p); await settle(p); await p.waitForTimeout(500); for (const y of [0, 1e6]) { await p.evaluate(y => scrollTo(0, y), y); await p.waitForTimeout(120); const r = await live(); if (r.off.length) wrong.push(`${n}: ${r.off[0]}`); if (r.on > 6) wrong.push(`${n}: ${r.on} at once`); if (r.blur.length > 1) blur.push(`${n}: ${r.blur}`); } if (await p.locator(".ask-lab").count()) await p.getByRole("button", { name: "Search your Lab" }).click(); }
  say("nothing keeps moving off screen", [...new Set(wrong)]); say("one blurred layer at most on a screen", [...new Set(blur)]); await c.close();
  { // a sheet pulled down closes like Escape, a short pull springs back, and a scrolled sheet only scrolls
    const { p, c } = await fresh(390, 844, { motion: "no-preference" }), cdp = await c.newCDPSession(p), drag = async (from, by) => { const at = y => [{ x: 200, y }]; await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) }); for (let i = 1; i <= 8; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + by * i / 8) }); await p.waitForTimeout(30); } await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await p.waitForTimeout(500); };
    await p.waitForTimeout(1900); await make(p); await p.waitForTimeout(450); const top = (await p.locator(".make-sheet").boundingBox()).y + 30;
    await drag(top, 60); const back = await p.locator(".make-sheet").evaluate(e => e.getBoundingClientRect().bottom - innerHeight); ok("a short pull springs back", Math.abs(back) < 2, back); await drag(top, 260); ok("a long pull closes the sheet and focus returns", !await p.locator(".make-sheet").count() && await p.evaluate(() => document.activeElement.className) === "make"); await c.close();
  }
  { // a second finger, or words not saved yet, never leaves the sheet half way or takes the words
    const { p, c } = await fresh(390, 844, { motion: "no-preference" }), cdp = await c.newCDPSession(p), touch = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints }), at = () => p.locator(".make-sheet").evaluate(e => Math.round(e.getBoundingClientRect().bottom - innerHeight));
    await p.waitForTimeout(1900); await make(p); await p.waitForTimeout(450); const y = (await p.locator(".make-sheet").boundingBox()).y + 30;
    const pull = async to => { await touch("touchStart", { x: 200, y, id: 0 }); for (let i = 1; i <= 6; i++) { await touch("touchMove", { x: 200, y: y + to * i / 6, id: 0 }); await p.waitForTimeout(25); } };
    await pull(80); await touch("touchStart", { x: 200, y: y + 80, id: 0 }, { x: 260, y: y + 80, id: 1 }); await touch("touchEnd"); await p.waitForTimeout(400); const two = await at(); ok("a second finger puts the sheet back", Math.abs(two) < 2, two);
    await p.locator("#make-idea").fill("words not saved"); await pull(300); await touch("touchEnd"); await p.waitForTimeout(500); ok("a pull never throws away typed words", await p.locator("#make-idea").count() === 1 && await p.locator("#make-idea").inputValue() === "words not saved" && Math.abs(await at()) < 2); await c.close();
  }
  { // good news shows once, when a render that was running is done
    let step = 0; const rows = s => ({ ok: true, renders: [{ id: "j", version_index: 0, version_name: "Signature", status: s, stage: s, attempts: 1, output_url: s === "completed" ? "https://media.test/a.mp4" : null }] });
    const { p, c } = await open(390, 844, { answer: a => a.action === "render-status" ? rows(step ? "completed" : "rendering") : null }); await p.clock.install(); await p.reload(); await p.waitForSelector(".dockbar"); await project(p); const early = await p.locator(".say.done").count(); step = 1; await p.clock.runFor(16000); await p.locator(".say.done").waitFor({ timeout: 3000 }).catch(() => 0);
    ok("a render that finishes says so, once", !early && await p.locator(".say.done").count() === 1 && (await p.locator(".say.done").innerText()).includes("Signature finished rendering"), [early]); await c.close();
  }
  const q = await fresh(390, 844, {}); await make(q.p); await q.p.waitForTimeout(50); ok("reduced motion: nothing moves", await q.p.evaluate(() => document.getAnimations().length) === 0); await q.c.close();
}
await b.close(); console.log(failed() ? failed() + " failed" : "all passed"); process.exit(failed() ? 1 : 0);
