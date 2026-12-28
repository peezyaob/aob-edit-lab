// Per-video settings moved from the classic card. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIX, byHand, directed, styleLabel, activity, addWord, checklist, coverPatch, coverStart, cutTotals, flipLine, followCheck, parseTime, snapPrev, sugState, toggleVisual, mediaMap, HOOKFX, VIS,
} from "../../app/src/lib/videoCard.ts";

test("parseTime matches the classic page", () => {
  assert.equal(parseTime("0:07"), 7);
  assert.equal(parseTime("7"), 7);
  assert.equal(parseTime("1:30"), 90);
  assert.equal(parseTime(""), 0);
  assert.equal(parseTime("abc"), null);
  assert.equal(parseTime("200:00"), 5400);
});

test("snapPrev keeps old values and null for missing keys, never updatedAt", () => {
  assert.deepEqual(snapPrev({ id: "a", color: "grade" }, { color: "original", layout: "split", updatedAt: "x" }), { color: "grade", layout: null });
});

test("visuals stop at the Director's own eight, and one can always be taken off", () => {
  assert.deepEqual(toggleVisual(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggleVisual(["a", "b"], "a"), ["b"]);
  const eight = ["a", "b", "c", "d", "e", "f", "g", "h"]; assert.equal(toggleVisual(eight.slice(1), "a")?.length, 8);
  assert.equal(toggleVisual(eight, "i"), null); assert.equal(toggleVisual([...eight, "i"], "a")?.length, 8);
});

test("one style: automatic and the Director's own picks read as the mix, a pick by hand by its name", () => {
  const plan = { versions: [{ styleId: "split", hookFx: "bar", visuals: ["step", "chat"] }] }, auto = { id: "v", directorPlan: plan, layout: "split", hookFx: "bar", visuals: ["chat", "step"] };
  assert.equal(styleLabel({ id: "v" }, []), MIX); assert.equal(styleLabel({ id: "v", layout: "full" }, []), MIX);
  assert.equal(styleLabel(auto, []), "Director's mix, mostly Split explainer"); assert.deepEqual(byHand(auto).parts, []);
  assert.equal(styleLabel({ ...auto, layout: "s1" }, [{ id: "s1", name: "My look" }]), "My look");
  assert.deepEqual(byHand({ ...auto, layout: "raw", hookFx: "slam", visuals: ["step"] }), { parts: ["style", "hook effect", "visuals"], back: { layout: "split", hookFx: "bar", visuals: ["step", "chat"] } });
  assert.deepEqual(byHand({ id: "v", hookFx: "slam" }), { parts: ["hook effect"], back: { layout: "full", hookFx: "", visuals: [] } });
  assert.equal(checklist({ id: "v" }, []).rows.find(r => r.sec === "style")!.value, MIX);
});

test("a video the Director planned has no rows for picks its versions don't use", () => {
  const v = { id: "v", stage: "review", upload: { id: "u" }, layout: "raw", hookFx: "slam", visuals: ["chat"], directorPlan: { versions: [{ styleId: "split" }] }, suggest: { color: "grade", picks: [{ layout: "split", hookFx: "bar" }], edits: [{ section: "cut", text: "Trim" }] } };
  assert.ok(directed(v)); assert.deepEqual(checklist(v, []).rows.map(r => r.sec), ["date", "cut"]); assert.equal(checklist(v, []).open, 0);
  const own = { ...v, directorPlan: undefined }; assert.ok(!directed(own)); assert.ok(checklist(own, []).rows.some(r => r.sec === "visuals")); assert.ok(checklist(own, []).open > 0);
});

test("catalog lists have 13 hook effects and 44 visuals", () => {
  assert.equal(HOOKFX.length, 13);
  assert.equal(VIS.reduce((n, g) => n + g[1].length, 0), 44);
});

test("suggestions: same, kept and open rows", () => {
  const v = { id: "v", stage: "review", color: "grade", layout: "full", sugKept: { style: true },
    suggest: { color: "grade", hookWord: "DENIED", picks: [{ layout: "split", hookFx: "bar", visuals: ["chat"] }], edits: [{ section: "cut", text: "Trim the intro" }, "Loose idea"] } };
  const rows = sugState(v, []);
  assert.deepEqual(rows.map(r => [r.sec, r.same, r.kept]), [["color", true, false], ["style", false, true], ["hook", false, false], ["word", false, false], ["visuals", false, false]]);
  const c = checklist(v, []);
  assert.equal(c.open, 3);
  assert.equal(c.loose, 1);
  assert.ok(c.rows.some(r => r.sec === "cut" && r.value === "1 idea from the Editor"));
  assert.deepEqual(sugState({ ...v, stage: "variants" }, []), []);
  assert.deepEqual(sugState({ ...v, source: "personal" }, []), []);
});

test("follow check names what changed since the draft", () => {
  const f = followCheck({ id: "v", stage: "review", layout: "split", color: "grade", draft: { layout: "full", color: "original", skipped: [{ what: "Chat", why: "no keyword" }] } });
  assert.deepEqual(f, { isDraft: true, diff: ["Style", "Color"], skipped: [{ what: "Chat", why: "no keyword" }] });
  assert.equal(followCheck({ id: "v" }), null);
  // With a Director plan the picks can't be seen or changed, so they are never compared.
  const planned = { id: "v", stage: "review", hookFx: "bar", visuals: ["sticky"], upload: { id: "u" }, directorPlan: { versions: [{}] } };
  assert.equal(followCheck({ ...planned, draft: { hookFx: "slam", visuals: [], layout: "full" } }), null);
  assert.deepEqual(followCheck({ ...planned, draft: { hookFx: "slam", skipped: [{ what: "Chat" }] } }), { isDraft: true, diff: [], skipped: [{ what: "Chat" }] });
});

test("cut list totals and flips mark it as yours", () => {
  const lines = [{ start: 0, end: 10, keep: true }, { start: 10, end: 15, keep: false, why: "Pause" }];
  assert.deepEqual(cutTotals(lines), { kept: 10, total: 15 });
  const f = flipLine(lines, 1);
  assert.equal(f[1].keep, true); assert.equal(f[1].byYou, true); assert.equal(lines[1].keep, false);
});

test("caption word list replaces the same wrong word", () => {
  assert.deepEqual(addWord([{ wrong: "Equifax", right: "x" }, { wrong: "aob", right: "AOB" }], "equifax", "Equifax", "t").map(x => x.wrong), ["aob", "equifax"]);
});

test("cover studio: one version or the same look on all, keeping each headline", () => {
  const vs: Record<string, any>[] = [{ name: "A", hook: "Hook A" }, { name: "B", hook: "Hook B", coverEdit: { headline: "Old B" } }];
  const cur = { ...coverStart(vs[0]), color: "yellow" };
  assert.equal(cur.headline, "Hook A"); assert.equal(cur.y, 12); assert.equal(cur.size, 100);
  const one = coverPatch(vs, 0, cur, {}, false);
  assert.equal(one[0].coverEdit.color, "yellow"); assert.equal(one[1].coverEdit.headline, "Old B");
  const all = coverPatch(vs, 0, cur, {}, true);
  assert.equal(all[1].coverEdit.color, "yellow"); assert.equal(all[1].coverEdit.headline, "Old B");
  assert.equal(vs[0].coverEdit, undefined);
});

test("activity lists saved milestones newest first", () => {
  const ev = activity({ id: "v", createdAt: "2026-12-01T10:00:00Z", approved: { cut: "2026-12-02T10:00:00Z" }, updatedAt: "2026-12-03T10:00:00Z" });
  assert.deepEqual(ev.map(e => e.label), ["Last updated", "Cut approved", "Clip added"]);
});

test("media ids resolve to the video's own links, like the classic labBlob", () => {
  const m = mediaMap({ id: "v", variants: [{ id: "vid111", url: "https://x/v.mp4", cover: "cov111", coverPath: "covers/a.jpg" }, null],
    stories: [{ id: "sto111", url: "https://x/s.jpg" }], retest: { id: "ret111", url: "http://not-https" } }, "https://pub/");
  assert.deepEqual(m, { vid111: "https://x/v.mp4", cov111: "https://pub/covers/a.jpg", sto111: "https://x/s.jpg" });
});

test("the Studio's one catalog: sizes, what the Director gets, and the full descriptions", async () => {
  const { catalog, BASE_LAYOUTS } = await import("../../app/src/lib/catalog.ts");
  assert.equal(catalog.effects.length, 12);
  assert.equal(catalog.visuals.length, 44);
  assert.deepEqual(catalog.base.map(b => b.id), ["full", "split", "raw"]);
  assert.ok(catalog.visuals.some(v => v.id === "email"), "the renderer draws every visual now");
  assert.equal(HOOKFX.find(f => f[0] === "stamp")![2], "A big rubber stamp like DENIED slams onto the screen on your key word.");
  assert.equal(BASE_LAYOUTS.length, 3);
});
