import { Icon } from "./icons";
import { useEffect, useRef, useState } from "react";
import { scriptStage } from "../lib/stage";
import { loadVideos, planScript, type Video } from "../lib/labDocs";
import { byPlace, todayLA } from "../lib/filmPlan.ts";
import { addDoc, loadCollection, loadDoc, type Doc } from "../lib/studioDocs";
import { recordGroups, type RecData } from "../lib/record";
import { Teleprompter } from "./Teleprompter";
import { KEPT, ScriptStudio, type AiResult, type Part, type SaveResult } from "./ScriptStudio";
import { aiCan, applyPlan, AUTO, marksOf, withFill, withFollow, wordsKey, type Plan } from "../lib/scriptAuto.ts";
import { clashes, duplicateOf, paidWaits, settled, withPaid } from "../lib/scriptForm.ts";
import { getDraft, hasDraft, putDraft } from "../lib/scriptDrafts.ts";
import { NO_TOPIC, topicOf, topicsOf } from "../lib/scriptTopics.ts";
import { Create } from "./Create";
import { KIND, loadScripts, patchScript, PILLARS, restoreScript, saveFill, setupOf, snapPrev, trashScript, type Script } from "../lib/scripts";

type Undo = { id: string; label: string; prev?: Record<string, unknown>; whole?: Record<string, unknown> };
const FAIL = "That change did not save. Check your connection and try again.";
class Clash extends Error { constructor(readonly keys: string[], readonly fresh: Script) { super("changed"); } }
let shown = 0; // the last "open this script" request already followed, so coming back to this tab does not reopen it
// Scripts the AI is writing for right now. Kept outside the screen, so leaving and coming back can't start a second paid call.
// How the last call ended is kept here too, for whichever screen has the script open next.
const asking = new Set<string>(), ended = new Map<string, AiResult>(), watching = new Set<(done: boolean) => void>();
/** What Undo puts back: the fields as they read before, and only the marks this change touched. */
function before(s: Script, p: Record<string, unknown>) {
  const v = withFill(s), prev = snapPrev(v, p), m = marksOf(v);
  if (p.autoFilled) prev.autoFilled = Object.fromEntries(Object.keys(p.autoFilled).filter(k => k in m).map(k => [k, m[k]]));
  return prev;
}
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
  const [favs, setFavs] = useState(false), [ready, setReady] = useState(false), [topic, setTopic] = useState("");
  const [say, setSay] = useState("");
  const [undo, setUndo] = useState<Undo | null>(null), [, tick] = useState(0);
  const timer = useRef<number>(), here = useRef(open), back = useRef(0), saves = useRef(0), tapped = useRef(0), starting = useRef(false); here.current = open;
  const reload = () => loadScripts().then(setList, e => setErr(String(e?.message || e)));
  useEffect(() => { void reload(); return () => window.clearTimeout(timer.current); }, []);
  useEffect(() => { const on = (done: boolean) => { tick(n => n + 1); if (done && !tapped.current) void reload(); }; watching.add(on); return () => { watching.delete(on); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened from the Lab search: show that script open, in the right list, and scroll to it.
  useEffect(() => {
    if (!focus || !list || shown === focus.n) return;
    shown = focus.n;
    setMode(focus.filmed ? "lib" : "film"); setQ(""); setFind(""); setTopic(""); setFavs(false); setReady(false); back.current = 0; setAt({ part: focus.part || "words", n: focus.n }); setOpen(focus.id);
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("script-card-" + focus.id)?.scrollIntoView({ block: "start" })));
  }, [focus?.n, !!list]); // eslint-disable-line react-hooks/exhaustive-deps
  // The Lab fills in the blanks of the script that was opened, once. It shows either way, so a save that fails says nothing.
  useEffect(() => {
    if (!open || !list) return; const n = saves.current;
    saveFill(open).then(s => { if (s && n === saves.current) swap(s); }, () => undefined);
  }, [open, !!list]); // eslint-disable-line react-hooks/exhaustive-deps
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
    let prev = before(s, p); saves.current++;
    try {
      // Another hook, or the words from before a rewrite, are new words too.
      swap(await patchScript(s.id, fresh => { const all = withFollow(withFill(fresh), p); prev = before(s, all); return { ...all, updatedAt: new Date().toISOString() }; })); setSay("");
      if (p.status === "skipped") show(null);
      if (label) offerUndo({ id: s.id, label, prev });
      return true;
    } catch { setSay(fail); return false; }
  }
  /** Typed text: only the changed fields, and only when nobody else changed the same ones since typing started. */
  async function save(s: Script, p: Record<string, unknown>, base: Record<string, unknown>, spoken: boolean): Promise<SaveResult> {
    let prev = before(s, p); saves.current++;
    try {
      swap(await patchScript(s.id, fresh => { const all = withFollow(withFill(fresh), p); prev = before(s, all); return all; }, fresh => { const keys = clashes(p, base, withFill(s), fresh); if (keys.length) throw new Clash(keys, fresh); })); setSay("");
      offerUndo({ id: s.id, label: spoken ? "Your edit is saved." : "Saved.", prev });
      return "ok";
    } catch (e) { if (e instanceof Clash) { swap(e.fresh); return { clash: e.keys }; }
      if (here.current !== s.id) setSay("\"" + String(s.title || "Untitled script") + "\" did not save. Your text is still on this device. Open it to try again.");
      return "fail"; }
  }
  /** A paid AI call, so only from its button, once per tap and never again by itself. */
  async function writeAi(s: Script) {
    if (asking.has(s.id)) return;
    const typedIn = () => Object.keys(getDraft(s.id).edits).map(k => k === "delivery" ? "deliveryNotes" : k);
    const end = (r: AiResult) => { ended.set(s.id, r); if (r.bad && here.current !== s.id) setSay("\"" + String(s.title || "Untitled script") + "\": " + (r.say || KEPT)); };
    // Don't pay again while the last answer waits to be saved, or for text there is no place for.
    const kept = settled(withFill(s), getDraft(s.id)); if (paidWaits(kept.edits)) return; putDraft(s.id, kept);
    if (!AUTO.some(k => aiCan(withFill(s), k, typedIn()))) { ended.set(s.id, { say: "Nothing to replace. Your own text stays." }); tick(n => n + 1); return; }
    asking.add(s.id); tapped.current++; ended.delete(s.id); watching.forEach(f => f(false));
    try {
      let fields: Record<string, string>; try { fields = (await planScript(s.id)).fields; } catch (e) { return end({ bad: true, say: String((e as Error)?.message || "The AI did not answer.") + " What was filled in is still here." }); }
      let p: Plan = {}, prev: Record<string, unknown> = {}; const words = wordsKey(s); saves.current++;
      if (!applyPlan(withFill(s), fields, typedIn()).autoFilled) return end({ say: "Nothing to replace. Your own text stays." });
      try { swap(await patchScript(s.id, fresh => { p = applyPlan(withFill(fresh), fields, typedIn(), words); prev = before(fresh, p); return { ...p, updatedAt: new Date().toISOString() }; })); }
      catch { const v = withFill(s), d = getDraft(s.id); putDraft(s.id, { ...d, ...withPaid(v, d, applyPlan(v, fields, typedIn(), words)) }); return end({ bad: true, say: "" }); }
      if (!p.autoFilled) return end({ say: "Nothing to replace. Your own text stays." });
      setSay(""); offerUndo({ id: s.id, label: "Written with AI.", prev }); end({ say: "Done." });
    } finally { asking.delete(s.id); watching.forEach(f => f(true)); tapped.current--; }
  }
  /** An empty script, opened on its page. */
  async function begin(inTopic: string) {
    if (starting.current) return; starting.current = true; const now = new Date().toISOString(), data = { title: "New script", kind: "straight", status: "new", approved: false, source: "you", hook: "", body: [], cta: "", ...(inTopic && inTopic !== NO_TOPIC ? { topic: inTopic } : {}), createdAt: now, updatedAt: now };
    try { const id = await addDoc("scripts", data); setList(l => [...(l || []), { ...data, id } as Script]); setUndo(null); show(id); }
    catch { setSay("A new script could not be started. Check your connection and try again."); }
    starting.current = false;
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
    setUndo(null); saves.current++;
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
  const topics = topicsOf(todo), at1 = topics.some(t => t.name === topic) ? topic : ""; // a topic whose last script was filmed shows them all again
  const onlyReady = ready && todo.some(s => s.approved), onlyFavs = favs && todo.some(s => s.favorite);
  const pool = todo.filter(s => (!at1 || topicOf(s) === at1) && (!onlyFavs || s.favorite) && (!onlyReady || s.approved)), cur = live.find(x => x.id === open), full = cur && withFill(cur);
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
        <div id={"script-card-" + cur.id}><ScriptRow s={full!} open onToggle={() => show(null)} onTp={() => setTp({ list: [full!] })}>
          <ScriptStudio key={cur.id + at.n} start={at.part} s={full!} made={made} topics={topicsOf(live).map(t => t.name).filter(t => t !== NO_TOPIC)} onSet={(p, label, fail) => set(cur, p, label, fail)} onSave={(p, base, spoken) => save(cur, p, base, spoken)}
            onAi={() => void writeAi(cur)} writing={asking.has(cur.id)} ai={ended.get(cur.id)} onTrash={() => trash(cur)} onCopy={() => copy(cur)} onTp={(s, at) => setTp({ list: [s], at })} /></ScriptRow></div>
      </> : null}
      <div hidden={!!cur}>
      <div className="hookpick modes" role="group" aria-label="Which scripts">
        <button className="cut" aria-pressed={mode === "film"} onClick={() => setMode("film")}>To film <b>{todo.length}</b></button>
        <button className="cut" aria-pressed={mode === "lib"} onClick={() => setMode("lib")}>Library</button>
      </div>
      {cur ? null : note}
      {mode === "film" ? <>
        <button className="btn wide" onClick={() => void begin(at1)}>Write a script</button>
        {todo.length ? <>
          <input type="search" className="script-find" aria-label="Find a script to film" placeholder="Search titles, hooks, topics or setups" value={find} onChange={e => setFind(e.target.value)} />
          {topics.length > 1 ? <div className="chips scroll topics" role="group" aria-label="Topic">{[{ name: "", n: todo.length }, ...topics].map(t => <button key={t.name} className={"chip" + (at1 === t.name ? " on" : "")} aria-pressed={at1 === t.name} onClick={() => setTopic(t.name)}>{t.name || "All"} <b>{t.n}</b></button>)}</div> : null}
          <FilmDay todo={matches} onPick={l => setTp({ list: l })} />
          <div className="ss-list-h"><h2>{query ? "Matches" : onlyFavs ? "Favorites" : at1 || "Scripts"} <span className="count">{matches.length}</span></h2>
            <span className="chips">{todo.some(s => s.approved) ? <button className="chip" aria-pressed={onlyReady} onClick={() => setReady(!onlyReady)}>Approved</button> : null}
              {todo.some(s => s.favorite) ? <button className="chip" aria-pressed={onlyFavs} onClick={() => setFavs(!onlyFavs)}>Favorites</button> : null}</span></div>
          {matches.length ? <ul className="list">{matches.map(card)}</ul> : query ? <button className="btn ghost wide" onClick={() => setFind("")}>No matches · Clear search</button> : <button className="btn ghost wide" onClick={() => { setTopic(""); setFavs(false); setReady(false); }}>None here · Show all scripts</button>}
        </> : <p className="meta">Nothing waiting to film.</p>}
        <Create write={write} onWritten={onWritten} scripts={list} onTp={l => setTp({ list: l })} onSaved={() => void reload()} />
      </> : <Library q={q} setQ={setQ} filmed={filmed} made={made} card={card} />}
      </div>
    </section>
  );
}

/** One line in the list, and the header of an opened script. */
function ScriptRow({ s, open, onToggle, onTp, children }: { s: Script; open: boolean; onToggle: () => void; onTp: () => void; children?: React.ReactNode }) {
  const filmed = s.status === "filmed";
  return (
    <article className={"msg script" + (filmed ? "" : " unread")}>
      <button className="script-head" aria-expanded={open} onClick={onToggle}>
        <span className="chips">
          <span className={"tag stamp st-" + scriptStage(filmed, !!s.approved)}>{filmed ? "Filmed" : s.approved ? "Approved to film" : "Not approved yet"}</span>
          <span className="tag idle">{KIND[String(s.kind)] || "Script"}</span>
          {s.topic ? <span className="tag idle">{String(s.topic)}</span> : null}
          {s.favorite ? <span className="tag idle">Favorite</span> : null}
          {!open && hasDraft(s) ? <span className="tag warn">Unsaved text</span> : null}
        </span>
        <b>{String(s.title || "Untitled script")}</b>
        {PILLARS[String(s.pillar)] ? <span className="meta">Pillar: {PILLARS[String(s.pillar)]}</span> : null}
        {s.onScreenHook || s.hookType ? <span className="meta">{String(s.onScreenHook || s.hookType + " hook")}</span> : null}
      </button>
      {!filmed && !open ?
        <button className="quick-read" aria-label={"Open teleprompter for " + s.title} onClick={onTp}><Icon n="play" size={18} />Teleprompter</button> : null}
      {children}
    </article>
  );
}

/** Classic filmDay: group what's left to film by place (lib/filmPlan.ts); one tap runs them all in the teleprompter. */
function FilmDay({ todo, onPick }: { todo: Script[]; onPick: (l: Script[]) => void }) {
  if (!todo.length) return null;
  const day = todayLA(), today = todo.filter(x => x.filmDate === day), stops = [...(today.length ? [{ place: "Planned for today", scripts: byPlace(today).flatMap(x => x.scripts) }] : []), ...byPlace(todo)];
  return <div className="msg filmday">
    <h2>Film day</h2>
    <p className="meta">Tap a place to read its scripts in order.</p>
    <div className="hookpick filmhook">{stops.map(x => <button key={x.place} className="cut" onClick={() => onPick(x.scripts)}>{x.place} · {x.scripts.length}</button>)}</div>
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
      : made ? <p className="meta">{needle ? "Nothing matches that." : "Nothing filmed yet."}</p> : null}
  </>;
}
