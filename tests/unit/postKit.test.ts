// Post kit, sounds and prompts: plain rules, nothing invented. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { approvedCaption, kitOf, kitVideos, mergeKit, nextSound, numbersOf, packWords, pasteHooks, poolOf, PROMPTS, scheduledSoon, SOUNDS, unpackWords, viewsText, wordsOf, type Maker } from "../../app/src/lib/postKit.ts";
import { blank, SEEDS } from "../../app/src/lib/brands.ts";

const at = "2026-12-29T10:00:00Z", me: Maker = { brand: SEEDS[0], client: null, voice: { uses: "run it up", samples: "Aye, check my Peez." }, keywords: { list: [{ keyword: "CREDIT", freebie: "Free Checkup", verified: false }] } };

test("a save changes only what was typed and keeps fields it doesn't know", () => {
  const card = { postKit: { hooks: ["A", "B", "C"], caption: "Old", tags: "#x", approvedAt: at, extra: 1 } }, was = wordsOf({ postKit: { hooks: ["A", "", "C"], caption: "Old", tags: "#x" } });
  const k = mergeKit(card, was, { ...was, hooks: ["A", "", "New"] }, "t2");
  assert.deepEqual(k.hooks, ["A", "B", "New"]); assert.equal(k.extra, 1); assert.equal(k.approvedAt, at, "a hook doesn't touch the caption's approval");
});
test("an approval belongs to the words on screen", () => {
  const card = { postKit: { caption: "Old", tags: "", approvedAt: at } }, was = wordsOf(card);
  assert.equal(mergeKit(card, was, { ...was, caption: "New" }, "t2").approvedAt, "");
  assert.equal(mergeKit(card, was, { ...was, caption: "New" }, "t2", true).approvedAt, "t2");
  assert.throws(() => mergeKit({ postKit: { caption: "Changed by someone" } }, was, was, "t2", true), /changed/);
  assert.equal(approvedCaption({ postKit: { caption: "Hi", approvedAt: "" } }), null); assert.deepEqual(approvedCaption(card), { caption: "Old", tags: "" });
  assert.deepEqual(kitOf({ postKit: "junk" }).hooks, ["", "", ""]);
});
test("unsaved words come back without undoing newer saved ones", () => {
  const was = wordsOf({ postKit: { caption: "Old", tags: "#a" } }), kept = packWords(was, { ...was, caption: "Mine" });
  const w = unpackWords(kept, wordsOf({ postKit: { caption: "Theirs", tags: "#b" } })); assert.equal(w.caption, "Mine"); assert.equal(w.tags, "#b");
  assert.equal(packWords(was, was), ""); assert.deepEqual(unpackWords("{bad", was), was);
});
test("pasted hooks fill the boxes", () => {
  assert.deepEqual(pasteHooks(["", "", ""], 0, "1. \"One\"\n2) Two\n- Three\nFour"), ["One", "Two", "Three"]);
  assert.deepEqual(pasteHooks(["a", "", ""], 1, "3 mistakes\n30% is a myth"), ["a", "3 mistakes", "30% is a myth"], "a number that is part of the hook stays");
  assert.equal(pasteHooks(["", "", ""], 0, "Just one"), null);
});
test("numbers count what is there", () => {
  const vids = [{ id: "p", source: "personal", upload: { done: true }, stage: "posted" }, { id: "a", upload: { done: true }, stage: "variants", pickedVariant: "S", postKit: { hooks: ["1", "2"], caption: "c", approvedAt: at } }, { id: "b", upload: { done: true } }, { id: "c" }, { id: "z", upload: { done: true }, archivedAt: at }];
  assert.deepEqual(numbersOf(vids, [{ approved: true, status: "new" }, { approved: true, status: "filmed" }, { status: "new" }]), { film: 1, edits: 2, approved: 1, hooks: 2, captions: 1 });
  assert.deepEqual(kitVideos([{ id: "x", stage: "posted" }, ...vids]).map(v => v.id), ["a", "b", "c", "x"]);
  assert.equal(viewsText(" 12.4k "), "12.4K"); assert.equal(viewsText("12,400"), "12,400"); assert.equal(viewsText("a lot"), null);
  const now = Date.parse(at), up = (h: number, x = {}) => ({ at: new Date(now + h * 36e5).toISOString(), ...x });
  assert.equal(scheduledSoon({ upcoming: [up(5), up(6, { role: "drip" }), up(-2), up(24 * 9)] }, now).length, 1);
});
test("no sound plays twice in a row, and sounds that are off never play", () => {
  const p = { off: SOUNDS.slice(2).map(x => x[0]), last: SOUNDS[0][0] };
  for (let r = 0; r < 1; r += 0.1) assert.equal(nextSound(p, r), SOUNDS[1][0]);
  assert.equal(nextSound({ off: SOUNDS.slice(1).map(x => x[0]), last: SOUNDS[0][0] }), SOUNDS[0][0], "the only one left repeats");
  assert.equal(nextSound({ off: SOUNDS.map(x => x[0]), last: "" }), null); assert.deepEqual(poolOf(null), { off: [], last: "" }); assert.equal(new Set(SOUNDS.map(x => x[0])).size, 16);
});
test("prompts use real details and never an untested keyword", () => {
  const v = { title: "Street rep", directorPlan: { audio: { transcript: "What I said." } }, postKit: { audience: "New renters" } }, t = PROMPTS.trials(me, v, null), c = PROMPTS.caption(me, v, null);
  assert.match(t, /What I said\./); assert.match(t, /never promise/); assert.match(t, /run it up/); assert.doesNotMatch(t, /CREDIT|Free Checkup/); assert.match(t, /no tested comment keyword/); assert.match(c, /New renters/);
  assert.match(PROMPTS.scripts({ ...me, keywords: { list: [{ keyword: "CREDIT", freebie: "Free Checkup", verified: true }] } }, ["Old one"]), /CREDIT \(Free Checkup\)[\s\S]*Old one/);
  assert.match(PROMPTS.caption(me, { title: "X" }, null), /\[paste what you say/); assert.match(PROMPTS.caption(me, { title: "X" }, { hook: "Hey", body: ["One"] }), /Hey\nOne/);
  const client = PROMPTS.caption({ brand: { ...blank("c1", "Joe's Tires"), audience: "Drivers" }, client: { name: "Joe's Tires" }, voice: { uses: "run it up" }, keywords: null }, v, null);
  assert.match(client, /Joe's Tires/); assert.match(client, /Drivers/); assert.doesNotMatch(client, /Peezy|run it up/);
  assert.match(PROMPTS.edit([{ label: "Cuts", value: "No dead air" }], { off: ["Ding"], last: "" }), /Cuts: No dead air[\s\S]*Click/); assert.doesNotMatch(PROMPTS.edit([], { off: ["Ding"], last: "" }), /- Ding/);
  for (const x of [t, c, client]) assert.doesNotMatch(x, /—|–/);
});
