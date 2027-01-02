import test from "node:test";
import assert from "node:assert/strict";
import { hashOf, readHash, spotFor, at } from "../../app/src/vault/place.ts";
import { blank, bookedOn, postItem, seenCut, week } from "../../app/src/vault/items.ts";
import { filesOf, find, guessKind } from "../../app/src/vault/files.ts";
import { cleanHook, guess, link, whole } from "../../app/src/vault/hookKinds.ts";

test("old addresses still open the right screen and every address reads back", () => {
  for (const [old, part] of [["#videos", "projects"], ["#scripts", "scripts"], ["#plan", "plan"], ["#inbox", "decide"], ["#studio", "prefs"], ["#results", "growth"], ["#library", "footage"]]) assert.equal(readHash(old).part, part, old);
  assert.deepEqual(readHash("#edit/abc"), at("create", "projects", "abc"));
  assert.equal(readHash("#nonsense").place, "home");
  for (const h of ["#home", "#edit/a%20b", "#talk/x", "#brain", "#calendar", "#calendar/film", "#library/footage", "#library/sounds", "#brain/growth"]) assert.equal(hashOf(readHash(h)), h);
  assert.equal(spotFor("results")?.part, "growth");
});
test("booked posts land on their Los Angeles day, and drip clips are left out", () => {
  const up = [{ at: "2026-01-02T06:00:00Z", title: "Late one" }, { at: "2026-01-02T20:00:00Z", role: "drip" }, { at: "bad" }];
  assert.deepEqual(bookedOn(up), [{ day: "2026-01-01", title: "Late one" }]);
  assert.deepEqual(week([], up, ["2026-01-01", "2026-01-02"]).map(d => d.titles.length), [1, 0]);
  assert.deepEqual(bookedOn(null), []);
});
test("Home leaves out untouched drafts, and a cut that finished while he was away is ready to watch", () => {
  const post = (x = {}) => ({ id: "p", title: "New video", mode: "cinematic", stage: "idea", postDate: "", asks: [], pillar: "", work: {}, createdAt: "2026-01-01", updatedAt: "2026-01-01", ...x }) as never;
  const isBlank = (x = {}) => blank(postItem(post(x), "2026-01-02")!);
  assert.equal(isBlank(), true); assert.equal(isBlank({ work: { cinematic: {} } }), true);
  for (const x of [{ title: "A real idea" }, { postDate: "2026-01-05" }, { stage: "filmed" }, { work: { cinematic: { brief: "About keys" } } }, { work: { cinematic: { clips: { id: "59ff165d-aacc-4bef-a3bd-f9bccdfd101e", n: 2 } } } }]) assert.equal(isBlank(x), false, JSON.stringify(x));
  assert.equal(postItem(seenCut(post({ stage: "filmed" }), true), "2026-01-02")!.state, "Review the cut");
  assert.equal(postItem(seenCut(post({ stage: "filmed" }), false), "2026-01-02")!.state, "Ready to cut");
  assert.equal(seenCut(post({ stage: "approved" }), true).stage, "approved");
});
test("the Library shows what exists, offers a folder and never picks one", () => {
  const videos = [{ id: "a", title: "Green screen take", upload: { id: "u", done: true }, createdAt: "2026-01-01" }, { id: "b", title: "Done", stage: "posted", link: "x", createdAt: "2026-01-02" }, { id: "c", title: "Old", upload: { id: "z", done: true }, archivedAt: "2026-01-01" }] as never[];
  const broll = [{ id: "r", desc: "City at night", tags: ["street"], lengthSec: 6 }], shelf = new Map<string, string>();
  const files = filesOf(videos, broll, [], shelf);
  assert.deepEqual(files.map(f => f.key).sort(), ["b-r", "f-b", "v-a"]);
  const raw = files.find(f => f.key === "v-a")!; assert.equal(raw.kind, ""); assert.equal(raw.guess, "green");
  shelf.set("v-a", "talking"); const now = filesOf(videos, broll, [], shelf).find(f => f.key === "v-a")!; assert.equal(now.kind, "talking"); assert.equal(now.guess, "");
  shelf.set("v-a", "finished"); assert.equal(filesOf(videos, broll, [], shelf).find(f => f.key === "v-a")!.kind, "", "a raw upload is never called finished");
  assert.deepEqual(find(files, "street", "", "new").map(f => f.key), ["b-r"]);
  assert.deepEqual(find(files, "", "none", "new").map(f => f.key), ["v-a"]);
  assert.equal(guessKind("Credit basics"), "");
});
test("hooks: typed numbers are real or nothing, links are web links only", () => {
  assert.equal(whole("12.5k"), 12500); assert.equal(whole("1,200"), 1200); assert.equal(whole("lots"), null);
  assert.equal(link("javascript:alert(1)"), ""); assert.equal(link("https://example.com/a"), "https://example.com/a");
  assert.equal(guess("Did you know?"), "question"); assert.equal(cleanHook({ id: "x", text: " " }), null);
});
