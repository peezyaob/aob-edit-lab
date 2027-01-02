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
await b.close(); process.exit(failed() ? 1 : 0);
