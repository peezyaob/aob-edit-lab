// The new Lab at /new/ on a pretend, working copy of the storage (nothing live is read or changed).
// Run `LAB_PORT=5199 npx vite --port 5199`, then `node tests/browser/room.mjs [folder for pictures]`.
// PART=yap (or phone, talk, brain and so on) runs one part, so the parts can run side by side: `tests/browser/room.sh`.
import { b, failed, ok, out, URL0 } from "./lab.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const curl = u => { try { return execFileSync("curl", ["-sfm", "8", "-A", "Mozilla/5.0", u]); } catch { return null; } }, fonts = new Map();
const pad = n => String(n).padStart(2, "0"), ymd = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const post = (id, title, mode, stage, postDate, h, x = {}) => [id, { title, mode, stage, postDate, asks: [], createdAt: new Date(Date.now() - h * 36e5).toISOString(), updatedAt: "", ...x }];
// Made-up answers in the shape the Director's function sends. Never put his real stories here: this repo is public.
const three = (...l) => l.map(([name, note = "", colors = []]) => ({ name, note, colors })), LINES = ids => ids.map((part, i) => ({ part, text: `Line ${i + 1} of a made-up script, long enough to wrap on a phone.`, ...(i === 1 ? { added: ["Line 2 of a made-up script, long enough to wrap on a phone."] } : {}), point: `Point ${i + 1}` }));
const shot1 = (text, line, on, spot, x = {}) => ({ text, line, on, how: "", screen: "", spot, ...x });
const ANSWER = {
  story: { choices: three(["The first card", "A true moment."], ["The empty tank", "A true moment."], ["One small habit", "A true moment."]), lines: [], shots: [] },
  script: { choices: three(["The card didn't break. The balance did."], ["Nobody told me the date that matters."], ["You paid it and your score still dropped."]), lines: LINES(["object", "problem", "turn", "camera", "ask"]), shots: [] },
  hook: { choices: three(["You're paying your card on the wrong day."], ["There are two dates on your bill."], ["Your limit isn't the problem."]), lines: [], shots: [] },
  look: { choices: three(["Dark and gold", "High contrast, rich skin, one gold word a line.", ["#0d090a", "#5a2a1a", "#c98a5a", "#e3c37e"]], ["Soft green", "Cool shadows, small film subtitles.", ["#101a16", "#2f4a3e", "#c9b79a", "#dfe8d8"]], ["Street night", "Deep blue, bright signs.", ["#070b14", "#1d2b4a", "#c08a6a", "#f4e8dc"]]), lines: [], shots: [] },
  shots: { choices: [], lines: [], shots: [shot1("Close-up of the card on the counter", "The card didn't break", "broll", "Kitchen counter", { screen: "DECLINED" }), shot1("Your hands opening the bill", "Nobody told me", "broll", "Kitchen counter"), shot1("Medium shot, eye level, look up slowly", "Here's the date that matters", "camera", "By the window", { how: "Lean in, lower voice" })] } };
const FULL = () => [post("p1", "The night my card got declined", "cinematic", "cut", ymd(1), 5, { work: { cinematic: { at: "shots", brief: "It got declined at the store.", ...ANSWER.script, shots: ANSWER.shots.shots, made: { script: ANSWER.script.choices }, extra: "kept" } } }), post("p2", "Stop closing old cards", "yap", "script", ymd(3), 6, { later: "kept" }), post("p3", "Out the mud", "music", "filmed", ymd(9), 7),
  post("p4", "The two dates on your bill", "yap", "idea", "", 8), post("p5", "What my first denial letter taught me about waiting", "cinematic", "idea", "", 9), post("p6", "Pay it before the statement", "yap", "posted", ymd(-4), 90)];

async function room(w, h, { docs = [], brain = [], hash = "", signedIn = true, db = new Map(docs) } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: w < 900, deviceScaleFactor: out ? 2 : 1 }), touched = new Set(), calls = [], state = { fail: false, off: false, answer: null }, rest = new Map(brain.map(([id, d]) => [id, { collection: "room_brain", data: d }]));
  const of = col => col === "room_posts" ? [...db].map(([id, data]) => ({ id, data })) : [...rest].filter(([, x]) => x.collection === col).map(([id, x]) => ({ id, data: x.data }));
  if (signedIn) await c.addInitScript(() => location.host && localStorage.setItem("sb-fdcaugbezpkwortcfeph-auth-token", JSON.stringify({ access_token: "x.eyJleHAiOjQxMDI0NDQ4MDB9.x", refresh_token: "r", token_type: "bearer", expires_in: 999999, expires_at: 4102444800, user: { id: "u1", aud: "authenticated", email: "test@example.test" } })));
  await c.addInitScript(() => { window.SpeechRecognition = class { start() { window.ear = this; } stop() { this.onend?.(); } abort() {} }; window.hear = t => { const x = [{ transcript: t }]; x.isFinal = true; window.ear.onresult({ results: [x] }); }; });
  await c.route(u => !u.href.startsWith(URL0), async r => {
    const q = r.request(), u = new URL(q.url()), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (q.method() === "OPTIONS") return r.fulfill({ status: 200, headers });
    if (u.protocol === "blob:") return r.continue();
    if (u.host.startsWith("fonts.")) { if (!fonts.has(u.href)) fonts.set(u.href, curl(u.href)); const f = fonts.get(u.href); return f ? r.fulfill({ status: 200, headers, contentType: u.host.includes("googleapis") ? "text/css" : "font/ttf", body: f }) : r.abort(); }
    if (u.host === "media.test") return r.fulfill({ status: 200, headers, contentType: "video/webm", body: readFileSync("app/dev/clip.webm") });
    if (u.pathname.includes("/functions/")) {
      const a = { fn: u.pathname.split("/").pop(), ...JSON.parse(q.postData() || "{}") }; calls.push(a);
      if (a.fn === "room-cut" && !state.off) { if (a.action === "start") { state.cut = { state: "working", says: "Watching your clips", url: "", at: "", note: "", missing: "", ...(state.cut?.url ? { url: state.cut.url } : {}) }; return r.fulfill({ status: 200, headers, json: { ok: true } }); } return r.fulfill({ status: 200, headers, json: { ok: true, ...(state.cut || { state: "none", says: "", url: "", at: "", note: "", missing: "" }) } }); }
      if (state.off) return r.fulfill({ status: 404, headers, json: { message: "none" } });
      const own = state.answer?.(a); if (own) return r.fulfill({ status: own.error ? 502 : 200, headers, json: own });
      if (a.first) return r.fulfill({ status: 200, headers, json: { ok: true, question: "Where were you when it got declined?", choices: [], lines: [], shots: [] } });
      if (a.action === "make") { const m = ANSWER[a.step] || (["film", "clips"].includes(a.step) ? ANSWER.shots : a.step === "script" ? ANSWER.script : ANSWER.look), yap = db.get(a.postId).mode === "yap" && a.step === "script"; return r.fulfill({ status: 200, headers, json: { ok: true, ...m, ...(yap ? { choices: [], lines: LINES(["hook", "point", "proof", "payoff", "ask"]) } : {}), ...(a.swap !== undefined ? { shots: [shot1("An easier shot", "", "broll", "Desk")] } : {}) } }); }
      return r.fulfill({ status: 200, headers, json: { ok: true, learned: [] } });
    }
    if (u.pathname.includes("/rpc/lab_new_upload")) { const d = q.postDataJSON(); state.note = d.p_note; const n = (d.p_exts || [1]).length; return r.fulfill({ status: 200, headers, json: [n > 1 ? { id: "vid1", parts: d.p_exts.map((_, i) => "incoming/vid1/" + i) } : { id: "vid1", path: "incoming/vid1/0" }] }); }
    if (u.pathname.includes("/rpc/lab_finish_upload")) return r.fulfill({ status: 200, headers, json: 100 });
    if (u.pathname.includes("/upload/resumable")) { if (state.refuse) return r.fulfill({ status: 403, headers, body: "no" }); state.sent = (state.sent || 0) + 1; return r.fulfill({ status: 201, headers: { ...headers, "access-control-expose-headers": "*", "Location": "https://fdcaugbezpkwortcfeph.supabase.co/storage/v1/upload/resumable/x" + state.sent, "Upload-Offset": q.headers()["upload-length"] || "0", "Tus-Resumable": "1.0.0" } }); }
    if (!u.pathname.endsWith("/lab_docs")) return r.fulfill({ status: 200, headers, json: {} });
    if (state.fail) return r.fulfill({ status: 500, headers, json: { message: "down" } });
    const g = k => u.searchParams.get(k)?.replace(/^\w+\./, ""), rows = () => of(g("collection"));
    if (q.method() === "POST") { for (const d of [].concat(q.postDataJSON())) { touched.add(d.collection); d.collection === "room_posts" ? db.set(d.id, d.data) : rest.set(d.id, { collection: d.collection, data: d.data }); } return r.fulfill({ status: 201, headers, json: [] }); }
    touched.add(g("collection"));
    if (q.method() === "DELETE") { const l = rows().filter(x => x.id === g("id")); db.delete(g("id")); rest.delete(g("id")); return r.fulfill({ status: 200, headers, json: l }); }
    let l = rows(); if (u.searchParams.get("id")?.startsWith("eq.")) l = l.filter(x => x.id === g("id")); else if (g("id")) l = l.filter(x => x.id > g("id"));
    return r.fulfill({ status: 200, headers, json: q.headers().accept?.includes("object") ? l[0] || null : l });
  });
  const p = await c.newPage(); p.setDefaultTimeout(6000); p.on("pageerror", e => ok("no page errors", false, e.message));
  await p.goto(URL0 + "new/" + hash); await p.waitForSelector("h1:visible"); await p.evaluate(() => document.fonts.ready); return { p, c, db, touched, state, calls, of };
}
const shot = async (p, name) => { if (out) await p.screenshot({ path: `${out}/${name}.png`, fullPage: true }); };
const wide = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const small = p => p.evaluate(() => [...document.querySelectorAll("button,a,textarea,input:not([type=file]):not([type=checkbox])")].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map(e => (e.getAttribute("aria-label") || e.textContent).slice(0, 30) + " " + Math.round(e.getBoundingClientRect().width) + "x" + Math.round(e.getBoundingClientRect().height)));
const part = name => !process.env.PART || process.env.PART.split(",").includes(name);
const until = async (name, f) => { let v; for (let i = 0; i < 40; i++) { v = await f(); if (v) break; await new Promise(r => setTimeout(r, 50)); } ok(name, !!v, v); };

for (const [size, w, h] of [["phone", 390, 844], ["small-phone", 320, 640], ["tablet", 820, 1100], ["computer", 1440, 900]]) {
  if (!part(size)) continue;
  for (const [name, hash] of [["home", "#home"], ["calendar", "#calendar"], ["edit", "#edit/p1"], ["pick", "#edit"], ["talk", "#talk"], ["brain", "#brain"]]) for (const docs of [FULL(), []]) {
    if (!docs.length && name === "edit") continue;
    const { p, c } = await room(w, h, { docs, hash }), kind = docs.length ? "" : "-empty";
    ok(`${size} ${name}${kind}: nothing runs off the side`, await wide(p) <= 0, await wide(p));
    const l = (await small(p)).filter(x => name !== "calendar" || size !== "small-phone" || !/^\w+day,/.test(x)); ok(`${size} ${name}${kind}: everything is big enough to tap`, !l.length, l);
    if (size !== "small-phone" && size !== "tablet") await shot(p, `${size}-${name}${kind}`); await c.close();
  }
}
if (part("yap")) { // A yap from an idea to posted, tapping Next.
  const { p, c, db, touched, state, calls } = await room(390, 844), next = () => p.click(".row.end .gold"), head = t => p.waitForFunction(x => document.querySelector(".step h2")?.textContent === x, t);
  await p.click("text=Yap"); await p.fill("#new-idea", "Why your limit matters"); state.fail = true; await p.click("text=Start >> nth=-1");
  await until("a failed save says so", async () => (await p.textContent(".toast")).includes("didn't save")); ok("and keeps the words", await p.inputValue("#new-idea") === "Why your limit matters");
  await p.reload(); await p.waitForSelector("text=didn't load"); ok("a failed load offers no Save", !await p.$("#new-idea")); state.fail = false; await p.click("text=Try again");
  await p.click("text=Yap"); ok("words survive a reload", await p.inputValue("#new-idea") === "Why your limit matters"); await p.click(".idea .gold");
  await p.waitForSelector(".desk"); const id = [...db.keys()][0], now = () => db.get(id), work = () => now().work?.yap; ok("it saves as an idea with no date", now().stage === "idea" && now().postDate === "" && now().mode === "yap", now());
  ok("six steps", await p.locator(".steps6 button").count() === 6); ok("nothing is written before he asks", !calls.length);
  await p.click(".say .mic"); await p.evaluate(() => hear("I kept missing the date")); await until("talking fills the box", async () => await p.inputValue(".say textarea") === "I kept missing the date"); await p.click(".say .mic");
  await next(); await head("Pick the hook"); await p.waitForSelector(".three button"); await until("the spoken words are saved before it writes", () => work()?.brief === "I kept missing the date"); ok("the first pick is already chosen", await p.getAttribute(".three button", "aria-checked") === "true"); await shot(p, "phone-step-hook");
  await p.click(".three button >> nth=1"); await until("a pick saves", () => work()?.picks.hook === 1);
  await next(); await head("Read it once"); await p.waitForSelector(".lines textarea"); await shot(p, "phone-step-script"); ok("it wrote once a step", calls.length === 2, calls);
  await p.fill(".lines textarea >> nth=1", "My own line."); await p.click("text=Talking points"); await until("own words in the script save", () => work().lines[1].text === "My own line." && work().form === "points");
  await next(); await until("a script moves it to ready", () => now().stage === "script"); await head("Film these"); await p.waitForSelector(".shots li"); await p.click(".shots input >> nth=0"); await until("a shot ticks off", () => work().shots[0].done === true);
  await p.click("text=Swap >> nth=1"); await until("a shot swaps, the rest stay", () => work().shots[1].text === "An easier shot" && work().shots[0].done === true); await p.click("text=Script to read"); ok("the script is there to read", (await p.textContent(".read")).includes("Point 1"));
  await next(); await until("filming moves it along", () => now().stage === "filmed"); await head("Pick the text"); await p.waitForSelector(".swatch"); await shot(p, "phone-step-look");
  state.answer = () => ({ error: "The Director is busy. Try again in a minute." }); await p.click("text=Three more"); await p.waitForSelector("text=The Director is busy"); ok("a failed rewrite keeps what was there", work().made.look.length === 3); state.answer = null;
  await p.fill(".step form input", "All white"); await p.click(".step form >> text=Add"); await until("his own pick wins", () => work().made.look[0].name === "All white" && work().picks.look === 0);
  await next(); await head("Watch the cut"); ok("it says the Director can't cut yet", (await p.textContent(".step")).includes("can't cut in here yet")); await shot(p, "phone-step-watch");
  await p.setInputFiles("input[type=file]", "app/dev/clip.webm"); await p.waitForFunction(() => document.querySelector("video")?.readyState > 0); ok("his own cut plays from the device", true);
  await p.click(".parts >> text=Proof"); await p.fill("#note", "Show the bill"); await p.click(".step form >> text=Add"); await until("a change saves on its part", () => now().asks[0]?.text === "Show the bill" && now().asks[0].part === "proof"); await p.click("text=Remove"); await until("and comes off", () => now().asks.length === 0);
  await p.click("text=Approve it"); await until("approved", () => now().stage === "approved"); await p.click("text=I posted it"); await until("posted", () => now().stage === "posted"); await p.click("text=Undo posted"); await until("a stage can be undone", () => now().stage === "approved");
  await p.reload(); await head("Watch the cut"); await p.click(".steps6 button >> nth=0"); await p.click(".step .modes >> text=Cinematic"); await until("another mode keeps the first one's work", async () => now().mode === "cinematic" && work().lines.length === 5 && (await p.textContent(".steps6")).includes("Mood"));
  await p.click(".steps6 button >> nth=5"); const saved = JSON.stringify(now()); await p.click(".more .danger"); ok("one tap does not delete", db.size === 1); await p.click("text=Tap again to delete"); await until("two taps delete", () => db.size === 0);
  await p.click("text=Undo"); await until("Undo brings it back exactly", () => JSON.stringify(db.get(id)) === saved);
  ok("only its own records are read or saved", [...touched].every(x => ["room_posts", "room_brain", "room_talk"].includes(x)), [...touched]); await c.close();
}
if (part("steps")) { // Cinematic: the opening he picks becomes the first line. The song. And no Director at all.
  const { p, c, db, state, calls } = await room(390, 844, { docs: FULL(), hash: "#edit/p5" }), w = () => db.get("p5").work?.cinematic;
  await p.click("text=Give me ideas"); await p.click(".ideas3 b >> nth=1"); await until("an idea he taps is what it's about, and the title he gave stays", () => w()?.brief === "The empty tank. A true moment." && db.get("p5").title.startsWith("What my first")); await until("and shows in the box", async () => (await p.inputValue(".say textarea")).startsWith("The empty tank")); await shot(p, "phone-step-ideas");
  await p.click(".steps6 button >> nth=1"); await p.waitForSelector(".asked textarea"); ok("the Director asks before it writes", !w().lines?.length && calls.at(-1).first === true); await p.click(".asked .mic"); await p.evaluate(() => hear("I was at the store with my cart full")); await until("his spoken answer saves", () => w().said === "I was at the store with my cart full"); await shot(p, "phone-step-question");
  await p.click("text=Write my script"); await p.waitForSelector(".lines"); ok("a line the Director added is marked", (await p.textContent(".lines .new")).includes("made-up")); await shot(p, "phone-step-own-words"); await p.click(".three button >> nth=2"); await until("the opening is the first line", () => w().lines[0].text === "You paid it and your score still dropped.");
  await p.goto(URL0 + "new/#edit/p3"); await p.waitForSelector(".tick"); await p.click(".tick"); await until("lyrics on screen saves", () => db.get("p3").work?.music?.lyrics === true);
  state.off = true; await p.goto(URL0 + "new/#edit/p2"); await p.click(".steps6 button >> nth=2"); await p.waitForSelector("text=isn't turned on yet"); await p.click("text=Write it myself"); await until("he can write it himself", () => db.get("p2").work?.yap?.lines.length === 5); await c.close();
  { const { p, c, db } = await room(390, 844); await p.click("text=Cinematic"); await p.click(".idea .gold"); await p.click("text=Give me ideas"); await p.click(".ideas3 b >> nth=0"); await until("with no idea at all, one he taps names the video", () => [...db.values()][0]?.title === "The first card"); await c.close(); }
}
if (part("cut")) { // Cinematic: raw clips in, the finished cut out, then a change.
  const { p, c, db, state, calls } = await room(390, 844, { docs: FULL().map(([id, d]) => [id, id === "p1" ? { ...d, stage: "script" } : d]), hash: "#edit/p1" }), now = () => db.get("p1"), w = () => now().work.cinematic, clip = "app/dev/clip.webm", cuts = a => calls.filter(x => x.fn === "room-cut" && x.action === a).length, buf = n => ({ name: n, mimeType: "video/mp4", buffer: readFileSync(clip) });
  await p.waitForSelector(".shots"); await shot(p, "phone-cut-add");
  await p.setInputFiles(".row.end input[type=file]", Array.from({ length: 11 }, (_, i) => buf(`c${i}.mp4`))); await p.waitForSelector("text=Pick up to 10 clips"); ok("nothing was sent", !state.sent);
  state.refuse = true; await p.setInputFiles(".paper input[type=file]", [buf("a.mp4"), buf("b.mp4")]); await p.waitForSelector("text=The upload stopped", { timeout: 30000 }); state.refuse = false; await shot(p, "phone-cut-stopped");
  await p.setInputFiles(".paper input[type=file]", [buf("a.mp4"), buf("b.mp4")]); await until("the clips are on the video", () => w().clips?.id === "vid1" && w().clips.n === 2); ok("the video moves to filmed", now().stage === "filmed"); ok("the upload names its video", state.note === "LAB room p1", state.note); ok("what this page doesn't know stays", w().extra === "kept");
  await p.click(".steps6 button >> nth=5"); await p.waitForSelector("text=Cut my video"); await shot(p, "phone-cut-ready"); ok("no cut is paid for before he taps", cuts("start") === 0);
  await p.click("text=Cut my video"); await p.waitForSelector("text=Watching your clips"); ok("one tap, one cut", cuts("start") === 1); await shot(p, "phone-cut-working");
  await p.reload(); await p.click(".steps6 button >> nth=5"); await p.waitForSelector("text=Watching your clips"); ok("coming back shows it still going, without a second cut", cuts("start") === 1);
  state.cut = { state: "done", says: "", url: "https://media.test/cut.webm", at: new Date().toISOString(), note: "Opened on the card and held your face on the turn.", missing: "A wide shot of the store." }; await p.waitForSelector("video", { timeout: 15000 }); await until("a finished cut moves it along", () => now().stage === "cut"); await p.waitForFunction(() => document.querySelector("video").readyState > 0); await shot(p, "phone-cut-done"); ok("the finished cut can be saved and approved", !!await p.$("text=Save the video") && !!await p.$("text=Approve it"));
  await p.click(".parts >> text=Turn"); await p.fill("#note", "Hold it longer"); await p.click(".step form >> text=Add"); await p.waitForSelector("text=Make these changes"); ok("a change waits for its own tap", cuts("start") === 1); await shot(p, "phone-cut-change"); await p.click("text=Make these changes"); await p.waitForSelector("text=Cutting your video"); ok("then it cuts again", cuts("start") === 2 && !!await p.$("video"));
  state.cut = { ...state.cut, state: "failed", url: "" }; await p.waitForSelector("text=That cut didn't finish", { timeout: 15000 }); ok("a failed cut says so and can be tried again", !!await p.$("text=Cut it again")); ok("nothing runs off the side", await wide(p) <= 0); ok("everything is big enough to tap", !(await small(p)).length, await small(p));
  state.off = true; await p.click("text=Cut it again"); await p.waitForSelector("text=isn't turned on yet"); await c.close();
}
if (part("talk")) { // Talk: say it, get an answer, keep what it learned, make a video from a script.
  const { p, c, db, state, calls, of } = await room(390, 844, { hash: "#talk" }); await p.waitForSelector(".talk form");
  state.answer = a => a.action === "talk" ? { ok: true, reply: "Start with the date.", learned: [{ kind: "story", mode: "", title: "The late bill", text: "He paid a day late.", use: "yes" }], script: "First line.\nSecond line.", title: "The late bill" } : null;
  await p.click(".talk .mic"); await p.evaluate(() => hear("Help me with a script")); await p.waitForFunction(() => document.querySelector(".talk textarea").value); await p.click(".talk form >> text=Send"); await p.waitForSelector("text=Start with the date."); ok("sending stops the mic", await p.getAttribute(".talk .mic", "aria-pressed") === "false" && await p.inputValue(".talk textarea") === ""); ok("it hears what he said", calls[0].messages.at(-1).text === "Help me with a script"); await shot(p, "phone-talking");
  await p.click("text=Remember this"); await until("what it learned is kept", () => of("room_brain")[0]?.data.title === "The late bill"); await p.click("text=Undo"); await until("and undone", () => !of("room_brain").length);
  await p.reload(); await p.waitForSelector("text=Start with the date."); ok("the talk is still there", true); await p.click("text=Make this a video"); await until("a script becomes a video", () => [...db.values()][0]?.work?.yap?.brief.startsWith("First line.")); await p.waitForSelector(".desk");
  state.answer = () => ({ error: "The Director is busy. Try again in a minute." }); await p.goto(URL0 + "new/#talk"); await p.fill(".talk textarea", "One more"); await p.click(".talk form >> text=Send"); await p.waitForSelector("text=The Director is busy"); state.answer = () => ({ ok: true, reply: "Back.", learned: [], script: "", title: "" }); await p.click(".talk ol button >> text=Try again"); await p.waitForSelector("text=Back."); ok("a failed answer doesn't repeat his message", of("room_talk")[0].data.list.filter(r => r.text === "One more").length === 1); await c.close();
}
if (part("brain")) { // Brain: teach from a note, a video and a link, keep or not, and change what it knows.
  const old = ["b1", { kind: "rule", mode: "yap", title: "Hold shots", text: "Hold each shot a while.", use: "yes", createdAt: "2026-12-01T00:00:00Z", from: "kept" }];
  const { p, c, state, calls, of } = await room(390, 844, { hash: "#brain/yap", brain: [old, ["b2", { kind: "story", mode: "", title: "A made-up story", text: "Something happened.", use: "ask", createdAt: "" }]] });
  const rule = { kind: "rule", mode: "yap", title: "Hold shots", text: "Change the angle for each point.", use: "yes" }; state.answer = a => a.fn === "lab-learn" ? { ok: true, needFrames: true, videoUrl: "https://media.test/a.webm", prep: { title: "@someone", text: "Caption" } } : { ok: true, learned: [rule] };
  await p.waitForSelector(".teach"); await p.fill(".teach textarea", "https://www.youtube.com/watch?v=x"); await p.click("text=Teach it"); await p.waitForSelector("text=Instagram and TikTok links only"); ok("a link it can't open costs nothing", !calls.length);
  await p.fill(".teach textarea", "https://www.instagram.com/reel/abc/ I like the pace"); await p.click("text=Teach it"); await p.waitForSelector(".paper >> text=Hold shots", { timeout: 20000 }); const sent = calls.at(-1); ok("a Reel link is watched, with his words", sent.frames.length > 2 && sent.text.includes("I like the pace") && sent.text.includes("Caption"), sent.text); ok("nothing is saved before Keep", of("room_brain").find(x => x.id === "b1").data.text === "Hold each shot a while."); await shot(p, "phone-learned");
  await p.click("text=Keep"); await until("Keep updates the rule it already had", () => of("room_brain").length === 2 && of("room_brain")[0].data.text.startsWith("Change the angle") && of("room_brain")[0].data.from === "kept"); await p.click(".toast >> text=Undo"); await until("Undo puts the old one back", () => of("room_brain").find(x => x.id === "b1").data.text === "Hold each shot a while.");
  await p.setInputFiles(".teach input[type=file]", "app/dev/clip.webm"); await p.click("text=Teach it"); await p.waitForSelector(".paper >> text=Hold shots", { timeout: 20000 }); ok("a video from the device teaches too", calls.at(-1).frames.length > 2); await p.click(".paper >> text=No"); ok("No saves nothing", of("room_brain").length === 2);
  await p.click(".tabs >> text=Stories"); await p.click(".known .open"); await p.click(".known >> text=Not me"); await until("a story can be ruled out", () => of("room_brain").find(x => x.id === "b2").data.use === "no"); await p.fill(".known textarea", "What really happened."); await p.click("h1,.tabs", { position: { x: 2, y: 2 }, force: true }).catch(() => {}); await p.focus(".teach textarea"); await until("and reworded", () => of("room_brain").find(x => x.id === "b2").data.text === "What really happened.");
  state.off = true; await p.fill(".teach textarea", "A new thing that happened to me"); await p.click("text=Teach it"); await p.click("text=Save my words as they are"); await until("words save without the Director", () => of("room_brain").length === 3); await c.close();
}
if (part("calendar")) { // The computer calendar, and a second device.
  const { p, c, db } = await room(1440, 900, { docs: FULL(), hash: "#calendar" });
  await p.click(".ideas button >> nth=0"); await p.click(".cell.today .pick"); await until("computer: idea to day", () => db.get("p4").postDate === ymd(0));
  db.set("p2", { ...db.get("p2"), title: "Changed elsewhere" }); await p.goto(URL0 + "new/#edit/p2"); await p.fill("input[type=date]", ymd(5)); await until("another device's change and unknown fields stay", () => db.get("p2").postDate === ymd(5) && db.get("p2").title === "Changed elsewhere" && db.get("p2").later === "kept");
  await p.focus("input[type=date]"); await p.keyboard.type("02142027"); await until("a typed date saves whole", () => db.get("p2").postDate === "2027-02-14");
  await p.fill("textarea", "A longer title that needs a second line to show all of it"); await p.keyboard.press("Enter"); await until("renaming saves", () => db.get("p2").title.startsWith("A longer title")); ok("a long title shows whole", await p.evaluate(() => { const t = document.querySelector("textarea"); return t.scrollHeight <= t.clientHeight + 1; }));
  await c.close();
}
if (part("signin")) { const { p, c } = await room(390, 844, { signedIn: false }); ok("signed out shows only sign in", !!await p.$("input[type=email]") && !await p.$("nav")); await shot(p, "phone-signin"); await c.close(); }
await b.close(); process.exit(failed() ? 1 : 0);
