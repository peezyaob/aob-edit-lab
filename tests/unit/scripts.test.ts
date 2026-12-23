// Script Studio: what each save sends, scenes, and notes that stay with their line. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { editPatch, scriptText, type Script } from "../../app/src/lib/scriptModel.ts";
import { askText, baseFor, clashes, duplicateOf, formPatch, linesOfNotes, NEEDS, typed, wordsStart } from "../../app/src/lib/scriptForm.ts";
import { allLines, attach, estimate, moveNote, placeShots, scenesOf, setNote, settle, stressParts, totalSecs, type Shot } from "../../app/src/lib/scenes.ts";

const S = (x: Partial<Script> = {}): Script => ({ id: "s1", title: "The date", hook: "Your score is stuck.", hooks: [{ text: "Your score is stuck.", type: "Warning" }, { text: "Stop paying on the due date.", type: "Mistake" }, { text: "Nobody told you about this date.", type: "Truth" }],
  hookPick: "1", body: ["Your card reports around the statement date.", "Pay a few days before it.", "Then the low balance is what they see."], cta: "Comment credit and I will send the steps.", ...x });
const strip = (p: Record<string, unknown> | null) => { const { updatedAt, editedAt, ...r } = p!; return r; };
const note = (s: Script, li: number, angle: string) => setNote(s.sceneNotes, allLines(s), li, { angle });

test("a full words edit saves the same fields as the classic edit", () => {
  const s = S(), hook = "Stop paying on that day.", body = "One.\n\nTwo.", cta = "Follow me for the rest.";
  const mine = formPatch(s, { hooks: [s.hooks![0].text!, hook, s.hooks![2].text!], body, cta }), old = editPatch(s, hook, body + "\n\n" + cta);
  assert.deepEqual(strip(mine.patch), strip(old)); assert.equal(mine.spoken, true); assert.ok(mine.patch.editedAt && mine.patch.updatedAt);
  const plain = S({ hooks: undefined, hookPick: null });
  assert.deepEqual(strip(formPatch(plain, { hooks: ["New."], body: "One." , cta: "" }).patch), strip(editPatch(plain, "New.", "One.")));
});
test("only what changed is sent", () => {
  const s = S();
  assert.deepEqual(Object.keys(strip(formPatch(s, { body: "New line." }).patch)).sort(), ["body", "cta", "recheck"]);
  const h = strip(formPatch(s, { hooks: ["Your score is stuck.", "Changed.", "Nobody told you about this date."] }).patch);
  assert.deepEqual(Object.keys(h).sort(), ["hook", "hooks", "recheck"]); assert.equal(h.hook, "Changed."); assert.deepEqual((h.hooks as object[])[1], { text: "Changed.", type: "Mistake" });
  const other = strip(formPatch(s, { hooks: ["Different.", s.hooks![1].text!, s.hooks![2].text!] }).patch); assert.ok(!("hook" in other) && other.recheck === true);
  const w = wordsStart(s); assert.deepEqual(formPatch(s, { ...w, title: "The date " }).patch, {});
});
test("plans and notes never ask for a safety recheck", () => {
  const r = formPatch(S(), { editNotes: "Cut fast", caption: "Hi", stressWords: "date, due date,", targetSec: "45", shots: [{ what: "Wide", where: "Desk" }], title: "New title" });
  assert.deepEqual(strip(r.patch), { title: "New title", caption: "Hi", stressWords: ["date", "due date"], targetSec: 45, editNotes: "Cut fast", shots: [{ what: "Wide", where: "Desk" }] }); assert.equal(r.spoken, false);
  assert.equal(formPatch(S({ targetSec: 45 }), { targetSec: "" }).patch.targetSec, null); assert.ok(formPatch(S(), { targetSec: "2" }).error); assert.ok(formPatch(S(), { title: " " }).error);
});
test("a script can't lose its hook or its lines", () => {
  assert.equal(formPatch(S(), { hooks: ["a", "", "c"] }).error, NEEDS); assert.equal(formPatch(S(), { body: " ", cta: "" }).error, NEEDS);
});
test("hooks can be added up to three and taken out without losing the pick", () => {
  const one = S({ hooks: undefined, hookPick: null }); assert.deepEqual(strip(formPatch(one, { hooks: ["Your score is stuck.", "Second."] }).patch), { hooks: [{ text: "Your score is stuck." }, { text: "Second." }], recheck: true });
  assert.deepEqual(formPatch(one, { hooks: ["Your score is stuck.", ""] }).patch, {});
  const p = formPatch(S(), { hooks: ["", "Stop paying on the due date.", "Nobody told you about this date."] }).patch; assert.equal(p.hookPick, "0"); assert.equal((p.hooks as unknown[]).length, 2);
});
test("a field someone else changed is caught, one they left alone is not", () => {
  const s = S(), base = baseFor({}, s, "body"), { patch } = formPatch(s, { body: "Mine." });
  assert.deepEqual(clashes(patch, base, s, { ...s, cover: "Theirs", approved: true }), []); assert.deepEqual(clashes(patch, base, s, { ...s, body: ["Theirs."] }), ["body"]);
  assert.deepEqual(clashes(patch, base, { ...s, body: ["Theirs."] }, { ...s, body: ["Theirs."] }), ["body"]);
});
test("a copy starts over: new, not approved, no video, no date", () => {
  const c = duplicateOf(S({ approved: true, approvedAt: "x", status: "filmed", videoId: "v", postDate: "2026-01-01", favorite: true, prevText: { hook: "a" }, answers: { 0: "b" }, wardrobe: "Black tee", recheck: true }), "T");
  for (const k of ["id", "videoId", "approvedAt", "postDate", "favorite", "prevText", "answers", "filmedAt"]) assert.ok(!(k in c), k);
  assert.equal(c.status, "new"); assert.equal(c.approved, false); assert.equal(c.title, "The date (copy)"); assert.equal(c.wardrobe, "Black tee"); assert.equal(c.recheck, true); assert.equal(c.createdAt, "T");
});
test("the scenes are the teleprompter's paragraphs, in every hook setting", () => {
  for (const x of [{}, { hookPick: "all" }, { hookPick: null }, { hookPick: "2" }, { hooks: undefined }, { hook: undefined }, { cta: "" }, { hook: "Other.", hookPick: undefined }, { closer: { opinion: "It is on them.", part2: "Letters" } }, { body: undefined, hook: undefined, hooks: undefined, cta: "" }] as Partial<Script>[])
    assert.deepEqual(scenesOf(S(x)).map(l => l.line), scriptText(S(x)), JSON.stringify(x));
  assert.deepEqual(scenesOf(S()).map(l => l.label), ["Hook", "Part 1", "Part 2", "Part 3", "Call to action"]);
  const saved = { ...S(), ...formPatch(S(), { body: "One.\n\nTwo." }).patch } as Script; assert.deepEqual(scenesOf(saved).map(l => l.label), ["Hook", "Part 1", "Part 2", "Call to action"]); assert.equal(wordsStart(saved).cta, S().cta);
});
test("times come from the word count, and film all counts one hook", () => {
  assert.equal(estimate("one two three four five six seven eight"), 3); assert.equal(estimate(""), 0);
  assert.equal(totalSecs(scenesOf(S({ hookPick: "0" }))), totalSecs(scenesOf(S({ hookPick: "all" }))));
});
test("a note follows its line through edits, moves, inserts and hook picks", () => {
  const s = S(), li = 4, notes = note(s, li, "Close"), at = (t: Script, n = notes) => { const L = allLines(t), m = settle(n, allLines(s), L), { by, loose } = attach(m, L); return [...by].map(([i]) => L[i].text).concat(loose.map(() => "loose")); };
  assert.equal(allLines(s)[li].text, "Pay a few days before it.");
  assert.deepEqual(at(S({ body: ["Pay a few days before it.", "Your card reports around the statement date.", "Then the low balance is what they see."] })), ["Pay a few days before it."]);
  assert.deepEqual(at(S({ body: ["New one.", ...S().body!] })), ["Pay a few days before it."]);
  assert.deepEqual(at(S({ body: [S().body![0], "Pay it a few days before that date.", S().body![2]] })), ["Pay it a few days before that date."]);
  assert.deepEqual(at(S({ body: [S().body![0], "Completely rewritten.", S().body![2]] })), ["Completely rewritten."]);
  assert.deepEqual(at(S({ body: [S().body![0], S().body![2]] })), ["loose"]);
  const h = note(s, 1, "Walk in"); assert.equal(attach(h, allLines(s)).by.get(1)!.angle, "Walk in"); assert.ok(!scenesOf(S({ hookPick: "0" })).some(x => x.li === 1)); assert.equal(attach(h, allLines(S({ hookPick: "0" }))).loose.length, 0);
});
test("repeated lines keep their own notes, and saving the words re-points them", () => {
  const s = S({ body: ["Again.", "Middle part here.", "Again."] }); s.sceneNotes = note(s, 3, "First"); s.sceneNotes = note(s, 5, "Last");
  const { by } = attach(s.sceneNotes, allLines(s)); assert.equal(by.get(3)!.angle, "First"); assert.equal(by.get(5)!.angle, "Last");
  const { patch } = formPatch(s, { body: "Again.\n\nTotally new words.\n\nAgain.\n\nMore." }); const t = { ...s, ...patch } as Script, b = attach(t.sceneNotes, allLines(t)).by; assert.equal(b.get(3)!.angle, "First"); assert.equal(b.get(5)!.angle, "Last");
});
test("empty notes go away, loose ones can be moved, unknown keys stay", () => {
  const s = S(); assert.deepEqual(setNote(note(s, 3, "Wide"), allLines(s), 3, { angle: "" }), []);
  const old = { says: "Gone forever.", at: 9, angle: "Low", team: "x" }, l = allLines(s), out = moveNote([old, ...note(s, 3, "Wide")], l, old, 3); assert.equal(out.length, 1); assert.equal(out[0].angle, "Wide. Low");
  assert.equal(settle([old], l, l)[0], old); assert.deepEqual(setNote(null, l, 3, { place: "Car" })[0].place, "Car");
});
test("existing shots land on the scene they name, or stay visible", () => {
  const s = S({ shots: [{ what: "Hook, walking toward the camera", where: "Outside" }, { what: "Say: Pay a few days before it. (Calm, matter of fact) | Text: PAY EARLY", where: "Desk" }, { what: "B-roll: calendar", where: "Desk" }, { what: "CTA, look straight in the lens" }, { what: "Slow pan of the room" }],
    plan: { beats: [{ text: "Your card reports around the statement date.", visual: "calendar" }] } }), { by, loose } = placeShots(s, scenesOf(s));
  assert.deepEqual([...by.keys()].sort(), [0, 1, 2, 4]); assert.equal((by.get(1) as Shot[])[0].what, "B-roll: calendar"); assert.deepEqual(loose.map(x => x.what), ["Slow pan of the room"]);
});
test("stressed words are whole words and the text is untouched", () => {
  const t = "Don’t pay the DUE DATE. Dates aren't due.", p = stressParts(t, ["don't", "due date", "date"]);
  assert.equal(p.map(x => x.t).join(""), t); assert.deepEqual(p.filter(x => x.on).map(x => x.t), ["Don’t", "DUE DATE"]); assert.deepEqual(stressParts("Hi", null), [{ t: "Hi", on: false }]);
});
test("the note to Don says which script and what is wanted", () => {
  const t = askText(S(), "Shorten", "Under 30 seconds."); assert.ok(t.includes('"The date" (s1)') && t.includes("make it shorter") && t.endsWith("Under 30 seconds.")); assert.ok(askText(S(), "Rewrite", "x".repeat(2000)).length <= 800);
});
test("a pick that points past the hooks does not block editing", () => {
  const s = S({ hookPick: "7" }); assert.deepEqual(Object.keys(strip(formPatch(s, { body: "New." }).patch)).sort(), ["body", "cta", "recheck"]);
  const p = formPatch(s, { hooks: ["First, changed.", s.hooks![1].text!, s.hooks![2].text!] }).patch; assert.equal(p.hook, "First, changed."); assert.ok(!("hookPick" in p));
});
test("a retry after a lost answer is not a clash", () => {
  const s = S(), { patch } = formPatch(s, { wardrobe: "Black tee" }); assert.deepEqual(clashes(patch, baseFor({}, s, "wardrobe"), s, { ...s, ...patch }), []);
});
test("text typed back to what is saved is no longer an edit", () => {
  const s = S(), one = typed(s, { edits: {}, base: {} }, "title", "The datex"), two = typed(s, one, "body", "New."); assert.deepEqual(one.base, { title: "The date" });
  const back = typed(s, two, "title", "The date"); assert.deepEqual(back.edits, { body: "New." }); assert.deepEqual(Object.keys(back.base).sort(), ["body", "cta"]);
});
test("a note on a line not saved yet survives a second rewrite of that line", () => {
  const s = S(), body = (x: string) => [s.body![0], x, s.body![2]].join("\n\n"), one = { body: body("Brand new thought here") }, view = { ...s, ...formPatch(s, one).patch } as Script, lines = allLines(view);
  const e = { body: body("Something wholly different instead"), sceneNotes: setNote(null, lines, 4, { angle: "Close" }), sceneLines: lines }; assert.equal(linesOfNotes(s, e), lines);
  const { patch } = formPatch(s, e); assert.equal((patch.sceneNotes as { says: string }[])[0].says, "Something wholly different instead"); assert.ok(!("sceneLines" in patch));
});
