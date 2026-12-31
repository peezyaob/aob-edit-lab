// Music videos (2026-12-31). A made-up song at 120 beats a minute: bars every two seconds.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanWork, modeOf, stepsOf } from "../../supabase/functions/_shared/room.ts";
import { checkSong, cleanSongHeard, cleanTold, lay, planSong, rollsIn, songNeeds, songPrompt, takesIn } from "../../supabase/functions/_shared/song.ts";

const mode = modeOf("music"), seconds = 80, bars = Array.from({ length: 40 }, (_, i) => i * 2), PATH = "incoming/11111111-2222-3333-4444-555555555555/song-abcdefghijklmnop.mp3";
const body = (x: any = {}) => ({ song: { seconds, beats: Array.from({ length: 160 }, (_, i) => i / 2), bars, energy: bars.map((_, i) => i < 4 ? 0 : i >= 20 && i < 28 ? 2 : 1), drops: [8, 40],
  lines: bars.map((b, i) => ({ text: `made up line ${i + 1}`, cues: i < 4 ? [] : [{ start: b + 0.1, end: b + 1.8, text: `made up line ${i + 1}` }] })), heard: [] },
  clips: [{ seconds: 90, fps: 24, spans: [{ start: 5, end: 85, at: 0 }] }, { seconds: 85, fps: 24, spans: [{ start: 2, end: 82, at: 0 }] }, { seconds: 50, fps: 24, spans: [{ start: 0, end: 45, at: 30 }] }, ...Array.from({ length: 6 }, () => ({ seconds: 12, fps: 60, spans: [] }))], ...x });
const work = (x = {}) => cleanWork({ song: { path: PATH, name: "a.mp3", artist: "Test Artist", title: "Test Song", words: "made up", ...x } }, mode);
const answer = { drop: 8.3, sections: [{ bar: 1, part: "title", pace: "calm", takes: [], away: "lots", why: "Sets the place." }, { bar: 5, part: "verse1", pace: "steady", takes: [1, 2], away: "some", why: "" }, { bar: 21, part: "hook", pace: "fast", takes: [3, 1, 2], away: "some", why: "" }, { bar: 37, part: "outro", pace: "steady", takes: [2], away: "lots", why: "" }],
  rolls: [{ roll: 3, from: 4, at: -1, why: "" }, { roll: 4, from: 2, at: 21, why: "The line names it." }, { roll: 99, from: 0, at: -1, why: "" }], hard: [21, 22, 400], reel: { bar: 21, until: 28, why: "" }, look: "punchy", note: "Made it.", missing: "" };
const h = cleanSongHeard(body()), told = cleanTold(answer, h, work()), full = planSong(told, h, work(), [], false, 0), reel = planSong(told, h, work(), [], false, 1);

test("what a music video saves about its song is kept clean", () => {
  const w = work({ show: "loud", secs: 201.6 }); assert.deepEqual([w.song!.path, w.song!.show, w.song!.secs], [PATH, "all", 202]);
  assert.equal(cleanWork({ song: { path: "../secret.mp3", artist: "A" } }, mode).song!.path, undefined); assert.equal(cleanWork({ song: { artist: "A" } }, modeOf("yap")).song, undefined); assert.equal(cleanWork({}, mode).song, undefined);
  assert.equal(songNeeds(work().song), ""); assert.match(songNeeds(undefined), /song/); assert.match(songNeeds(work({ artist: "" }).song), /artist/); assert.match(songNeeds(work({ words: " " }).song), /lyrics/); assert.equal(songNeeds(work({ words: "", show: "none" }).song), "");
  assert.deepEqual(stepsOf(mode, w).map(s => s.id), ["song", "concept", "clips", "look", "watch"], "no Effects step until there are effects to pick");
});
test("every shot follows the last, from the first second of the song to its end", () => {
  for (const { plan } of [full, reel]) { plan.rows.forEach((r, i) => { assert.ok(r.end > r.start); assert.equal(r.start, i ? plan.rows[i - 1].end : plan.from); }); assert.equal(plan.rows.at(-1)!.end, plan.to); }
  assert.deepEqual([full.plan.from, full.plan.to, full.plan.size, reel.plan.from, reel.plan.to, reel.plan.size], [0, 80, "wide", 40, 56, "tall"]);
});
test("only B-roll before the drop, and the artist rapping exactly on it", () => {
  assert.equal(told.drop, 8); const before = full.plan.rows.filter(r => r.start < 8); assert.ok(before.length >= 2 && before.every(r => !r.sync));
  const on = full.plan.rows.find(r => r.start === 8)!; assert.ok(on.sync && on.clip === 0, "the first take the Director named"); assert.ok(reel.plan.rows[0].sync && reel.plan.rows[0].clip === 2, "the Reel opens on a face");
});
test("a rapping shot is always at its own place in the song", () => {
  const at = [-5, -2, 30]; for (const r of [...full.plan.rows, ...reel.plan.rows]) if (r.sync) { assert.ok(Math.abs(r.from + at[r.clip] - r.start) < 0.002, JSON.stringify(r)); assert.equal(r.speed, 1); }
});
test("shots start on a beat, change picture, and no B-roll moment comes twice", () => {
  for (const { plan } of [full, reel]) for (const [i, r] of plan.rows.entries()) { assert.ok(Math.abs(r.start * 2 - Math.round(r.start * 2)) < 0.01, "on a beat"); const l = plan.rows[i - 1]; if (i) assert.ok(r.clip !== l.clip || r.zoom !== l.zoom || Math.abs(l.from + l.end - l.start - r.from) > 0.5, `shot ${i} looks like the one before`); }
  const seen = full.plan.rows.filter(r => !r.sync); for (const a of seen) for (const b of seen) if (a !== b && a.clip === b.clip) assert.ok(a.from + (a.end - a.start) * a.speed <= b.from + 0.002 || b.from + (b.end - b.start) * b.speed <= a.from + 0.002);
  assert.ok(seen.some(r => r.speed === 0.5), "B-roll filmed fast plays slow"); assert.equal(full.laid.again, 0);
});
test("B-roll lands on the line that names it", () => { const r = full.plan.rows.find(r => r.why === "The line names it.")!; assert.ok(r && r.start <= 21.3 && r.end > 21 && r.clip === 3); });
test("the hook cuts faster than the verse", () => { const mean = (p: string) => { const l = full.plan.rows.filter(r => r.part === p); return l.reduce((n, r) => n + r.end - r.start, 0) / l.length; }; assert.ok(mean("hook") < mean("verse1"), `${mean("hook")} ${mean("verse1")}`); });
test("lyrics: all with the hardest marked, only the hardest, or none", () => {
  assert.equal(full.plan.words.length, 36); assert.deepEqual(full.plan.words.filter(x => x.hard).map(x => x.text), ["made up line 21", "made up line 22"]);
  assert.equal(planSong(told, h, work({ show: "bars" }), [], false, 0).plan.words.length, 2); assert.equal(planSong(told, h, work({ show: "none" }), [], false, 0).plan.words.length, 0);
  assert.ok(reel.plan.words.every(x => x.start >= 40 && x.end <= 56)); assert.deepEqual([full.plan.card.artist, full.plan.card.title, full.plan.card.end], ["Test Artist", "Test Song", 7]);
});
test("an answer that makes no sense still gives a whole video", () => {
  for (const a of [{}, null, { drop: 900, sections: [{ bar: -4, takes: [77] }], reel: { bar: 30, until: 2 } }, { reel: { bar: 1, until: 40 } }]) { const t = cleanTold(a, h, work()); for (const way of [0, 1]) { const { plan } = planSong(t, h, work(), [], false, way); assert.ok(plan.rows.length > 2); assert.equal(plan.rows[0].start, plan.from); assert.equal(plan.rows.at(-1)!.end, plan.to); if (way) assert.ok(plan.to - plan.from >= 7.9 && plan.to - plan.from <= 48.1); } }
});
test("poor footage is used as well as it can be, and it says so", () => {
  const only = (clips: any[]) => { const x = cleanSongHeard(body({ clips })), t = cleanTold(answer, x, work()), p = planSong(t, x, work(), [], false, 0); return { ...p, says: checkSong(t, p.laid, x, work().song, 0).map(c => c.says).join(" ") }; };
  const one = only([{ seconds: 80, fps: 24, spans: [{ start: 0, end: 80, at: 0 }] }]); assert.ok(one.plan.rows.every((r, i, l) => r.sync && (!i || r.zoom !== l[i - 1].zoom)), "one take alone still cuts"); assert.match(one.says, /no B-roll/);
  const none = only([{ seconds: 9, fps: 30, spans: [], tall: true }, { seconds: 7, fps: 30, spans: [] }]); assert.ok(none.plan.rows.every(r => !r.sync)); assert.match(none.says, /couldn't be heard/); assert.match(none.says, /come back/); assert.match(none.says, /clip 1 upright/);
  const half = only([{ seconds: 40, fps: 24, spans: [{ start: 0, end: 40, at: 0 }] }, { seconds: 60, fps: 30, spans: [] }]); assert.match(half.says, /No take covers \d+ seconds/);
  assert.match(checkSong(told, full.laid, h, work().song, 0).map(c => c.says).join(" "), /4 lines of your lyrics/); assert.equal(checkSong(told, reel.laid, h, work({ show: "none" }).song, 1).length, 0);
});
test("any speed the beat is counted at gives shots of a sane length", () => {
  for (const gap of [0.25, 0.36, 0.5, 0.86]) { const x = cleanSongHeard({ ...body(), song: { ...body().song, beats: Array.from({ length: Math.floor(80 / gap) }, (_, i) => i * gap), bars: Array.from({ length: Math.floor(80 / gap / 4) }, (_, i) => i * gap * 4) } }), t = cleanTold({ ...answer, sections: [{ bar: 1, part: "verse1", pace: "steady", takes: [1, 2, 3], away: "some", why: "" }] }, x, work()), l = lay(t, x, 0, 80, 0).rows, mean = 80 / l.length; assert.ok(mean > 0.9 && mean < 2.6, `${gap}: ${mean}`); }
});
test("what comes before, between and after takes is B-roll too", () => {
  const x = cleanSongHeard(body({ clips: [{ seconds: 200, fps: 24, spans: [{ start: 100, end: 180, at: 0 }, { start: 6, end: 80, at: 0 }] }] })); assert.equal(takesIn(x).length, 2);
  assert.deepEqual(rollsIn(x).map(r => [r.start, r.end]), [[0.5, 5.5], [80.5, 99.5], [180.5, 199.5]]);
});
test("the Director is told the rules, the takes and the changes", () => {
  const p = songPrompt("T", mode, work(), [{ part: "hook", text: "More cars" }], h, 9, told), first = songPrompt("T", mode, work(), [], h, 9, null);
  for (const x of ["Take 3: clip 3, covers the song from 0:30.0 to 1:15.0", "Roll 1", "Hook: More cars", "only B-roll", "21@40.0/2", "made up line 7"]) assert.ok(p.includes(x), x); assert.ok(!first.includes("YOUR LAST ANSWER"));
});
