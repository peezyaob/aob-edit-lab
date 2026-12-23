// Brand profiles. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAIN, SEEDS, blank, changed, cleanHex, contrast, mergeBrand, paletteOf, problems, readBrands, savedIds, withBrandBack, withoutBrand, wordList } from "../../app/src/lib/brands.ts";

const T = "2026-12-23T10:00:00.000Z";
test("an empty Lab shows the two built-in brands, and Born Peezy holds nothing but the name", () => {
  const l = readBrands(null); assert.deepEqual(l.map(b => b.name), ["AOB Capital Group", "Born Peezy"]);
  const { id, name, colors, fonts, ...rest } = l[1]; assert.deepEqual([id, name, colors, fonts], ["born-peezy", "Born Peezy", {}, {}]); assert.ok(Object.values(rest).every(v => v === ""));
  assert.equal(l[0].colors.main, "#6B2438"); assert.equal(l[0].disclaimers, "", "no disclaimer is in the repo, so none is made up"); assert.equal(l[0].cta, "");
});
test("a save keeps other brands, unknown fields and what another phone changed", () => {
  const seen = readBrands(null)[0], now = { ...seen, tone: "Calm" };                                   // this device typed a tone
  const lab = { note: "x", list: [{ id: "aob", name: "AOB Capital Group", handle: "@new", extra: 7, colors: { main: "#111111", odd: "y" } }, { id: "c1", name: "Client", weird: [1] }] }; // meanwhile, another phone
  const out = mergeBrand(lab, now, changed(seen, now), T) as any[];
  assert.equal(out[0].tone, "Calm"); assert.equal(out[0].handle, "@new"); assert.equal(out[0].extra, 7); assert.equal(out[0].colors.main, "#111111"); assert.equal(out[0].colors.odd, "y"); assert.equal(out[0].updatedAt, T);
  assert.equal(out[1], lab.list[1]); assert.equal((lab.list[0] as any).tone, undefined, "the read document is not changed in place");
});
test("clearing a built-in color sticks, and one color is one change", () => {
  const was = SEEDS[0], now = { ...was, colors: { ...was.colors, accent: "" } }, p = changed(was, now); assert.deepEqual(p, { colors: { accent: "" } });
  const back = readBrands({ list: mergeBrand(null, now, p, T) })[0]; assert.equal(back.colors.accent, undefined); assert.equal(back.colors.main, "#6B2438"); assert.equal(paletteOf(back).accent, PLAIN.accent);
});
test("a new client is added at the end and can be read back", () => {
  const b = { ...blank("c9", "Client nine"), colors: { bg: "#abc" } }, l = readBrands({ list: mergeBrand({ list: [] }, b, changed(blank("c9"), b), T) });
  assert.deepEqual(l.map(x => x.id), ["aob", "born-peezy", "c9"]); assert.equal(l[2].colors.bg, "#AABBCC");
});
test("a document with an unknown shape is never written over", () => { assert.throws(() => mergeBrand({ list: "oops" }, SEEDS[0], {}, T), /nothing was changed/); assert.throws(() => readBrands({ list: {} })); });
test("damaged rows don't break the page and stay in the document", () => { const list = [null, 5, { name: "no id" }, { id: "c1", name: 4, colors: "red", fonts: { title: "comic" } }]; const l = readBrands({ list }); assert.equal(l.length, 3); assert.equal(l[2].name, "Unnamed brand"); assert.equal(mergeBrand({ list }, SEEDS[0], { tone: "a" }, T).length, 5); });
test("colors, contrast and word lists", () => {
  assert.equal(cleanHex(" 6b2438 "), "#6B2438"); assert.equal(cleanHex("red"), null); assert.equal(Math.round(contrast("#000000", "#ffffff")), 21); assert.ok(Math.abs(contrast("#767676", "#FFFFFF") - 4.54) < 0.01);
  assert.deepEqual(wordList("unlock, game-changer\n elevate ,"), ["unlock", "game-changer", "elevate"]); assert.equal(problems({ ...blank("x"), colors: { bg: "blue" } }).length, 2);
  const a = SEEDS[0].colors; assert.ok(contrast(a.text!, a.bg!) > 4.5 && contrast(a.text!, a.main!) > 4.5);
});
test("a save never shortens or rewrites what it didn't change, even words this page can't show", () => {
  const long = "t".repeat(30000), lab = { list: [{ id: "c1", name: "Client", tone: long, cta: 5, colors: "red", fonts: { title: "comic" } }] }, was = readBrands(lab)[2];
  const [r] = mergeBrand(lab, was, changed(was, { ...was, audience: "Owners" }), T) as any[]; assert.deepEqual(r, { ...lab.list[0], audience: "Owners", updatedAt: T });
});
test("Undo puts a removed brand's whole row back in its place, and never twice", () => {
  const row = { id: "c1", name: "One", owner: { a: 1 } }, doc = { list: [row, { id: "c2" }] }, { list, taken } = withoutBrand(doc, "c1"); assert.deepEqual(list, [{ id: "c2" }]);
  assert.deepEqual(withBrandBack({ list }, taken!), doc.list); assert.equal(withBrandBack(doc, taken!), doc.list); assert.equal(withoutBrand(doc, "nope").taken, null);
});
test("a brand counts as saved only once the Lab has its row", () => {
  assert.deepEqual(savedIds(null), []); assert.deepEqual(savedIds({ list: [{ id: "aob" }, null, { name: "x" }] }), ["aob"]);
});
