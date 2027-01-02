// Library, Effects: one list with every effect, each one seen moving. Run: node tests/browser/effects.mjs [folder for screenshots] (needs `npx vite --port 5199`)
import { b, dock, failed, ok, open, out, part } from "./lab.mjs";
for (const [w, h] of [[320, 640], [390, 844], [1440, 900]]) {
  const { p, writes, calls } = await open(w, h, { motion: "no-preference" }), bad = []; p.on("pageerror", e => bad.push(e.message));
  await dock(p, "Assets"); await part(p, "Effects"); await p.locator(".fxr-screen video").waitFor(); await p.waitForTimeout(900);
  const name = () => p.locator(".fxr-name h3").textContent(), tab = n => p.locator(".fxr-bar .lib-tabs button", { hasText: n }).click(), tiles = () => p.locator(".fxr-list li").count(), video = () => p.evaluate(() => { const v = document.querySelector(".fxr-screen video"); return v && { at: v.currentTime, paused: v.paused, wide: v.videoWidth }; });
  const v = await video(); ok(`${w}: the first opener plays by itself`, await name() === "Highlight bar" && v.at > 0.2 && !v.paused && v.wide > 300, v);
  const r = await p.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll(".fxr button, .fxr input")].map(e => { const q = e.getBoundingClientRect(); return [e.textContent, q.width, q.height]; }).filter(x => x[1] && (x[1] < 43.5 || x[2] < 43.5)) })); ok(`${w}: it fits, 44px targets`, r.wide <= 0 && !r.small.length, r);
  const counts = {}; for (const n of ["Openers", "Zooms and camera", "Transitions", "Light and color", "Frames", "Words", "Graphics", "Color looks", "Director's mix"]) { await tab(n); counts[n] = await tiles(); }
  ok(`${w}: every effect is in the one list`, Object.values(counts).reduce((a, c) => a + c, 0) === 169, counts);
  await tab("Zooms and camera"); await p.locator(".fxr-list li", { hasText: "Vertigo" }).locator("button").click(); ok(`${w}: one the editor adds says so`, await p.locator(".fxr-auto").count() === 1 && await p.locator(".fxr-use").count() === 0);
  await p.locator(".fxr-list li", { hasText: "Tilt" }).first().locator("button").click(); ok(`${w}: one of the 100 is drawn live and can go on a video`, await p.locator(".fxr-screen canvas").count() === 1 && await p.locator(".fxr-use").count() === 1); if (out) await p.screenshot({ path: `${out}/effects-${w}.png` });
  await p.getByLabel("Find an effect").fill("whip"); ok(`${w}: search finds by name`, await tiles() >= 3, await tiles()); await p.getByRole("button", { name: "Play them all" }).click();
  const seen = new Set(); for (let i = 0; i < 24; i++) { seen.add(await name()); await p.waitForTimeout(100); } ok(`${w}: Play them all goes from one to the next`, seen.size >= 3, [...seen]);
  await tab("Transitions"); await p.getByRole("button", { name: "Play them all" }).click(); await p.waitForTimeout(w === 390 ? 9500 : 300); if (w === 390) ok(`${w}: and from a clip to the next one`, await name() !== "Glitch cut", await name());
  await p.getByRole("button", { name: "Stop", exact: true }).last().click(); const stopped = await name(); await p.waitForTimeout(w === 390 ? 4600 : 200); ok(`${w}: Stop stops`, await name() === stopped, [stopped, await name()]);
  await p.locator(".fxr-info .fav").click(); await tab("Saved"); ok(`${w}: a saved one is under Saved`, await tiles() === 1); ok(`${w}: nothing was saved to the Lab or asked of the AI`, !writes.length && !calls.some(c => !["render-status", "source-url", "saved-plan", "fx-list", "fx-prices"].includes(c.action)) && !bad.length, [writes, calls.map(c => c.action), bad]);
  await p.context().close();
}
await b.close(); console.log(failed() ? `${failed()} failed` : "all ok"); process.exit(failed() ? 1 : 0);
