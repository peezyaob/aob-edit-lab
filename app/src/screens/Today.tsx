import { Thumb, nextOf, statusOf } from "./Projects";
import { stageOf } from "../lib/stage";
import { decisionsOf } from "../lib/decide";
import { isArchived } from "../lib/library.ts";
import { Icon } from "./icons";
import { HowItWorks } from "./HowItWorks";
import { useEffect, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";
import { changeDoc, loadCollection, loadDoc, addDoc, rowsOf, type Doc } from "../lib/studioDocs";
import { useWords } from "../lib/words";

// Today, moved from the classic page (index.html renderToday, quick idea, to-dos and goal).
// Reads the same records and builds the same list of things that need Peezy. Writes, the same as classic:
// quick idea → ideas add {text, link: "", status: "new", at, createdAt}; to-dos → profile/todos
// {list, updatedAt}, each change on a fresh copy; goal → profile/goal {label, days, postsPerWeek, startDate, updatedAt}.

export type Go = (tab: "videos" | "scripts" | "plan" | "calendar" | "inbox" | "team" | "studio", video?: Video, carouselId?: string) => void;
type Todo = { text?: string; p?: number; done?: boolean; at?: string };
type Item = { title: string; sub?: string; mins?: number; alert?: boolean; p: number; go?: () => void; todo?: number };
const TEAM: [string, string][] = [["don", "Don"], ["editor", "Editor"], ["stan", "Stan"], ["joan", "Joan"]];
const STALE: Record<string, number> = { don: 30, editor: 16, coach: 30, stan: 192, joan: 192 };
const hoursSince = (t: unknown) => { const d = new Date(String(t)).getTime(); return isNaN(d) ? 1e9 : (Date.now() - d) / 3600000; };
const fmtDay = (d: Date) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" }).format(d); } catch { return d.toDateString(); } };
const setupOf = (sc: Doc) => { if (sc.setup) return String(sc.setup); const m = /^\s*([A-Za-z][A-Za-z ]{1,18}?)\s+SETUP/i.exec(String(sc.filming || "")); if (!m) return "Any spot"; const w = m[1].trim().toLowerCase(); return w[0].toUpperCase() + w.slice(1); };
const isHttps = (x: unknown) => typeof x === "string" && x.startsWith("https://");

const sameTodo = (a: Todo, b: Todo) => !!a && a.text === b.text && a.at === b.at;

export function Today({ go, onFlag, onUpload, waiting }: { waiting: number; onUpload: () => void; go: Go; onFlag: (id: string) => void }) {
  const [d, setD] = useState<{ videos: Video[]; cars: Doc[]; scripts: Doc[]; inbox: Doc[]; health: Doc[]; cal: Record<string, any> | null; goal: Record<string, any> | null } | null>(null);
  // To-dos show at once: the saved list with the changes still on their way. One that fails is taken back off.
  const [kept, setKept] = useState<Todo[]>([]), [sending, setSending] = useState<((l: Todo[]) => Todo[])[]>([]), todos = sending.reduce((l, f) => f(l), kept);
  const [err, setErr] = useState(""), [say, setSay] = useState(""), [all, setAll] = useState(false);
  const [idea, setIdea] = useWords("idea.home"), [td, setTd] = useState(""), [tp, setTp] = useState("2");
  useEffect(() => {
    let live = true;
    (async () => {
      const [videos, cars, scripts, inbox, health, cal, goal, todo] = await Promise.all([loadVideos(), loadCollection("carousels"), loadCollection("scripts"),
        loadCollection("inbox"), loadCollection("health"), loadDoc("calendar", "current"), loadDoc("profile", "goal"), loadDoc("profile", "todos")]);
      if (!live) return;
      setD({ videos, cars, scripts, inbox, health, cal, goal });
      setKept(rowsOf(todo));
    })().catch(e => { if (live) setErr(String(e?.message || e)); });
    return () => { live = false; };
  }, []);

  function saveTodos(change: (l: Todo[]) => Todo[], failed?: () => void) {
    const over = () => setSending(l => l.filter(f => f !== change)); setSending(l => [...l, change]);
    changeDoc("profile", "todos", d => ({ list: change(rowsOf(d)), updatedAt: new Date().toISOString() })).then(d => { setKept(rowsOf(d)); over(); },
      () => { over(); failed?.(); setSay("Your to-do did not save. Check your connection and try again."); });
  }
  async function quickIdea() {
    const tx = idea.trim(); if (!tx) return;
    const now = new Date().toISOString();
    try { await addDoc("ideas", { text: tx.slice(0, 600), link: "", status: "new", at: now, createdAt: now }); setIdea(""); setSay("Idea saved. Don turns it into a script on his next run."); }
    catch { setSay("That idea did not save. Check your connection and try again."); }
  }
  if (!d) return err ? <p className="warn">Couldn't load your day: {err}</p> : <div className="skel" role="status"><span className="sr-only">Loading your day</span><i /><i /><i /></div>;

  const items: Item[] = []; let mins = 0;
  const add = (title: string, sub: string, m: number, goTo: () => void, alert = false) => {
    const p = alert ? 1 : /^Film /.test(title) ? 2 : /^Read |^Pick a carousel/.test(title) ? 3 : 1;
    items.push({ title, sub, mins: m, alert, p, go: goTo }); mins += m || 0;
  };
  const vids = d.videos as (Video & Record<string, any>)[];
  const retry = (v: Video) => v.directorStatus === "needs_retry";
  const next = vids.find(v => v.turn === "you" && v.stage === "review" && !retry(v));
  if (next) mins += 5;
  vids.filter(v => v !== next).filter(v => (v.turn === "you" && v.stage !== "posted" && v.stage !== "dropped") || retry(v)).forEach(v => {
    const st = v.stage, t: [string, number] = retry(v) ? [v.directorStatus === "analyzing" ? "Check analysis" : "Retry analysis", 1]
      : st === "variants" ? ["Pick the version to post", 3] : st === "review" ? ["Watch the edit and approve it", 5] : st === "cut" ? ["Approve the cut", 4] : ["Approve the storyboard", 4];
    add(t[0], v.title || "", t[1], () => go("videos", v));
  });
  vids.filter(v => v.retest && !v.retest.approved && isHttps(v.retest.approveUrl)).forEach(v => add("Approve the tighter cut", v.title || "", 2, () => go("videos", v)));
  d.cars.filter(c => !c.pickedVersion && c.status !== "posted" && c.status !== "skipped").forEach(c => add("Pick a carousel version", String(c.title || ""), 2, () => go("plan", undefined, c.id)));
  const live = d.scripts.filter(x => x.status === "new");
  const flags = live.filter(x => (x.gate as any)?.verdict === "FIX");
  mins += flags.length * 2;

  const unr = d.inbox.filter(m => !m.read).length;
  vids.forEach(v => { if (!v.engineId && v.stage === "dropped" && v.code && v.upload?.done && hoursSince((v.upload as any).at) > 20) add("A clip never arrived", v.title || "", 1, () => go("videos", v), true); });
  const g: Record<string, number> = {}; live.filter(x => x.approved).forEach(x => { const k = setupOf(x); g[k] = (g[k] || 0) + 1; });
  Object.keys(g).sort((a, b) => g[b] - g[a]).slice(0, 3).forEach(k => add(`Film ${g[k]} ${g[k] === 1 ? "script" : "scripts"}: ${k}`, "One setup, back to back with the teleprompter", g[k] * 6, () => go("scripts")));
  const unread = live.filter(x => !x.approved).length; if (unread) add(`Read ${unread} ${unread === 1 ? "script" : "scripts"} to approve`, "Approve the ones you want to film", unread, () => go("scripts"));
  const up = Array.isArray(d.cal?.upcoming) ? d.cal!.upcoming : [], mains = up.filter((x: any) => x.role !== "drip" && new Date(x.at).getTime() > Date.now());
  if (d.cal && !mains.length) add("Nothing new is scheduled to post", "Pick a version or drop a clip so the queue doesn't run dry", 0, () => go("calendar"), true);
  TEAM.forEach(([id, name]) => { const h = d.health.find(x => x.id === id); if (h && (h.ok === false || hoursSince(h.at) > STALE[id])) add("Check on " + name, h.ok === false ? String(h.note || "The last run reported a problem") : "No check-in since " + fmtDay(new Date(String(h.at))), 0, () => go("team"), true); });
  todos.forEach((t, i) => { if (t && t.text) items.push({ title: String(t.text), p: (Number(t.p) || 2) - 0.5 + (t.done ? 10 : 0), todo: i }); });
  items.sort((a, b) => a.p - b.p);
  const shown = all ? items : items.slice(0, 3);
  // classic hello(): day N of D, counted from midnight of startDate and capped at D
  const goal = d.goal, start = goal?.startDate ? new Date(String(goal.startDate) + "T00:00:00") : null;
  const dayN = start && !isNaN(+start) && Number(goal?.days) > 0 ? Math.max(1, Math.min(Math.floor((Date.now() - +start) / 86400000) + 1, Number(goal!.days))) : null;

  // The big card is what's waiting on Peezy, or else the last project opened.
  let lastId = ""; try { lastId = localStorage.getItem("studio.lastOpen") || ""; } catch { /* private mode */ }
  // Archived ones stay out of here, unless they still wait for Peezy.
  const here = vids.filter(v => !isArchived(v) || statusOf(v).group === "needs" || decisionsOf([v], [], []).length > 0);
  const lead = next || here.find(v => v.id === lastId) || here[0];
  const making = vids.filter(v => statusOf(v).group === "working"), recent = here.filter(v => v !== lead).slice(0, 8);
  const film = d.scripts.filter(x => x.status !== "filmed" && x.status !== "skipped" && x.approved).length;
  const hour = new Date().getHours(), hello = hour < 5 ? "Late night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return <section className="today">
    <div className="hello"><p>{dayN ? `Day ${dayN} of ${Number(goal!.days)}${goal!.label ? ", " + String(goal!.label) : ""}` : fmtDay(new Date())}</p><h2>{hello}, Peezy</h2></div>
    {lead ? <button className="lead" onClick={() => go("videos", lead)}>
      <Thumb v={lead} cover />
      <span className={"stamp st-" + stageOf(statusOf(lead))}>{next ? "Your turn" : statusOf(lead).label}</span>
      <strong>{lead.title || "Untitled edit"}</strong>
      <span className="lead-go"><Icon n={next ? "eye" : "right"} size={20} />{next ? "Review the edit" : nextOf(lead) || "Open project"}</span>
    </button> : <button className="lead none" onClick={onUpload}><strong>{vids.length ? "Drop your next clip" : "Drop your first clip"}</strong><span className="lead-go"><Icon n="upload" size={20} />Upload</span></button>}
    <div className="quick">
      <button onClick={onUpload}><Icon n="upload" /><span>Upload</span></button>
      <button onClick={() => go("scripts")}><Icon n="script" /><span>To film</span>{film ? <b>{film}</b> : null}</button>
      <button onClick={() => go("inbox")}><Icon n="check" /><span>Decide</span>{waiting ? <b>{waiting}</b> : null}</button>
      <button onClick={() => go("calendar")}><Icon n="calendar" /><span>Calendar</span></button>
    </div>
    {making.length ? <><h3 className="rail-h">In production</h3><ul className="making">{making.slice(0, 4).map(v => <li key={v.id}><button onClick={() => go("videos", v)}>
      <Thumb v={v} /><span><b>{v.title || "Untitled video"}</b><small>{statusOf(v).label}</small></span><i className="pulse" aria-hidden="true"><b /><b /><b /></i></button></li>)}</ul></> : null}
    {recent.length ? <><h3 className="rail-h">Recent projects <button className="link" onClick={() => go("videos")}>See all</button></h3>
      <ul className="rail">{recent.map(v => <li key={v.id}><button className="poster" onClick={() => go("videos", v)}><Thumb v={v} cover /><b>{v.title || "Untitled video"}</b><small>{statusOf(v).label}</small></button></li>)}</ul></> : null}
    <h3 className="rail-h">Up next</h3>
    {say ? <p className="say" role="status">{say}</p> : null}
    <p className="meta">{next || flags.length || items.some(x => x.todo === undefined) ? (mins ? `Today: about ${mins} minutes.` : "Today: a couple of things to look at.") : unr ? "Your team left an update." : "Nothing needs you right now. Film something or send Don an idea."}</p>
    {flags.length ? <details className="flags">
      <summary>Safety flags · {flags.length}</summary>
      {flags.map(x => <button key={x.id} className="row" onClick={() => onFlag(x.id)}>{String(x.title || "Untitled script")}<Icon n="right" size={18} /></button>)}
    </details> : null}
    <ul className="list">{shown.map((it, k) => it.todo !== undefined ? <li key={"t" + k} className="todo mine">
      <button className={"ck" + (todos[it.todo].done ? " on" : "")} aria-label={todos[it.todo].done ? "Mark not done" : "Mark done"}
        onClick={() => { const one = todos[it.todo!], done = !one.done; saveTodos(l => l.map(x => sameTodo(x, one) ? { ...x, done } : x)); }}>{todos[it.todo].done ? <Icon n="check" size={18} /> : null}</button>
      <span className={"pb p" + (Number(todos[it.todo].p) || 2)}>P{Number(todos[it.todo].p) || 2}</span>
      <b className={todos[it.todo].done ? "x done" : "x"}>{it.title}</b>
      <button className="link" onClick={() => { const one = todos[it.todo!]; saveTodos(l => l.filter(x => !sameTodo(x, one))); }}>Remove</button>
    </li> : <li key={k}><button className={"todo" + (it.alert ? " alert" : "")} onClick={it.go}>
      <span className={"pb p" + it.p}>P{it.p}</span><span className="x"><b>{it.title}</b>{it.sub ? <span className="meta">{it.sub}</span> : null}</span>
      {it.mins ? <span className="m">{it.mins} min</span> : null}</button></li>)}</ul>
    {items.length > 3 ? <button className="btn ghost wide" onClick={() => setAll(a => !a)}>{all ? "Show less" : `Show ${items.length - 3} more`}</button> : null}
    {todos.some(x => x && x.done) ? <button className="btn ghost wide" onClick={() => saveTodos(l => l.filter(x => x && !x.done))}>Clear done</button> : null}
    <form className="qi" onSubmit={e => { e.preventDefault(); void quickIdea(); }}>
      <label className="sr-only" htmlFor="qi-in">New idea</label>
      <input id="qi-in" maxLength={600} value={idea} placeholder="Catch an idea before it's gone" autoComplete="off" onChange={e => setIdea(e.target.value)} />
      <button className="btn" type="submit" disabled={!idea.trim()}>Save</button>
    </form>
    <form className="qi" onSubmit={e => { e.preventDefault(); const tx = td.trim(); if (!tx) return; const one = { text: tx.slice(0, 140), p: Number(tp) || 2, done: false, at: new Date().toISOString() }; saveTodos(l => [...l, one], () => setTd(t => t || tx)); setTd(""); }}>
      <label className="sr-only" htmlFor="td-in">New to-do</label>
      <input id="td-in" maxLength={140} value={td} placeholder="Add a to-do" autoComplete="off" onChange={e => setTd(e.target.value)} />
      <select aria-label="Priority" value={tp} onChange={e => setTp(e.target.value)}><option value="1">P1</option><option value="2">P2</option><option value="3">P3</option></select>
      <button className="btn" type="submit" disabled={!td.trim()}>Add</button>
    </form>
    <Goal goal={goal} say={setSay} />
    <HowItWorks />
  </section>;
}

function Goal({ goal, say }: { goal: Record<string, any> | null; say: (m: string) => void }) {
  const [label, setLabel] = useState(String(goal?.label || "")), [days, setDays] = useState(goal?.days ? String(goal.days) : ""), [ppw, setPpw] = useState(goal?.postsPerWeek ? String(goal.postsPerWeek) : "");
  async function save() {
    const dd = parseInt(days, 10), w = parseInt(ppw, 10);
    const g = { label: label.trim().slice(0, 40), days: dd > 0 ? Math.min(dd, 3650) : 90, postsPerWeek: w > 0 ? Math.min(w, 30) : 0,
      startDate: goal?.startDate || new Date().toLocaleDateString("en-CA"), updatedAt: new Date().toISOString() };
    try { await changeDoc("profile", "goal", () => g); say("Goal saved."); } catch { say("Your goal did not save. Check your connection and try again."); }
  }
  return <details className="box-s"><summary>Your goal and day count</summary>
    <form className="stack" onSubmit={e => { e.preventDefault(); void save(); }}>
      <label>Goal<input maxLength={40} value={label} placeholder="0 to 20K followers" onChange={e => setLabel(e.target.value)} /></label>
      <label>Days<input type="number" min={1} max={3650} value={days} placeholder="90" onChange={e => setDays(e.target.value)} /></label>
      <label>Posts a week<input type="number" min={0} max={30} value={ppw} placeholder="4" onChange={e => setPpw(e.target.value)} /></label>
      <button className="btn" type="submit">Save goal</button>
    </form></details>;
}
