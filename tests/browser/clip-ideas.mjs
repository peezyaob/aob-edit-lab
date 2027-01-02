// AI clips suggests a prompt, an edit and effects for the picked video; picking one only fills the form.
// Run: LAB_PORT=5199 node tests/browser/clip-ideas.mjs [folder for screenshots]
import { b, failed, ok, open, out, vid } from "./lab.mjs";
const docs = [vid("v-song", "Test song", { songTitle: "Test song", lengthSec: 100 }), vid("v-plan", "Planned one", { clipPlan: [{ title: "My clip", prompt: "Dim the room slowly.", at: 12.5, seconds: 8, edits: "Hold it.", effects: "Word big on screen." }] })];
for (const w of [390, 320]) {
  const { p, c, writes } = await open(w, 844, { hash: "#brain/spend", docs });
  const source = p.getByLabel("Original footage"), box = p.getByRole("region", { name: "Suggested clips" }), prompt = p.getByPlaceholder(/Push in on me/), notes = p.getByLabel("Edit and effects notes");
  await source.waitFor(); ok("nothing is suggested before a video is picked", !await box.count());
  await source.selectOption("v-song"); ok("a song gets five suggestions", await box.locator(".clip-idea").count() === 5, await box.innerText());
  const bad = await box.locator("button").evaluateAll(l => l.filter(e => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.right > screen.width; }).length);
  ok(`it fits ${w} px`, !bad && await p.evaluate(() => document.documentElement.scrollWidth <= screen.width)); if (out) await p.screenshot({ path: `${out}/ideas-${w}.png`, fullPage: true });
  await box.getByRole("button", { name: "Use City behind me" }).click();
  ok("picking one fills the form and saves nothing", /downtown skyline/.test(await prompt.inputValue()) && await p.getByLabel("Start at (seconds)").inputValue() === "20" && /^Edit: .* Effects: /.test(await notes.inputValue()) && !writes.length, [await prompt.inputValue(), writes]);
  if (out) await p.screenshot({ path: `${out}/picked-${w}.png` });
  await source.selectOption("v-plan"); ok("another video clears it and shows its own plan", await prompt.inputValue() === "" && await box.locator(".clip-idea").count() === 1);
  await box.getByRole("button", { name: "Use My clip" }).click(); await prompt.fill("Dim the room slowly. Add haze."); await notes.fill("Hold it to the end.");
  await p.getByRole("button", { name: "Ask for a price" }).click(); await p.waitForFunction(() => !document.querySelector("textarea[placeholder^='Push in']").value);
  const d = writes.map(x => JSON.parse(x)).map(x => (Array.isArray(x) ? x[0] : x))[0];
  ok("his wording is what gets saved, still unpriced", writes.length === 1 && d.collection === "higgsfield" && d.data.ask.startsWith("Dim the room slowly. Add haze.") && d.data.why === "Hold it to the end." && d.data.startSeconds === 12.5 && d.data.duration === 8 && d.data.status === "suggested" && !("credits" in d.data), d);
  await c.close();
}
// The tools paid in dollars live in the same section: price first, one tap to run, and any change drops the price.
{ const done = [], options = [{ provider: "runway", model: "aleph2", perSec: .28, min: .56, label: "Restyle this shot (Runway Aleph)" }, { provider: "runway", model: "gen4.5", perSec: .12, min: .24, label: "New B-roll from a prompt (Runway Gen-4.5)" }];
  const answer = a => a.action === "fx-prices" ? { ok: true, options, capUsd: 20, spentUsd: 0 } : a.action === "fx-list" ? { ok: true, items: done } : a.action === "fx-quote" ? { ok: true, quoteId: "q" + a.seconds, usd: 1.4, label: "Restyle", capUsd: 20, spentUsd: 0, fitsBudget: true } : a.action === "fx-confirm" ? (done.push({ id: "j1", provider: "runway", model: "aleph2", seconds: 5, start_seconds: 20, prompt: "Made one", quote_usd: 1.4, status: "confirmed" }), { ok: true }) : null;
  const { p, c, writes, calls } = await open(390, 844, { hash: "#video/v-song", docs, answer }), sent = x => calls.filter(a => a.action === x);
  await p.getByRole("link", { name: "Make an AI clip" }).click(); const box = p.getByRole("region", { name: "Suggested clips" }); await box.waitFor();
  ok("the video's page opens AI clips with that video picked", await p.getByLabel("Original footage").inputValue() === "v-song" && await p.evaluate(() => location.hash) === "#brain/spend/v-song");
  await box.getByRole("button", { name: "Use City behind me" }).click(); const tool = p.getByLabel("Make it with"); await p.waitForFunction(() => document.querySelectorAll("option[value^=runway]").length === 2);
  await tool.selectOption("runway/aleph2"); const price = p.getByRole("button", { name: /^Get the price/ });
  ok("the same words carry over, with about what it costs", await price.innerText() === "Get the price (about $1.40)" && !await p.getByRole("button", { name: "Ask for a price" }).count() && /\$0\.00 of \$20\.00 used/.test(await p.locator("main").innerText()));
  await price.click(); const run = p.getByRole("button", { name: "Run it for $1.40" }); await run.waitFor();
  ok("nothing runs on a price, and a restyle keeps the source rules", !sent("fx-confirm").length && /downtown skyline[^]*Required source rules/.test(sent("fx-quote")[0].prompt) && sent("fx-quote")[0].startSeconds === 20, sent("fx-quote"));
  if (out) { await run.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/runway.png` }); }
  await p.getByLabel(/^Length/).fill("7"); ok("changing the length drops the price", !await run.count()); await p.getByLabel(/^Length/).fill("5");
  await price.click(); await run.click(); await p.getByText("Waiting for the worker").waitFor();
  ok("one tap runs it once, at the price shown, and it's listed", sent("fx-confirm").length === 1 && sent("fx-confirm")[0].usd === 1.4 && /Made one/.test(await p.locator(".ai-req").first().innerText()) && !writes.length, [sent("fx-confirm"), writes]);
  await tool.selectOption("runway/gen4.5"); await p.getByLabel("What should the new shot show?").fill("City street at night"); await price.click(); await run.waitFor();
  ok("new B-roll sends only the words", sent("fx-quote").at(-1).prompt === "City street at night" && sent("fx-quote").at(-1).model === "gen4.5"); await c.close();
  const d = await open(390, 844, { hash: "#brain/spend/v-song", docs, answer: a => a.action === "fx-prices" ? { error: "down" } : null }); await d.p.getByText("Runway's prices didn't load").waitFor(); await d.p.getByRole("button", { name: "Use Lights out" }).click();
  ok("without Runway's prices, his credits still work", await d.p.getByRole("button", { name: "Ask for a price" }).isEnabled()); await d.c.close(); }
await b.close(); process.exit(failed() ? 1 : 0);
