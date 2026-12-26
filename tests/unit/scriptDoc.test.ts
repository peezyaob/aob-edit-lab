// A script written as one page of sections, cues and words. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cueOf, docOf, draftDoc, pageOf, readPage, STARTER, withCues } from "../../app/src/lib/scriptDoc.ts";
import { duplicateOf, formPatch, NEEDS, typed } from "../../app/src/lib/scriptForm.ts";
import { scriptText, type Script } from "../../app/src/lib/scriptModel.ts";

const S = (x: Partial<Script> = {}): Script => ({ id: "s1", title: "The date", hook: "Your score is stuck.", hooks: [{ text: "Your score is stuck.", type: "Warning" }, { text: "Stop paying on the due date.", type: "Mistake" }], hookPick: "1", body: ["It reports on the statement date.", "Pay before it.", "That is what they see."], cta: "Comment credit.", ...x });
const PAGE = `MAKE THE CLAIM
[sitting down on the couch]
Here's how to script every word.
Even if you are.

EXPLAIN
[sit on the floor]
[do: laptop on my lap]
Most people script less.

# My own part
[do: close the laptop, look up]
(Not legal advice.)

I script more.
[do: wave goodbye]`;
const save = (s: Script, doc: string) => { const { patch } = formPatch(s, { doc }); return { ...s, ...patch } as Script; };

test("the page is read into spoken words and cues", () => {
  const p = readPage(PAGE); assert.equal(p.hook, "Here's how to script every word.\nEven if you are."); assert.deepEqual(p.rest, ["Most people script less.", "(Not legal advice.)", "I script more."]);
  assert.deepEqual(p.cues[1], [{ k: "section", t: "Explain" }, { k: "move", t: "sit on the floor" }, { k: "do", t: "laptop on my lap" }]); assert.equal(p.end[0].t, "wave goodbye"); assert.equal(cueOf("Explain it [now]"), null);
});
test("saving a page and opening it again shows the same page, and no cue is ever spoken", () => {
  const s = save(S(), PAGE); assert.equal(docOf(s), PAGE); assert.equal(s.hooks![0].text, "Your score is stuck."); assert.equal(s.hooks![1].text!.split("\n")[0], "Here's how to script every word."); assert.equal(s.hooks![1].type, "Mistake");
  assert.doesNotMatch(scriptText(s).join("\n"), /\[|EXPLAIN|couch|My own/); assert.deepEqual(formPatch(s, { doc: PAGE }).patch, {}); assert.equal(docOf({ ...duplicateOf(s), id: "c" } as Script), PAGE);
});
test("an older script gets section names to start from, and looking saves nothing", () => {
  const s = S(), d = docOf(s); assert.match(d, /^MAKE THE CLAIM\nStop paying on the due date\.\n\nEXPLAIN\nIt reports/); assert.match(d, /LAND THE POINT\nThat is what they see\.\n\nCALL TO ACTION\nComment credit\.$/);
  assert.deepEqual(formPatch(s, { doc: d }).patch, {}); assert.deepEqual(typed(s, { edits: {}, base: {} }, "doc", d).edits, {});
});
test("only a cue changed: the words, the approval and the recheck stay out of the save", () => {
  const s = S(), r = formPatch(s, { doc: docOf(s).replace("EXPLAIN\n", "EXPLAIN\n[walk outside]\n") }); assert.deepEqual(Object.keys(r.patch).sort(), ["beats", "updatedAt"]); assert.equal(r.spoken, false);
});
test("cues follow their line when the words change somewhere else, and another hook keeps the opening cues", () => {
  const s = save(S(), PAGE), body = ["A new line first.", ...(s.body as string[])], after = { ...s, ...formPatch(s, { body: body.join("\n\n") }).patch } as Script;
  assert.deepEqual(pageOf(after).find(x => x.text === "Most people script less.")!.cues.map(c => c.t), ["Explain", "sit on the floor", "laptop on my lap"]);
  assert.equal(pageOf({ ...s, hookPick: "0" })[0].cues[1].t, "sitting down on the couch");
  const cut = { ...s, body: ["Something else entirely."] } as Script; assert.match(docOf(cut), /sit on the floor/); assert.match(docOf(cut), /wave goodbye/);
});
test("an empty script opens on a page with the sections, and asks for words", () => {
  const s = S({ hook: "", hooks: [], hookPick: null, body: [], cta: "" }); assert.equal(docOf(s), STARTER); assert.equal(formPatch(s, { doc: STARTER + "[do: smile]" }).error, NEEDS);
  const n = save(s, STARTER.replace("CLAIM\n", "CLAIM\nMy hook.").replace("EXPLAIN\n", "EXPLAIN\nMy point.")); assert.equal(n.hook, "My hook."); assert.deepEqual(n.body, ["My point."]); assert.match(docOf(n), /PATTERN INTERRUPT/);
});
test("the AI's cues go on the page without touching a word or his own cues", () => {
  const s = S(), d = docOf(s), out = withCues(s, d, [{ n: 1, section: "make the claim", move: "on [the] couch", do: "" }, { n: 3, section: "Pattern interrupt", do: "do: look up" }, { n: 99, move: "x" }]);
  assert.match(out, /^MAKE THE CLAIM\n\[on the couch\]\nStop/); assert.match(out, /PATTERN INTERRUPT\n\[do: look up\]\nPay before it\./); assert.deepEqual([readPage(out).hook, ...readPage(out).rest], [readPage(d).hook, ...readPage(d).rest]);
  const mine = save(s, d.replace("EXPLAIN\n", "EXPLAIN\n[walk outside]\n")); assert.match(withCues(mine, docOf(mine), [{ n: 2, section: "Proof", move: "stay in" }]), /EXPLAIN\n\[walk outside\]\nIt reports/);
});
test("an AI draft becomes a page, and saving it keeps cues out of the words", () => {
  const doc = draftDoc([{ section: "make the claim", do: "hold up a card", says: "Paid on time and your score still dropped?" }, { section: "Explain", move: "[walk] to the desk", says: "It's the date." }, { says: "" }, { says: "[Not a cue] EXPLAIN" }]);
  assert.equal(doc, "MAKE THE CLAIM\n[do: hold up a card]\nPaid on time and your score still dropped?\n\nEXPLAIN\n[walk to the desk]\nIt's the date.\n\nNot a cue EXPLAIN");
  const s = save(S({ hook: "", hooks: [], hookPick: null, body: [], cta: "" }), doc); assert.equal(s.hook, "Paid on time and your score still dropped?"); assert.deepEqual(s.body, ["It's the date.", "Not a cue EXPLAIN"]); assert.equal(draftDoc(null as never), "");
});
