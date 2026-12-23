// What the Lab search does with typed words: fixed rules, no AI. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { changeAsk, examples, liveAnswer, searchLab, understand, videosNamed, type LabData, type Live } from "../../app/src/lib/assistant.ts";

const now = Date.parse("2026-12-23T12:00:00Z"), ago = (min: number) => new Date(now - min * 60000).toISOString();
const plan = { versions: [{ name: "Signature" }] };
const d: LabData = {
  videos: [
    { id: "a", title: "Your credit is your street rep", scriptId: "s0", stage: "review", turn: "you", directorPlan: plan, directorStatus: "ready", upload: { id: "ua", done: true }, updatedAt: ago(60), notes: [{ t: 65, text: "love this hook" }] },
    { id: "b", title: "Stop paying collections first", directorStatus: "analyzing", upload: { id: "ub", done: true }, updatedAt: ago(1) },
    { id: "c", title: "What 30% utilization really does", stage: "variants", upload: { id: "uc", done: true }, updatedAt: ago(90) },
    { id: "e", title: "Late payments", stage: "posted", upload: { id: "ue", done: true } },
    { id: "f", title: "Business credit from zero", upload: { done: false } },
  ],
  scripts: [{ id: "s0", title: "Closing cards", status: "new", hook: "Aye" }, { id: "s1", title: "Pay before the statement date", status: "new", approved: true, topic: "Credit" }, { id: "s2", title: "Gone", status: "skipped" }],
  cars: [{ id: "c1", title: "5 letters", createdAt: ago(10) }], designs: [{ id: "d1", name: "Street rep cover" }], inbox: [{ id: "m", read: false }, { id: "n", read: true }],
  status: v => v.stage === "variants" ? { label: "Ready to post", group: "needs" } : v.id === "b" ? { label: "AI Director planning", group: "working" } : { label: "Other", group: "done" },
};
const ask = (q: string, x: LabData = d) => understand(q, x, now), acts = (q: string) => ask(q).options.map(o => o.act), first = (q: string) => acts(q)[0];

test("the classic search still finds what it found, in the same order", () => {
  assert.deepEqual(searchLab("street", d).map(h => h.kind), ["Clip", "Design"]);
  assert.deepEqual(searchLab("closing", d).map(h => h.kind), ["Clip", "Script"], "a video is found by its script's title");
  assert.equal(searchLab("love this", d)[1].detail, "Note · 1:05 · love this hook");
  assert.equal(searchLab("gone", d).length, 0, "skipped scripts stay out"); assert.equal(searchLab("  ", d).length, 0);
  assert.deepEqual(first("statement date"), { go: "script", id: "s1", filmed: false });
  assert.deepEqual(first("find the 5 letters carousel"), { go: "carousel", id: "c1" });
  assert.deepEqual(first("rep street"), { go: "video", id: "a" }, "words in any order");
  const many = { ...d, videos: Array.from({ length: 20 }, (_, i) => ({ id: "x" + i, title: "Same " + i })) };
  assert.equal(ask("same", many).options.length, 14); assert.match(ask("same", many).say, /first 14/);
  assert.deepEqual(ask("zebra"), { say: "No clips, scripts, or notes match “zebra”.", options: [] });
});
test("what needs me comes from the same decisions as Home, plus unread messages", () => {
  const a = ask("What needs me?");
  assert.equal(a.say, "3 decisions waiting on you and 1 new message."); assert.equal(a.options.length, 4);
  assert.match(ask("what needs me", { ...d, later: { "c-c1": now + 1 } }).say, /1 put off until tomorrow/);
  assert.equal(ask("whats waiting on me", { ...d, videos: [], scripts: [], cars: [], inbox: [] }).say, "Nothing is waiting on you.");
});
test("asking about renders and failures asks for the live records", () => {
  for (const q of ["What's rendering?", "what’s rendering", "rendering", "anything being edited"]) assert.equal(ask(q).live, "making", q);
  for (const q of ["what failed", "did anything fail?", "what is stuck", "failed renders"]) assert.equal(ask(q).live, "failed", q);
  const live = (x: Partial<Live> = {}): Live => ({ seen: { a: { rows: [{ id: "1", version_index: 0, version_name: "Signature", status: "rendering", stage: "rendering", stage_at: ago(2), attempts: 1 }, { id: "2", version_index: 1, version_name: "Viral", status: "failed", error: "x", attempts: 3 }] } }, clips: [], team: [], done: true, ...x });
  const line = () => "Rendering the video";
  assert.deepEqual(liveAnswer("making", d, live(), line, now).options.map(o => o.key), ["va", "vb"]);
  assert.deepEqual(liveAnswer("failed", d, live(), line, now).options.map(o => o.key), ["va"]);
  assert.equal(liveAnswer("failed", d, live({ seen: {} }), line, now).say, "Nothing has failed.");
  assert.equal(liveAnswer("failed", d, live({ seen: {}, done: false }), line, now).say, "Checking the renders…");
  const miss = liveAnswer("failed", d, live({ seen: { a: { err: true } }, clips: null }), line, now).say;
  assert.match(miss, /could be checked/); assert.match(miss, /renders of 1 video couldn't be checked/); assert.match(miss, /AI clips didn't load/);
});
test("places and things to start", () => {
  for (const [q, to] of [["open the calendar", "calendar"], ["Calendar", "calendar"], ["new script", "script"], ["start a music video", "music"], ["upload a video", "upload"], ["go to my scripts", "scripts"], ["show me results", "results"], ["make a design", "design"], ["take me home", "home"], ["start a project", "start"], ["health", "health"]] as const)
    assert.deepEqual(first(q), { go: "place", to }, q);
  assert.deepEqual(acts("write a script about late fees").map(a => a.go), ["place", "idea"]);
});
test("an idea is caught in the words that were typed", () => {
  assert.deepEqual(first("idea: why landlords check your score"), { go: "idea", text: "why landlords check your score" });
  assert.deepEqual(first("Save this idea - Zero down"), { go: "idea", text: "Zero down" });
  assert.deepEqual(first("idea: should you pay collections?"), { go: "idea", text: "should you pay collections?" }, "the question mark is theirs");
  assert.deepEqual(first("idea:zero down"), { go: "idea", text: "zero down" });
  assert.deepEqual(first("ask don what is the best hook?"), { go: "note", to: "don", text: "what is the best hook?" });
});
test("a change names the video and keeps the words, and never sends", () => {
  assert.deepEqual(first("make the captions bigger on street rep"), { go: "change", id: "a", words: "make the captions bigger" });
  assert.deepEqual(first("Street rep: faster cuts, no zoom"), { go: "change", id: "a", words: "faster cuts, no zoom" });
  assert.deepEqual(first("tell the director to use gold text on the street rep video"), { go: "change", id: "a", words: "use gold text" });
  const none = ask("make the music louder on late payments").options[0]; assert.deepEqual(none.act, { go: "video", id: "e" }); assert.match(none.detail, /no versions yet/);
  const which = ask("make the captions bigger"); assert.equal(which.say, "Which video is that for?"); assert.deepEqual(which.options[0].act, { go: "change", id: "a", words: "make the captions bigger" });
  assert.equal(changeAsk("make a carousel for street rep", d.videos), null); assert.deepEqual(videosNamed("util", d.videos).map(v => v.id), ["c"]); assert.deepEqual(videosNamed("the video", d.videos), []);
});
test("a named teammate gets a note, and so does anything the rules don't know", () => {
  assert.deepEqual(first("tell Don to write shorter hooks"), { go: "note", to: "don", text: "write shorter hooks" });
  assert.deepEqual(first("ask everyone: slow down"), { go: "note", to: "all", text: "slow down" });
  const a = ask("no more car topics this week please"); assert.match(a.say, /doesn't match/);
  assert.deepEqual(a.options[0].act, { go: "note", to: "don", text: "no more car topics this week please" }); assert.equal(a.options[1].act.go, "idea");
});
test("examples only name what is in the Lab, and each one works", () => {
  const l = examples(d, now); assert.ok(l.includes("Make the captions bigger on Your credit is your street rep"));
  for (const q of l) { const a = ask(q); assert.ok(a.live || a.options.length, q); assert.ok(!/doesn't match/.test(a.say), q); }
  const empty = { ...d, videos: [], scripts: [], cars: [], inbox: [] }; assert.deepEqual(examples(empty, now), ["Open the calendar", "New script", "Upload a video"]);
});
test("a title that sounds like a question or a change is still found, as it always was", () => {
  const titles = ["Remove collections fast", "Credit problems nobody explains", "Stuck at 580", "What failed me about banks", "Idea: zero down"], x = { ...d, videos: [...d.videos, ...titles.map((title, i) => ({ id: "t" + i, title }))] };
  for (const [i, q] of ["remove collections fast", "credit problems", "stuck"].entries()) assert.deepEqual(ask(q, x).options[0]?.act, { go: "video", id: "t" + i }, q);
  const live = ask("what failed", x); assert.equal(live.live, "failed"); assert.deepEqual(live.options.map(o => o.key), ["vt3"], "a question is answered, and the title comes with it");
  assert.deepEqual(ask("idea: zero down", x).options.map(o => o.act.go), ["idea", "video"]);
  assert.deepEqual(ask("cut").options, [], "one word is a search, not a change");
});
test("an ask the rules don't know still shows the video it is about", () => {
  for (const q of ["how is street rep doing", "is street rep done?", "delete street rep", "please post the street rep"]) { const a = ask(q); assert.deepEqual(a.options.map(o => o.act.go).slice(-2), ["note", "idea"], q); assert.deepEqual(a.options[0].act, { go: "video", id: "a" }, q); assert.match(a.say, /some of your words match/); }
});
test("nothing is said that the records don't show", () => {
  assert.equal(ask("what needs me", { ...d, videos: [], scripts: [], cars: [], inbox: null }).say, "No decisions are waiting on you. Your messages didn't load.");
  const done = { seen: {}, clips: [], team: [], done: true }, status = () => ({ label: "Uploaded", group: "working" }), one = (v: object, n = 1) => liveAnswer("making", { ...d, status, videos: Array.from({ length: n }, (_, i) => ({ id: "z" + i, title: "Z", upload: { id: "z" + i, done: true }, updatedAt: ago(90), ...v })) }, done, () => "", now);
  assert.equal(one({ stage: "review", turn: "you", link: "https://x.test/a" }).options.length, 0, "waiting on Peezy is not being made");
  assert.equal(one({}).options.length, 0, "a video the Director never planned is not being made");
  assert.match(one({ stage: "review", turn: "editor", link: "https://x.test/a" }).options[0].detail, /with the Editor/);
  assert.match(one({ stage: "review", turn: "you", link: "https://x.test/a" }, 8).say, /^Nothing found in what could be checked/);
});
test("everything the Create button offers can be asked for by name", () => {
  for (const [q, to] of [["podcast", "start"], ["new podcast", "start"], ["start a commercial", "start"], ["storyboard", "scenes"], ["make a storyboard", "scenes"], ["thumbnail", "thumbnail"], ["make a thumbnail", "thumbnail"], ["make a carousel", "design"], ["drafts", "videos"], ["archive", "videos"], ["show my drafts", "videos"], ["brand profile", "brand"], ["brand colors", "brand"]] as const)
    assert.deepEqual(first(q), { go: "place", to }, q);
  assert.deepEqual(first("ready to post"), first("what is ready to post?"));
});
