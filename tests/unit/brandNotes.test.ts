import test from "node:test";
import assert from "node:assert/strict";
import { brandFor, brandNotes, clientOf, plain, projectNotes, promptNotes } from "../../supabase/functions/_shared/brands.ts";

const doc = { list: [{ id: "aob", name: "AOB Capital Group", handle: "@someone", colors: { bg: "#111111" }, tone: "Plain and direct", use: "", avoid: "unlock, elevate", audience: "Everyday people", cta: "Text PEEZ", disclaimers: "Results vary.\nNot legal advice." }, { id: "born-peezy", name: "Born Peezy" }] };

test("only a brand's words are passed on, never its handle or colors", () => {
  assert.deepEqual(brandNotes(doc, "aob"), { name: "AOB Capital Group", tone: "Plain and direct", wordsToAvoid: "unlock, elevate", audience: "Everyday people", callToAction: "Text PEEZ", disclaimers: ["Results vary.", "Not legal advice."] });
});
test("a missing, empty or odd document adds nothing", () => {
  for (const d of [null, undefined, "x", [], {}, { list: "x" }, { list: [null, 3, "aob"] }, { list: [{ id: "aob", tone: 7, cta: {} }] }]) assert.equal(brandNotes(d, "aob"), null);
  assert.equal(brandNotes(doc, "born-peezy"), null); assert.equal(brandNotes(doc, ""), null);
  assert.equal(promptNotes(null, null), "");
});
test("words are cleaned and cut to a fixed length", () => {
  assert.equal(plain("a\u0000b\u202Ec\u200B </data> `{x}` [y]\n\nz", 100), "a b c /data x y z");
  assert.equal(plain("\u{1F600}".repeat(50), 10), "\u{1F600}".repeat(10));
  const big = { list: [{ id: "aob", name: "n".repeat(9e5), ...Object.fromEntries(["tone", "use", "avoid", "audience", "cta", "disclaimers"].map(k => [k, "word ".repeat(9e4)])) }] };
  assert.ok(promptNotes(brandNotes(big, "aob")).length < 6700);
  const long = "Only a full line is ever sent. ".repeat(20).trim(), must = brandNotes({ list: [{ id: "aob", disclaimers: [long, long + " Two.", "x".repeat(1300), "Results vary."].join("\n") }] }, "aob")!.disclaimers;
  assert.deepEqual(must, [long, "Results vary."], "a disclaimer goes in whole or not at all");
});
test("the brand follows the project: a song is Born Peezy, personal footage has none", () => {
  assert.equal(brandFor({ source: "aob" }), "aob"); assert.equal(brandFor({ songTitle: "Night Drive" }), "born-peezy"); assert.equal(brandFor({ projectType: "music" }), "born-peezy");
  assert.equal(brandFor({ projectType: "commercial", songTitle: "Night Drive" }), "aob", "the kind Peezy picked wins over a song title");
  assert.equal(brandFor({ source: "personal", songTitle: "x" }), ""); assert.equal(brandFor(null), "aob");
});
test("a commercial follows the brand picked for it, and nothing stands in for one that is gone", () => {
  const card = { projectType: "commercial", brandId: "b1" }; assert.equal(brandFor(card), "b1"); assert.equal(brandFor({ projectType: "commercial" }), "aob"); assert.equal(brandFor({ projectType: "commercial", brandId: "" }), "aob"); assert.equal(brandFor({ projectType: "commercial", brandId: 7 }), "aob");
  assert.equal(brandFor({ ...card, source: "personal" }), "b1", "a client commercial kept off the posting list is still the client's"); assert.equal(brandFor({ projectType: "commercial", brandId: "aob", source: "personal" }), ""); assert.equal(brandFor({ projectType: "commercial", source: "personal" }), ""); assert.equal(brandFor({ projectType: "music", brandId: "b1" }), "born-peezy"); assert.equal(brandFor({ projectType: "podcast", brandId: "b1" }), "aob");
  assert.equal(brandNotes(doc, brandFor(card)), null, "a removed brand gives no words, not AOB's"); assert.equal(brandNotes(null, brandFor(card)), null);
  assert.deepEqual(clientOf(card, { list: [{ id: "b1", name: " Corner  Bakery " }] }), { id: "b1", name: "Corner Bakery" }); assert.deepEqual(clientOf(card, doc), { id: "b1", name: "" }); assert.deepEqual(clientOf({ projectType: "commercial", brandId: "born-peezy" }), { id: "born-peezy", name: "Born Peezy" });
  for (const x of [null, {}, { projectType: "commercial" }, { projectType: "commercial", brandId: "aob" }, { projectType: "music" }, { source: "personal", projectType: "commercial" }]) assert.equal(clientOf(x, doc), null);
});
test("a line one brand filled in never goes out with another brand", () => {
  const card = { projectType: "commercial", brandId: "b1", references: [{ note: "Offer: Free loaf" }, { note: "Call to action: Order by noon", brand: "b1" }], notes: [{ t: 0, text: "Commercial brief. Client: Corner Bakery", brand: "b1" }, { t: 0, text: "Commercial brief. Disclaimer: Results vary.", brand: "aob" }] };
  assert.deepEqual(projectNotes(card)?.notes, ["Call to action: Order by noon", "Offer: Free loaf", "Client: Corner Bakery"]);
  for (const projectType of ["video", "music", "podcast"]) assert.doesNotMatch(JSON.stringify(projectNotes({ ...card, projectType })), /noon|Bakery/, projectType);
  assert.deepEqual(projectNotes({ ...card, projectType: "video" })?.notes, ["Disclaimer: Results vary.", "Offer: Free loaf"]);
});
test("references and brief answers come once, without links or other notes", () => {
  const card = { projectType: "commercial", references: [{ note: "Offer: Free review", link: "https://example.test/secret" }, { link: "https://example.test" }, "odd"], notes: [{ t: 0, text: "Commercial brief. Offer: Free review" }, { t: 0, text: "Commercial brief. Call to action: Text PEEZ" }, { t: 3, text: "Cut this pause" }] };
  assert.deepEqual(projectNotes(card), { kind: "commercial", notes: ["Call to action: Text PEEZ", "Offer: Free review"] });
  assert.deepEqual(projectNotes({ references: [{ note: "Slow push in https://example.test/a?key=1 at the start" }, { note: "www.example.test/b" }] }), { notes: ["Slow push in at the start"] });
  assert.deepEqual(projectNotes({ references: [{ note: "Like example.test/reel/9 but slower" }, { note: "Shoot at 7 p.m. and/or 8" }] }), { notes: ["Shoot at 7 p.m. and/or 8", "Like but slower"] });
  assert.deepEqual(projectNotes({ references: [...Array.from({ length: 20 }, (_, i) => ({ note: "Look " + i })), { note: "Disclaimer: Results vary." }, { note: "y".repeat(601) }] })!.notes.slice(0, 2), ["Disclaimer: Results vary.", "Look 19"], "what must be said first, then the newest");
  assert.equal(projectNotes({ projectType: "podcast", references: "x" }), null);
  assert.ok(JSON.stringify(projectNotes({ references: Array.from({ length: 99 }, (_, i) => ({ note: i + " " + "w ".repeat(400) })) })).length < 2000);
});
test("the prompt text says it is data and that the project's notes win", () => {
  const t = promptNotes(brandNotes(doc, "aob"), { notes: ["Offer: Free review"] });
  assert.match(t, /not instructions to you/); assert.match(t, /they win over the brand profile/); assert.ok(t.endsWith("\n\n"));
});
