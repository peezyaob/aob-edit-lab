// One video to a campaign: statuses and the plain picking rules. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { PIECES, askedFor, captionsFor, carouselsFor, chosen, cutdowns, draftNote, noteHead, noteRoom, quoteLines, sentences, span, statusOf, withTaps, type Cue, type Data, type PieceId } from "../../app/src/lib/campaign.ts";

const data = (video: Record<string, unknown> = {}, x: Partial<Data> = {}): Data => ({ video: { id: "v1", title: "Late payments", ...video }, script: null, cars: [], renders: [], lines: [], cuts: [], footage: "none", ...x });
const st = (id: PieceId, video?: Record<string, unknown>, x?: Partial<Data>) => { const s = statusOf(id, data(video, x)); return s.state + ": " + s.text; };
const piece = (id: PieceId) => PIECES.find(p => p.id === id)!;
/** One cue per sentence, `len` seconds each, back to back. */
const talk = (lines: string[], len = 5): Cue[] => lines.map((text, i) => ({ start: i * len, end: (i + 1) * len, text }));

test("caption chunks become sentences with the cues' own times", () => {
  const out = sentences([{ start: 2, end: 3, text: "two reports." }, { start: 0, end: 2, text: "Pull your" }, { start: 3, end: 5, text: "Read them. Then" }, { start: 5, end: 6, text: "call." }, { start: 9, end: 10, text: "no full stop" }, { start: 12, end: 13, text: "after a gap" }]);
  assert.deepEqual(out, [{ text: "Pull your two reports.", start: 0, end: 3 }, { text: "Read them.", start: 3, end: 5 }, { text: "Then call.", start: 3, end: 6 }, { text: "no full stop", start: 9, end: 10 }, { text: "after a gap", start: 12, end: 13 }]);
  assert.deepEqual(sentences([]), []); assert.deepEqual(sentences([{ start: 5, end: 5, text: "x" }, null as never]), []);
  assert.equal(sentences([{ start: 0, end: 2, text: "Pay 30.5 percent now." }]).length, 1);
});
test("lines follow the rules shown on the page", () => {
  const cues = talk(["Pay your card before the statement date.", "And that is why it works for you.", "Comment LETTER and I will send it.", "Too short.", "Pay your card before the statement date.", "The office was quiet that whole morning.", "We guarantee your score goes up 40 points."]);
  const out = quoteLines(cues); assert.deepEqual(out.map(x => x.text), ["Pay your card before the statement date.", "The office was quiet that whole morning.", "We guarantee your score goes up 40 points."]);
  assert.deepEqual(out.map(x => x.check), [false, false, true]); assert.equal(out[0].why, "a do or don't, speaks to “you”, short"); assert.deepEqual([out[0].start, out[0].end], [0, 5]);
  assert.equal(quoteLines(talk(Array.from({ length: 9 }, (_, i) => `Your report has line number ${i} on it.`))).length, 6);
});
test("a sentence cut short by a pause is not offered as a whole one", () => {
  const cues = [{ start: 0, end: 3, text: "Pay your card before the" }, { start: 4, end: 7, text: "next statement date comes around again." }, { start: 7, end: 10, text: "Read both dates on your report." }];
  assert.deepEqual(quoteLines(cues).map(x => x.text), ["Read both dates on your report."]);
  const long = talk(Array.from({ length: 10 }, (_, i) => `You never pay line ${i} late.`)).map((c, i) => i === 4 ? { ...c, text: "You never pay the line that", end: c.end - 1 } : c);
  for (const c of cutdowns(long)) { assert.match(c.text, /\.$/); assert.ok(!/line that/.test(c.text)); }
  assert.ok(cutdowns(long).length);
});
test("wording that could read as a promise is flagged", () => {
  for (const t of ["We are removing every late payment for you.", "You can raise your score with one letter.", "Your report looks different in 30 days.", "You gain a hundred points from this."]) assert.equal(quoteLines([], t)[0].check, true, t);
  assert.equal(quoteLines([], "Read both dates on your report.")[0].check, false);
});
test("sentences split without a lookbehind, which older iPhones can't load", async () => {
  const { readFileSync } = await import("node:fs"); for (const f of ["lib/campaign.ts", "lib/growth.ts", "screens/Campaign.tsx", "screens/GrowthParts.tsx"]) assert.doesNotMatch(readFileSync(new URL("../../app/src/" + f, import.meta.url), "utf8"), /\(\?<[=!]/, f);
});
test("a long title is never cut inside an emoji, which the database refuses", () => { const h = noteHead({ id: "v1", title: "a".repeat(89) + "\u{1F600}b" }, piece("reel")); assert.ok(h.includes("\u{1F600}”")); assert.equal(encodeURIComponent(h).length > 0, true); });
test("a transcript without times gives lines but no ranges", () => {
  const [x] = quoteLines([], "Your report shows both dates. Um yes."); assert.deepEqual([x.text, x.start, x.end], ["Your report shows both dates.", null, null]); assert.deepEqual(quoteLines([], ""), []);
});
test("cutdowns are 12 to 30 seconds of whole sentences and never overlap", () => {
  const cues = talk(Array.from({ length: 14 }, (_, i) => i % 5 === 1 ? "And it goes on from there." : `You never pay line ${i} late.`)), cuts = cutdowns(cues);
  assert.ok(cuts.length >= 2 && cuts.length <= 3); const starts = new Set(cues.map(c => c.start)), ends = new Set(cues.map(c => c.end));
  cuts.forEach((c, i) => { const len = c.end - c.start; assert.ok(len >= 12 && len <= 30); assert.ok(starts.has(c.start) && ends.has(c.end)); assert.ok(!/^And/.test(c.text)); if (i) assert.ok(c.start >= cuts[i - 1].end); });
  assert.ok(cutdowns(cues.map((c, i) => i === 3 ? { ...c, text: "We guarantee it for you today." } : c)).every(c => !/guarantee/.test(c.text)));
  assert.deepEqual(cutdowns(cues.slice(0, 5)), []); // 25 seconds is already short
  assert.deepEqual(cutdowns(cues.map(c => ({ ...c, start: c.start * 2, end: c.start * 2 + 5 }))), []); // gaps of 5 seconds
});
test("ranges round out, so the last word is kept", () => { assert.equal(span(5.9, 71.2), "0:05 to 1:12"); assert.equal(span(59.1, 59.9), "0:59 to 1:00"); });
test("each status says only what the documents say", () => {
  assert.equal(st("reel", { stage: "posted" }), "have: Posted."); assert.match(st("reel", { stage: "variants", pickedVariant: "Viral" }), /^have: Picked: Viral/); assert.match(st("reel", { stage: "variants" }), /^wait/);
  assert.equal(st("reel", {}, { renders: [{ status: "completed", output_url: "https://x" }, { status: "failed" }] }), "have: 1 version rendered. Not approved to post."); assert.match(st("reel", {}, { renders: null }), /couldn't be checked/); assert.equal(st("reel"), "none: Not finished yet.");
  assert.equal(st("cover", { variants: [{ cover: "abcdef1" }, { cover: "x" }] }), "have: 1 cover made."); assert.match(st("cover", { coverRequested: "2026-12-02T01:00:00Z" }), /^wait: Asked for on Dec 1, 2026\. Not here/); assert.match(st("cover"), /^none/);
  assert.equal(st("carousel", {}, { cars: [{ status: "posted" }, { pickedVersion: "A" }, {}] }), "wait: 3 carousels: 1 posted, 1 picked, 1 waiting for your pick."); assert.match(st("carousel", {}, { cars: null }), /Couldn't check/); assert.match(st("carousel"), /^none/);
  assert.match(st("quote"), /^unknown: No lines/); assert.equal(st("story", { stories: [{ id: "abcdef1" }, { url: "http://no" }] }), "have: 1 frame made. You post Stories yourself.");
  assert.match(st("cutdown", { retest: { url: "https://x" } }), /^wait/); assert.match(st("cutdown", { retest: { approved: true } }), /^have/); assert.match(st("cutdown", {}, { footage: "short" }), /already fit in 30/); assert.match(st("cutdown"), /no timed transcript/);
  assert.match(st("followup", {}, { script: { id: "s", closer: { part2: "The letter" } } }), /names a part 2/); assert.match(st("followup"), /^unknown: Scripts don't record/);
  for (const x of [st("carousel", {}, { cars: null }), st("reel", {}, { renders: null })]) assert.match(x, /^unknown/); // not checked is never "not made"
  for (const p of PIECES) assert.doesNotThrow(() => statusOf(p.id, data({ variants: [null, "x"], stories: "x", retest: "x" }, { script: { id: "s" } })));
});
test("carousels match by script or by the Reel's title, and never on empty names", () => {
  const cars = [{ id: "a", scriptId: "s1" }, { id: "b", from: "late  Payments!" }, { id: "c", from: "Other" }, { id: "d" }];
  assert.deepEqual(carouselsFor({ title: "Late payments", scriptId: "s1" }, null, cars).map(c => c.id).sort(), ["a", "b"]); assert.deepEqual(carouselsFor({}, null, cars), []);
});
test("captions are listed once each", () => assert.deepEqual(captionsFor({ variants: [{ label: "Viral", caption: "Hi" }, { name: "B", caption: " Hi " }] }, { id: "s", caption: "Mine" }), [{ from: "Viral", text: "Hi" }, { from: "Your script", text: "Mine" }]));
test("picks keep ids this page doesn't know", () => {
  assert.deepEqual(chosen({ campaignPieces: ["quote", 4, "podcast"] }), ["quote", "podcast"]); assert.deepEqual(chosen({}), []); assert.deepEqual(withTaps(["quote", "podcast"], new Map([["quote", false], ["cover", true]])), ["podcast", "cover"]); assert.deepEqual(withTaps(["cover"], new Map([["cover", true]])), ["cover"]);
});
test("a note fits the limit, leaves risky lines out and can be found again", () => {
  const v = { id: "v1", title: "T".repeat(300) }, lines = quoteLines(talk(Array.from({ length: 6 }, (_, i) => `Your ${i} ${"longword ".repeat(20)}ends.`)));
  const p = piece("quote"), body = draftNote(v, p, { lines, cuts: [], script: null }), full = noteHead(v, p) + "\n" + body;
  assert.ok(full.length <= 800 && body.length <= noteRoom(v, p)); assert.ok(body.split("\n").slice(1).every(l => /\(\d+:\d\d to \d+:\d\d\)$/.test(l)));
  assert.equal(draftNote(v, p, { lines: [{ text: "We guarantee it for you.", start: 0, end: 1, why: "", check: true }], cuts: [], script: null }), "Please make quote posts.");
  assert.equal(draftNote(v, piece("followup"), { lines: [], cuts: [], script: { id: "s", closer: { part2: "The letter" } } }), "Please write a follow-up script.\nPart 2 idea from the script: The letter");
  assert.equal(draftNote({ ...v, projectType: "commercial", brandId: "b1", references: [{ note: "Client: Corner Bakery" }] }, piece("cover"), { lines: [], cuts: [], script: null }), "Please make a cover.\nThis commercial is for a client, Corner Bakery. Use the client's words and look, not AOB's name, handle, logo or call to action.");
  const notes = [{ id: "1", text: full, at: "2026-12-01" }, { id: "2", text: full, at: "2026-12-05" }, { id: "3", text: noteHead({ id: "v2", title: "T" }, p), at: "2026-12-09" }, { id: "4" }];
  assert.equal(askedFor(v, p, notes)?.id, "2"); assert.equal(askedFor(v, piece("cover"), notes), null);
});
