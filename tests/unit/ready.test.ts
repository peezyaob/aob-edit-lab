import test from "node:test";
import assert from "node:assert/strict";
import { allSet, askLine, fullText, needs, openDay, pdfOf, wordMissing } from "../../app/src/room/ready.ts";
import { cleanKit, cleanWork, kitPrompt, MODES, type Kit } from "../../supabase/functions/_shared/room.ts";

const kit = (x: Partial<Kit> = {}): Kit => ({ caption: "Two dates on your bill matter. Comment DATES and I'll send the list.", tags: ["credittips"], cover: "Two dates", still: 0, keyword: "DATES", freebie: { title: "Two Dates Checklist", intro: "Do this today.", items: ["Open your bill."] }, set: true, ...x });
const said = (k: Kit | undefined, d = "2027-01-05") => needs(k, d).map(n => n.text).join(" ");
test("a finished kit with a day is ready, and each missing thing is named", () => {
  assert.ok(allSet(kit(), "2027-01-05")); assert.match(said(undefined), /no caption/); assert.match(said(kit(), ""), /no day/);
  assert.match(said(kit({ set: false })), /Set up DATES/); assert.match(said(kit({ keyword: "" })), /no word to comment/); assert.match(said(kit({ caption: "x".repeat(2300) })), /too long/);
});
test("the caption and the freebie always ask for the same word", () => {
  const k = kit({ caption: "Two dates matter. Your updates matter." }); assert.ok(wordMissing(k)); assert.ok(!wordMissing({ ...k, caption: k.caption + "\n\n" + askLine(k) }));
  assert.match(said(kit({ freebie: null, keyword: "" })), /comment DATES, but nothing is sent/); assert.equal(said(kit({ caption: "Follow for the next one.", freebie: null, keyword: "" })), "");
});
test("words that read as a promise are pointed out but don't block", () => { const k = kit({ cover: "Guaranteed approval" }); assert.match(said(k), /promise/); assert.ok(allSet(k, "2027-01-05")); });
test("hashtags go under the caption", () => assert.ok(fullText(kit()).endsWith("\n\n#credittips")));
test("the next open day skips taken days and full weeks", () => {
  assert.equal(openDay([], "2027-01-04"), "2027-01-05"); assert.equal(openDay(["2027-01-05"], "2027-01-04"), "2027-01-06");
  assert.equal(openDay(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"], "2027-01-04"), "2027-01-11");
});
test("a saved kit is cleaned, and a video without one has none", () => {
  const k = cleanKit({ caption: " Hi ", tags: ["#Credit Tips", "", 4, "credit"], keyword: "my list!", still: 40, freebie: { title: "T", items: [] } })!;
  assert.deepEqual([k.caption, k.tags, k.keyword, k.still, k.freebie, k.set], ["Hi", ["CreditTips", "credit"], "MYLIST", 0, null, false]); assert.ok(!("kit" in cleanWork({}, MODES[0]))); assert.equal(cleanWork({ kit: k }, MODES[0]).kit!.caption, "Hi");
});
test("the Director writes it from the last spoken line, and a freebie only when asked for", () => {
  const w = cleanWork({ lines: [{ part: "ask", text: "Comment DATES." }] }, MODES[0]);
  assert.ok(kitPrompt("T", MODES[0], w, "all").includes('last spoken line is: "Comment DATES."')); assert.ok(kitPrompt("T", MODES[0], w, "all").includes("one ask only")); assert.ok(kitPrompt("T", MODES[0], w, "freebie").includes("always write one"));
});
test("the freebie's PDF points at every part of itself", () => {
  const b = pdfOf([1, 2].map(n => ({ jpeg: new Uint8Array([255, 216, n]), w: 1275, h: 1650 }))), t = Buffer.from(b).toString("latin1"), start = Number(/startxref\n(\d+)/.exec(t)![1]);
  assert.ok(t.startsWith("%PDF-1.4") && t.slice(start).startsWith("xref")); [...t.slice(start).matchAll(/(\d{10}) 00000 n/g)].forEach((m, i) => assert.ok(t.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
});
