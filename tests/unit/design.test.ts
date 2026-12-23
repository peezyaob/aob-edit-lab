// Design studio rules that aren't drawing. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { SEEDS, blank, type Brand } from "../../app/src/lib/brands.ts";
import * as D from "../../app/src/lib/design.ts";

const m: D.Measure = (css, t) => t.length * parseFloat(css.split(" ")[1]) * 0.5; // every letter is half as wide as it is tall
const look = D.lookOf({ ...SEEDS[0], handle: "@aobtest" }), txt = (p: Partial<D.Item>): D.Item => ({ id: "t", kind: "text", x: 500, y: 500, w: 800, h: 0, size: 100, text: "Hello there", ...p });
const page1 = (d: D.Design, items: D.Item[]): D.Design => ({ ...d, pages: [{ ...d.pages[0], items }] });
const free = (w = 1000, h = 1000) => D.make("free", look, 0, { w, h });

test("words always end up inside the page: long, huge, off the edge, turned, one endless word", () => {
  const hard = [txt({ text: "word ".repeat(240) }), txt({ size: 2000 }), txt({ x: -300, y: 4000 }), txt({ rot: 90, w: 1000, text: "A long line that is turned on its side for real" }), txt({ rot: 33, w: 1000, size: 200 }), txt({ text: "W".repeat(300) }), txt({ text: "a\n".repeat(90) }), txt({ bg: "@main", size: 300, text: "Boxed words here" })];
  for (const [W, H] of [[1000, 1000], [1280, 720], [1080, 1920]]) for (const it of hard) {
    const l = D.layText(m, it, look, W, H), [bw, bh] = D.spread(l.w, l.h, it.rot), wide = Math.max(...l.lines.map(x => m(D.fontCss("display", l.size), x)));
    assert.ok(l.x - bw / 2 > -1 && l.x + bw / 2 < W + 1 && l.y - bh / 2 > -1 && l.y + bh / 2 < H + 1, JSON.stringify([W, H, it.text?.slice(0, 9), it.rot])); assert.ok(wide <= l.w - 2 * l.pad + 1);
    assert.equal(l.lines.join(" ").replace(/\s+/g, " ").trim(), it.text!.replace(/\s+/g, " ").trim(), "no word is dropped");
  }
});
test("words that already fit keep their size and place", () => { const l = D.layText(m, txt({}), look, 1000, 1000); assert.deepEqual([l.size, l.x, l.y, l.lines], [100, 500, 500, ["Hello there"]]); });
test("every template fits its page, draws words, and starts from the brand", () => {
  for (const t of D.TEMPLATES) for (const b of [SEEDS[0], SEEDS[1], { ...SEEDS[0], cta: "Comment LETTER" } as Brand]) {
    const d = D.make(t.kind, D.lookOf(b), 1, { template: t.id, brand: b }); assert.ok(d.pages.length >= 1); const ids = d.pages.flatMap(p => p.items.map(i => i.id)); assert.equal(new Set(ids).size, ids.length);
    for (const p of d.pages) for (const i of p.items) if (i.kind === "text") { const l = D.layText(m, i, d.look, d.w, d.h); assert.ok(l.h < d.h * 0.75, t.id + " " + i.text); assert.ok(i.starter || [b.handle, b.cta, "1", "2", "3", "\u201C"].includes(i.text!), `${t.id}: "${i.text}" must be marked as starter words`); }
    for (const p of d.pages) for (const i of p.items) for (const c of [i.color, i.bg]) assert.ok(!c || c[0] === "@", "templates use brand colors only");
  }
  assert.equal(D.make("ad", look, 0, { template: "ad-words", brand: SEEDS[0] }).pages[0].items.find(i => /call to action/.test(i.text || ""))?.starter, true);
});
test("a new size keeps what filled the page, what touched an edge, and the shape of the rest", () => {
  const d = page1(free(), [{ id: "p", kind: "pic", x: 500, y: 500, w: 1000, h: 1000 }, { id: "f", kind: "shape", shape: "fade", x: 500, y: 700, w: 1000, h: 600 }, { id: "c", kind: "shape", shape: "circle", x: 250, y: 250, w: 200, h: 200 }, txt({})]);
  for (const f of D.FORMATS) { const r = D.resize(d, f.w, f.h), [p, s, c, t] = r.pages[0].items; assert.deepEqual([p.x, p.y, p.w, p.h], [f.w / 2, f.h / 2, f.w, f.h]); assert.ok(Math.abs(s.y + s.h / 2 - f.h) < 1e-6 && s.w === f.w); assert.ok(Math.abs(c.w - c.h) < 1e-6); assert.equal(c.x, f.w / 4); const l = D.layText(m, t, look, f.w, f.h); assert.ok(l.w <= f.w); }
});
test("order, lock-free copies, pages and limits", () => {
  let d = page1(free(), ["a", "b", "c"].map(id => ({ ...txt({}), id }))); const pid = d.pages[0].id, ids = () => d.pages[0].items.map(i => i.id).join("");
  d = D.orderItem(d, pid, "a", 1); assert.equal(ids(), "bac"); d = D.orderItem(d, pid, "a", Infinity); assert.equal(ids(), "bca"); d = D.orderItem(d, pid, "a", -Infinity); assert.equal(ids(), "abc"); assert.equal(D.orderItem(d, pid, "a", -1).pages[0].items[0].id, "a");
  d = D.withItem(d, pid, "a", i => ({ ...i, locked: true })); d = D.copyItem(d, pid, "a", "z"); assert.equal(ids(), "azbc"); assert.equal(d.pages[0].items[1].locked, false);
  assert.equal(D.dropPage(d, pid), d, "the last page stays"); for (let i = 0; i < 30; i++) d = D.addPage(d, 1, D.blankPage()); assert.equal(d.pages.length, D.MAX_PAGES);
  assert.equal(D.movePage(d, pid, 1).pages[1].id, pid); assert.equal(D.movePage(d, pid, -1), d); const c = D.copyDesign(d, 5); assert.ok(c.id !== d.id && c.pages[0].id !== pid && c.pages[0].items[0].id !== "a");
});
test("snapping catches the middle and the edges, not empty space", () => {
  const b = { id: "x", w: 200, h: 100, rot: 0 }; assert.deepEqual(D.snap({ ...b, x: 506, y: 300 }, 1000, 1000, 10), { x: 500, y: 300, gx: 500, gy: null }); assert.deepEqual(D.snap({ ...b, x: 104, y: 947 }, 1000, 1000, 10), { x: 100, y: 950, gx: 0, gy: 1000 });
  assert.equal(D.snapTurn(92), 90); assert.equal(D.snapTurn(-178), 180); assert.equal(D.snapTurn(20), 20); assert.ok(D.inside({ ...b, x: 500, y: 500, rot: 90 }, 500, 590) && !D.inside({ ...b, x: 500, y: 500, rot: 90 }, 590, 500));
});
test("the checks name real problems and stay quiet when there are none", () => {
  const b: Brand = { ...blank("c", "Client"), avoid: "unlock, art", disclaimers: "Results vary.", handle: "@c" }, d = page1(D.make("cover", D.lookOf(b), 0), []);
  const say = (items: D.Item[]) => D.review(page1(d, items), m, b).map(n => n.text).join(" | "), ok = txt({ x: 540, y: 960 });
  assert.match(say([{ ...ok, text: "Unlock it" }]), /words to avoid/); assert.doesNotMatch(say([{ ...ok, text: "Start here" }]), /avoid/, "part of a word doesn't count");
  assert.match(say([ok]), /needs this line: .Results vary\./); assert.equal(say([{ ...ok, text: "Results  vary." }]), "");
  assert.match(say([{ ...ok, y: 1800 }]), /under the caption/); assert.match(say([{ ...ok, y: 275 }]), /cut off in the profile grid/); assert.match(say([{ ...ok, starter: true }]), /starter text/); assert.match(say([{ ...ok, size: 10 }]), /too small/);
  assert.match(say([{ id: "p", kind: "pic", x: 1, y: 1, w: 9, h: 9 }]), /spot is empty/); assert.doesNotMatch(say([{ id: "p", kind: "pic", x: 1, y: 1, w: 9, h: 9, hidden: true }]), /spot/); assert.match(say([{ id: "l", kind: "logo", x: 1, y: 1, w: 9, h: 9 }]), /no logo/);
});
test("the profile grid is the middle 3:4", () => { assert.deepEqual(D.gridCrop(1080, 1920), { x: 0, y: 240, w: 1080, h: 1440 }); assert.equal(Math.round(D.gridCrop(1280, 720).w), 540); });
test("another brand changes the look and the handle, and hides a handle it doesn't have", () => {
  const d = page1(free(), [txt({ text: look.handle }), txt({ text: "Mine" })]), other = D.lookOf({ ...blank("c", "C"), handle: "@c" });
  assert.equal(D.rebrand(d, other).pages[0].items[0].text, "@c"); const none = D.rebrand(d, D.lookOf(SEEDS[1])); assert.equal(none.pages[0].items[0].hidden, true); assert.equal(none.pages[0].items[1].hidden, undefined); assert.equal(none.look.plain, true);
});
test("saved designs open again; damaged ones are refused", () => { const d = D.make("carousel", look, 3, { template: "car-steps" }); assert.deepEqual(D.open(JSON.stringify(d)), d); for (const bad of [null, "{", "{}", JSON.stringify({ ...d, pages: [] }), JSON.stringify({ ...d, w: 99999 }), JSON.stringify({ ...d, pages: [{ id: "a", items: [{ id: "b" }] }] })]) assert.equal(D.open(bad), null); });
test("sizes a phone can save, and file names", () => { assert.equal(D.sizeProblem(1080, 1920), ""); assert.ok(D.sizeProblem(100, 500)); assert.ok(D.sizeProblem(4000, 4000)); assert.ok(D.sizeProblem(NaN, 500)); assert.equal(D.fileName({ ...free(), name: "My / Post!" }, 0), "my-post.png"); });
test("required lines stack up instead of covering each other or the handle", () => {
  for (const t of D.TEMPLATES) { let d = D.make(t.kind, look, 0, { template: t.id, brand: SEEDS[0] }); const p = d.pages[d.pages.length - 1].id, last = () => d.pages[d.pages.length - 1].items, seen: number[][] = [];
    for (const line of ["Results vary.", "A longer line that has to wrap onto more than one row because it says quite a lot about what is and is not promised here."]) { const it = D.disclaimer(d, line, m, last()), l = D.layText(m, it, look, d.w, d.h); for (const [a, b] of seen) assert.ok(l.y + l.h / 2 <= a + 1 || l.y - l.h / 2 >= b - 1, t.id); seen.push([l.y - l.h / 2, l.y + l.h / 2]); d = D.addItem(d, p, it); } }
});
test("a handle hidden for a brand without one comes back with the next brand; one Peezy hid stays hidden", () => {
  const none = D.lookOf(SEEDS[1]), d = page1(free(), [txt({ text: look.handle }), { ...txt({ text: look.handle }), id: "h", hidden: true }]), back = D.rebrand(D.rebrand(d, none), look).pages[0].items; assert.equal(back[0].hidden, false); assert.equal(back[0].text, look.handle); assert.equal(back[1].hidden, true);
});
test("a damaged draft can't take the list down with it", () => { const d = page1(free(), [txt({})]), go = (x: object) => D.open(JSON.stringify({ ...d, ...x })); assert.equal(go({ pages: [{ ...d.pages[0], items: [{ ...txt({}), text: 5 }] }] }), null); const o = go({ name: undefined, at: "x" })!; assert.equal(o.name, "Design"); assert.equal(o.at, 0); assert.ok(D.fileName(o, 0)); });

test("a line brought from a campaign replaces the starter words and never covers the handle", () => {
  for (const kind of ["cover", "quote", "story"] as const) for (const text of ["Short", "Your credit is your street rep and the bank reads it every single month before you do ".repeat(3)]) {
    const d = D.makeWith(kind, text, look, 1, m, SEEDS[0]), items = d.pages[0].items, main = items.find(i => i.text === text.trim().slice(0, 400))!; assert.ok(main && !main.starter, kind);
    const l = D.layText(m, main, look, d.w, d.h); if (kind === "cover") assert.ok(l.y - l.h / 2 >= D.gridCrop(d.w, d.h).y, "outside the profile grid"); for (const i of items) { if (i === main) continue; const o = i.kind === "text" ? D.layText(m, i, look, d.w, d.h) : i; assert.ok(l.y + l.h / 2 <= o.y - o.h / 2 || l.y - l.h / 2 >= o.y + o.h / 2, `${kind} covers ${i.text || i.shape}`); }
  }
});

test("AOB designs start with no Instagram handle, because Peezy asked for it off", () => {
  assert.equal(SEEDS[0].handle, ""); for (const t of D.TEMPLATES) assert.ok(!JSON.stringify(D.make(t.kind, D.lookOf(SEEDS[0]), 0, { template: t.id, brand: SEEDS[0] }).pages).includes("@peezy"), t.id);
});
test("new words land in clear space, not on top of the words already there", () => {
  for (const [w, h] of [[1000, 1000], [1080, 1920]]) {
    const d = page1(free(w, h), []), it = D.newText(d, true, m, []); assert.equal(it.y, h / 2, "an empty page keeps the middle");
    const on = [it]; for (let i = 0; i < 3; i++) { const n = D.newText(d, false, m, on), b = D.layText(m, n, d.look, w, h); for (const o of on) { const l = D.layText(m, o, d.look, w, h); assert.ok(Math.abs(l.y - b.y) >= (l.h + b.h) / 2, `${n.y} is on ${o.y}`); } on.push(n); }
  }
});
