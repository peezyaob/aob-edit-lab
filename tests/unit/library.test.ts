// Project types, archiving, briefs, favorites and saved looks. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP_FONTS, briefLines, flipFavorite, isArchived, isCompleted, isFavorite, readFavorites, readLooks, stillOn, typeOf, VIDEO_FONTS, withBrief, clientCard, fillFrom, forBrand, putListBack, madeFor, retype, withoutBrief, withoutFilled } from "../../app/src/lib/library.ts";
import { blank } from "../../app/src/lib/brands.ts";
import { NOTE_MAX, referencesOf } from "../../app/src/lib/project.ts";

test("a type comes from the card, and a picked one wins", () => {
  assert.equal(typeOf({ id: "a" }), "video"); assert.equal(typeOf({ id: "a", songTitle: "X" }), "music"); assert.equal(typeOf({ id: "a", songTitle: "X", projectType: "commercial" }), "commercial");
  assert.equal(typeOf({ id: "a", projectType: "film" }), "video"); assert.equal(typeOf({ id: "a", kind: "yap" }), "video");
});
test("archived and completed read only what is there", () => {
  assert.equal(isArchived({ id: "a" }), false); assert.equal(isArchived({ id: "a", archivedAt: "" }), false); assert.equal(isArchived({ id: "a", archivedAt: "2026-01-01" }), true);
  assert.equal(isCompleted({ id: "a", stage: "variants" }), false); assert.equal(isCompleted({ id: "a", stage: "variants", pickedVariant: "Viral" }), true); assert.equal(isCompleted({ id: "a", stage: "posted" }), true);
});
test("archiving names everything that goes on", () => {
  const now = Date.parse("2026-05-01T12:00:00Z"), idle = { label: "Waiting for footage", group: "footage" }, soon = [{ title: "late PAYMENTS!", at: "2026-05-03T18:00:00Z" }, { title: "Late payments", at: "2026-04-01T18:00:00Z" }, null];
  assert.deepEqual(stillOn({ id: "a", title: "Other" }, idle, [], soon, now), []); assert.deepEqual(stillOn({ id: "a", title: "" }, idle, [], [{ title: "", at: "2026-05-03T18:00:00Z" }], now), []);
  assert.match(stillOn({ id: "a", title: "Late payments" }, idle, [], soon, now).join(), /May 3/);
  assert.match(stillOn({ id: "a", postDate: "2026-05-04" }, idle, [], [], now).join(), /planned post date, May 4.*nothing posts from it/); for (const postDate of ["2026-04-20", "soon", 5, ""]) assert.deepEqual(stillOn({ id: "a", postDate }, idle, [], [], now), []); assert.deepEqual(stillOn({ id: "a", stage: "posted", postDate: "2026-05-04" }, idle, [], [], now), []);
  assert.match(stillOn({ id: "a", stage: "variants", pickedVariant: "V" }, { label: "Picked", group: "done" }, [], "odd", now).join(), /still posts/);
  assert.deepEqual(stillOn({ id: "a" }, { label: "Ready to post", group: "needs" }, [{ what: "Pick the version to post" }], null, now), ["It still waits for you: pick the version to post."]);
  assert.deepEqual(stillOn({ id: "a" }, { label: "Review the cuts", group: "needs" }, [], null, now), ["It still waits for you: review the cuts."]); assert.equal(stillOn({ id: "a" }, { label: "Cut", group: "working" }, [], null, now).length, 1);
});
test("a brief keeps every word, for Peezy and for the Editor", () => {
  const long = "Results vary. ".repeat(40).trim(), lines = briefLines("commercial", { offer: " Free  review ", audience: "", cta: "Text PEEZ", disclaimers: "Not legal advice.\n\n" + long });
  assert.deepEqual(lines.slice(0, 3), ["Offer: Free review", "Call to action: Text PEEZ", "Disclaimer: Not legal advice."]); assert.deepEqual(briefLines("podcast", { guests: " ", topics: "Credit", clips: "5" }), ["Topics: Credit", "Clips wanted: 5"]);
  const b = withBrief({}, "commercial", lines, "1"), notes = b.notes as { t: number; text: string }[]; assert.deepEqual(referencesOf(b.references).map(r => r.note), lines);
  assert.ok(notes.every(n => n.t === 0 && n.text.length <= NOTE_MAX && n.text.startsWith("Commercial brief. "))); assert.ok(notes.map(n => n.text.slice(18)).join(" ").includes(long));
  assert.deepEqual(withBrief({}, "podcast", []), {});
});
test("a brief lands on top of what the card has, once", () => {
  const card = { references: ["odd", { link: "https://a.test" }], notes: [{ t: 3, text: "Louder" }] }, one = withBrief(card, "podcast", ["Topics: Credit"], "1"), two = withBrief(one, "podcast", ["Topics: Credit"], "2");
  assert.equal(one.references?.length, 3); assert.deepEqual((one.notes as { text: string }[]).map(n => n.text), ["Podcast brief. Topics: Credit", "Louder"]); assert.deepEqual(two, one);
});
test("favorites flip, and odd saved ones are skipped", () => {
  const f = { kind: "effect" as const, id: "slam", name: "Slam" }, on = flipFavorite([], f, 5); assert.deepEqual(on, [{ ...f, at: 5 }]); assert.equal(isFavorite(on, "effect", "slam"), true); assert.equal(isFavorite(on, "design", "slam"), false); assert.deepEqual(flipFavorite(on, f), []);
  assert.deepEqual(readFavorites(JSON.stringify([...on, null, { kind: "lut", id: "x" }, { kind: "file" }])), on); for (const bad of [null, "", "{", "{}", "5"]) assert.deepEqual(readFavorites(bad), []);
});
test("a saved look always has usable colors and fonts", () => {
  const [l] = readLooks(JSON.stringify([{ id: "a", name: "Night", at: 1, look: { brand: "aob", palette: { bg: "#123", text: "red" }, title: "comic" } }, { id: "b" }, { look: { palette: {} } }]));
  assert.deepEqual([l.look.palette.bg, l.look.palette.text, l.look.title, l.look.body, l.look.handle], ["#112233", "#FFFFFF", "display", "body", ""]); assert.equal(readLooks(JSON.stringify([{ id: "b" }])).length, 0);
});
test("the font list matches what is really loaded and drawn", () => {
  const page = readFileSync("app/index.html", "utf8"), compose = readFileSync("app/src/lib/compose.ts", "utf8"), video = readFileSync("scripts/director_recipe.py", "utf8"), image = readFileSync("worker/Dockerfile", "utf8");
  for (const f of APP_FONTS) { const family = /"([^"]+)"/.exec(f.css)![1]; assert.ok(page.includes(family.replace(/ /g, "+")), family); assert.equal(f.where.some(w => w.includes("editor")), compose.includes(f.css), f.name); }
  assert.deepEqual([...new Set([...video.matchAll(/Style: \w+,([^,]+),/g)].map(m => m[1]))].sort(), VIDEO_FONTS.map(f => f.name)); assert.ok(image.includes("fonts-dejavu-core"));
});
test("design looks and color looks are kept apart on the phone", () => {
  const kept = (f: string) => [...readFileSync(new URL(`../../app/src/lib/${f}`, import.meta.url), "utf8").matchAll(/"(studio\.[\w.]+)"/g)].map(m => m[1]);
  const a = kept("library.ts"), b = kept("color.ts");
  assert.ok(a.includes("studio.looks.v1") && b.includes("studio.color.looks.v1")); assert.deepEqual(a.filter(k => b.includes(k)), []);
});

const AOB = { ...blank("aob", "AOB Capital Group"), audience: "Everyday people", cta: "Text PEEZ", disclaimers: "Results vary.\nNot legal advice." }, BAKERY = { ...blank("b1", "Corner Bakery"), cta: "Order by noon", disclaimers: "While stocks last." }, says = (l: unknown) => (l as { note?: string; text?: string }[]).map(x => x.note || x.text);
test("picking another client refills only what Peezy hasn't typed", () => {
  assert.deepEqual(retype({}, AOB, BAKERY), {}); assert.deepEqual(retype({ offer: "Free loaf", cta: "Text PEEZ", audience: " " }, AOB, BAKERY), { offer: "Free loaf" }, "a brand's own words count as not typed");
  assert.deepEqual(retype({ cta: "Come by today", audience: "Neighbors" }, AOB, BAKERY), { cta: "Come by today", audience: "Neighbors" });
  assert.equal(retype({ disclaimers: "Results vary.\nNot legal advice.\nOne per person." }, AOB, BAKERY).disclaimers, "While stocks last.\nOne per person.", "added lines stay, the last client's go"); assert.deepEqual(fillFrom(BAKERY), { audience: "", cta: "Order by noon", disclaimers: "While stocks last." });
});
test("changing a commercial's client swaps the brand's lines and keeps the typed ones", () => {
  const lines = briefLines("commercial", { offer: "Free review", ...fillFrom(AOB) }), other = { references: [{ link: "https://example.test", at: "0" }], notes: [{ t: 3, text: "Cut this pause" }] }, card = { ...other, brandId: "aob" }, old = { ...card, ...withBrief(card, "commercial", lines, "1", AOB) };
  const r = forBrand(old, BAKERY, [AOB, BAKERY], "2"), got = r.patch as { references: unknown[]; notes: unknown[]; brandId: string };
  assert.equal(got.brandId, "b1"); assert.deepEqual(says(got.references), [undefined, "Offer: Free review", "Client: Corner Bakery", "Call to action: Order by noon", "Disclaimer: While stocks last."]); assert.ok(says(got.notes).includes("Cut this pause")); assert.doesNotMatch(JSON.stringify(got), /PEEZ|Results vary|Everyday/); assert.deepEqual(r.kept, ["Offer"], "an offer is always typed, so it is named");
  assert.deepEqual(clientCard({ projectType: "commercial", ...got }), { id: "b1", name: "Corner Bakery" }); assert.equal(clientCard({ projectType: "commercial" }), null); assert.equal(clientCard({ projectType: "commercial", brandId: "b1" })!.name, "");
  const back = forBrand({ ...old, ...got }, AOB, [AOB, BAKERY], "3").patch; assert.deepEqual(says(back.references).sort(), says(old.references).sort(), "and back again"); assert.doesNotMatch(JSON.stringify(back), /Bakery|noon/);
  const typed = withBrief({}, "commercial", ["Call to action: Come by today"], "1", AOB), k = forBrand({ ...typed, brandId: "aob" }, BAKERY, [AOB, BAKERY], "2"); assert.deepEqual(k.kept, ["Call to action"]); assert.ok(!says(k.patch.references).includes("Call to action: Order by noon"));
  const before = { ...withBrief({}, "commercial", lines, "1") }; assert.doesNotMatch(JSON.stringify(forBrand(before, BAKERY, [AOB, BAKERY], "2").patch), /PEEZ|Results vary/, "a card from before lines carried their brand"); assert.deepEqual(says(withoutBrief(old).references), [undefined]); assert.deepEqual(says(withoutBrief(old).notes), ["Cut this pause"]);
  const tagged = forBrand(before, AOB, [AOB, BAKERY], "2"); assert.deepEqual(tagged.kept, ["Offer"], "the same brand's own words are not called typed"); assert.doesNotMatch(JSON.stringify(forBrand({ ...before, ...tagged.patch }, BAKERY, [AOB, BAKERY], "3").patch), /PEEZ|Results vary/, "and they go with the next change");
  assert.deepEqual(says(withoutFilled(old).references), [undefined, "Offer: Free review"]); assert.equal(madeFor(before), "aob", "a commercial's brief stays AOB's after its type changed"); assert.equal(madeFor({ projectType: "commercial" }), "aob"); assert.equal(madeFor({ brandId: "b1" }), "b1"); assert.equal(madeFor({ notes: [null, { text: "Cut this pause" }] }), null);
  const added = { note: "Added on another phone", at: "9" }, undone = putListBack([...got.references, added], old.references, got.references); assert.deepEqual(says(undone).sort(), [...says(old.references), added.note].sort());
});
