// A sign-in ended somewhere else (signing out in the main AOB app ends it on every device) must bring back the sign-in
// screen, not "Can't reach the renders". Run: LAB_PORT=5199 node tests/browser/session.mjs [folder for screenshots]
import { b, failed, ok, open, out } from "./lab.mjs";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "X-Total-Count, Link, X-Supabase-Api-Version" };
// Saved data keeps loading; the functions refuse the pass; `user` is what the sign-in service then says about it.
async function refused(user) {
  const { p, c } = await open(390, 844); let asked = 0;
  await c.route(/\/functions\/v1\//, r => r.request().method() === "OPTIONS" ? r.fallback() : r.fulfill({ status: 401, headers: cors, contentType: "application/json", body: '{"error":"Session is not valid"}' }));
  await c.route(/\/auth\/v1\/user/, r => { if (r.request().method() === "OPTIONS") return r.fallback(); asked++; return user(r); });
  await p.locator(".dockbar").getByText("Projects", { exact: true }).click({ timeout: 4000 }).catch(() => {}); // the sign-in screen may already be up
  await p.getByText("Your credit is your street rep").first().click({ timeout: 4000 }).catch(() => {});
  return { p, c, asked: () => asked };
}
{ const { p, c, asked } = await refused(r => r.fulfill({ status: 403, headers: { ...cors, "x-supabase-api-version": "2024-01-01" }, contentType: "application/json", body: '{"code":"session_not_found","message":"Session from session_id claim in JWT does not exist"}' }));
  await p.getByRole("button", { name: "Sign in", exact: true }).waitFor({ timeout: 8000 }).catch(() => {});
  ok("an ended sign-in shows the sign-in screen", await p.getByRole("button", { name: "Sign in", exact: true }).isVisible(), await p.locator("body").innerText());
  ok("and says why", (await p.locator("body").innerText()).includes("You were signed out"), await p.locator("body").innerText()); ok("it was asked about", asked() > 0, asked());
  ok("the dead sign-in is gone from this device", await p.evaluate(() => !localStorage.getItem("sb-fdcaugbezpkwortcfeph-auth-token")));
  if (out) await p.screenshot({ path: out + "/signed-out.png" }); await c.close(); }
for (const [name, user] of [["a good sign-in", r => r.fulfill({ status: 200, headers: cors, contentType: "application/json", body: '{"id":"u1","aud":"authenticated"}' })], ["a lost connection", r => r.abort()]]) {
  const { p, c, asked } = await refused(user); await p.waitForTimeout(2500);
  ok(name + " is left alone", asked() > 0 && await p.getByText("reach the renders").count() > 0 && !await p.getByRole("button", { name: "Sign in", exact: true }).count(), asked()); await c.close(); }
await b.close(); process.exit(failed() ? 1 : 0);
