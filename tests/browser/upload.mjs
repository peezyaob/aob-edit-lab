// An upload that is cut off: the connection drops, then the page reloads and the phone gives the clips in another order.
// Storage is played by this test and keeps the bytes it was sent. Run: LAB_PORT=5199 node tests/browser/upload.mjs
import { open, ok, failed, vid, b } from "./lab.mjs";
const MB = 1048576, clip = (name, mb) => ({ name, mimeType: "video/quicktime", buffer: Buffer.alloc(mb * MB, name.charCodeAt(4)) });
const store = new Map(), begun = [], finished = []; let down = false, cut = -1, hang = false, asked = 0;
const { p, c, writes, calls } = await open(390, 844, { docs: [vid("video-wait", "Birthday vlog", { stage: "dropped", code: "AB12", upload: null })] });
await c.addInitScript(() => { window.locks = 0; Object.defineProperty(navigator, "wakeLock", { value: { request: async () => { window.locks++; return { released: false, release: async () => { window.locks--; } }; } } }); });
const head = x => ({ "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", "tus-resumable": "1.0.0", ...x });
await c.route("**/rest/v1/rpc/**", r => {
  const q = r.request(), name = q.url().split("/").pop(), a = JSON.parse(q.postData() || "{}"); if (q.method() === "OPTIONS") return r.fulfill({ status: 200, headers: head() });
  if (name === "lab_new_upload_parts") { const id = "up" + begun.length; begun.push(a); return r.fulfill({ status: 200, headers: head(), json: [{ id, path: id, parts: a.p_exts.map((_, i) => `${id}/part-${i + 1}.mov`) }] }); }
  finished.push([name, a]); return r.fulfill({ status: 200, headers: head(), json: 1 });
});
await c.route("**/storage/v1/upload/resumable**", async r => {
  const q = r.request(), m = q.method(), u = q.url(); if (m === "OPTIONS") return r.fulfill({ status: 200, headers: head() });
  if (down) return r.abort(); if (hang) { if (m === "HEAD") asked++; return; }
  const body = q.postDataBuffer() || Buffer.alloc(0);
  if (m === "POST") { const name = Buffer.from(q.headers()["upload-metadata"].match(/objectName ([^,]+)/)[1], "base64").toString(), key = u + "/" + encodeURIComponent(name); store.set(key, { name, size: +q.headers()["upload-length"], got: [body] }); return r.fulfill({ status: 201, headers: head({ location: key, "upload-offset": String(body.length) }) }); }
  const s = store.get(u); let at = s.got.reduce((n, x) => n + x.length, 0);
  if (m === "PATCH") { if (+q.headers()["upload-offset"] !== at) return r.fulfill({ status: 409, headers: head() }); if (cut-- === 0) { down = true; await c.setOffline(true); return r.abort(); } s.got.push(body); at += body.length; return r.fulfill({ status: 204, headers: head({ "upload-offset": String(at) }) }); }
  return r.fulfill({ status: 200, headers: head({ "upload-offset": String(at), "upload-length": String(s.size) }) });
});
const say = t => p.locator(".say", { hasText: t }).first().waitFor({ timeout: 15000 }).then(() => true, () => false), until = async f => { for (let i = 0; i < 100; i++) { if (await f()) return true; await p.waitForTimeout(100); } return false; };
const A = clip("IMG_A.MOV", 14), B = clip("IMG_B.MOV", 8), pick = async l => { await p.waitForSelector(".upload"); await p.locator(".pickbox input").first().setInputFiles(l); };
const go = () => p.getByRole("button", { name: "Upload and let the AI edit" }).click(), order = () => p.locator(".clipQueue > div").evaluateAll(l => l.map(x => x.textContent.match(/IMG_./)[0]).join());
await p.goto("about:blank"); await p.goto(`http://localhost:${process.env.LAB_PORT || 5199}/#upload`);

// What the edit should be like: whole clips unless told otherwise, and a length brings the story timeline with it.
await p.waitForSelector(".edit-wants"); const len = n => p.getByRole("button", { name: n, exact: true }), bar = p.getByLabel("Story timeline with chapter names");
const mine = p.getByLabel("Play my clips in this order"); ok("one clip or none has no order to choose", !await mine.count());
ok("full length and whole clips to start with", await len("Full").getAttribute("aria-pressed") === "true" && await p.getByLabel("Keep my framing, no zoom").isChecked() && !await bar.isChecked());
await len("60 sec").click(); ok("a length turns the timeline on", await bar.isChecked() && await len("60 sec").getAttribute("aria-pressed") === "true");
if (process.env.SHOT) await p.locator(".upload").screenshot({ path: process.env.SHOT });
await p.getByRole("button", { name: /song/i }).first().click(); ok("a music video follows its song, so the choices are gone", !await p.locator(".edit-wants").count()); await p.reload();
await pick([A, B]); ok("the AI places the clips unless told otherwise", !await mine.isChecked() && await p.getByText("The AI places each clip where it fits best.").count() === 1);
await len("60 sec").click(); await p.getByLabel(/What's it about/).fill("Birthday vlog"); cut = 1; await go();
ok("a dropped connection is said, not given up on", await say("carries on by itself")); ok("the screen is kept on", await p.evaluate(() => window.locks) === 1);
const kept = [...store.values()].flatMap(s => s.got).reduce((n, x) => n + x.length, 0); ok("part of both clips had arrived, side by side", store.size === 2 && kept >= 12 * MB && kept < 22 * MB, kept);
down = false; hang = true; await c.setOffline(false); ok("it asks where it stopped, with no tap", await until(() => asked > 0) && await p.getByRole("button", { name: /Working/ }).isVisible());

// The page is lost here. The phone hands the clips over the other way round.
p.on("dialog", d => d.accept()); hang = false; down = true; await p.reload(); down = false; await pick([B, A]);
ok("the clips go back in the first order", await order() === "IMG_A,IMG_B", await order()); ok("and it says so", await say("picks up where it stopped"));
await p.getByLabel(/What's it about/).fill("Birthday vlog"); await go();
ok("it finishes", await until(() => finished.length === 1), finished); ok("one upload, not two", begun.length === 1 && finished[0]?.[1].p_id === "up0", begun.length);
const whole = [...store.values()].map(s => [s.name, Buffer.concat(s.got)]); ok("every byte is right, once", whole.length === 2 && whole[0][1].equals(A.buffer) && whole[1][1].equals(B.buffer), whole.map(x => [x[0], x[1].length]));
const picked = '"editWants":{"seconds":60,"framing":"whole","timeline":true}'; ok("the choices are saved on the card", await until(() => writes.some(w => w?.includes(picked))), writes.map(w => w?.slice(0, 200)));
ok("the receipt shows", await p.getByText("Upload saved").waitFor({ timeout: 40000 }).then(() => true, () => false)); ok("the screen may sleep again", await p.evaluate(() => window.locks) === 0);

// Moving clips by hand is a new edit, so it starts its own upload.
await p.evaluate(() => localStorage.setItem("labup::" + JSON.stringify(["lab_finish_upload_parts", "LAB AB12", [["IMG_A.MOV", 14 * 1048576], ["IMG_B.MOV", 8 * 1048576]]]), JSON.stringify({ id: "old", paths: ["old/1", "old/2"], done: 0, at: Date.now() })));
await p.getByRole("button", { name: "Start another edit" }).click(); await pick([B, A]); await p.getByRole("button", { name: "Move clip 2 earlier" }).click(); ok("moving a clip ticks the box", await mine.isChecked() && await p.getByText("They’ll play in the order below.").count() === 1); await p.getByLabel(/What's it about/).fill("Birthday vlog"); await go();
ok("a hand-made order wins", await until(() => finished.length === 2) && begun.length === 2 && finished[1][1].p_id === "up1", finished);
ok("and that order is saved on the card", await until(() => writes.some(w => w?.includes('"order":"mine"'))), writes.slice(-3).map(w => w?.slice(0, 300)));
await b.close(); process.exit(failed() ? 1 : 0);
