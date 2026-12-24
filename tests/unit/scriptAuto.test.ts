// What the Lab fills in by itself: only blanks, only from the script's own words, and never twice. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Script } from "../../app/src/lib/scriptModel.ts";
import { aiIsOlder, applyPlan, asText, AUTO, autoFill, canFill, followWords, forBoard, isAi, isAuto, isCode, marksOf, notesKey, numbersIn, stressList, withFill, withFollow, wordsKey, writePlan } from "../../app/src/lib/scriptAuto.ts";
import { clashes, duplicateOf, formPatch, paidWaits, settled, typed, typedPatch, withPaid } from "../../app/src/lib/scriptForm.ts";
import { allLines, attach, placeShots, scenesOf, stressParts } from "../../app/src/lib/scenes.ts";

const A = (x: Partial<Script> = {}): Script => ({ id: "a", title: "The date that matters", hook: "Your score is stuck.", body: ["Your card reports around the statement date.", "Pay it 3 days before that.", "Then a $1,000 limit looks 90% open."], cta: "Comment CREDIT and I will send the steps.", status: "new", ...x });
const B = (x: Partial<Script> = {}): Script => ({ id: "b", title: "Send this letter first", kind: "storytime", hook: "Why did they stop calling me?", body: ["I sent one letter.", "I kept the envelope as proof."], cta: "Save this.", setup: "Car", status: "new", ...x });
const words = (s: Script) => [s.title, s.hook, ...(s.hooks || []).map(h => h.text), ...(s.body || []), s.cta, s.filming, s.setup].join("\n");

test("every blank gets text, and the marks hold exactly what was written", () => {
  const p = autoFill(A()); assert.deepEqual(AUTO.filter(k => !(k in p)), ["keyFacts"], "which lines are facts is not guessed");
  for (const k of AUTO) if (k in p) assert.equal(p.autoFilled![k], asText(k, p[k]), k);
  for (const k of ["recheck", "editedAt", "updatedAt", "approved", "delivery", "title", "hook", "body"]) assert.ok(!(k in p), k);
  assert.deepEqual(autoFill(withFill(A())), {}, "a second look changes nothing"); assert.deepEqual(autoFill(A()), p, "the same script reads the same every time");
});
test("nothing someone wrote is touched, and a cleared field is not refilled", () => {
  const s = withFill(A({ wardrobe: "My hoodie", shots: [{ what: "Wide", where: "Kitchen" }], targetSec: 45, stressWords: ["card"] }));
  assert.equal(s.wardrobe, "My hoodie"); assert.equal(s.shots!.length, 1); assert.equal(s.targetSec, 45); assert.deepEqual(s.stressWords, ["card"]); assert.ok(!("wardrobe" in s.autoFilled!));
  const { patch } = formPatch(s, { props: "", wardrobe: "" }); assert.deepEqual(patch.autoFilled, { props: s.autoFilled!.props, wardrobe: "" });
  const after = { ...s, ...patch, autoFilled: { ...s.autoFilled, ...patch.autoFilled as object } } as Script; assert.deepEqual(autoFill(after), {}); assert.equal(withFill(after).props, ""); assert.equal(withFill(after).wardrobe, "");
  const old = formPatch(A({ delivery: "Slow and calm" }), { delivery: "" }).patch; assert.deepEqual(autoFill(A({ ...old } as Partial<Script>)).deliveryNotes, undefined);
});
test("filmed, skipped and trashed scripts are left alone, and so is an empty one", () => {
  for (const status of ["filmed", "skipped", "trashed"]) { assert.ok(!canFill(A({ status }))); assert.deepEqual(autoFill(A({ status })), {}); }
  assert.deepEqual(autoFill({ id: "x", title: "Nothing yet" }), {});
});
test("a code in delivery stays there and the notes go beside it", () => {
  for (const c of ["f2c", "broll", "walk", "green-screen", "voice_over"]) assert.ok(isCode(c), c);
  for (const c of ["", "Calm", "calm", "Slow and calm", "loud!"]) assert.ok(!isCode(c), c);
  const s = withFill(A({ delivery: "f2c" })); assert.equal(s.delivery, "f2c"); assert.ok(s.deliveryNotes!.length > 20); assert.equal(notesKey(s), "deliveryNotes");
  const t = withFill(A({ delivery: "Slow and calm" })); assert.equal(notesKey(t), "delivery"); assert.ok(!("deliveryNotes" in t));
});
test("no number that the script does not have", () => {
  assert.deepEqual(numbersIn("Under 30% in 7.5 days, $1,000 not B2B or 10 points."), ["30%", "7.5 days", "$1,000", "10 points"]); assert.deepEqual(numbersIn("1. Pull it."), []);
  for (const s of [A(), B(), A({ hooks: [{ text: "Your score is stuck." }, { text: "Stop." }], hookPick: "all" }), B({ filmHook: "drop", shoot: "walk" }), B({ shoot: "greenscreen", setup: undefined }), B({ shoot: "broll" })]) {
    const p = writePlan(s), have = new Set(words(s).match(/\d+/g) || []);
    for (const k of AUTO) if (k !== "targetSec" && k !== "interrupts" && k !== "sceneNotes") for (const n of asText(k, p[k]).match(/\d+/g) || []) assert.ok(have.has(n), k + " made up " + n);
    for (const n of asText("interrupts", p.interrupts).replace(/^Part \d+/gm, "").match(/\d+/g) || []) assert.ok(have.has(n), "interrupts made up " + n);
  }
});
test("the caption, cover and stress words are the script's own", () => {
  for (const s of [A(), B()]) {
    const p = writePlan(s), flat = words(s).replace(/\s+/g, " "); for (const l of String(p.caption).split("\n\n")) assert.ok(flat.includes(l), l);
    assert.ok(flat.includes(String(p.cover))); assert.ok(flat.includes(String(p.onScreenHook))); assert.ok(String(p.cover).length <= 60 && String(p.onScreenHook).length <= 90);
    for (const w of (p.stressWords as string[]) || []) assert.ok(scenesOf(s).some(x => stressParts(x.text, [w]).some(y => y.on)), w);
  }
  assert.ok(!/@/.test(JSON.stringify({ ...writePlan(A({ cta: "Follow @someone for more." })), sceneNotes: 0, autoFilled: 0 })));
});
test("it reads for this script: the place, the things and the lines", () => {
  const a = writePlan(A()), b = writePlan(B()); for (const k of ["props", "lighting", "filming", "deliveryNotes", "graphics", "interrupts", "cameraAngles"]) assert.notEqual(a[k], b[k], k);
  assert.match(String(b.filming), /car/); assert.match(String(b.props), /letter/i); assert.match(String(a.graphics), /CREDIT/); assert.match(String(a.editNotes), /3 days/);
  const own = writePlan(A({ shots: [{ what: "Walking toward the camera", where: "Outside" }, { what: "Close up at the table", where: "Kitchen" }] })); assert.match(String(own.cameraAngles), /Outside: walking toward the camera\.\nKitchen: close up\./); assert.equal(own.setup, "Outside");
  assert.equal(writePlan(A({ filming: "DESK SETUP. Window light." })).setup, "Desk"); assert.match(String(writePlan(A({ filming: "DESK SETUP. Window light." })).lighting), /window light/i);
});
test("each filled shot belongs to its line, and is not repeated beside it", () => {
  const s = withFill(A()), scenes = scenesOf(s), { by } = placeShots(s, scenes); assert.deepEqual([...by.keys()].sort(), scenes.map((_, i) => i));
  assert.equal(placeShots(forBoard(s), scenes).by.size, 0); assert.equal(forBoard({ ...s, shots: [{ what: "Say: mine", where: "" }] }).shots!.length, 1);
});
test("a fill is never an unsaved change or a clash, whoever saved it first", () => {
  const raw = A(), s = withFill(raw); assert.deepEqual(formPatch(s, {}).patch, {});
  const d = typed(s, { edits: {}, base: {} }, "props", "Mine"), { patch } = formPatch(s, d.edits); assert.ok(!("autoFilled" in patch));
  assert.deepEqual(clashes(patch, d.base, s, raw), [], "the fill never saved"); assert.deepEqual(clashes(patch, { props: null }, raw, s), [], "it saved after typing began"); assert.deepEqual(clashes(patch, d.base, s, { ...s, props: "Theirs" }), ["props"]);
});
test("words can change and the filled notes follow, or go with their line", () => {
  const s = withFill(A()), { patch } = formPatch(s, { body: "Pay it 3 days before that.\n\nSomething about an entirely different topic now." }), n = patch.sceneNotes as { says: string }[];
  assert.ok(n.some(x => x.says === "Pay it 3 days before that.")); assert.ok(n.every(x => ["Your score is stuck.", "Pay it 3 days before that.", "Something about an entirely different topic now.", A().cta].includes(x.says)), JSON.stringify(n));
});
test("the AI's version replaces blanks and filled text, nothing else", () => {
  const s = withFill(A({ wardrobe: "My hoodie", delivery: "f2c" })), p = applyPlan(s, { wardrobe: "Suit", props: "A letter", lighting: "Lamp", stressWords: "stuck, $1,000", targetSec: "9999", shots: "Hook up close | Desk\n- Hands", deliveryNotes: "f2c", caption: 5, bogus: "x", sceneNotes: "x" } as never, ["lighting"]);
  assert.deepEqual(Object.keys(p).sort(), ["autoFilled", "caption", "props", "shots", "stressWords"]); assert.deepEqual(p.stressWords, ["stuck", "$1,000"]); assert.deepEqual(p.shots, [{ what: "Hook up close", where: "Desk" }, { what: "Hands", where: "" }]);
  assert.ok(isAuto({ ...s, ...p, autoFilled: { ...s.autoFilled, ...p.autoFilled } } as Script, "props")); assert.deepEqual(applyPlan(s, null as never), {}); assert.deepEqual(stressList("a, 1,000,b"), ["a", "1,000", "b"]);
});
test("odd saved data never stops a script from opening, and a copy keeps its marks", () => {
  for (const x of [{ shots: [null, "x", { what: 5 }] }, { hooks: [null, { text: 5 }], hookPick: "7" }, { body: "str" }, { plan: { gather: "x" } }, { plan: [] }, { autoFilled: "x" }, { hook3: "x" }, { sceneNotes: "x" }, { filming: 5, delivery: {} }, { cta: ["x"] }]) assert.doesNotThrow(() => withFill(A(x as never)), JSON.stringify(x));
  assert.deepEqual(duplicateOf(withFill(A())).autoFilled, withFill(A()).autoFilled);
});

// ---- Claims, and words that change ----
const saved = (s: Script, p: Record<string, unknown>) => ({ ...s, ...p, autoFilled: { ...s.autoFilled, ...(p.autoFilled as object || {}) } }) as Script;
/** Every field that quotes the script, except the shot list and the line a scene note is filed under. */
const quoting = (s: Script) => { const p = writePlan(s); return ["onScreenHook", "cover", "caption", "keyFacts", "graphics", "interrupts", "stressWords", "deliveryNotes", "filming", "cameraAngles", "editNotes", "props", "sceneNotes"].map(k => asText(k, p[k])).join("\n"); };
const C = (hook: string, body: string[], x: Partial<Script> = {}) => A({ title: "Collections explained", hook, body, cta: "Comment LETTER and I will send it.", ...x });

test("a long hook is never cut down to a claim without its condition", () => {
  for (const hook of ["You can remove a charge off, but only if it is reported wrong and you can prove it to the bureau in writing.", "Do not pay that old collection, until you check the date it was first reported late and who really owns it now."]) {
    const p = writePlan(C(hook, ["Pull the report first."])), half = hook.split(",")[0];
    assert.equal(p.onScreenHook, "Collections explained"); assert.equal(p.cover, "Collections explained");
    for (const k of AUTO) if (k !== "sceneNotes") for (const l of asText(k, p[k]).split("\n")) assert.ok(!l.includes(half) || l.includes(hook), k + ": " + l);
  }
  const one = writePlan(C("You can remove a charge off, but only if it is reported wrong and you can prove it to the bureau in writing.", ["Pull it."], { title: "@someone" })); assert.ok(!("onScreenHook" in one) && !("cover" in one));
  for (const next of ["But only if it is reported wrong.", "Only if the bank agrees.", "Unless you already paid it.", "It only works on errors.", "If it is not yours.", "Does not work on every account.", "Results vary."]) assert.ok(!/remove a charge off/i.test(quoting(C("You can remove a charge off.", [next, "Pull the report first."]))), next);
  assert.equal(writePlan(C("Your card is stuck.", ["Pull the report first."])).onScreenHook, "Your card is stuck");
});
test("a claim the script takes back is not quoted anywhere", () => {
  for (const body of [["People say paying a collection adds 100 points.", "That is a lie."], ["People say paying a collection adds 100 points. That is a lie."], ["Paying a collection adds 100 points.", "Wrong."], ["Paying a collection adds 100 points.", "Everyone repeats it.", "It’s not true."], ["You’ve heard paying a collection adds 100 points."],
    ["Here is the biggest myth in credit.", "Paying a collection adds 100 points."], ["Myth: paying a collection adds 100 points."], ["TikTok told you paying a collection adds 100 points."], ["Paying a collection adds 100 points.", "They do not."], ["You will hear that paying a collection adds 100 points."]]) {
    const s = C("Read this before you pay.", [...body, "Pull your report and check the date on it.", "Do it before you call anyone.", "Say nothing on the phone.", "They have 30 days to answer your letter."]), all = quoting(s);
    assert.ok(!/100 points/.test(all), body.join(" / ") + "\n" + all);
  }
  const h = quoting(C("Paying a collection adds 100 points.", ["That is a lie.", "Pull the report first."], { title: "Paying a collection adds 100 points" })); assert.ok(!/100 points/.test(h), h);
  // A number alone on screen loses the "not" and the "up to".
  for (const t of ["Paying it will not add 100 points.", "You can get up to 100 points back.", "But only if they were wrong. You get 100 points back."]) { const p = writePlan(C("Read this before you pay.", [t])); assert.ok(!/100 points(,| big| lands)/.test(asText("graphics", p.graphics) + asText("sceneNotes", p.sceneNotes) + asText("interrupts", p.interrupts)) && !asText("stressWords", p.stressWords).includes("100"), t); }
});
test("a screen line or a title that no longer matches the words is not used", () => {
  const h = { read: "30 days to answer" }; assert.equal(writePlan(C("They have 30 days to answer.", ["Send it."], { hook3: h })).onScreenHook, "30 days to answer"); assert.notEqual(writePlan(C("They have 45 days to answer.", ["Send it."], { hook3: h })).onScreenHook, "30 days to answer");
  assert.equal(writePlan(C("They have 45 days to answer.", ["Send it."], { title: "The 30 days rule" })).cover, "They have 45 days to answer");
});
test("when the words change, the Lab's own text changes in the same save and his does not", () => {
  const s0 = withFill(C("Read this before you pay.", ["Paying it adds 100 points.", "They have 30 days to answer your letter."])), off = formPatch(s0, { props: "", wardrobe: "My red hoodie" }).patch, s = saved(s0, off);
  const { patch } = formPatch(s, { body: "They have 45 days to answer your letter." }), t = saved(s, patch);
  assert.match(asText("shots", s.shots), /100 points[^]*30 days/); assert.match(asText("shots", t.shots), /45 days/); assert.match(String(t.deliveryNotes), /45 days/);
  for (const k of AUTO) assert.ok(!/30 days|100 points/.test(asText(k, t[k])), k + ": " + asText(k, t[k])); assert.ok(!/30 days/.test(JSON.stringify(t.sceneNotes)));
  assert.equal(t.props, ""); assert.equal(t.wardrobe, "My red hoodie"); assert.ok(!("props" in patch) && !("wardrobe" in patch));
  for (const k of AUTO) if (k !== "props" && k !== "wardrobe") assert.ok(isAuto(t, k) || !asText(k, t[k]), k); assert.deepEqual(autoFill(t), {}, "nothing is left to fill"); assert.ok(Number(formPatch(s, { body: "They have 45 days to answer your letter. ".repeat(12) }).patch.targetSec) > Number(s.targetSec));
  const both = formPatch(s, { body: "They have 45 days to answer your letter.", caption: "Mine: 30 days", graphics: "" }).patch; assert.equal(both.caption, "Mine: 30 days"); assert.equal(both.graphics, "");
  assert.deepEqual(Object.keys(formPatch(s, { title: "New title" }).patch).sort(), ["title", "updatedAt"]); assert.equal(formPatch(s, { hooks: ["Read this before you call."] }).patch.lighting, undefined, "the light he planned stays when only the hook changes");
  assert.deepEqual(followWords(C("a", ["b"]), { body: ["c"] }), {}, "nothing was filled, so nothing follows"); assert.deepEqual(followWords({ ...s, status: "filmed" }, { body: ["c"] }), {});
});
test("a field with nothing left to say goes blank, and fills again when there is something", () => {
  const s = withFill(C("Read this now.", ["Never call them."], { cta: "" })), none = saved(s, formPatch(s, { hooks: ["Read this."], body: "Call them." }).patch); assert.ok(s.stressWords!.includes("never")); assert.deepEqual(none.stressWords, []); assert.deepEqual(autoFill(none), {});
  const back = saved(none, formPatch(none, { body: "Always call them." }).patch); assert.deepEqual(back.stressWords, ["always"]);
  const typedIn = saved(none, formPatch(none, { stressWords: "call" }).patch), cleared = saved(typedIn, formPatch(typedIn, { stressWords: "" }).patch); assert.equal(formPatch(cleared, { body: "Always call them." }).patch.stressWords, undefined, "he cleared it himself");
});
test("another hook, and words changed somewhere else, count as new words", () => {
  const s = withFill(A({ hooks: [{ text: "Your score is stuck." }, { text: "They have 30 days." }], hookPick: "0" })), p = withFollow(s, { hookPick: "1" }); assert.equal(p.onScreenHook, "They have 30 days"); assert.match(String(p.caption), /^They have 30 days\./); assert.deepEqual(withFollow(s, { favorite: true }), { favorite: true });
  const out = { ...withFill(C("Read this.", ["They have 30 days to answer."], { wardrobe: "Mine" })), body: ["They have 45 days to answer."] } as Script, f = withFill(out); assert.match(asText("shots", f.shots), /45 days/); assert.ok(!/30 days/.test(asText("shots", f.shots))); assert.equal(f.wardrobe, "Mine"); assert.deepEqual(autoFill(f), {}); assert.equal(marksOf(f).words, wordsKey(f));
});
test("a result claim is never quoted on screen or in the post, whatever the lines around it say", () => {
  const post = (s: Script) => { const p = writePlan(s); return ["onScreenHook", "cover", "caption", "keyFacts", "graphics", "interrupts"].map(k => asText(k, p[k])).join("\n"); };
  const lines: [string, string][] = [["We can delete anything in 30 days.", "Then they take your money."], ["We guarantee 100 points.", "Then they take your money."], ["We erase bad credit in 30 days.", "Any company that says that is breaking the law."], ["A CPN gives you a fresh 750 score.", "It is a federal crime."],
    ["New credit file in 24 hours.", "That is fraud."], ["A charge off can be deleted in 30 days.", "I can’t promise that."], ["My client went up 140 points in 60 days.", "Your results will be different."], ["A goodwill letter gets late payments removed in 30 days.", "In some cases."],
    ["Medical debt under $500 stays off your report.", "That was the old rule."], ["Pay it off and your score jumps 100 points overnight.", "I wish it worked that way."], ["Checking your own score costs you 10 points.", "Closing a card fixes it."], ["You get approved the next day.", "Send the letter."], ["He went from 520 to 780.", "Send the letter."], ["They wiped it clean within a week.", "Send the letter."], ["Every account came off.", "Send the letter."]];
  for (const [claim, next] of lines) {
    for (const s of [C("Do not trust these companies.", ["Here is what they tell you.", claim, next, "Pull your report and read it."]), C(claim, [next, "Pull your report and read it."]), C("Read this first.", ["Pull your report."], { title: claim, cta: "Comment LETTER. " + claim }), C("Read this first.", ["Pull your report."], { hook3: { read: claim } })])
      assert.ok(!post(s).toLowerCase().includes(claim.slice(0, -1).toLowerCase()) && !/\d+ (points|days|hours)|\$500|\b750\b/.test(post(s)), claim + "\n" + post(s));
    assert.ok(asText("shots", writePlan(C("Read this first.", [claim])).shots).includes(claim), "the shot list still says the line");
  }
  const p = writePlan(C("Your score jumps 100 points.", ["We delete it."], { title: "Get 100 points", cta: "" })); for (const k of ["onScreenHook", "cover", "caption", "keyFacts"]) assert.ok(!(k in p), k);
});
test("what viewers read comes from the title, the hook and the ask, never from the middle of the script", () => {
  const p = writePlan(C("Why does the collector keep calling?", ["Pull the report first.", "Closing an old card helps you.", "Wrong.", "They have 30 days to answer you.", "If they miss it, send the second letter."]));
  assert.equal(p.caption, "Why does the collector keep calling?\n\nComment LETTER and I will send it."); assert.equal(p.graphics, 'Open with "Why does the collector keep calling?" on screen.\nThe word LETTER on screen for the ask.');
  for (const body of [["A CPN gives you a fresh 750 score.", "It is a federal crime."], ["30 days and every collection is cleared.", "Nothing was cleared."], ["We make the whole thing painless.", "That is what he said on the phone."]]) {
    const q = writePlan(C("Stop buying these.", body, { title: "Dispute letters explained" })), seen = [q.caption, q.cover, q.onScreenHook, q.graphics, ...(q.sceneNotes as { graphic?: string }[]).map(n => n.graphic)].join("\n");
    for (const l of body) assert.ok(!seen.includes(l.slice(0, -1)), l + "\n" + seen); assert.ok(!("keyFacts" in q));
  }
  for (const t of ["30 days and your credit is fixed", "Raise your credit by 140", "Your credit goes up 140", "By Friday it is off your report", "90 days to a clean report", "Win every dispute", "Your debt is cancelled", "Bad credit fixed fast", "We fix your credit in no time", "Collections are cleared 9 times out of 10"]) {
    const q = writePlan(C(t + ".", ["Pull it first."], { title: t, cta: "" })); for (const k of ["caption", "cover", "onScreenHook"]) assert.ok(!(k in q), t + ": " + k);
  }
});
test("AI text is never replaced or removed by the Lab, and a note says when the words moved on", () => {
  const s0 = withFill(C("Read this before you pay.", ["You can remove a charge off.", "They have 30 days to answer your letter."], { hooks: [{ text: "Read this before you pay." }, { text: "Stop calling them." }], hookPick: "0" }));
  const fields = { caption: "What to do before you pay anyone.", graphics: "Put \"30 days\" in the corner.", cover: "3 checks before you pay", onScreenHook: "Read this before you pay", keyFacts: "The bureau answers in 30 days.", shots: "Say it at the desk | Desk" }, keys = Object.keys(fields), s = saved(s0, applyPlan(s0, fields));
  assert.ok(isAi(s, "caption") && !isAi(s, "lighting") && !aiIsOlder(s));
  const same = (t: Script, why: string) => { for (const k of keys) assert.deepEqual(t[k], s[k], why + ": " + k); };
  const other = saved(s, withFollow(s, { hookPick: "1" })); same(other, "another hook"); assert.ok(aiIsOlder(other)); assert.ok(!aiIsOlder(saved(other, withFollow(other, { hookPick: "0" }))), "back to the hook it was written for");
  const t = saved(s, formPatch(s, { body: "That is a lie.\n\nThey have 45 days to answer your letter." }).patch); same(t, "new words"); assert.ok(aiIsOlder(t) && isAi(t, "cover")); assert.ok(/45 days/.test(JSON.stringify(t.sceneNotes)), "the Lab's own text still follows");
  const out = withFill({ ...s, body: ["Keep a copy."] } as Script); same(out, "changed somewhere else"); assert.ok(aiIsOlder(out)); assert.ok(!aiIsOlder(withFill(A())), "no note without AI text");
  const again = saved(t, applyPlan(t, { ...fields, caption: "Newer." })); assert.equal(again.caption, "Newer."); assert.ok(!aiIsOlder(again));
  assert.ok(aiIsOlder(saved(t, applyPlan(t, fields, [], wordsKey(s)))), "the words changed while the AI was writing");
});
test("AI text that did not save waits with the typed text, shots too, and still counts as the AI's once saved", () => {
  const s = withFill(A()), p = applyPlan(s, { lighting: "Paid lamp.", shots: "Paid shot | Desk", props: "Paid prop", stressWords: "card, stuck" }), d = withPaid(s, typed(s, { edits: {}, base: {} }, "props", "Mine"), p);
  assert.ok(paidWaits(d.edits)); const { patch } = formPatch(s, d.edits); assert.equal(patch.props, "Mine"); assert.deepEqual(patch.shots, [{ what: "Paid shot", where: "Desk" }]);
  const t = saved(s, patch); for (const k of ["lighting", "shots", "stressWords"]) assert.ok(isAi(t, k), k); assert.ok(!isAuto(t, "props") && !aiIsOlder(t));
  // Saved together with new words, a paid shot list still counts as the AI's.
  const w = saved(s, withFollow(s, typedPatch(s, { ...d.edits, body: "Nothing like before." }).patch)); assert.ok(isAi(w, "shots")); assert.deepEqual(w.shots, [{ what: "Paid shot", where: "Desk" }]);
  // The save went through and only its answer was lost: nothing is waiting, and what he typed since stays.
  const now = settled(t, { ...d, edits: { ...d.edits, wardrobe: "Hat" } }); assert.ok(!paidWaits(now.edits) && !now.edits.ai); assert.deepEqual(now.edits, { wardrobe: "Hat" }); assert.deepEqual(settled(s, d), d);
  const u = saved(t, formPatch(t, { body: "Nothing like before." }).patch); assert.equal(u.lighting, "Paid lamp."); assert.ok(aiIsOlder(u));
});
test("shots the Lab wrote follow their line when he added his own, and his stay", () => {
  const s0 = withFill(C("Read this before you pay.", ["Paying it adds 100 points.", "They have 30 days to answer your letter."])), dog = { what: "My dog", where: "Porch" }, s = saved(s0, formPatch(s0, { shots: [...s0.shots!, dog] }).patch);
  const t = saved(s, formPatch(s, { body: "They have 45 days to answer your letter." }).patch), text = asText("shots", t.shots); assert.ok(!/100 points|30 days/.test(text), text); assert.match(text, /Say: They have 45 days/); assert.deepEqual(t.shots!.at(-1), dog); assert.equal(t.setup, s.setup);
  const w = saved(t, formPatch(t, { body: "They have 60 days to answer your letter." }).patch); assert.match(asText("shots", w.shots), /60 days/); assert.ok(!/45 days/.test(asText("shots", w.shots)));
  const ai0 = saved(s0, applyPlan(s0, { shots: "Say: They have 30 days | Desk" })), ai = saved(ai0, formPatch(ai0, { shots: [...ai0.shots!, dog] }).patch); assert.deepEqual(saved(ai, formPatch(ai, { body: "Something else." }).patch).shots, ai.shots, "AI shots stay");
});
test("notes and shots the Lab showed but never saved keep their marks", () => {
  const raw = A(), s = withFill(raw), notes = s.sceneNotes!.map((n, i) => i ? n : { ...n, angle: "Mine" }), { patch } = formPatch(s, { sceneNotes: notes });
  assert.equal((patch.autoFilled as Record<string, string>).sceneNotes, s.autoFilled!.sceneNotes); assert.ok((formPatch(s, { shots: s.shots!.slice(1) }).patch.autoFilled as object) && forBoard(saved(raw, formPatch(s, { shots: s.shots!.slice(1) }).patch)).shots!.every(x => !/^Say: /.test(x.what!)));
  const once = saved(raw, patch), cut = saved(once, formPatch(withFill(once), { body: "Pay it 3 days before that.\n\nA thing about something else entirely." }).patch), { by, loose } = attach(cut.sceneNotes, allLines(cut)); assert.equal(loose.length, 0); assert.equal(by.get(0)!.angle, "Mine"); assert.ok(!/90%/.test(JSON.stringify(cut.sceneNotes)));
  // The words edit alone, with the fill never saved: the same patch still carries the marks.
  const w = saved(raw, formPatch(s, { body: "Pay it 5 days before that." }).patch); assert.ok(isAuto(w, "sceneNotes") && /5 days/.test(JSON.stringify(w.sceneNotes)));
});
test("a save made from an old screen does not write over text typed on another device", () => {
  const s = withFill(C("Read this.", ["They have 30 days to answer."])), mine = typedPatch(s, { body: "They have 45 days to answer." }).patch, fresh = saved(s, { caption: "Typed on the phone" }); assert.ok(!("caption" in mine));
  assert.deepEqual(clashes(mine, {}, s, fresh), []); const p = withFollow(fresh, mine); assert.ok(!("caption" in p)); assert.match(asText("shots", p.shots), /45 days/);
});
