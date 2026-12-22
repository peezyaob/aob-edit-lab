// Learn from this, moved from the classic page. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendPatch, countLine, filterOut, framesFor, fromTray, lrBody, lrSlug, lrTitle, planSave, planUndo } from "../../app/src/lib/learnModel.ts";

const r = { kind: "Reel", summary: "Hooks", source: "instagram.com/reel/x", link: "https://instagram.com/reel/x", items: [
  { target: "hook", data: { name: "Question hook", type: "curiosity", template: "Why does X?", example: "Why does your score drop?" } },
  { target: "edit", data: { rule: "Cut on the beat", why: "Keeps pace" } },
  { target: "edit", data: { rule: "Zoom on the key word" } },
  { target: "carousel", data: { rule: "One idea per slide" } },
  { target: "style", data: { name: "Gold Minimal!", what: "Clean", film: ["Tripod"], rules: ["No zooms"] } },
  { target: "rule", data: { label: "Captions", value: "Always gold" } },
  { target: "unknown", data: { rule: "ignored" } },
] };

test("planSave writes the classic rows to the classic documents", () => {
  const p = planSave(r, r.items, "lrabc123", "2026-12-21T10:00:00.000Z");
  const keys = p.docs.map(d => d.collection + "/" + d.id + "." + d.key);
  assert.deepEqual(keys, ["profile/hooks2027.list", "profile/playbook.editor", "profile/carousel.design", "profile/style.rules"]);
  assert.deepEqual(p.docs[0].rows[0], { name: "Question hook", type: "curiosity", template: "Why does X?", example: "Why does your score drop?", source: "instagram.com/reel/x", learnedId: "lrabc123" });
  assert.deepEqual(p.docs[1].rows[0], { rule: "Cut on the beat", why: "Keeps pace", level: "testing", since: "2026-12-21", evidence: "Learned from instagram.com/reel/x", learnedId: "lrabc123" });
  assert.equal(p.docs[1].rows.length, 2);
  assert.equal(p.docs[2].rows[0], "One idea per slide");
  assert.deepEqual(p.styles, [["learn-goldminimal-c1234", { name: "Gold Minimal!", what: "Clean", film: ["Tripod"], rules: ["No zooms"], from: "learn", source: "instagram.com/reel/x", learnedId: "lrabc123" }]]);
  assert.equal(p.learned.items.length, 6);
  assert.deepEqual(p.learned.items[3], { target: "carousel", path: "profile/carousel", key: "design", title: "One idea per slide", text: "One idea per slide" });
  assert.deepEqual(p.learned.items[4], { target: "style", path: "styles/learn-goldminimal-c1234", title: "Gold Minimal!" });
  assert.equal(p.learned.link, "https://instagram.com/reel/x");
});

test("appendPatch keeps what is there and dates profile/style by day", () => {
  assert.deepEqual(appendPatch({ list: [1] }, "profile", "hooks2027", "list", [2], "2026-12-21T10:00:00Z"), { list: [1, 2], updatedAt: "2026-12-21T10:00:00Z" });
  assert.deepEqual(appendPatch(null, "profile", "style", "rules", [{ a: 1 }], "2026-12-21T10:00:00Z"), { rules: [{ a: 1 }], updatedAt: "2026-12-21" });
});

test("undo removes only this save's items", () => {
  const p = planSave(r, r.items, "lrabc123", "2026-12-21T10:00:00.000Z");
  const u = planUndo({ id: "lrabc123", items: p.learned.items });
  assert.deepEqual(u.styleDocs, ["styles/learn-goldminimal-c1234"]);
  const car = u.docs.find(d => d.path === "profile/carousel")!;
  assert.deepEqual(filterOut(["Old rule", "One idea per slide"], "lrabc123", car.texts), ["Old rule"]);
  assert.deepEqual(filterOut([{ rule: "a", learnedId: "other" }, { rule: "b", learnedId: "lrabc123" }, { rule: "c" }], "lrabc123", []), [{ rule: "a", learnedId: "other" }, { rule: "c" }]);
  assert.equal(countLine({ id: "x", items: p.learned.items }), "1 hook templates, 2 editing rules, 1 carousel rules, 1 new edit style, 1 locked rules");
});

test("titles, bodies, slugs, tray and frame counts match classic", () => {
  assert.equal(lrTitle(r.items[0]), "Question hook");
  assert.deepEqual(lrBody(r.items[0]), ["Why does X?", "Example: Why does your score drop?"]);
  assert.deepEqual(lrBody(r.items[4]), ["Clean", "No zooms", "How to film it: Tripod"]);
  assert.equal(lrSlug(""), "item");
  const tray = [{ id: "a", at: "1", items: [{ target: "hook" }] }, { id: "b", at: "2", items: [{ target: "hook" }] }, { id: "c", at: "3", items: [] }];
  assert.equal(fromTray(tray, {})!.id, "b");
  assert.equal(fromTray(tray, { b: true })!.id, "a");
  assert.equal(framesFor(0), 8); assert.equal(framesFor(5), 7); assert.equal(framesFor(10), 2);
});
