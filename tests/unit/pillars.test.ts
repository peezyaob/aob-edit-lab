import test from "node:test";
import assert from "node:assert/strict";
import { banked, dayFor, nextSeven, openDay, planWeek, short, type Pillar } from "../../app/src/room/pillars.ts";
import { places } from "../../app/src/room/film.ts";
import type { Post } from "../../app/src/room/posts.ts";
import { brainText, cleanKnown, makePrompt, cleanWork, MODES } from "../../supabase/functions/_shared/room.ts";
const L: Pillar[] = ([["a", [0, 2, 4]], ["b", [1]], ["c", [3]], ["d", [5]], ["e", [6]]] as [string, number[]][]).map(([id, days]) => ({ id, title: "Pillar " + id, text: "x", days }));
let n = 0; const post = (pillar: string, postDate = "", x = {}) => ({ id: "p" + ++n, mode: "cinematic" as const, stage: "idea" as const, pillar, postDate, createdAt: String(1000 + n), ...x });
const SUN = "2027-01-03";

test("a full bank fills seven days, each with its own pillar", () => {
  const posts = ["e", "d", "c", "b", "a", "a", "a", "a"].map(p => post(p)), plan = planWeek(posts, L, SUN);
  assert.deepEqual(plan.map(x => x.day.slice(8) + posts.find(p => p.id === x.id)!.pillar), ["04a", "05b", "06a", "07c", "08a", "09d", "10e"]);
});
test("it starts from tomorrow on any weekday, and fills around what is planned", () => {
  const posts = [post("a", "2027-01-08"), post("a"), post("b")], plan = planWeek(posts, L, "2027-01-06"); assert.deepEqual(plan, [{ id: posts[1].id, day: "2027-01-11" }, { id: posts[2].id, day: "2027-01-12" }]); assert.equal(nextSeven(posts, L, "2027-01-06")[0].day, "2027-01-07");
});
test("the video that is furthest along goes first", () => { const posts = [post("b"), post("b", "", { stage: "approved" })]; assert.deepEqual(planWeek(posts, L, SUN).map(x => x.id), [posts[1].id]); assert.equal(banked(posts), 1); });
test("music videos and ones with no pillar are left alone", () => assert.deepEqual(planWeek([post("a", "", { mode: "music" }), post(""), post("gone")], L, SUN), []));
test("a video with no idea yet goes to the first day nothing covers", () => { assert.equal(short([], L, SUN), "a"); assert.equal(short([post("a"), post("b"), post("a")], L, SUN), "c"); assert.equal(short([], [], SUN), ""); });
test("a finished video takes the next open day of its pillar, then any open day", () => {
  const posts = [post("b", "2027-01-05"), post("b")]; assert.equal(dayFor(posts, L, posts[1], SUN), "2027-01-12"); assert.equal(openDay(["2027-01-04"], SUN), "2027-01-05"); assert.equal(openDay([], SUN, { ...L[0], days: [] }), "2027-01-04");
  assert.equal(openDay(["05", "12", "19", "26"].map(d => "2027-01-" + d), SUN, L[1]), "2027-01-04");
});
test("a film day puts the shots of every video in one place together", () => {
  const video = (id: string, stage: string, postDate: string, spots: string[]) => ({ id, title: id, mode: "cinematic", stage, postDate, createdAt: "", asks: [], pillar: "", updatedAt: "", work: { cinematic: { shots: spots.map((spot, i) => ({ text: id + i, spot })) } } }) as Post;
  const l = places([video("late", "script", "2027-01-09", ["In the car", ""]), video("soon", "script", "2027-01-05", ["The car", "Kitchen"]), video("done", "filmed", "", ["Car"])]);
  assert.deepEqual(l.map(p => [p.name, p.shots.map(s => s.shot.text)]), [["The car", ["soon0", "late0"]], ["Kitchen", ["soon1"]], ["Anywhere", ["late1"]]]);
});
test("the Director knows the pillars, which one a video is in, and the places already planned", () => {
  const k = cleanKnown([{ kind: "pillar", title: "Plain money", text: "How it works.", days: [4, 0, 9, "x"] }, { kind: "pillar", title: "T", text: "x" }]); assert.deepEqual(k.map(x => x.days), [[0, 4], []]);
  assert.ok(brainText(k, "cinematic").includes("Plain money: How it works.")); const w = cleanWork({}, MODES[0]), ask = (step: number, pillar = "", spots: string[] = []) => makePrompt("T", MODES[0], w, MODES[0].steps[step], -1, false, pillar, spots), film = MODES[0].steps.findIndex(s => s.kind === "shots");
  assert.ok(ask(0, "Plain money").includes("Content pillar: Plain money")); assert.ok(!ask(0).includes("Content pillar")); assert.ok(ask(film, "", ["The car"]).includes("exactly like this: The car")); assert.ok(!ask(0, "", ["The car"]).includes("The car"));
});
