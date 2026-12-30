// Creator Vault hook browsing and bank, against the existing pretend storage only.
// LAB_PORT=5199 node tests/browser/vault-hooks.mjs [folder for screenshots]
import { b, failed, ok, open, out, ago } from "./lab.mjs";

const choices = ["Sample: What changed when I tried this?", "Sample: Start with the simplest habit.", "Sample: My first attempt was different."];
const source = { collection: "room_posts", id: "sample-hook-source", data: { title: "Sample project", mode: "yap", stage: "script", postDate: "", asks: [], createdAt: ago(2), updatedAt: ago(1), work: { yap: { at: "hook", made: { hook: choices.map(name => ({ name, note: "", colors: [] })) } } } } };
const saved = { collection: "room_hooks", id: "sample-saved", data: { text: "Sample saved opening", type: "story", from: "Sample project", post: "", createdAt: ago(1), updatedAt: ago(1) } };

for (const [w, h] of [[320, 640], [390, 844], [1440, 900]]) {
  const { p, c, calls, writes } = await open(w, h, { hash: "#create/hooks", docs: [source, saved] });
  await p.waitForSelector(".hb-quote");
  ok(w + " shows the existing first suggestion", await p.locator(".hb-quote").textContent() === choices[0]);
  ok(w + " explains the real source", (await p.locator(".hb-fit").textContent()).includes(source.data.title));
  ok(w + " bank shows the existing saved hook", (await p.locator(".hb-list").textContent()).includes(saved.data.text));
  ok(w + " fits the viewport", await p.evaluate(() => document.documentElement.scrollWidth <= screen.width));
  const small = await p.locator(".hb-studio").evaluate(el => Array.from(el.querySelectorAll("a,button,input,select")).filter(x => { const r = x.getBoundingClientRect(); return r.width && (r.width < 43.5 || r.height < 43.5); }).map(x => x.getAttribute("aria-label") || x.textContent));
  ok(w + " has tap-size controls", small.length === 0, small);
  await p.getByRole("button", { name: "Next hook" }).click();
  ok("next hook", await p.locator(".hb-quote").textContent() === choices[1]);
  await p.getByRole("button", { name: "Previous hook" }).click();
  ok("previous hook", await p.locator(".hb-quote").textContent() === choices[0]);
  // Touch-style pointer events exercise the same swipe path without a real touch device.
  await p.locator(".hb-deck-body").dispatchEvent("pointerdown", { pointerType: "touch", clientX: 190, clientY: 100 });
  await p.locator(".hb-deck-body").dispatchEvent("pointerup", { pointerType: "touch", clientX: 75, clientY: 100 });
  ok("swipe moves to next hook", await p.locator(".hb-quote").textContent() === choices[1]);
  await p.getByRole("button", { name: "Skip", exact: true }).click();
  ok("skip moves forward", await p.locator(".hb-quote").textContent() === choices[2]);
  ok("browse and skip do not save or call AI", !writes.length && !calls.length);
  await p.getByRole("button", { name: "Review skipped hooks" }).click();
  ok("skipped hook can be found again", (await p.locator(".hb-deck-top").textContent()).includes("of 3"));
  await p.getByRole("searchbox", { name: "Search your hooks" }).fill("not in the bank");
  ok("bank search shows no match", await p.getByText("No hook matches.", { exact: true }).isVisible());
  await p.getByRole("searchbox", { name: "Search your hooks" }).fill("");
  if (out && w !== 320) await p.screenshot({ path: out + "/vault-hooks-" + w + ".png", fullPage: true });
  if (w === 390) {
    await p.getByRole("button", { name: "Save hook" }).click();
    await p.waitForFunction(() => !document.querySelector(".hb-save-controls .gold")?.disabled);
    // The shared test store doesn't persist writes; verify the request, not a fake saved state.
    const posted = writes.flatMap(s => { try { return [].concat(JSON.parse(s)); } catch { return []; } });
    ok("save uses the existing hook collection and selected words", posted.some(x => x.collection === "room_hooks" && x.data?.text === choices[2]), posted);
    ok("saving a hook does not request AI", !calls.length);
  }
  await c.close();
}
const { p, c } = await open(390, 844, { hash: "#create/hooks", docs: [] });
await p.waitForSelector(".hb-deck-empty");
ok("empty bank has no manufactured suggestion", await p.getByText("No new hooks yet", { exact: true }).isVisible() && await p.getByText("No hooks saved yet.", { exact: true }).isVisible() && await p.locator(".hb-quote").count() === 0);
if (out) await p.screenshot({ path: out + "/vault-hooks-empty.png", fullPage: true });
await c.close();
await b.close();
process.exit(failed() ? 1 : 0);
