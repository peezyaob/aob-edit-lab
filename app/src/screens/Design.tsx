import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { activeBrand, loadBrands, logos, setActiveBrand } from "../lib/brandStore";
import { FONTS, SEEDS, blank, type Brand } from "../lib/brands";
import * as D from "../lib/design";
import { faint, loadPic, measure, pagePng, picIds, plainError, readyFonts, type Pic, type Pics } from "../lib/designDraw";
import { dropDesign, keepDesign, savedDesigns } from "../lib/designStore";
import type { Video } from "../lib/labDocs";
import { Brands } from "./Brands";
import { Board, Sheet, type Guides } from "./DesignBoard";
import { Modal, PicturePicker } from "./DesignPicture";
import { Icon } from "./icons";
import "./design.css";

// Design studio: covers, thumbnails, carousels, quotes, simple ads and a free canvas. A design stays in this
// browser until Peezy saves the picture; nothing here writes to the Lab or tells the team anything.
/** Where to start: one saved design, or the starting points of one kind. */
export type DesignStart = { open: string } | { kind: D.Kind };
const lookFor = (b: Brand) => D.lookOf(b, logos()[b.id]);

/** Pictures and fonts a drawing needs. `ver` goes up when something new can be drawn. */
function useParts(list: D.Design[]) {
  const [ver, bump] = useReducer((n: number) => n + 1, 0), held = useRef(new Map<string, Pic | null>()), [fonts, setFonts] = useState(true);
  const ids = [...new Set(list.flatMap(picIds))].join(), faces = [...new Set(list.flatMap(d => [d.look.title, d.look.body, ...d.pages.flatMap(p => p.items.map(i => i.kind === "text" ? D.fontId(i.font, d.look) + (i.text || "").replace(/[\x00-\x7f]/g, "") : ""))]))].sort().join();
  useEffect(() => { let live = true; for (const id of ids.split(",").filter(Boolean)) if (!held.current.has(id)) { const get = (tries: number): unknown => loadPic(id).then(p => { held.current.set(id, p); if (live) bump(); }, () => { if (live && tries) setTimeout(get, 1200, tries - 1); }); void get(4); } return () => { live = false; }; }, [ids]);
  useEffect(() => { let live = true; void Promise.all(list.map(readyFonts)).then(r => { if (live) { setFonts(r.every(Boolean)); bump(); } }); return () => { live = false; }; }, [faces]);
  const pics: Pics = id => held.current.get(id) || null;
  return { ver, pics, fonts, gone: (id: string) => held.current.get(id) === null, add: (id: string, p: Pic) => { held.current.set(id, p); bump(); } };
}

/** Opened on a design, a kind or a campaign's words, Back leaves to the screen that asked. Opened plain, Back from a design is this page's own list. */
export function Design({ onBack, videos, ask, start: first }: { onBack: () => void; start?: DesignStart; videos?: Video[]; ask?: { kind: "cover" | "quote" | "story"; text: string; videoId?: string; brand?: { id: string; name: string } } }) {
  const [brands, setBrands] = useState<Brand[]>(SEEDS), [bad, setBad] = useState(false), [active, setActive] = useState(activeBrand), [at, setAt] = useState<{ kind?: D.Kind; open?: D.Design; full?: boolean; brands?: boolean }>(() => !first ? {} : "kind" in first ? { kind: first.kind } : { open: savedDesigns().list.find(d => d.id === first.open) }), [saved, setSaved] = useState(savedDesigns), [gone, setGone] = useState<D.Design[]>([]), [say, setSay] = useState(() => first && !at.open && !at.kind ? "That design is no longer in this browser." : ""), [loading, setLoading] = useState(true);
  // Never waits more than 8 seconds; brands that turn up later are still used.
  const load = () => { setLoading(true); const late = setTimeout(() => { setBad(true); setLoading(false); }, 8000); return loadBrands().then(l => { setBrands(l); setBad(false); }, () => setBad(true)).finally(() => { clearTimeout(late); setLoading(false); }); };
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (!gone.length) return; const t = setTimeout(() => setGone([]), 30000); return () => clearTimeout(t); }, [gone]);
  const brand = brands.find(b => b.id === active) || brands[0], home = () => { setAt({}); setSaved(savedDesigns()); setActive(activeBrand()); };
  const [away] = useState(!!ask || !!at.open || !!at.kind), leave = away ? onBack : home;
  const parts = useParts(saved.list.slice(0, 60).map(d => ({ ...d, pages: d.pages.slice(0, 1) })));
  const start = (d: D.Design) => setAt({ open: d, full: !keepDesign(d) });
  // Words sent from a campaign open as a design in the active brand, once the brands are in. A commercial uses the brand it is for;
  // if that one is gone or didn't load, the design starts plain, never in another brand.
  const asked = useRef(false);
  useEffect(() => { if (!ask || loading || asked.current) return; asked.current = true; const to = ask.brand ? brands.find(b => b.id === ask.brand!.id) || blank(ask.brand.id, ask.brand.name || "This client") : brand; const go = (): D.Design => ({ ...D.makeWith(ask.kind, ask.text, lookFor(to), Date.now(), measure, to), ...(ask.videoId ? { from: { video: ask.videoId, kind: ask.kind } } : {}) }); void readyFonts(go()).finally(() => start(go())); }, [ask, loading]); // eslint-disable-line react-hooks/exhaustive-deps
  if (at.open) return <Studio key={at.open.id} first={at.open} full={!!at.full} sure={!bad && !loading} brands={brands} videos={videos} back={away ? "Back" : "Back to designs"} onBack={leave} />;
  if (at.brands) return <div className="ds-home"><button className="link back" onClick={() => { home(); void load(); }}><Icon n="back" size={20} />Designs</button><Brands /></div>;
  if (ask && !asked.current) return <div className="ds-home"><p className="meta" role="status">Starting your design…</p><div className="skel"><i /><i /></div></div>;
  if (at.kind && loading) return <div className="ds-home"><button className="link back" onClick={leave}><Icon n="back" size={20} />{away ? "Back" : "Designs"}</button><p className="meta" role="status">Loading your brands…</p><div className="skel"><i /><i /></div></div>;
  if (at.kind) return <New key={JSON.stringify(lookFor(brand))} kind={at.kind} brand={brand} back={away ? "Back" : "Designs"} onBack={leave} onMake={start} />;
  const drop = (d: D.Design) => { dropDesign(d.id); setSaved(savedDesigns()); setGone(l => [...l, d]); setSay(""); };
  return <div className="ds-home"><button className="link back" onClick={onBack}><Icon n="back" size={20} />Back</button><h2>Design studio</h2>
    <div className="ds-brand"><label>Brand<select value={loading ? active : brand.id} onChange={e => { setActiveBrand(e.target.value); setActive(e.target.value); }}>{loading && brand.id !== active ? <option value={active}>Loading…</option> : null}{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><button className="btn ghost" onClick={() => setAt({ brands: true })}>Edit brands</button></div>
    {bad ? <p className="say" role="alert">Your saved brands didn't load, so these are the starting ones. <button className="link" onClick={() => void load()}>Try again</button></p> : null}
    {gone.length ? <p className="say undo-row" role="status"><span>{gone.length > 1 ? `${gone.length} designs were` : `${gone[0].name} was`} deleted.</span><button className="btn ghost" onClick={() => { const left = gone.filter(d => !keepDesign(d)); setGone(left); setSaved(savedDesigns()); setSay(left.length ? "There is no room to put it back. Delete another design first." : ""); }}>Undo</button></p> : null}{say ? <p className="say" role="status">{say}</p> : null}
    <h3>New</h3><div className="ds-kinds">{D.KINDS.map(k => <button key={k.id} onClick={() => setAt({ kind: k.id })}><Icon n={k.icon} /><b>{k.name}</b><small>{k.w} x {k.h}</small></button>)}</div>
    <h3>Your designs</h3><p className="meta">Kept in this browser only. Clearing its data removes them. The team can't see them; save a picture to use it.</p>
    {saved.bad ? <p className="meta warn">{saved.bad} saved {saved.bad === 1 ? "design" : "designs"} couldn't be read and {saved.bad === 1 ? "is" : "are"} not shown.</p> : null}
    {!saved.list.length ? <p className="empty">Nothing yet. Pick what to make above.</p> : <ul className="ds-list">{saved.list.map(d => <Card key={d.id} d={d} pics={parts.pics} ver={parts.ver} onOpen={() => setAt({ open: d })} onCopy={() => { if (!keepDesign(D.copyDesign(d, Date.now()))) setSay("This browser has no room for a copy."); setSaved(savedDesigns()); }} onDrop={() => drop(d)} onName={n => { if (!keepDesign({ ...d, name: n })) setSay("That name did not save."); setSaved(savedDesigns()); }} />)}</ul>}
  </div>;
}
function Card({ d, pics, ver, onOpen, onCopy, onDrop, onName }: { d: D.Design; pics: Pics; ver: number; onOpen: () => void; onCopy: () => void; onDrop: () => void; onName: (n: string) => void }) {
  const [name, setName] = useState<string | null>(null), keep = () => { const n = (name || "").trim(); if (n && n !== d.name) onName(n.slice(0, 60)); setName(null); };
  return <li><button className="ds-thumb" aria-label={`Open ${d.name}`} onClick={onOpen}><span style={{ aspectRatio: `${d.w} / ${d.h}` }}><Sheet d={d} i={0} pics={pics} ver={ver} scale={Math.min(1, 420 / Math.max(d.w, d.h))} /></span></button>
    {name === null ? <b>{d.name}</b> : <form onSubmit={e => { e.preventDefault(); keep(); }}><input autoFocus aria-label="Name" maxLength={60} value={name} onChange={e => setName(e.target.value)} onBlur={keep} /></form>}
    <small>{d.look.name}{d.pages.length > 1 ? `, ${d.pages.length} pages` : ""}</small>
    <div><button className="icon-btn" aria-label={`Rename ${d.name}`} onClick={() => setName(d.name)}><Icon n="text" size={20} /></button><button className="icon-btn" aria-label={`Duplicate ${d.name}`} onClick={onCopy}><Icon n="copy" size={20} /></button><button className="icon-btn" aria-label={`Delete ${d.name}`} onClick={onDrop}><Icon n="trash" size={20} /></button></div></li>;
}

/** Real previews: each starting point is drawn by the same code as the finished picture. */
function New({ kind, brand, back, onBack, onMake }: { kind: D.Kind; brand: Brand; back: string; onBack: () => void; onMake: (d: D.Design) => void }) {
  const k = D.KINDS.find(x => x.id === kind)!, [w, setW] = useState(String(k.w)), [h, setH] = useState(String(k.h)), wrong = D.sizeProblem(+w, +h), look = lookFor(brand);
  const [list] = useState(() => D.TEMPLATES.filter(t => t.kind === kind).map(t => ({ t, d: D.make(kind, look, 0, { template: t.id, brand }) }))), parts = useParts(list.map(x => x.d));
  const go = (o: { template?: string; w?: number; h?: number }) => onMake(D.make(kind, look, Date.now(), { ...o, brand }));
  return <div className="ds-home"><button className="link back" onClick={onBack}><Icon n="back" size={20} />{back}</button><h2>{k.name}</h2>
    <p className="meta">Made for {brand.name}.{look.plain ? " This brand has no colors yet, so it starts in black and white." : ""}{kind === "free" ? "" : " You can change everything after."}</p>
    {kind === "free" ? <><div className="ds-kinds">{D.FORMATS.map(f => <button key={f.id} onClick={() => go({ w: f.w, h: f.h })}><i className="ds-shape" style={{ aspectRatio: `${f.w} / ${f.h}` }} /><b>{f.name}</b><small>{f.w} x {f.h}</small></button>)}</div>
      <h3>Your own size</h3><div className="ds-size"><label>Width<input inputMode="numeric" value={w} onChange={e => setW(e.target.value.replace(/\D/g, "").slice(0, 5))} /></label><label>Height<input inputMode="numeric" value={h} onChange={e => setH(e.target.value.replace(/\D/g, "").slice(0, 5))} /></label><button className="btn" disabled={!!wrong} onClick={() => go({ w: +w, h: +h })}>Start</button></div>{wrong ? <p className="meta warn">{wrong}</p> : null}</>
      : <ul className="ds-list">{list.map(({ t, d }) => <li key={t.id}><button className="ds-thumb" onClick={() => go({ template: t.id })}><span style={{ aspectRatio: `${d.w} / ${d.h}` }}><Sheet d={d} i={0} pics={parts.pics} ver={parts.ver} scale={Math.min(1, 420 / Math.max(d.w, d.h))} /></span><b>{t.name}</b>{d.pages.length > 1 ? <small>{d.pages.length} pages</small> : null}</button></li>)}
        <li><button className="ds-thumb" onClick={() => go({})}><span className="blank" style={{ aspectRatio: `${k.w} / ${k.h}` }}><Icon n="plus" /></span><b>Blank</b></button></li></ul>}
  </div>;
}

type Panel = "" | "words" | "style" | "color" | "place" | "crop" | "shapes" | "layers" | "page" | "brand" | "size" | "guides" | "check";
const TITLES: Record<Panel, string> = { "": "", words: "Words", style: "Text style", color: "Color", place: "Size and order", crop: "Crop", shapes: "Shapes", layers: "Layers", page: "This page", brand: "Brand", size: "Page size", guides: "Guides", check: "Check" };
function Studio({ first, full, sure, brands, videos, back, onBack }: { back: string; first: D.Design; full: boolean; sure: boolean; brands: Brand[]; videos?: Video[]; onBack: () => void }) {
  const asked = useRef(false), H = useRef({ past: [] as D.Design[], now: first, next: [] as D.Design[], tag: "", t: 0 }), [, draw] = useReducer((n: number) => n + 1, 0), d = H.current.now;
  const [page, setPage] = useState(first.pages[0].id), [sel, setSel] = useState(""), [panel, setPanel] = useState<Panel>(""), [picking, setPicking] = useState<"" | "add" | "swap">(""), [saving, setSaving] = useState(false), [say, setSay] = useState(""), [kept, setKept] = useState<boolean | null>(!full);
  const [guides, setGuides] = useState<Guides>({ safe: true, grid: first.kind === "cover" }), [look, setLook] = useState({ all: false, n: 0 }), [notes, setNotes] = useState<D.Note[]>([]), parts = useParts([d]);
  const cur = d.pages.find(p => p.id === page) || d.pages[0], pid = cur.id, item = cur.items.find(i => i.id === sel), brand = brands.find(b => b.id === d.look.brand), n = d.pages.indexOf(cur);

  // --- history: one step per drag, one per run of typing or sliding ---
  const put = (x: D.Design) => { H.current.now = { ...x, at: Date.now() }; asked.current = false; draw(); };
  const mark = () => { const h = H.current; h.past = [...h.past.slice(-79), h.now]; h.next = []; h.tag = ""; };
  const edit = (x: D.Design, tag = "") => { const h = H.current; if (x === h.now) return; if (!tag || tag !== h.tag || Date.now() - h.t > 1200) mark(); h.tag = tag; h.t = Date.now(); put(x); };
  const step = (back: boolean) => { const h = H.current, from = back ? h.past : h.next, to = from[from.length - 1]; if (!to) return; if (back) { h.past = h.past.slice(0, -1); h.next = [...h.next, h.now]; } else { h.next = h.next.slice(0, -1); h.past = [...h.past, h.now]; } h.tag = ""; setSay(""); put(to); };
  const set = (p: Partial<D.Item>, tag = "") => { if (item && !item.locked) edit(D.withItem(d, pid, item.id, i => ({ ...i, ...p })), tag ? tag + item.id : ""); };

  // --- saved as it changes ---
  const wrote = useRef<D.Design | null>(full ? null : first), flush = () => { if (wrote.current === H.current.now) return true; const ok = keepDesign(H.current.now); if (ok) { wrote.current = H.current.now; asked.current = false; } setKept(ok); return ok; };
  const leave = () => { if (flush() || asked.current) return onBack(); asked.current = true; setSay("This browser is out of room, so your last changes would be lost. Save the picture first, or tap Back again to leave."); };
  useEffect(() => { if (wrote.current === d) return; setKept(null); const t = setTimeout(flush, 350); return () => clearTimeout(t); }, [d]);
  useEffect(() => { const away = () => { if (document.visibilityState === "hidden") flush(); }; document.addEventListener("visibilitychange", away); const gone = () => { flush(); }; window.addEventListener("pagehide", gone); return () => { document.removeEventListener("visibilitychange", away); window.removeEventListener("pagehide", gone); if (wrote.current !== H.current.now) keepDesign(H.current.now); }; }, []);
  useEffect(() => { const t = setTimeout(() => setNotes([...faint(d, parts.pics), ...D.review(d, measure, brand, parts.gone)].sort((a, b) => a.page - b.page)), 250); return () => clearTimeout(t); }, [d, parts.ver, brand]);
  useEffect(() => { if (!say) return; const t = setTimeout(() => setSay(""), 5000); return () => clearTimeout(t); }, [say]);
  const pick = (p: string, i: string) => { setPage(p); setSel(i); setPanel(q => i ? (q === "layers" || q === "check" || (i === sel && q)) ? q : "" : ""); };
  const go = (p: string) => { setPage(p); setSel(""); setPanel(q => q === "page" ? q : ""); setLook(l => ({ all: false, n: l.n + 1 })); };
  const added = (it: D.Item, then: Panel = "") => { edit(D.addItem(d, pid, it)); setSel(it.id); setPanel(then); };
  const remove = () => { if (!item || item.locked) return; edit(D.dropItem(d, pid, item.id)); setSel(""); setPanel(""); setSay("Layer deleted. Undo brings it back."); };
  function nudge(k: string): boolean {
    if (k === "Escape" && sel) { pick(pid, ""); return true; } if (!item || item.locked) return false; if (k === "Delete" || k === "Backspace") { remove(); return true; }
    const s = d.w / 100, by: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }, m = by[k]; if (!m) return false;
    set({ x: item.x + m[0], y: item.y + m[1] }, "nudge"); return true;
  }
  const keys = useRef(step); keys.current = step;
  useEffect(() => { const k = (e: KeyboardEvent) => { if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || (e.target as Element).closest("input,textarea,dialog")) return; e.preventDefault(); keys.current(!e.shiftKey); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  function picked(asset: string, pic: Pic) {
    parts.add(asset, pic); const swap = picking === "swap" ? item : cur.items.find(i => i.kind === "pic" && !i.asset && !i.locked && !i.hidden);
    if (swap) { edit(D.withItem(d, pid, swap.id, i => ({ ...i, asset }))); setSel(swap.id); } else added(D.newPic(d, asset, pic.naturalWidth / pic.naturalHeight)); setPicking("");
  }
  const logo = () => { if (!d.look.logo) { const id = brand && logos()[brand.id]; if (!id) { setPanel("brand"); setSay(`${d.look.name} has no logo on this device yet. Add one under Assets, Brand.`); return; } }
    const l = brand ? lookFor(brand) : d.look, w = Math.min(d.w, d.h) * 0.4, it: D.Item = { id: D.newKey(), kind: "logo", x: d.w / 2, y: d.h * 0.88, w, h: w * 0.5 }; edit(D.addItem({ ...d, look: { ...d.look, logo: d.look.logo || l.logo } }, pid, it)); setSel(it.id); setPanel(""); };
  const mine = notes.filter(q => q.item === sel), tool = (p: Panel, icon: string, label: string, extra?: ReactNode) => <button className="ds-tool" aria-label={extra ? `${label}, ${notes.length} to look at` : label} aria-pressed={panel === p} onClick={() => setPanel(panel === p ? "" : p)}><Icon n={icon} /><span>{label}</span>{extra}</button>;
  const act = (icon: string, label: string, f: () => void, off = false) => <button className="ds-tool" disabled={off} onClick={f}><Icon n={icon} /><span>{label}</span></button>;

  return <div className="ds">
    <header className="ds-bar"><button className="icon-btn" aria-label={back} onClick={leave}><Icon n="back" /></button>
      <div className="ds-name"><input aria-label="Design name" maxLength={60} value={d.name} onChange={e => edit({ ...d, name: e.target.value }, "name")} /><small role="status">{kept === false ? "Not saved: this browser is out of room" : kept ? "Kept on this device" : "Keeping…"}</small></div>
      <button className="icon-btn" aria-label="Undo" disabled={!H.current.past.length} onClick={() => step(true)}><Icon n="undo" /></button><button className="icon-btn" aria-label="Redo" disabled={!H.current.next.length} onClick={() => step(false)}><Icon n="redo" /></button>
      <button className="btn" onClick={() => setSaving(true)}>Save</button></header>
    <div className="ds-stage"><Board d={d} page={pid} sel={sel} pics={parts.pics} ver={parts.ver} guides={guides} look={look} onPick={pick} begin={mark} live={put} nudge={nudge} />
      {!d.pages.some(p => p.items.length) ? <p className="ds-hint">Tap to pick a layer, drag to move it. Two fingers zoom the board, or size and turn the picked layer.</p> : null}
      <div className="ds-zoom"><button className="chip" onClick={() => setLook(l => ({ all: false, n: l.n + 1 }))}>Fit</button>{d.pages.length > 1 ? <button className="chip" onClick={() => setLook(l => ({ all: true, n: l.n + 1 }))}>All pages</button> : null}</div>
      {say ? <p className="ds-toast" role="status">{say}</p> : null}</div>
    <div className="ds-lower">
      {!parts.fonts ? <p className="ds-warn" role="status">The brand fonts didn't load, so a stand-in is shown and would be saved. Check your connection.</p> : null}
      {mine.length ? <p className="ds-warn" role="status">{mine[0].text}</p> : null}
      {panel ? <section className="ds-panel" aria-label={TITLES[panel]}><header><h3>{TITLES[panel]}</h3><button className="icon-btn" aria-label={"Close " + TITLES[panel]} onClick={() => setPanel("")}><Icon n="close" size={20} /></button></header>{inner()}</section> : null}
      {d.pages.length > 1 || d.kind === "carousel" ? <nav className="ds-pages" aria-label="Pages">{d.pages.map((p, i) => <button key={p.id} aria-current={p.id === pid || undefined} aria-label={`Page ${i + 1}`} onClick={() => go(p.id)}>{i + 1}</button>)}<button aria-label="Add a page" disabled={d.pages.length >= D.MAX_PAGES} onClick={addPage}><Icon n="plus" size={18} /></button></nav> : null}
      <div className="ds-tools" role="toolbar" aria-label={item ? "Layer tools" : "Design tools"}>{item ? <>
        <button className="ds-tool back" aria-label="Done with this layer" onClick={() => pick(pid, "")}><Icon n="back" /></button>
        {item.locked ? act("unlock", "Unlock", () => edit(D.withItem(d, pid, item.id, i => ({ ...i, locked: false })))) : <>
          {item.kind === "text" ? <>{tool("words", "text", "Words")}{tool("style", "captions", "Style")}</> : null}{item.kind === "pic" ? <>{act("image", item.asset ? "Swap" : "Add", () => setPicking("swap"))}{item.asset ? tool("crop", "canvas", "Crop") : null}</> : null}
          {item.kind === "text" || item.kind === "shape" ? tool("color", "color", "Color") : null}{tool("place", "motion", "Place")}
          {act("copy", "Copy", () => { const id = D.newKey(); edit(D.copyItem(d, pid, item.id, id)); setSel(id); })}{act("lock", "Lock", () => set({ locked: true }))}{act(item.hidden ? "eye" : "hide", item.hidden ? "Show" : "Hide", () => { if (!item.hidden) setSay("Hidden. Show it again from Layers."); set({ hidden: !item.hidden }); })}{act("trash", "Delete", remove)}</>}
      </> : <>{act("text", "Words", () => added(D.newText(d, !cur.items.some(i => i.kind === "text"), measure, cur.items), "words"))}{act("image", "Picture", () => setPicking("add"))}{tool("shapes", "graphics", "Shape")}{tool("layers", "assets", "Layers")}{tool("check", "check", "Check", notes.length ? <small>{notes.length}</small> : null)}{act("marker", "Logo", logo)}{tool("page", "carousel", "Page")}{tool("brand", "color", "Brand")}{tool("size", "canvas", "Size")}{tool("guides", "guides", "Guides")}</>}</div>
    </div>
    {picking ? <PicturePicker videos={videos} onPick={picked} onClose={() => setPicking("")} /> : null}
    {saving ? <Save d={d} at={n} notes={notes} onClose={() => setSaving(false)} /> : null}
  </div>;

  function addPage() { const p = D.blankPage(); edit(D.addPage(d, n + 1, { ...p, bg: cur.bg })); go(p.id); }
  function inner() {
    const slide = (label: string, v: number, min: number, max: number, on: (v: number) => void, unit = "", stepBy = 1) => <label className="ds-slide"><span>{label}</span><input type="range" min={min} max={max} step={stepBy} value={v} onChange={e => on(+e.target.value)} /><output>{Math.round(v)}{unit}</output></label>;
    if (panel === "layers") return <ul className="ds-layers">{cur.items.length ? cur.items.slice().reverse().map(i => { const name = nameOf(i); return <li key={i.id} className={i.id === sel ? "on" : ""}><button className="ds-layer" aria-pressed={i.id === sel} onClick={() => setSel(i.id)}><Icon n={i.kind === "text" ? "text" : i.kind === "shape" ? "graphics" : i.kind === "logo" ? "marker" : "image"} size={20} /><span>{name}</span></button>
      <button className="icon-btn" aria-label={`Move ${name} up`} disabled={cur.items[cur.items.length - 1] === i} onClick={() => edit(D.orderItem(d, pid, i.id, 1))}><Icon n="front" size={18} /></button>
      <button className="icon-btn" aria-label={`${i.locked ? "Unlock" : "Lock"} ${name}`} aria-pressed={!!i.locked} onClick={() => edit(D.withItem(d, pid, i.id, x => ({ ...x, locked: !x.locked })))}><Icon n={i.locked ? "lock" : "unlock"} size={18} /></button>
      <button className="icon-btn" aria-label={`${i.hidden ? "Show" : "Hide"} ${name}`} aria-pressed={!!i.hidden} onClick={() => edit(D.withItem(d, pid, i.id, x => ({ ...x, hidden: !x.hidden })))}><Icon n={i.hidden ? "hide" : "eye"} size={18} /></button></li>; }) : <li className="meta">This page is empty.</li>}</ul>;
    if (panel === "page") return <><p className="label">Background</p><Inks look={d.look} value={cur.bg} name="Background" on={(c, t) => edit(D.withPage(d, pid, p => ({ ...p, bg: c })), t)} />
      <div className="ds-acts"><button className="btn ghost" disabled={d.pages.length >= D.MAX_PAGES} onClick={addPage}>Add page</button><button className="btn ghost" disabled={d.pages.length >= D.MAX_PAGES} onClick={() => { const p = D.freshPage(cur); edit(D.addPage(d, n + 1, p)); go(p.id); }}>Copy page</button>
        <button className="btn ghost" disabled={!n} onClick={() => { edit(D.movePage(d, pid, -1)); setLook(l => ({ ...l, n: l.n + 1 })); }}>Move earlier</button><button className="btn ghost" disabled={n === d.pages.length - 1} onClick={() => { edit(D.movePage(d, pid, 1)); setLook(l => ({ ...l, n: l.n + 1 })); }}>Move later</button>
        <button className="btn ghost" disabled={d.pages.length < 2} onClick={() => { const to = d.pages[n ? n - 1 : 1].id; edit(D.dropPage(d, pid)); go(to); setSay("Page deleted. Undo brings it back."); }}>Delete page</button></div>{d.pages.length >= D.MAX_PAGES ? <p className="meta">{D.MAX_PAGES} pages is the most.</p> : null}</>;
    if (panel === "shapes") return <div className="ds-acts">{([["box", "Box"], ["circle", "Circle"], ["line", "Line"], ["arrow", "Arrow"], ["fade", "Fade"]] as [D.ShapeKind, string][]).map(([s, l]) => <button key={s} className="btn ghost" onClick={() => added(D.newShape(d, s))}>{l}</button>)}<p className="meta">Fade goes behind words on a photo so they are easier to read.</p></div>;
    if (panel === "brand") return <><label>Brand<select value={brand ? brand.id : ""} onChange={e => { const b = brands.find(x => x.id === e.target.value); if (b) edit(D.rebrand(d, lookFor(b))); }}>{brand ? null : <option value="">{d.look.name}</option>}{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <p className="meta">Brand colors and fonts change on every page. Colors you mixed yourself stay.{d.look.plain ? ` ${d.look.name} has no colors yet, so it uses black and white.` : ""}</p>{brand && JSON.stringify(lookFor(brand)) !== JSON.stringify(d.look) ? <button className="btn ghost" onClick={() => edit(D.rebrand(d, lookFor(brand)))}>Use the brand's latest look</button> : null}</>;
    if (panel === "size") return <><div className="ds-acts">{D.FORMATS.map(f => <button key={f.id} className={"btn ghost" + (f.w === d.w && f.h === d.h ? " on" : "")} aria-pressed={f.w === d.w && f.h === d.h} onClick={() => { if (f.w !== d.w || f.h !== d.h) edit(D.resize(d, f.w, f.h)); }}>{f.name}<small>{f.w} x {f.h}</small></button>)}</div><p className="meta">Every page changes size. Look each one over, then move what needs it. Undo puts the old size back.</p></>;
    if (panel === "guides") return <><label className="ds-check"><input type="checkbox" checked={guides.safe} onChange={e => setGuides({ ...guides, safe: e.target.checked })} />Safe areas<small>Red is where the app puts its own buttons. The thin line is the margin.</small></label><label className="ds-check"><input type="checkbox" checked={guides.grid} onChange={e => setGuides({ ...guides, grid: e.target.checked })} />Profile grid<small>The middle 3:4 is what shows on your Instagram profile.</small></label><p className="meta">Guides are never saved into the picture.</p></>;
    if (panel === "check") return <>{sure && brand ? null : <p className="meta warn">{brand ? "Your saved brands" : d.look.name + "'s rules"} didn't load, so words to avoid and required disclaimers were not checked.</p>}{notes.length ? <ul className="ds-notes">{notes.map((q, i) => <li key={i}><button onClick={() => { const p = d.pages[q.page]; if (!q.add) { setPage(p.id); setSel(q.item || ""); setLook(l => ({ all: false, n: l.n + 1 })); } }} disabled={!!q.add}>{d.pages.length > 1 ? <b>Page {q.page + 1}</b> : null}{q.text}</button>{q.add ? <button className="btn ghost" onClick={() => { const it = D.disclaimer(d, q.add!, measure, d.pages[q.page].items), p = d.pages[q.page].id; edit(D.addItem(d, p, it)); setPage(p); setSel(it.id); }}>Add it</button> : null}</li>)}</ul> : <p className="meta">Nothing to fix. It checked for hard to read words, starter text, empty pictures, safe areas{sure && brand ? ", words to avoid and missing disclaimers" : " and words that are too small"}.</p>}</>;
    if (!item) return <p className="meta">Pick a layer first.</p>;
    if (item.locked) return <p className="meta">This layer is locked. Unlock it to change it.</p>;
    if (panel === "words") return <textarea aria-label="Words" rows={3} maxLength={1200} value={item.text || ""} autoFocus onFocus={e => { if (item.starter) e.target.select(); }} onChange={e => set({ text: e.target.value, starter: false }, "words")} />;
    if (panel === "style") return <><label>Font<select value={item.font || "@title"} onChange={e => set({ font: e.target.value as D.FontPick })}><option value="@title">Brand headline font</option><option value="@body">Brand body font</option>{FONTS.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      {slide("Text size", item.size || 60, 12, Math.round(d.w * 0.5), v => set({ size: v }, "size"))}<div className="ds-acts" role="group" aria-label="Line up">{(["left", "center", "right"] as const).map(a => <button key={a} className={"btn ghost" + ((item.align || "center") === a ? " on" : "")} aria-pressed={(item.align || "center") === a} onClick={() => set({ align: a })}>{a === "left" ? "Left" : a === "right" ? "Right" : "Middle"}</button>)}<button className={"btn ghost" + (item.caps ? " on" : "")} aria-pressed={!!item.caps} onClick={() => set({ caps: !item.caps })}>All caps</button></div><p className="meta">Words get smaller by themselves when they would run off the page.</p></>;
    if (panel === "color") return <><p className="label">{item.kind === "text" ? "Words" : "Color"}</p><Inks look={d.look} value={item.color} name="Color" on={(c, t) => set({ color: c }, t)} />{item.kind === "text" ? <><p className="label">Box behind the words</p><Inks look={d.look} value={item.bg} name="Box" none on={(c, t) => set({ bg: c || undefined }, t)} /></> : null}{slide("Strength", (item.o ?? 1) * 100, 5, 100, v => set({ o: v / 100 }, "o"), "%")}</>;
    if (panel === "crop") return <>{slide("Left to right", (item.fx ?? 0.5) * 100, 0, 100, v => set({ fx: v / 100 }, "fx"), "%")}{slide("Top to bottom", (item.fy ?? 0.5) * 100, 0, 100, v => set({ fy: v / 100 }, "fy"), "%")}{slide("Round corners", (item.round || 0) * 100, 0, 100, v => set({ round: v / 100 }, "round"), "%")}<p className="meta">The picture fills its box. These choose which part shows. Change the box under Place.</p></>;
    const big = Math.max(item.w, item.h), top = Math.max(d.w, d.h) * 1.6;
    return <>{item.kind === "text" ? slide("Line width", item.w, d.w * 0.1, d.w, v => set({ w: v }, "w")) : item.kind === "logo" ? slide("Size", big, 24, d.w, v => edit(D.withItem(d, pid, item.id, i => D.scaled(i, v / big, d.w, d.h)), "s" + item.id)) : <>{slide("Width", item.w, 4, top, v => set({ w: v }, "w"))}{slide("Height", item.h, 4, top, v => set({ h: v }, "h"))}</>}
      {slide("Turn", item.rot || 0, -180, 180, v => set({ rot: v }, "rot"), "\u00B0")}{item.kind !== "text" && item.kind !== "shape" ? slide("Strength", (item.o ?? 1) * 100, 5, 100, v => set({ o: v / 100 }, "o"), "%") : null}{item.kind === "shape" && item.shape === "box" ? slide("Round corners", (item.round || 0) * 100, 0, 100, v => set({ round: v / 100 }, "round"), "%") : null}
      <div className="ds-acts"><button className="btn ghost" onClick={() => edit(D.orderItem(d, pid, item.id, Infinity))}>To front</button><button className="btn ghost" onClick={() => edit(D.orderItem(d, pid, item.id, 1))}>Forward</button><button className="btn ghost" onClick={() => edit(D.orderItem(d, pid, item.id, -1))}>Backward</button><button className="btn ghost" onClick={() => edit(D.orderItem(d, pid, item.id, -Infinity))}>To back</button>
        <button className="btn ghost" onClick={() => set({ x: d.w / 2 })}>Center across</button><button className="btn ghost" onClick={() => set({ y: d.h / 2 })}>Center down</button>{item.kind === "pic" || item.kind === "shape" ? <button className="btn ghost" onClick={() => set({ x: d.w / 2, y: d.h / 2, w: d.w, h: d.h, rot: 0 })}>Fill the page</button> : null}</div></>;
  }
}
const nameOf = (i: D.Item) => i.kind === "text" ? (i.text || "").replace(/\s+/g, " ").trim().slice(0, 40) || "Empty words" : i.kind === "logo" ? "Logo" : i.kind === "pic" ? i.asset ? "Picture" : "Empty picture" : { box: "Box", circle: "Circle", line: "Line", arrow: "Arrow", fade: "Fade" }[i.shape || "box"];

function Inks({ look, value, on, name, none }: { look: D.Look; value?: D.Ink; on: (c: D.Ink, tag: string) => void; name: string; none?: boolean }) {
  const all: [D.Ink, string][] = [["@text", "Brand words"], ["@bg", "Brand background"], ["@main", "Brand main"], ["@accent", "Brand accent"], ["#FFFFFF", "White"], ["#000000", "Black"]], own = value && !all.some(([c]) => c === value) ? value : "";
  return <div className="ds-inks" role="group" aria-label={name}>{none ? <button aria-label={`${name}: none`} aria-pressed={!value} className="none" onClick={() => on("", "")}><Icon n="close" size={18} /></button> : null}{all.map(([c, l]) => <button key={c} aria-label={`${name}: ${l}`} aria-pressed={value === c} style={{ background: D.ink(c, look) }} onClick={() => on(c, "")} />)}
    <label className={own ? "own on" : "own"} style={own ? { background: own } : undefined}><Icon n="color" size={18} /><input type="color" aria-label={`${name}: mix your own`} value={own || D.ink(value, look)} onChange={e => on(e.target.value.toUpperCase(), "mix" + name)} /></label></div>;
}

/** The files are made first and shown as they are, so Share and Download hand over exactly this picture. */
function Save({ d, at, notes, onClose }: { d: D.Design; at: number; notes: D.Note[]; onClose: () => void }) {
  const many = d.pages.length > 1, [all, setAll] = useState(many), [made, setMade] = useState<{ file: File; url: string }[]>([]), [state, setState] = useState<"making" | "ready" | "failed">("making"), [say, setSay] = useState(""), busy = useRef(false);
  useEffect(() => {
    let live = true; const out: { file: File; url: string }[] = []; setState("making"); setMade([]); setSay("");
    void (async () => { try { const fonts = await readyFonts(d); for (const i of all ? d.pages.keys() : [at]) { const b = await pagePng(d, i); if (!live) return; const file = new File([b], D.fileName(d, i), { type: "image/png" }); out.push({ file, url: URL.createObjectURL(file) }); setMade(out.slice()); } setState("ready"); if (!fonts) setSay("The brand fonts didn't load, so this picture has a stand-in font. Check your connection and open Save again."); } catch (e) { if (live) { setSay(plainError(e)); setState("failed"); } } })();
    return () => { live = false; setTimeout(() => out.forEach(o => URL.revokeObjectURL(o.url)), 30000); };
  }, [all]);
  const files = made.map(m => m.file), can = state === "ready" && !!navigator.canShare?.({ files }), some = notes.filter(q => all || q.page === at);
  const once = (f: () => Promise<void>) => { if (busy.current) return; busy.current = true; void f().finally(() => { busy.current = false; }); };
  async function share() { try { await navigator.share({ files }); setSay("Handed to your device's share sheet."); } catch (e) { if ((e as Error).name !== "AbortError") setSay("Sharing didn't work here. Use Download instead."); } }
  async function down() { for (const m of made) { const a = document.createElement("a"); a.href = m.url; a.download = m.file.name; document.body.append(a); a.click(); a.remove(); if (made.length > 1) await new Promise(r => setTimeout(r, 350)); } setSay(made.length > 1 ? `${made.length} downloads started. If your browser asks, allow several files.` : "Download started."); }
  const kb = files.reduce((n, f) => n + f.size, 0) / 1024;
  return <Modal title="Save picture" onClose={onClose}>
    {many ? <div className="ds-acts" role="group" aria-label="Which pages"><button className={"btn ghost" + (all ? " on" : "")} aria-pressed={all} onClick={() => setAll(true)}>All {d.pages.length} pages</button><button className={"btn ghost" + (all ? "" : " on")} aria-pressed={!all} onClick={() => setAll(false)}>Page {at + 1} only</button></div> : null}
    <div className="ds-made">{made.map((m, i) => <img key={m.url} src={m.url} alt={`Finished picture ${i + 1}`} style={{ aspectRatio: `${d.w} / ${d.h}` }} />)}</div>
    <p className="meta" role="status">{state === "making" ? `Making ${all ? `page ${made.length + 1} of ${d.pages.length}` : "the picture"}…` : state === "ready" ? `${files.length} PNG ${files.length === 1 ? "file" : "files"}, ${d.w} x ${d.h}, ${kb > 1024 ? (kb / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(kb)) + " KB"}` : "Nothing was saved."}</p>
    {some.length ? <details className="ds-some"><summary>{some.length} {some.length === 1 ? "thing" : "things"} to look at first</summary><ul>{some.map((q, i) => <li key={i}>{many ? `Page ${q.page + 1}: ` : ""}{q.text}</li>)}</ul></details> : null}
    {say ? <p className={"say" + (state === "failed" ? " bad" : "")} role={state === "failed" ? "alert" : "status"}>{say}</p> : null}
    <div className={can ? "duo" : ""}>{can ? <button className="btn" onClick={() => once(share)}>Share or save</button> : null}<button className={"btn wide" + (can ? " ghost" : "")} disabled={state !== "ready"} onClick={() => once(down)}>Download</button></div>
    <p className="meta">This saves the picture to your device. It does not post it or send it to the team.</p></Modal>;
}
