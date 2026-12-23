import { Icon } from "./icons";
import { useEffect, useRef, useState } from "react";
import { scriptStage } from "../lib/stage";
import { loadVideos, type Video } from "../lib/labDocs";
import { addDoc, loadCollection, loadDoc, type Doc } from "../lib/studioDocs";
import { recordGroups, type RecData } from "../lib/record";
import { Teleprompter } from "./Teleprompter";
import { ScriptStudio, type Part, type SaveResult } from "./ScriptStudio";
import { clashes, duplicateOf } from "../lib/scriptForm.ts";
import { hasDraft } from "../lib/scriptDrafts.ts";
import { Create } from "./Create";
import { KIND, loadScripts, patchScript, PILLARS, restoreScript, setupOf, snapPrev, trashScript, type Script } from "../lib/scripts";

type Undo = { id: string; label: string; prev?: Record<string, unknown>; whole?: Record<string, unknown> };
const FAIL = "That change did not save. Check your connection and try again.";
class Clash extends Error { constructor(readonly keys: string[], readonly fresh: Script) { super("changed"); } }
let shown = 0; // the last "open this script" request already followed, so coming back to this tab does not reopen it
const newest = (a: Script, b: Script) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""));

/** Don's scripts, moved from the classic page's Scripts tab (same fields, same writes). */
export function Scripts({ focus, write = 0, onWritten }: { focus?: { id: string; filmed: boolean; n: number; part?: Part } | null; write?: number; onWritten?: () => void } = {}) {
  const [find, setFind] = useState("");
  const [list, setList] = useState<Script[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null), [at, setAt] = useState<{ part: Part; n: number }>({ part: "words", n: 0 }); // the part an opened script starts on
  const [mode, setMode] = useState<"film" | "lib">("film");
  const [q, setQ] = useState("");
  const [made, setMade] = useState<RecData | null>(null);
  const [tp, setTp] = useState<{ list: Script[]; at?: number } | null>(null);
  const [favs, setFavs] = useState(false);
  const [say, setSay] = useState("");
  const [undo, setUndo] = useState<Undo | null>(null);
  const timer = useRef<number>(), here = useRef(open), back = useRef(0); here.current = open;
  const reload = () => loadScripts().then(setList, e => setErr(String(e?.message || e)));
  useEffect(() => { void reload(); return () => window.clearTimeout(timer.current); }, []);
  // Opened from the Lab search: show that script open, in the right list, and scroll to it.
  useEffect(() => {
    if (!focus || !list || shown === focus.n) return;
    shown = focus.n;
    setMode(focus.filmed ? "lib" : "film"); setQ(""); setFind(""); back.current = 0; setAt({ part: focus.part || "words", n: focus.n }); setOpen(focus.id);
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("script-card-" + focus.id)?.scrollIntoView({ block: "start" })));
  }, [focus?.n, !!list]); // eslint-disable-line react-hooks/exhaustive-deps
  // The Create button wants the writer, which lives on the list.
  useEffect(() => { if (write) { setOpen(null); setMode("film"); } }, [write]);
  useEffect(() => {
    if ((mode !== "lib" && !open) || made) return;
    let live = true;
    Promise.all([loadVideos().catch(() => [] as Video[]), loadCollection("carousels").catch(() => [] as Doc[]), loadCollection("ideas").catch(() => [] as Doc[]),
      loadDoc("calendar", "current").catch(() => null), loadCollection("styles").catch(() => [] as Doc[])])
      .then(([videos, cars, ideas, cal, styles]) => { if (live) setMade({ videos: videos as RecData["videos"], cars: cars as RecData["cars"], ideas: ideas as RecData["ideas"], cal, styles: styles as RecData["styles"] }); });
    return () => { live = false; };
  }, [mode, made, open]);

  function offerUndo(u: Undo) {
    setUndo(u); window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setUndo(null), 30000);
  }
  const swap = (s: Script) => setList(l => (l || []).map(x => x.id === s.id ? s : x));
  async function set(s: Script, p: Record<string, unknown>, label?: string, fail = FAIL) {
    const prev = snapPrev(s, p);
    try {
      swap(await patchScript(s.id, { ...p, updatedAt: new Date().toISOString() })); setSay("");
      if (p.status === "skipped") show(null);
      if (label) offerUndo({ id: s.id, label, prev });
      return true;
    } catch { setSay(fail); return false; }
  }
  /** Typed text: only the changed fields, and only when nobody else changed the same ones since typing started. */
  async function save(s: Script, p: Record<string, unknown>, base: Record<string, unknown>, spoken: boolean): Promise<SaveResult> {
    const prev = snapPrev(s, p);
    try {
      swap(await patchScript(s.id, p, fresh => { const keys = clashes(p, base, s, fresh); if (keys.length) throw new Clash(keys, fresh); })); setSay("");
      offerUndo({ id: s.id, label: spoken ? "Your edit is saved." : "Saved.", prev });
      return "ok";
    } catch (e) { if (e instanceof Clash) { swap(e.fresh); return { clash: e.keys }; }
      if (here.current !== s.id) setSay("\"" + String(s.title || "Untitled script") + "\" did not save. Your text is still on this device. Open it to try again.");
      return "fail"; }
  }
  async function copy(s: Script) {
    const data = duplicateOf(s);
    try { const id = await addDoc("scripts", data); setList(l => [...(l || []), { ...data, id } as Script]); setUndo(null); show(id); setSay("Copy made. You are in the copy."); }
    catch { setSay("The copy did not save. Check your connection and try again."); }
  }
  // Opening a script hides the list and closing it comes back to the same place.
  function show(id: string | null) {
    if (id && !open) back.current = window.scrollY;
    setSay(""); setAt({ part: "words", n: 0 }); setOpen(id);
    requestAnimationFrame(() => requestAnimationFrame(() => { if (id) document.getElementById("script-card-" + id)?.scrollIntoView({ block: "start" }); else window.scrollTo(0, back.current); }));
  }
  async function trash(s: Script) {
    try {
      const whole = await trashScript(s);
      show(null);
      setList(l => (l || []).filter(x => x.id !== s.id)); setSay("");
      offerUndo({ id: s.id, label: "Script trashed.", whole });
    } catch { setSay("That did not delete. Check your connection and try again."); }
  }
  async function putBack() {
    const u = undo; if (!u) return;
    setUndo(null);
    try {
      if (u.whole) await restoreScript(u.id, u.whole); else if (u.prev) await patchScript(u.id, u.prev);
      await reload(); setSay("Undone.");
    } catch { setSay("That could not be undone. Check your connection and try again."); }
  }

  if (err) return <section><p className="warn">Could not load your scripts: {err}</p><button className="btn ghost" onClick={() => { setErr(""); void reload(); }}>Retry</button></section>;
  if (!list) return <section><p className="meta wait">Loading your scripts…</p></section>;
  const live = list.filter(x => x.status !== "skipped");
  const todo = live.filter(x => x.status !== "filmed").sort(newest);
  const query = find.trim().toLowerCase();
  const pool = favs ? todo.filter(s => s.favorite) : todo, cur = live.find(x => x.id === open);
  const matches = query ? pool.filter(s => [s.title, s.topic, s.hook, setupOf(s)].some(v => String(v || "").toLowerCase().includes(query))) : pool;
  const filmed = live.filter(x => x.status === "filmed").sort(newest);
  const card = (s: Script) => s === cur ? null : <li key={s.id} id={"script-card-" + s.id}><ScriptRow s={s} open={false} onToggle={() => show(s.id)} onTp={() => setTp({ list: [s] })} /></li>;
  const note = <>{say ? <p className="say" role="status">{say}</p> : null}
    {undo ? <p className="say" role="status">{undo.label} <button className="link" onClick={putBack}>Undo</button></p> : null}</>;
  return (
    <section className={"scripts" + (cur ? " in-studio" : "")}>
      {tp ? <Teleprompter list={tp.list} at={tp.at} onClose={() => setTp(null)} /> : null}
      {cur ? <>
        <button className="link back" onClick={() => show(null)}><Icon n="left" size={20} />All scripts</button>
        <div className="ss-note">{note}</div>
        <div id={"script-card-" + cur.id}><ScriptRow s={cur} open onToggle={() => show(null)} onTp={() => setTp({ list: [cur] })}>
          <ScriptStudio key={cur.id + at.n} start={at.part} s={cur} made={made} onSet={(p, label, fail) => set(cur, p, label, fail)} onSave={(p, base, spoken) => save(cur, p, base, spoken)}
            onTrash={() => trash(cur)} onCopy={() => copy(cur)} onTp={(s, at) => setTp({ list: [s], at })} /></ScriptRow></div>
      </> : null}
      <div hidden={!!cur}>
      <div className="hookpick modes" role="group" aria-label="Which scripts">
        <button className="cut" aria-pressed={mode === "film"} onClick={() => setMode("film")}>To film <b>{todo.length}</b></button>
        <button className="cut" aria-pressed={mode === "lib"} onClick={() => setMode("lib")}>Library</button>
      </div>
      {cur ? null : note}
      {mode === "film" ? <>
        {todo.length ? <>
          <input type="search" className="script-find" aria-label="Find a script to film" placeholder="Search titles, hooks, topics or setups" value={find} onChange={e => setFind(e.target.value)} />
          <FilmDay todo={matches} onPick={l => setTp({ list: l })} />
          <div className="ss-list-h"><h2>{query ? "Matches" : favs ? "Favorites" : "Scripts"} <span className="count">{matches.length}</span></h2>
            {favs || todo.some(s => s.favorite) ? <button className="chip" aria-pressed={favs} onClick={() => setFavs(!favs)}>Favorites</button> : null}</div>
          {matches.length ? <ul className="list">{matches.map(card)}</ul> : query ? <button className="btn ghost wide" onClick={() => setFind("")}>No matches · Clear search</button> : <p className="meta">No favorites left to film.</p>}
        </> : <p className="meta">Nothing waiting to film.</p>}
        <Create write={write} onWritten={onWritten} scripts={list} onTp={l => setTp({ list: l })} onSaved={() => void reload()} />
      </> : <Library q={q} setQ={setQ} filmed={filmed} made={made} card={card} />}
      </div>
    </section>
  );
}

/** One line in the list, and the header of an opened script. */
function ScriptRow({ s, open, onToggle, onTp, children }: { s: Script; open: boolean; onToggle: () => void; onTp: () => void; children?: React.ReactNode }) {
  const filmed = s.status === "filmed", score = Number(s.grade?.score), hasScore = score >= 1 && score <= 10;
  return (
    <article className={"msg script" + (filmed ? "" : " unread")}>
      <button className="script-head" aria-expanded={open} onClick={onToggle}>
        <span className="chips">
          <span className={"tag stamp st-" + scriptStage(filmed, !!s.approved)}>{filmed ? "Filmed" : s.approved ? "Approved to film" : "Not approved yet"}</span>
          <span className="tag idle">{KIND[String(s.kind)] || "Script"}</span>
          {s.topic ? <span className="tag idle">{String(s.topic)}</span> : null}
          {s.gate?.verdict === "FIX" ? <span className="tag warn">Needs a look</span> : null}
          {s.favorite ? <span className="tag idle">Favorite</span> : null}
          {!open && hasDraft(s) ? <span className="tag warn">Unsaved text</span> : null}
          {hasScore ? <span className="tag idle">{Math.round(score)}/10</span> : null}
        </span>
        <b>{String(s.title || "Untitled script")}</b>
        {PILLARS[String(s.pillar)] ? <span className="meta">Pillar: {PILLARS[String(s.pillar)]}</span> : null}
        {s.onScreenHook || s.hookType ? <span className="meta">{String(s.onScreenHook || s.hookType + " hook")}</span> : null}
      </button>
      {!filmed && !open && s.gate?.verdict !== "FIX" && !s.recheck ?
        <button className="quick-read" aria-label={"Open teleprompter for " + s.title} onClick={onTp}><Icon n="play" size={18} />Teleprompter</button> : null}
      {children}
    </article>
  );
}

/** Classic filmDay: group what's left to film by setup; one tap runs them all in the teleprompter. */
function FilmDay({ todo, onPick }: { todo: Script[]; onPick: (l: Script[]) => void }) {
  if (!todo.length) return null;
  const g: Record<string, Script[]> = Object.create(null);
  todo.forEach(x => { (g[setupOf(x)] ||= []).push(x); });
  const keys = Object.keys(g).sort((a, b) => g[b].length - g[a].length);
  return <div className="msg filmday">
    <h2>Film day</h2>
    <p className="meta">Tap a setup to read its scripts in order.</p>
    <div className="hookpick filmhook">{keys.map(k => <button key={k} className="cut" onClick={() => onPick(g[k])}>{k} · {g[k].length}
      {g[k].some(s => s.gate?.verdict === "FIX" || s.recheck) ? <small>Review needed</small> : null}</button>)}</div>
  </div>;
}

/** Classic library ("Search"): filmed scripts, posted videos and carousels grouped by topic. Reads only. */
function Library({ q, setQ, filmed, made, card }: {
  q: string; setQ: (v: string) => void; filmed: Script[]; made: RecData | null; card: (s: Script) => React.ReactNode;
}) {
  const needle = q.trim().toLowerCase(), g: Record<string, React.ReactNode[]> = {};
  const put = (topic: unknown, node: React.ReactNode, hay: unknown[]) => {
    if (needle && hay.map(x => String(x ?? "")).join(" ").toLowerCase().indexOf(needle) < 0) return;
    (g[String(topic || "No topic yet")] ||= []).push(node);
  };
  filmed.forEach(x => put(x.topic, card(x), [x.title, x.topic, x.hook, (Array.isArray(x.body) ? x.body : []).join(" ")]));
  (made?.videos || []).filter(v => v.stage === "posted" || v.stage === "variants").forEach(v => {
    const topic = (v as Video & { topic?: string }).topic;
    put(topic, <li key={"v" + v.id} className="slot"><span className="tag idle">{v.stage === "posted" ? "Posted video" : "Video"}</span><span>{String(v.title || "")}</span>
      {v.debrief && v.debrief.views != null ? <span className="meta">{Number(v.debrief.views).toLocaleString()} views</span> : null}</li>, [v.title, topic]);
  });
  (made?.cars || []).forEach(c => put(c.topic, <li key={"c" + c.id} className="slot"><span className="tag idle">Carousel</span><span>{String(c.title || "")}</span></li>, [c.title, c.topic, c.from]));
  const keys = Object.keys(g).sort();
  return <>
    <label className="field libq">Search what you've made
      <input value={q} maxLength={60} placeholder="collections, car, medical" autoComplete="off" onChange={e => setQ(e.target.value)} /></label>
    {!made ? <p className="meta">Loading your videos and carousels…</p> : null}
    {keys.length ? keys.map(k => <div key={k} className="group"><h2>{k} <span className="count">{g[k].length}</span></h2><ul className="list">{g[k]}</ul></div>)
      : made ? <p className="meta">{needle ? "Nothing matches that." : "Nothing filmed yet. Once the Editor matches a clip to its script, it moves here under its topic."}</p> : null}
  </>;
}
