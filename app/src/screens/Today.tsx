import { Thumb } from "./Projects";
import { forget } from "../lib/cache";
import { HowItWorks } from "./HowItWorks";
import { useEffect, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";
import { loadCollection, loadDoc, addDoc, type Doc } from "../lib/studioDocs";
import { sb } from "../lib/supabase";

// Today, moved from the classic page (index.html renderToday, quick idea, to-dos and goal).
// Reads the same records and builds the same list of things that need Peezy. Writes, the same as classic:
// quick idea → ideas add {text, link: "", status: "new", at, createdAt}; to-dos → profile/todos set
// {list, updatedAt}; goal → profile/goal set {label, days, postsPerWeek, startDate, updatedAt}.

export type Go = (tab: "videos" | "scripts" | "plan" | "inbox" | "studio", video?: Video, carouselId?: string) => void;
type Todo = { text?: string; p?: number; done?: boolean; at?: string };
type Item = { title: string; sub?: string; mins?: number; alert?: boolean; p: number; go?: () => void; todo?: number };
const TEAM: [string, string][] = [["don", "Don"], ["editor", "Editor"], ["stan", "Stan"], ["joan", "Joan"]];
const STALE: Record<string, number> = { don: 30, editor: 16, coach: 30, stan: 192, joan: 192 };
const hoursSince = (t: unknown) => { const d = new Date(String(t)).getTime(); return isNaN(d) ? 1e9 : (Date.now() - d) / 3600000; };
const fmtDay = (d: Date) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" }).format(d); } catch { return d.toDateString(); } };
const setupOf = (sc: Doc) => { if (sc.setup) return String(sc.setup); const m = /^\s*([A-Za-z][A-Za-z ]{1,18}?)\s+SETUP/i.exec(String(sc.filming || "")); if (!m) return "Any spot"; const w = m[1].trim().toLowerCase(); return w[0].toUpperCase() + w.slice(1); };
const isHttps = (x: unknown) => typeof x === "string" && x.startsWith("https://");

async function setDoc(collection: string, id: string, data: Record<string, unknown>) {
  const { error } = await sb.from("lab_docs").upsert({ collection, id, data }, { onConflict: "collection,id" });
  forget();
  if (error) throw error;
}

export function Today({ go, onFlag, onUpload }: { onUpload: () => void; go: Go; onFlag: (id: string) => void }) {
  const [d, setD] = useState<{ videos: Video[]; cars: Doc[]; scripts: Doc[]; inbox: Doc[]; health: Doc[]; cal: Record<string, any> | null; goal: Record<string, any> | null } | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [err, setErr] = useState(""), [say, setSay] = useState(""), [all, setAll] = useState(false);
  const [idea, setIdea] = useState(""), [td, setTd] = useState(""), [tp, setTp] = useState("2");
  useEffect(() => {
    let live = true;
    (async () => {
      const [videos, cars, scripts, inbox, health, cal, goal, todo] = await Promise.all([loadVideos(), loadCollection("carousels"), loadCollection("scripts"),
        loadCollection("inbox"), loadCollection("health"), loadDoc("calendar", "current"), loadDoc("profile", "goal"), loadDoc("profile", "todos")]);
      if (!live) return;
      setD({ videos, cars, scripts, inbox, health, cal, goal });
      setTodos(Array.isArray(todo?.list) ? todo!.list as Todo[] : []);
    })().catch(e => { if (live) setErr(String(e?.message || e)); });
    return () => { live = false; };
  }, []);

  function saveTodos(list: Todo[]) {
    setTodos(list);
    setDoc("profile", "todos", { list, updatedAt: new Date().toISOString() }).catch(() => setSay("Your to-do did not save. Check your connection and try again."));
  }
  async function quickIdea() {
    const tx = idea.trim(); if (!tx) return;
    const now = new Date().toISOString();
    try { await addDoc("ideas", { text: tx.slice(0, 600), link: "", status: "new", at: now, createdAt: now }); setIdea(""); setSay("Idea saved. Don turns it into a script on his next run."); }
    catch { setSay("That idea did not save. Check your connection and try again."); }
  }
  if (!d) return err ? <p className="warn">Couldn't load your day: {err}</p> : <p className="meta">Loading your day.</p>;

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
  const g: Record<string, number> = {}; live.forEach(x => { const k = setupOf(x); g[k] = (g[k] || 0) + 1; });
  Object.keys(g).sort((a, b) => g[b] - g[a]).slice(0, 3).forEach(k => add(`Film ${g[k]} ${g[k] === 1 ? "script" : "scripts"}: ${k}`, "One setup, back to back with the teleprompter", g[k] * 6, () => go("scripts")));
  const up = Array.isArray(d.cal?.upcoming) ? d.cal!.upcoming : [], mains = up.filter((x: any) => x.role !== "drip" && new Date(x.at).getTime() > Date.now());
  if (d.cal && !mains.length) add("Nothing new is scheduled to post", "Pick a version or drop a clip so the queue doesn't run dry", 0, () => go("plan"), true);
  TEAM.forEach(([id, name]) => { const h = d.health.find(x => x.id === id); if (h && (h.ok === false || hoursSince(h.at) > STALE[id])) add("Check on " + name, h.ok === false ? String(h.note || "The last run reported a problem") : "No check-in since " + fmtDay(new Date(String(h.at))), 0, () => go("plan"), true); });
  todos.forEach((t, i) => { if (t && t.text) items.push({ title: String(t.text), p: (Number(t.p) || 2) - 0.5 + (t.done ? 10 : 0), todo: i }); });
  items.sort((a, b) => a.p - b.p);
  const shown = all ? items : items.slice(0, 6);
  // classic hello(): day N of D, counted from midnight of startDate and capped at D
  const goal = d.goal, start = goal?.startDate ? new Date(String(goal.startDate) + "T00:00:00") : null;
  const dayN = start && !isNaN(+start) && Number(goal?.days) > 0 ? Math.max(1, Math.min(Math.floor((Date.now() - +start) / 86400000) + 1, Number(goal!.days))) : null;

  return <section className="today">
    <div className="day-head"><h2>Today</h2><button className="btn primary" onClick={onUpload}>＋ Upload</button></div>
    {next ? <button className="spotlight" onClick={() => go("videos", next)}>
      <Thumb v={next} cover />
      <span className="play-symbol" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M7 3.5 21 12 7 20.5Z"/></svg></span>
      <strong>{next.title || "Untitled edit"}</strong>
      <b>Review edit</b>
    </button> : null}
    <div className="day-actions">
      <button onClick={() => go("scripts")}>Scripts to film <b>{d.scripts.filter(s => s.status !== "filmed" && s.status !== "skipped").length}</b></button>
      <button onClick={() => go("inbox")}>Unread <b>{unr}</b></button>
    </div>
    <p className="meta">{dayN ? `Day ${dayN} of ${Number(goal!.days)}${goal!.label ? " · " + String(goal!.label) : ""}${goal!.postsPerWeek ? ` · ${Number(goal!.postsPerWeek)} posts a week` : ""}` : null}</p>
    <form className="qi" onSubmit={e => { e.preventDefault(); void quickIdea(); }}>
      <label className="sr-only" htmlFor="qi-in">New idea</label>
      <input id="qi-in" maxLength={600} value={idea} placeholder="Catch an idea before it's gone" autoComplete="off" onChange={e => setIdea(e.target.value)} />
      <button className="btn" type="submit" disabled={!idea.trim()}>Save</button>
    </form>
    {say ? <p className="say" role="status">{say}</p> : null}
    <p className="meta">{next || flags.length || items.some(x => x.todo === undefined) ? (mins ? `Today: about ${mins} minutes.` : "Today: a couple of things to look at.") : unr ? "Your team left an update." : "Nothing needs you right now. Film something or send Don an idea."}</p>
    {flags.length ? <details className="flags">
      <summary>Safety flags · {flags.length}</summary>
      {flags.map(x => <button key={x.id} className="row" onClick={() => onFlag(x.id)}>{String(x.title || "Untitled script")} ›</button>)}
    </details> : null}
    <ul className="list">{shown.map((it, k) => it.todo !== undefined ? <li key={"t" + k} className="todo mine">
      <button className={"ck" + (todos[it.todo].done ? " on" : "")} aria-label={todos[it.todo].done ? "Mark not done" : "Mark done"}
        onClick={() => saveTodos(todos.map((x, j) => j === it.todo ? { ...x, done: !x.done } : x))}>{todos[it.todo].done ? "✓" : ""}</button>
      <span className={"pb p" + (Number(todos[it.todo].p) || 2)}>P{Number(todos[it.todo].p) || 2}</span>
      <b className={todos[it.todo].done ? "x done" : "x"}>{it.title}</b>
      <button className="link" onClick={() => saveTodos(todos.filter((_, j) => j !== it.todo))}>Remove</button>
    </li> : <li key={k}><button className={"todo" + (it.alert ? " alert" : "")} onClick={it.go}>
      <span className={"pb p" + it.p}>P{it.p}</span><span className="x"><b>{it.title}</b>{it.sub ? <span className="meta">{it.sub}</span> : null}</span>
      {it.mins ? <span className="m">{it.mins} min</span> : null}</button></li>)}</ul>
    {items.length > 6 ? <button className="btn ghost wide" onClick={() => setAll(a => !a)}>{all ? "Show less" : `Show ${items.length - 6} more`}</button> : null}
    {todos.some(x => x && x.done) ? <button className="btn ghost wide" onClick={() => saveTodos(todos.filter(x => x && !x.done))}>Clear done</button> : null}
    <form className="qi" onSubmit={e => { e.preventDefault(); const tx = td.trim(); if (!tx) return; saveTodos([...todos, { text: tx.slice(0, 140), p: Number(tp) || 2, done: false, at: new Date().toISOString() }]); setTd(""); }}>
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
    try { await setDoc("profile", "goal", g); say("Goal saved."); } catch { say("Your goal did not save. Check your connection and try again."); }
  }
  return <details className="box-s"><summary>Your goal and day count</summary>
    <form className="stack" onSubmit={e => { e.preventDefault(); void save(); }}>
      <label>Goal<input maxLength={40} value={label} placeholder="0 to 20K followers" onChange={e => setLabel(e.target.value)} /></label>
      <label>Days<input type="number" min={1} max={3650} value={days} placeholder="90" onChange={e => setDays(e.target.value)} /></label>
      <label>Posts a week<input type="number" min={0} max={30} value={ppw} placeholder="4" onChange={e => setPpw(e.target.value)} /></label>
      <button className="btn" type="submit">Save goal</button>
    </form></details>;
}
