// Starting a project, the filmed checklist and review notes. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { addNote, addReference, applyTaps, dropNote, dropReference, filmedLines, makeNote, makeReference, newCard, newCode, nextFinished, notesFor, notReady, referencesOf, sameMoment, tag, tap, uploadLands, videoFor, waitingCard } from "../../app/src/lib/project.ts";
import { allLines } from "../../app/src/lib/scenes.ts";

test("a script opens the video it already has", () => {
  const v = [{ id: "a", scriptId: "s", source: "personal" }, { id: "b", scriptId: "s", stage: "posted" }, { id: "d", scriptId: "s" }, { id: "c", scriptId: "s" }, { id: "e", scriptId: "x" }, { id: "f" }];
  assert.equal(videoFor(v, "s")?.id, "c"); assert.equal(videoFor(v.slice(0, 2), "s")?.id, "b"); assert.equal(videoFor(v.slice(0, 1), "s")?.id, "a");
  assert.equal(videoFor(v, "none"), null); assert.equal(videoFor(v, ""), null);
});
test("only a card the upload would reuse counts as waiting", () => {
  const c = { id: "a", title: "Late payments!", stage: "dropped" };
  assert.equal(waitingCard([c], " late  PAYMENTS ")?.id, "a");
  for (const x of [{ stage: "review" }, { engineId: "e" }, { upload: { done: true } }, { source: "personal" }]) assert.equal(waitingCard([{ ...c, ...x }], "Late payments"), null);
  assert.equal(waitingCard([{ ...c, scriptId: "s1" }], "Late payments", "s2"), null); assert.equal(waitingCard([{ ...c, scriptId: "s1" }], "Late payments", "s1")?.id, "a");
  assert.equal(waitingCard([{ ...c, title: "" }], ""), null);
});
test("a new card has the fields the upload writes", () => {
  const c = newCard({ title: "  Hi  ", script: { id: "s", kind: "yap", job: "trust", topic: "Credit" }, more: { songTitle: "X" } }, "now", "ABCD");
  assert.deepEqual(c, { title: "Hi", kind: "yap", source: "aob", stage: "dropped", turn: "editor", color: "", layout: "full", code: "ABCD", draftFirst: true, notes: [], scriptId: "s", job: "trust", topic: "Credit", createdAt: "now", updatedAt: "now", songTitle: "X" });
  assert.match(newCode(), /^[A-HJ-NP-Z2-9]{4}$/); assert.equal(newCode(() => 0.9999999), "9999");
});
test("references need a real https link or a note", () => {
  assert.equal(typeof makeReference("", " "), "string"); for (const bad of ["https:a.test", "http://a.test", "javascript:alert(1)", "https://"]) assert.equal(typeof makeReference(bad, "x"), "string", bad);
  const a = makeReference(" https://a.test/x ", "", "1"), b = makeReference("", "gold light", "2"); assert.ok(typeof a !== "string" && typeof b !== "string"); if (typeof a === "string" || typeof b === "string") return;
  assert.deepEqual(a, { link: "https://a.test/x", at: "1" }); assert.deepEqual(dropReference(addReference(addReference(undefined, a), b), a), [b]);
});
test("odd saved items are kept when saving and never break the screen", () => {
  const refs = ["plain", { link: 5, note: "Words" }, { link: "javascript:alert(1)" }, { link: "HTTPS://a.test" }], r = { note: "New", at: "9" };
  assert.deepEqual(referencesOf(refs).map(x => [x.link, x.note]), [["", "Words"], ["HTTPS://a.test", ""]]); assert.deepEqual(dropReference(addReference(refs, r), r), refs); assert.deepEqual(referencesOf("nope"), []);
  const notes = ["Loose", { t: 3, text: 12 }, { t: "x", text: { a: 1 } }], n = makeNote(9, "Hi", 0, "Viral"); assert.equal(addNote(notes, n).length, 4); assert.equal(dropNote(addNote(notes, n), n).length, 3);
  const s = notesFor(addNote(notes, n), 0, "Viral"); assert.deepEqual([s.mine.length, s.general.length], [1, 0]);
  const long = "N".repeat(300), m = makeNote(1, "Hello", 2, long); assert.equal(m.text, tag(long) + "Hello"); assert.equal(notesFor([m], 2, long).mine[0].text, "Hello");
});
test("the page says footage lands here only when the upload would pick this card", () => {
  const v = { id: "a", title: "Late payments", stage: "dropped" }; assert.equal(uploadLands(v), true); assert.equal(uploadLands({ ...v, stage: undefined }), false); assert.equal(uploadLands({ ...v, stage: undefined, scriptId: "s" }), true);
  for (const x of [{ source: "personal" }, { stage: "posted" }, { engineId: "e" }]) assert.equal(uploadLands({ ...v, scriptId: "s", ...x }), false);
});
test("ticks follow the words, and a rewritten line is not filmed", () => {
  const before = allLines({ id: "s", hook: "Stop paying collections first", body: ["Same line.", "Pull your report today and read it", "Closing line."] } as never);
  let t = applyTaps(undefined, tap(undefined, before, 2, true)); t = applyTaps(t, tap(t, before, 3, true)); assert.deepEqual([...filmedLines(t, before).keys()].sort(), [2, 3]);
  const after = allLines({ id: "s", hook: "Stop paying collections first", body: ["A new opening part goes here", "Same line.", "Pull your report tonight and read it", "Closing line."] } as never), m = filmedLines(t, after);
  assert.equal(m.get(3)?.state, "changed"); assert.equal(m.get(4)?.state, "filmed"); assert.equal(m.has(2), false);
  t = applyTaps(t, tap(t, after, 3, true)); assert.equal(t.length, 2); assert.equal(filmedLines(t, after).get(3)?.state, "filmed");
  t = applyTaps(t, tap(t, after, 4, false)); assert.equal(filmedLines(t, after).has(4), false); assert.equal(t.length, 1);
});
test("taps land on what another device saved meanwhile", () => {
  const theirs = [{ says: "One", at: 0 }], mine = [{ says: "Two", at: 1, on: true }, { says: "Three", at: 2, on: true }, { says: "Three", at: 2, on: false }];
  assert.deepEqual(applyTaps(theirs, mine), [{ says: "One", at: 0 }, { says: "Two", at: 1 }]); assert.deepEqual(applyTaps(applyTaps(theirs, mine), mine), applyTaps(theirs, mine));
});
const row = (i: number, status: string, x = {}) => ({ id: "r" + i, version_index: i, status, output_url: status === "completed" ? "u" : null, ...x });
test("only a finished render counts as ready", () => {
  assert.equal(notReady(row(0, "completed")), ""); assert.equal(notReady(row(0, "completed", { output_url: null })), "Not ready"); assert.equal(notReady(row(0, "failed")), "Failed"); assert.equal(notReady(row(0, "rendering")), "Rendering"); assert.equal(notReady(row(0, "queued")), "In line"); assert.equal(notReady(undefined), "Not rendered");
  const l = [row(0, "completed"), row(1, "failed"), row(2, "completed")]; assert.equal(nextFinished(l, 0, 1), 2); assert.equal(nextFinished(l, 2, -1), 0); assert.equal(nextFinished(l, 2, 1), -1);
  assert.equal(sameMoment(8, 5), 4.95); assert.equal(sameMoment(3, 5), 3); assert.equal(sameMoment(0, 5), 0.001); assert.equal(sameMoment(3, NaN), 3);
});
test("a note names its version for the team and its age for us", () => {
  const old = { t: 9, text: "Louder" }, n = makeNote(4.26, " Cut this ", 1, "Viral", "2026-12-01T00:00:00Z"); assert.deepEqual(n, { t: 4.3, text: "Viral: Cut this", version: 1, at: "2026-12-01T00:00:00Z" });
  assert.equal(makeNote(0, "x".repeat(400), 1, "Viral").text.length, 200);
  const all = addNote([old], n); assert.deepEqual(all.map(x => x.t), [4.3, 9]);
  const s = notesFor(all, 1, "Viral", "2026-12-02T00:00:00Z"); assert.equal(s.mine[0].text, "Cut this"); assert.equal(s.mine[0].moved, true); assert.equal(s.general[0].text, "Louder"); assert.equal(s.general[0].moved, false);
  assert.equal(notesFor(all, 1, "Viral").mine[0].moved, false); assert.equal(notesFor(all, 0, "Signature").mine.length, 0); assert.deepEqual(dropNote(all, n), [old]);
});
