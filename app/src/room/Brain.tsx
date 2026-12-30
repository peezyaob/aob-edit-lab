import { useEffect, useState } from "react";
import { changeKept, keep, loadBrain, pillarsIn, removeKept, type Kept } from "./brain";
import { Color } from "./Color";
import { learn } from "./director";
import { near, ymd } from "./dates";
import { MODES, type BrainKind, type Known, type ModeId, type Use } from "./modes";
import { useKept } from "./parts";
import { WEEKDAYS } from "./pillars";
import { Mic } from "./speech";
import type { Lab } from "./Room";
import { VIDEOS } from "../lib/upload";
import { Icon } from "../screens/icons";

type Shelf = { id: string; name: string; kind: BrainKind; mode: ModeId | ""; ask: string };
const SHELVES: Shelf[] = [{ id: "stories", name: "Stories", kind: "story", mode: "", ask: "Tell it a story" }, { id: "voice", name: "Your voice", kind: "voice", mode: "", ask: "Talk the way you talk" }, { id: "pillars", name: "Pillars", kind: "pillar", mode: "", ask: "" },
  ...MODES.map(m => ({ id: m.id, name: m.name, kind: "rule" as const, mode: m.id, ask: "Paste a Reel link, or say what you like" }))];
const USE: Record<Use, string> = { yes: "Use it", ask: "Ask me first", no: "Not me" };

/** What the Lab knows, and the place to teach it more. Nothing it learns is saved until he keeps it. */
export function Brain({ lab, id }: { lab: Lab; id: string }) {
  const shelf = SHELVES.find(s => s.id === id) || SHELVES[0], [all, setAll] = useState<Kept[] | null>(null), [bad, setBad] = useState(false);
  const load = () => { setBad(false); return loadBrain().then(l => { setAll(l); lab.setPillars(pillarsIn(l)); }, () => setBad(true)); };
  useEffect(() => { void load(); }, []);
  const color = id === "color", here = (all || []).filter(k => k.kind === shelf.kind && k.mode === shelf.mode);
  return <div className="house brain" data-map={color ? undefined : ""}>
    {color ? null : <Mind on={shelf.id} all={all} />}
    {color ? null : <nav className="r-tabs" aria-label="Brain">{SHELVES.map(s => <a key={s.id} href={"#brain/" + s.id} aria-current={!color && s === shelf ? "page" : undefined}>{s.name}</a>)}</nav>}
    {color ? <Color lab={lab} /> : bad ? <div role="alert"><p>The brain didn't load.</p><button className="line-btn" onClick={() => void load()}>Try again</button></div> : !all ? <p role="status">Loading</p> : <>
      {shelf.kind === "pillar" ? <NewPillar lab={lab} load={load} /> : <Teach key={shelf.id} lab={lab} shelf={shelf} load={load} />}
      {here.length ? <ul className="known">{here.map(k => <Row key={k.id} lab={lab} k={k} load={load} />)}</ul> : <p>Nothing here yet.</p>}</>}
  </div>;
}

/** The brain drawn as a map on a computer. The tabs do the same on a phone and for a screen reader. */
const AROUND: [string, string, string][] = [["stories", "My story", "#brain/stories"], ["voice", "Voice", "#brain/voice"], ["pillars", "Pillars", "#brain/pillars"], ["cinematic", "Cinematic", "#brain/cinematic"], ["yap", "Yap", "#brain/yap"], ["music", "Music video", "#brain/music"], ["works", "Best posts", "#brain/works"], ["growth", "Goals", "#brain/growth"]];
function Mind({ on, all }: { on: string; all: Kept[] | null }) {
  const at = (i: number) => { const a = (i / AROUND.length) * Math.PI * 2 - Math.PI / 2; return [50 + Math.cos(a) * 36, 50 + Math.sin(a) * 40] as const; };
  return <nav className="mind" aria-label="Brain map"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{AROUND.map((_, i) => { const [x, y] = at(i); return <line key={i} x1="50" y1="50" x2={x} y2={y} />; })}</svg><span className="mind-mid"><Icon n="brain" size={54} /></span>
    {AROUND.map(([id, name, to], i) => { const [x, y] = at(i), s = SHELVES.find(z => z.id === id), n = s && all ? all.filter(k => k.kind === s.kind && k.mode === s.mode).length : null; return <a key={id} href={to} aria-current={on === id ? "page" : undefined} style={{ left: x + "%", top: y + "%" }}>{name}{n !== null ? <small>{n}</small> : null}</a>; })}</nav>;
}

function Teach({ lab, shelf, load }: { lab: Lab; shelf: Shelf; load: () => Promise<void> }) {
  const [text, setText] = useKept("room.teach." + shelf.id), [video, setVideo] = useState<File | null>(null), [doing, setDoing] = useState(""), [found, setFound] = useState<Known[] | null>(null), [wrong, setWrong] = useState("");
  async function teach() {
    if (doing) return; if (!text.trim() && !video) return lab.tell(shelf.kind === "rule" ? "Add a link, a video or a note first." : "Say or type something first.");
    setWrong(""); setFound(null); setDoing("Learning");
    try { setFound(await learn(shelf.kind, shelf.mode, text.trim(), video, setDoing)); } catch (e) { setWrong(e instanceof Error ? e.message : "That didn't work. Try again."); }
    setDoing("");
  }
  async function save(items: Known[]) {
    try { const undo = await keep(items); setText(""); setVideo(null); setFound(null); setWrong(""); await load(); lab.tell("The brain is updated.", () => void undo().then(load).then(() => lab.tell("Taken back out."), () => lab.tell("That didn't undo. Try again."))); }
    catch { lab.tell("That didn't save. Try again."); }
  }
  const words = text.trim(), plain: Known = { kind: shelf.kind, mode: shelf.mode, title: words.split(/\s+/).slice(0, 5).join(" ").slice(0, 80), text: words.slice(0, 1500), use: "yes" };
  return <section className="teach"><div className="r-say"><textarea aria-label={shelf.ask} rows={2} maxLength={6000} value={text} placeholder={shelf.ask} onChange={e => setText(e.target.value)} /><Mic value={text} set={setText} tell={lab.tell} /></div>
    <div className="r-row">{shelf.kind === "rule" ? <label className="line-btn r-file">{video ? "Change video" : "Add a video"}<input type="file" accept={VIDEOS} onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setVideo(f); }} /></label> : null}
      <button className="gold" disabled={!!doing} onClick={() => void teach()}>{doing || "Teach it"}</button></div>
    {video ? <small>{video.name}</small> : null}
    {found ? <div className="paper" role="status">{found.length ? <><ul>{found.map(k => <li key={k.title}><b>{k.title}</b> {k.text}</li>)}</ul><div className="r-row"><button className="gold" onClick={() => void save(found)}>Keep</button><button className="line-btn" onClick={() => setFound(null)}>No</button></div></> : <p>Nothing new in that one.</p>}</div> : null}
    {wrong ? <div className="paper" role="alert"><p>{wrong}</p>{words && !/https?:\/\//i.test(words) ? <button className="line-btn" onClick={() => void save([plain])}>Save my words as they are</button> : null}</div> : null}
  </section>;
}

/** What he wants to be known for. Typed in, so it costs nothing. */
function NewPillar({ lab, load }: { lab: Lab; load: () => Promise<void> }) {
  const [title, setTitle] = useKept("room.pillar.name"), [text, setText] = useKept("room.pillar.text"), [busy, setBusy] = useState(false);
  async function add() {
    if (busy) return; if (!title.trim() || !text.trim()) return lab.tell("Give it a name and say what it covers."); setBusy(true);
    try { await keep([{ kind: "pillar", mode: "", title: title.trim(), text: text.trim(), use: "yes", days: [] }]); setTitle(""); setText(""); await load(); lab.tell("Pillar added."); } catch { lab.tell("That didn't save. Try again."); }
    setBusy(false);
  }
  return <section className="teach"><p>The few things you want to be known for.</p><div className="r-line"><input aria-label="Pillar name" placeholder="Name" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></div>
    <div className="r-line"><input aria-label="What it covers" placeholder="What it covers" maxLength={1500} value={text} onChange={e => setText(e.target.value)} /><Mic value={text} set={s => setText(s.slice(0, 1500))} tell={lab.tell} /><button className="gold" disabled={busy} onClick={() => void add()}>Add</button></div></section>;
}

function Row({ lab, k, load }: { lab: Lab; k: Kept; load: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(k.text), [sure, setSure] = useState(false);
  useEffect(() => setText(k.text), [k.text]);
  const change = (c: Parameters<typeof changeKept>[1]) => changeKept(k.id, c).then(load, () => { setText(k.text); lab.tell("That didn't save. Try again."); });
  async function drop() { try { const undo = await removeKept(k); await load(); lab.tell(`Deleted ${k.title}.`, () => void undo().then(load, () => lab.tell("That didn't come back. Try again."))); } catch { lab.tell("That didn't delete. Try again."); } }
  return <li><button className="r-open" aria-expanded={open} onClick={() => setOpen(!open)}><b>{k.title}</b>{k.kind === "pillar" && k.use === "yes" ? <small>{k.days?.map(d => WEEKDAYS[d]).join(", ") || "No days yet"}</small> : k.use !== "yes" ? <small>{USE[k.use]}</small> : null}</button>
    {open ? <div><textarea aria-label={k.title} rows={4} maxLength={1500} value={text} onChange={e => setText(e.target.value)} onBlur={() => { const t = text.trim(); if (!t) setText(k.text); else if (t !== k.text) void change({ text: t }); }} />
      {k.kind === "pillar" ? <div className="pair week" role="group" aria-label="Days it posts">{WEEKDAYS.map((name, d) => { const on = !!k.days?.includes(d); return <button key={d} aria-pressed={on} onClick={() => void change({ days: on ? k.days!.filter(x => x !== d) : [...k.days || [], d].sort() })}>{name}</button>; })}</div> : null}
      {k.createdAt ? <small>{k.updatedAt && k.updatedAt.slice(0, 10) !== k.createdAt.slice(0, 10) ? "Changed " + near(ymd(new Date(k.updatedAt)), lab.today) : "Added " + near(ymd(new Date(k.createdAt)), lab.today)}</small> : null}
      <div className="r-row"><div className="pair" role="group" aria-label="Can the Lab use it?">{(Object.keys(USE) as Use[]).filter(u => k.kind === "story" || k.kind === "voice" || u !== "ask").map(u => <button key={u} aria-pressed={k.use === u} onClick={() => void change({ use: u })}>{(k.kind === "rule" || k.kind === "pillar") && u === "no" ? "Don't use" : USE[u]}</button>)}</div>
        <button className="r-text r-danger" onBlur={() => setSure(false)} onClick={() => sure ? void drop() : setSure(true)}>{sure ? "Tap again to delete" : "Delete"}</button></div></div> : null}</li>;
}
