import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Touch } from "react";
import { covered, gridCrop, inside, layText, marginOf, scaled, snap, snapTurn, withItem, type Design, type Item } from "../lib/design";
import { boxOf, drawPage, measure, type Pics } from "../lib/designDraw";
import { Icon } from "./icons";

// The board: every page side by side, moved and zoomed as one. Pages are drawn by drawPage, the same
// function that saves the PNG. Everything else here (outlines, handles, guides) sits on top and is never saved.
export type Guides = { safe: boolean; grid: boolean };
type View = { x: number; y: number; z: number };
type Grip = { mode: "tap" | "pan" | "move" | "size" | "turn" | "view2" | "item2" | "wait"; sx: number; sy: number; view: View; item?: Item; moved: boolean; dist: number; ang: number; cx: number; cy: number };
const clampZ = (z: number) => Math.min(4, Math.max(0.03, z));

export function Board({ d, page, sel, pics, ver, guides, look, onPick, begin, live, nudge }: {
  d: Design; page: string; sel: string; pics: Pics; ver: number; guides: Guides; look: { all: boolean; n: number };
  onPick: (page: string, item: string) => void; begin: () => void; live: (d: Design) => void; nudge: (key: string) => boolean;
}) {
  const el = useRef<HTMLDivElement>(null), [box, setBox] = useState({ w: 0, h: 0 }), [view, setView] = useState<View>({ x: 0, y: 0, z: 0.2 }), fitted = useRef(true), [lines, setLines] = useState<{ gx: number | null; gy: number | null }>({ gx: null, gy: null });
  const gap = d.w * 0.1, at = Math.max(0, d.pages.findIndex(p => p.id === page)), left = (i: number) => i * (d.w + gap), item = d.pages[at].items.find(i => i.id === sel && !i.hidden), b = item ? boxOf(d, item) : null;
  const now = useRef({ d, page, sel, view, at, item }); now.current = { d, page, sel, view, at, item };
  const fit = () => {
    if (!box.w) return; const w = look.all ? left(d.pages.length - 1) + d.w : d.w, z = clampZ(Math.min((box.w - 40) / w, (box.h - (d.pages.length > 1 ? 56 : 32)) / d.h)), from = look.all ? 0 : left(at);
    fitted.current = true; setView({ z, x: (box.w - w * z) / 2 - from * z, y: (box.h - d.h * z) / 2 + (d.pages.length > 1 ? 8 : 0) });
  };
  useLayoutEffect(() => { const e = el.current!, r = () => setBox({ w: e.clientWidth, h: e.clientHeight }), o = new ResizeObserver(r); r(); o.observe(e); return () => o.disconnect(); }, []);
  useLayoutEffect(fit, [look.n, page, d.w, d.h, d.pages.length]);
  useLayoutEffect(() => { if (fitted.current) fit(); }, [box.w, box.h]);
  const zoomAt = (k: number, px: number, py: number) => setView(v => { const z = clampZ(v.z * k), f = z / v.z; return { z, x: px - (px - v.x) * f, y: py - (py - v.y) * f }; });
  useEffect(() => {
    const e = el.current!, wheel = (ev: WheelEvent) => { ev.preventDefault(); fitted.current = false; const r = e.getBoundingClientRect(); if (ev.ctrlKey || ev.metaKey) zoomAt(Math.exp(-ev.deltaY * 0.008), ev.clientX - r.left, ev.clientY - r.top); else setView(v => ({ ...v, x: v.x - ev.deltaX, y: v.y - ev.deltaY })); };
    e.addEventListener("wheel", wheel, { passive: false }); return () => e.removeEventListener("wheel", wheel);
  }, []);

  // --- touch ---
  const fingers = useRef(new Map<number, { x: number; y: number }>()), g = useRef<Grip | null>(null);
  const local = (e: Touch) => { const r = el.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const onPage = (x: number, y: number, i: number) => ({ x: (x - now.current.view.x) / now.current.view.z - left(i), y: (y - now.current.view.y) / now.current.view.z });
  const free = () => now.current.item && !now.current.item.locked ? now.current.item : undefined;
  const near = (x: number, y: number, slack: number) => { const it = free(); if (!it) return false; const q = onPage(x, y, now.current.at); return inside(boxOf(now.current.d, it), q.x, q.y, slack / now.current.view.z); };
  /** Words start from the size they really show, or pulling back from "too big" would do nothing at first. */
  const shown = (it?: Item): Item | undefined => { if (it?.kind !== "text") return it; const { d } = now.current, l = layText(measure, it, d.look, d.w, d.h); return l.size < (it.size || 60) || l.w < it.w ? { ...it, size: l.size, w: l.w } : it; };
  function down(e: Touch<HTMLDivElement>) {
    if (e.button) return; const p = local(e), grip = (e.target as Element).closest<HTMLElement>("[data-grip]")?.dataset.grip; el.current!.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, p);
    const f = [...fingers.current.values()], base = { view: now.current.view, moved: false, dist: 0, ang: 0, cx: 0, cy: 0 };
    if (f.length === 1) g.current = { ...base, mode: grip === "size" || grip === "turn" ? grip : near(p.x, p.y, 6) ? "move" : "pan", sx: p.x, sy: p.y, item: grip === "size" ? shown(free()) : free() };
    else if (f.length === 2) {
      const [m, n] = f, mx = (m.x + n.x) / 2, my = (m.y + n.y) / 2, it = free(), hold = !!it && (near(m.x, m.y, 0) || near(n.x, n.y, 0) || near(mx, my, 0)), was = g.current;
      if (hold && !(was?.moved && was.mode !== "pan")) begin();
      g.current = { ...base, mode: hold ? "item2" : "view2", item: shown(it), moved: true, sx: mx, sy: my, dist: Math.hypot(m.x - n.x, m.y - n.y) || 1, ang: Math.atan2(n.y - m.y, n.x - m.x) };
    } else if (g.current) g.current.mode = "wait";
  }
  function move(e: Touch<HTMLDivElement>) {
    const q = g.current; if (!q || !fingers.current.has(e.pointerId)) return; const p = local(e); fingers.current.set(e.pointerId, p);
    const { d, page, at } = now.current, z = q.view.z, f = [...fingers.current.values()];
    if (q.mode === "wait") return;
    if (q.mode === "view2" || q.mode === "item2") {
      if (f.length < 2) return; const [m, n] = f, mx = (m.x + n.x) / 2, my = (m.y + n.y) / 2, k = Math.hypot(m.x - n.x, m.y - n.y) / q.dist;
      if (q.mode === "view2") { fitted.current = false; const nz = clampZ(z * k), r = nz / z; setView({ z: nz, x: mx - (q.sx - q.view.x) * r, y: my - (q.sy - q.view.y) * r }); return; }
      const turn = ((Math.atan2(n.y - m.y, n.x - m.x) - q.ang) * 180) / Math.PI;
      live(withItem(d, page, q.item!.id, () => ({ ...scaled(q.item!, k, d.w, d.h), rot: snapTurn((q.item!.rot || 0) + turn), x: q.item!.x + (mx - q.sx) / z, y: q.item!.y + (my - q.sy) / z }))); return;
    }
    const dx = p.x - q.sx, dy = p.y - q.sy;
    if (!q.moved) { if (Math.hypot(dx, dy) < 6) return; q.moved = true; if (q.mode !== "pan") begin(); }
    if (q.mode === "pan") { fitted.current = false; setView({ z, x: q.view.x + dx, y: q.view.y + dy }); return; }
    const it = q.item!, bx = boxOf(d, it), o = { x: q.view.x + (left(at) + bx.x) * z, y: q.view.y + bx.y * z };
    if (q.mode === "size") live(withItem(d, page, it.id, () => scaled(it, Math.hypot(p.x - o.x, p.y - o.y) / Math.max(8, Math.hypot(q.sx - o.x, q.sy - o.y)), d.w, d.h)));
    else if (q.mode === "turn") live(withItem(d, page, it.id, () => ({ ...it, rot: snapTurn((it.rot || 0) + ((Math.atan2(p.y - o.y, p.x - o.x) - Math.atan2(q.sy - o.y, q.sx - o.x)) * 180) / Math.PI) })));
    else { const s = snap({ ...bx, x: bx.x + dx / z, y: bx.y + dy / z }, d.w, d.h, 7 / z); setLines({ gx: s.gx, gy: s.gy }); live(withItem(d, page, it.id, () => { const t = { ...it, x: s.x, y: s.y }; if (it.kind !== "text") return t; const l = boxOf(d, t); return { ...t, x: l.x, y: l.y }; })); }
  }
  function up(e: Touch<HTMLDivElement>) {
    const q = g.current; if (!fingers.current.delete(e.pointerId) || !q) return; setLines({ gx: null, gy: null });
    if (fingers.current.size) { q.mode = "wait"; return; } g.current = null;
    if (q.moved || q.mode === "wait" || q.mode === "size" || q.mode === "turn" || e.type === "pointercancel") return;
    // A tap picks the top layer under the finger; locked ones are picked from Layers instead.
    const { d } = now.current, i = d.pages.findIndex((_, i) => { const t = onPage(q.sx, q.sy, i); return t.x >= 0 && t.y >= 0 && t.x <= d.w && t.y <= d.h; });
    if (i < 0) return onPick(now.current.page, ""); const t = onPage(q.sx, q.sy, i), hit = d.pages[i].items.slice().reverse().find(it => !it.hidden && !it.locked && inside(boxOf(d, it), t.x, t.y, it.h * now.current.view.z < 30 ? 12 / now.current.view.z : 0));
    onPick(d.pages[i].id, hit?.id || "");
  }
  const z = view.z, dpr = Math.min(3, window.devicePixelRatio || 1), sharp = [0.25, 0.5, 0.75, 1].find(q => q >= z * dpr) || 1, m = marginOf(d.w, d.h), crop = gridCrop(d.w, d.h);
  const put = (x: number, y: number, w: number, h: number) => ({ left: x * z, top: y * z, width: w * z, height: h * z });
  return <div ref={el} className="ds-board" role="group" tabIndex={0} aria-label="Design board. Tap a layer to pick it, drag to move it. Arrow keys nudge the picked layer." onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={e => { if (nudge(e.key)) e.preventDefault(); }}>
    <div className="ds-world" style={{ transform: `translate(${view.x}px,${view.y}px)` }}>
      {d.pages.map((p, i) => { const x0 = view.x + left(i) * z, seen = x0 < box.w && x0 + d.w * z > 0; return <div key={p.id} className={"ds-page" + (p.id === page ? " on" : "")} data-page={i + 1} style={{ left: left(i) * z, width: d.w * z, height: d.h * z }}>
        <Sheet d={d} i={i} pics={pics} ver={ver} scale={seen ? sharp : 0.25} />
        {p.items.filter(it => !it.hidden && ((it.kind === "pic" && !(it.asset && pics(it.asset))) || (it.kind === "logo" && !(d.look.logo && pics(d.look.logo))))).map(it => <span key={it.id} className="ds-empty" style={{ ...put(it.x - it.w / 2, it.y - it.h / 2, it.w, it.h), transform: `rotate(${it.rot || 0}deg)` }}><Icon n="image" size={22} />{it.kind === "logo" ? "No logo yet" : it.asset ? "Picture missing" : "Picture goes here"}</span>)}
        {p.id === page && guides.safe ? <div className="ds-safe" aria-hidden="true"><i className="margin" style={put(m, m, d.w - 2 * m, d.h - 2 * m)} />{covered(d.w, d.h).map(q => <i key={q.why} className="zone" style={put(q.x, q.y, q.w, q.h)} />)}</div> : null}
        {p.id === page && guides.grid ? <div className="ds-grid" aria-hidden="true"><i style={put(crop.x, crop.y, crop.w, crop.h)}><span>Profile grid</span></i></div> : null}
        {p.id === page && lines.gx !== null ? <i className="ds-line" style={{ left: lines.gx * z, top: 0, bottom: 0, width: 1 }} /> : null}{p.id === page && lines.gy !== null ? <i className="ds-line" style={{ top: lines.gy * z, left: 0, right: 0, height: 1 }} /> : null}
        {d.pages.length > 1 ? <b className="ds-num">{i + 1}</b> : null}
      </div>; })}
      {b && item ? <div className={"ds-box" + (item.locked ? " locked" : "")} style={{ left: (left(at) + b.x - b.w / 2) * z, top: (b.y - b.h / 2) * z, width: b.w * z, height: b.h * z, transform: `rotate(${b.rot}deg)` }}>
        {item.locked ? <em><Icon n="lock" size={16} /></em> : <><span className="ds-grip size" data-grip="size" /><span className="ds-grip turn" data-grip="turn" /></>}</div> : null}
    </div>
  </div>;
}
/** One page on screen, at the sharpness the zoom needs. */
export function Sheet({ d, i, pics, ver, scale }: { d: Design; i: number; pics: Pics; ver: number; scale: number }) {
  const c = useRef<HTMLCanvasElement>(null), p = d.pages[i];
  useLayoutEffect(() => { const e = c.current, x = e?.getContext("2d"); if (!e || !x) return; const w = Math.max(1, Math.round(d.w * scale)), h = Math.max(1, Math.round(d.h * scale)); if (e.width !== w) e.width = w; if (e.height !== h) e.height = h; drawPage(x, d, i, pics); }, [p, d.look, d.w, d.h, i, ver, scale]);
  return <canvas ref={c} aria-hidden="true" />;
}
