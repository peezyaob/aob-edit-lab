// Music videos (2026-12-31). A made-up song at 120 beats a minute: bars every two seconds.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cleanChoices, cleanWork, makePrompt, modeOf, stepsOf } from "../../supabase/functions/_shared/room.ts";
import { SONG_EFFECTS, SONG_LOOKS, SONG_STYLES, styleOf } from "../../supabase/functions/_shared/songEffects.ts";
import { checkSong, cleanSongHeard, cleanTold, lay, planSong, rollsIn, songNeeds, songPrompt, takesIn } from "../../supabase/functions/_shared/song.ts";

const mode = modeOf("music"), seconds = 80, bars = Array.from({ length: 40 }, (_, i) => i * 2), PATH = "incoming/11111111-2222-3333-4444-555555555555/song-abcdefghijklmnop.mp3";
const body = (x: any = {}) => ({ song: { seconds, beats: Array.from({ length: 160 }, (_, i) => i / 2), bars, energy: bars.map((_, i) => i < 4 ? 0 : i >= 20 && i < 28 ? 2 : 1), drops: [8, 40],
  lines: bars.map((b, i) => ({ text: `made up line ${i + 1}`, cues: i < 4 ? [] : [{ start: b + 0.1, end: b + 1.8, text: `made up line ${i + 1}` }] })), heard: [] },
  clips: [{ seconds: 90, fps: 24, spans: [{ start: 5, end: 85, at: 0 }] }, { seconds: 85, fps: 24, spans: [{ start: 2, end: 82, at: 0 }] }, { seconds: 50, fps: 24, spans: [{ start: 0, end: 45, at: 30 }] }, ...Array.from({ length: 6 }, () => ({ seconds: 12, fps: 60, spans: [] }))], ...x });
const work = (x = {}) => cleanWork({ song: { path: PATH, name: "a.mp3", artist: "Test Artist", title: "Test Song", words: "made up", ...x } }, mode);
const answer = { drop: 8.3, sections: [{ bar: 1, part: "title", pace: "calm", takes: [], away: "lots", why: "Sets the place." }, { bar: 5, part: "verse1", pace: "steady", takes: [1, 2], away: "some", why: "" }, { bar: 21, part: "hook", pace: "fast", takes: [3, 1, 2], away: "some", why: "" }, { bar: 37, part: "outro", pace: "steady", takes: [2], away: "lots", why: "" }],
  rolls: [{ roll: 3, from: 4, at: -1, why: "" }, { roll: 4, from: 2, at: 21, why: "The line names it." }, { roll: 99, from: 0, at: -1, why: "" }], hard: [21, 22, 400], reel: { bar: 21, until: 28, why: "" }, look: "cool", note: "Made it.", missing: "" };
const h = cleanSongHeard(body()), told = cleanTold(answer, h, work()), full = planSong(told, h, work(), [], false, 0), reel = planSong(told, h, work(), [], false, 1);

test("what a music video saves about its song is kept clean", () => {
  const w = work({ show: "loud", secs: 201.6 }); assert.deepEqual([w.song!.path, w.song!.show, w.song!.secs], [PATH, "all", 202]);
  assert.equal(cleanWork({ song: { path: "../secret.mp3", artist: "A" } }, mode).song!.path, undefined); assert.equal(cleanWork({ song: { artist: "A" } }, modeOf("yap")).song, undefined); assert.equal(cleanWork({}, mode).song, undefined);
  assert.equal(songNeeds(work().song), ""); assert.match(songNeeds(undefined), /song/); assert.match(songNeeds(work({ artist: "" }).song), /artist/); assert.match(songNeeds(work({ words: " " }).song), /lyrics/); assert.equal(songNeeds(work({ words: "", show: "none" }).song), "");
  assert.deepEqual(stepsOf(mode, w).map(s => s.id), ["song", "concept", "clips", "look", "effects", "watch"]);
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

const fx = (effects: any[], way = 0, w = work(), clips?: any[]) => { const x = clips ? cleanSongHeard(body({ clips })) : h, t = cleanTold({ ...answer, effects: effects.map(e => ({ word: "", why: "", ...e })) }, x, w); return planSong(t, x, w, [], false, way).plan; };
const whole = (plan: any) => plan.rows.forEach((r: any, i: number) => { assert.ok(r.end > r.start); assert.equal(r.start, i ? plan.rows[i - 1].end : plan.from); });
test("only the effects and looks he kept can be asked for", () => {
  assert.equal(SONG_EFFECTS.length, 28); assert.equal(new Set(SONG_EFFECTS.map(e => e.id)).size, 28); assert.deepEqual(SONG_LOOKS.map(l => l.id), ["dark", "bright", "cool", "film"]);
  const renderer = readFileSync("scripts/director_songfx.py", "utf8"); for (const e of SONG_EFFECTS) assert.ok(renderer.includes(`"${e.id}"`), e.id + " has nothing to draw it");
  const p = songPrompt("T", mode, work(), [], h, 9, null) + makePrompt("T", mode, work(), mode.steps.find(s => s.id === "effects")!); for (const no of ["Warp hit", "Stutter", "Background slide", "Video inside a word", "Soft glow", "Ice sparkle", "Night vision", "Thermal", "Prism", "Ghost trails", "Outline", "Mirror"]) assert.ok(!p.includes(no), no);
  assert.equal(fx([{ effect: "thermal", at: 20 }]).fx.length, 0); assert.equal(cleanTold({ look: "mono" }, h, work()).look, "dark");
});
test("the look he taps wins over the Director's, and his own color over both", () => {
  const w = cleanWork({ ...work(), made: { look: [{ name: "Cold blue", note: "" }, { name: "Faded film", note: "" }, { name: "Dark and moody", note: "" }, { name: "Clean and bright", note: "" }] }, picks: { look: 3 } }, mode);
  assert.equal(cleanChoices(w.made.look).length, 4); assert.equal(planSong(told, h, w, [], false, 0).plan.look, "bright"); assert.equal(full.plan.look, "cool"); assert.equal(planSong(told, h, w, [], true, 0).plan.look, "natural");
});
test("effects sit on the beat, on the cut they were meant for", () => {
  const p = fx([{ effect: "whip", at: 20.3 }, { effect: "punch", at: 41 }, { effect: "split", at: 48.1 }, { effect: "grain", at: 0 }]), by = (id: string) => p.fx.find(e => e.id === id)!; whole(p);
  assert.ok(p.rows.some(r => r.start === by("whip").at) && Math.abs(by("whip").at! - 20.3) < 1.5); assert.equal(by("punch").start, 41); assert.ok(by("punch").end <= 42); assert.deepEqual(by("split").hits, [48, 49]); assert.deepEqual([by("grain").start, by("grain").end], [0, 80]);
});
test("never many, never on top of each other, and never a run of flashes", () => {
  const p = fx(Array.from({ length: 60 }, (_, i) => ({ effect: SONG_EFFECTS[i % SONG_EFFECTS.length].id, at: 8 + i * 1.1 }))), on = p.fx.filter(e => !["grain", "bars"].includes(e.id)); whole(p);
  assert.ok(new Set(on.map(e => e.id)).size <= 8 && on.length > 8 && on.length <= 14, on.map(e => e.id).join());
  const f = fx([...Array(20)].flatMap((_, i) => ["flash", "buildflash", "flicker"].map(effect => ({ effect, at: 10 + i })))).fx.sort((a, b) => a.start - b.start); assert.ok(f.length > 3); f.forEach((e, i) => assert.ok(!i || e.start - f[i - 1].end >= 2));
});
test("hold then drop: one calm shot, the artist on the drop, then a cut on every beat", () => {
  const long = [...body().clips.slice(0, 3), { seconds: 20, fps: 60, spans: [] }, { seconds: 20, fps: 60, spans: [] }, { seconds: 20, fps: 60, spans: [] }], p = fx([{ effect: "hold", at: 8 }], 0, work(), long); whole(p);
  const calm = p.rows.find(r => r.start === 4)!; assert.deepEqual([calm.end, calm.sync], [8, false]); assert.ok(p.rows.filter(r => r.start < 8).every(r => !r.sync)); const after = p.rows.filter(r => r.start >= 8 && r.start < 12); assert.equal(after.length, 8); assert.ok(after.every(r => r.sync)); assert.equal(p.fx[0].at, 8);
  assert.ok(!fx([{ effect: "hold", at: 8 }], 1).fx.length, "the Reel has no build-up"); const none = fx([{ effect: "hold", at: 8 }], 0, work(), body().clips.slice(0, 3)); whole(none); assert.ok(!none.fx.length);
});
test("three panels keep every mouth on the song, and the zoom chain has four shots", () => {
  const p = fx([{ effect: "panels", at: 50 }, { effect: "zoomchain", at: 61.2 }]); whole(p); const r = p.rows.find(r => r.panels)!; assert.deepEqual([r.start, r.end, r.panels!.length], [50, 52, 3]); assert.equal(new Set(r.panels!.map(x => x.clip)).size, 3);
  const at = [-5, -2, 30]; for (const x of r.panels!) if (x.sync) assert.ok(Math.abs(x.from + at[x.clip] - 50) < 0.002); assert.equal(p.rows.filter(r => r.start >= 61 && r.start < 62).length, 4);
});
test("clones get one held take, wide, long enough to see them, and never before the drop or twice in a video", () => {
  const p = fx([{ effect: "clones", at: 50 }]); whole(p); const e = p.fx.find(e => e.id === "clones")!, r = p.rows.find(r => r.start === e.start)!; assert.deepEqual([r.start, r.end, r.sync, r.zoom, r.speed], [50, 52, true, 1, 1]); assert.deepEqual(e.hits, [50.5, 51]);
  assert.ok(!fx([{ effect: "clones", at: 4 }]).fx.length); assert.equal(fx([20, 32, 44, 56, 68].map(at => ({ effect: "clones", at }))).fx.length, 1);
  const short = body().clips.map((c: any) => ({ ...c, seconds: 8 })); assert.ok(!fx([{ effect: "clones", at: 50 }], 0, work(), short).fx.some(e => e.id === "clones"), "no other seconds to copy from");
});
test("a rapping shot never changes speed, whatever effect is on it", () => {
  const p = fx([{ effect: "slow", at: 21 }, { effect: "ramp", at: 74 }, { effect: "shutter", at: 78 }, { effect: "push", at: 13 }]); whole(p); for (const r of p.rows) if (r.sync) assert.equal(r.speed, 1);
  assert.ok(p.fx.length >= 2); for (const e of p.fx.filter(e => e.id !== "push")) { const r = p.rows.find(r => r.start === e.start)!; assert.ok(!r.sync); if (e.id === "slow") assert.equal(r.speed, 0.4); }
  const slow = body().clips.map((c: any) => ({ ...c, fps: 24 })); assert.ok(!fx([{ effect: "slow", at: 21 }, { effect: "ramp", at: 74 }], 0, work(), slow).fx.length, "footage filmed at normal speed isn't slowed down");
});
test("the big word is from the song, and stands behind a take", () => {
  const p = fx([{ effect: "wordbehind", at: 48, word: "secret" }, { effect: "wordbehind", at: 44, word: "line" }]); assert.deepEqual(p.fx.map(e => e.word), ["LINE"]); assert.ok(p.rows.find(r => r.start <= p.fx[0].start && r.end >= p.fx[0].end)!.sync);
});

// 2027-01-01: "all the styles for music video look the same".
const styled = SONG_STYLES.map(s => planSong(told, h, work({}), [], false, 0, s.id).plan), [cinematic, hype, clean] = styled;
test("three styles of one song are three different edits, from one answer", () => {
  const n = styled.map(p => p.rows.length); assert.ok(n[0] * 1.5 < n[1] && n[2] * 1.5 < n[1], n.join()); assert.ok(n[0] < n[2], n.join());
  assert.equal(new Set(styled.map(p => p.look)).size, 3); assert.deepEqual(styled.map(p => p.style), ["cinematic", "hype", "clean"]);
  const close = styled.map(p => new Set(p.rows.filter((r: any) => r.sync).map((r: any) => r.zoom)).size); assert.ok(close[1] >= 3 && close[1] > close[0], close.join());
  assert.ok(cinematic.fx.some((e: any) => e.id === "bars") && !hype.fx.some((e: any) => e.id === "bars") && !clean.fx.some((e: any) => e.id === "bars"));
  assert.ok(hype.fx.length > clean.fx.length * 2 && clean.fx.length <= 6, styled.map(p => p.fx.length).join());
});
test("whatever the style, mouths stay on the song and nothing is missing", () => {
  for (const p of styled) { assert.equal(p.rows[0].start, 0); assert.ok(Math.abs(p.rows.at(-1).end - 80) < 0.1); p.rows.forEach((r: any, i: number) => { if (i) assert.ok(Math.abs(r.start - p.rows[i - 1].end) < 0.002); if (r.sync) assert.ok((r.speed ?? 1) === 1); });
    const on = p.rows.find((r: any) => r.sync); assert.ok(Math.abs(on.start - 8) < 0.02, `${p.style} opens on the drop`); }
});
test("a style nobody asked for leaves his look and effects alone, and a made-up one is ignored", () => {
  assert.equal(styleOf("vhs"), undefined); assert.equal(cleanTold({ ...answer, style: "hype" }, h, work()).style, "hype"); assert.equal(told.style, undefined);
  const p = planSong({ ...told, style: "hype" }, h, work(), [], false, 0).plan; assert.equal(p.look, "cool"); assert.equal(p.style, "hype"); assert.equal(full.plan.style, undefined);
});
