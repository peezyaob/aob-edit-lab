import { due } from "./beats";
import { workOf } from "../room/posts";
import { statusOf } from "../screens/Projects";
import { Icon } from "../screens/icons";
import { HowItWorks } from "../screens/HowItWorks";
import { Numbers } from "../screens/Numbers";
import { useEffect, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";
import { byPlace, todayLA, unplanned } from "../lib/filmPlan.ts";
import type { Script } from "../lib/scriptModel.ts";
import { changeDoc, loadCollection, loadDoc, addDoc, rowsOf, type Doc } from "../lib/studioDocs";
import { useWords } from "../lib/words";
import { GOAL, readings, showDay, toGoal } from "../lib/growth";
import { day as dayObj, long, near, plus, say as sayDay } from "../room/dates";
import { Mic } from "../room/speech";
import type { useRoom } from "../room/Room";
import { Shelf, useCuts } from "./Shelf";
import { blank, inOrder, postItem, seenCut, STEPS, videoItem, week, when, type Item as Project } from "./items";

// Home (Creator Vault, 2026-12-30, built to Peezy's two Home pictures): the next thing to do, the projects as a row of cards with a picture from each video,
// a line to the Director, today and the week. Reads the same records the old Home read, plus the Cinematic ones.
// Writes, unchanged: idea box to ideas {text, link: "", status: "new", at, createdAt}; to-dos to profile/todos
// {list, updatedAt}, each change on a fresh copy; goal to profile/goal {label, days, postsPerWeek, startDate, updatedAt}.

export type Go = (tab: "videos" | "scripts" | "postkit" | "plan" | "calendar" | "inbox" | "team" | "studio", video?: Video, carouselId?: string) => void;
type Todo = { text?: string; p?: number; done?: boolean; at?: string };
type Item = { title: string; sub?: string; mins?: number; alert?: boolean; p: number; go?: () => void; todo?: number };
const TEAM: [string, string][] = [["don", "Don"], ["editor", "Editor"], ["stan", "Stan"], ["joan", "Joan"]];
const STALE: Record<string, number> = { don: 30, editor: 16, coach: 30, stan: 192, joan: 192 };
const hoursSince = (t: unknown) => { const d = new Date(String(t)).getTime(); return isNaN(d) ? 1e9 : (Date.now() - d) / 3600000; };
const fmtDay = (d: Date) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" }).format(d); } catch { return d.toDateString(); } };
const isHttps = (x: unknown) => typeof x === "string" && x.startsWith("https://");

const sameTodo = (a: Todo, b: Todo) => !!a && a.text === b.text && a.at === b.at;

/** Words for the Director wait here while the talk opens. It sends them once, as if Send was tapped there. */
export const ASK = "vault.ask";
export function Home({ go, onUpload, onNew, onRoom, onTalk, onGrowth, onMonth, room }: { onUpload: () => void; onNew: () => void; onRoom: (id: string) => void; onTalk: () => void; onGrowth: () => void; onMonth: () => void; go: Go; room: ReturnType<typeof useRoom> }) {
  const [d, setD] = useState<{ videos: Video[]; cars: Doc[]; scripts: Doc[]; inbox: Doc[]; health: Doc[]; cal: Record<string, any> | null; goal: Record<string, any> | null; nums: Record<string, unknown> | null | "failed"; notes: Doc[] | null } | null>(null);
  // To-dos show at once: the saved list with the changes still on their way. One that fails is taken back off.
  const [kept, setKept] = useState<Todo[]>([]), [sending, setSending] = useState<((l: Todo[]) => Todo[])[]>([]), todos = sending.reduce((l, f) => f(l), kept);
  const [err, setErr] = useState(""), [say, setSay] = useState(""), [tries, setTries] = useState(0);
  const [idea, setIdea] = useWords("idea.home"), [td, setTd] = useState(""), [tp, setTp] = useState("2");
  useEffect(() => {
    let live = true; setErr("");
    (async () => {
      const [videos, cars, scripts, inbox, health, cal, goal, todo, nums, notes] = await Promise.all([loadVideos(), loadCollection("carousels"), loadCollection("scripts"),
        loadCollection("inbox"), loadCollection("health"), loadDoc("calendar", "current"), loadDoc("profile", "goal"), loadDoc("profile", "todos"), loadDoc("profile", "numbers").catch(() => "failed" as const), loadCollection("notes").catch(() => null)]);
      if (!live) return;
      setD({ videos, cars, scripts, inbox, health, cal, goal, nums, notes });
      setKept(rowsOf(todo));
    })().catch(e => { if (live) setErr(String(e?.message || e)); });
    return () => { live = false; };
  }, [tries]);

  const cuts = useCuts(room.lab.posts);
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
  if (!d) return err ? <div className="empty" role="alert"><p>Your day didn't load. Check your connection.</p><button className="btn" onClick={() => setTries(n => n + 1)}>Try again</button></div> : <div className="skel" role="status"><span className="sr-only">Loading your day</span><i /><i /><i /></div>;

  const items: Item[] = []; let mins = 0;
  const add = (title: string, sub: string, m: number, goTo: () => void, alert = false) => {
    const p = alert ? 1 : /^Film /.test(title) ? 2 : /^Read |^Pick a carousel/.test(title) ? 3 : 1;
    items.push({ title, sub, mins: m, alert, p, go: goTo }); mins += m || 0;
  };
  const vids = d.videos as (Video & Record<string, any>)[];
  const retry = (v: Video) => v.directorStatus === "needs_retry";
  const next = vids.find(v => v.turn === "you" && v.stage === "review" && !retry(v));
  if (next) add("Watch the edit and approve it", next.title || "", 5, () => go("videos", next));
  vids.filter(v => v !== next).filter(v => (v.turn === "you" && v.stage !== "posted" && v.stage !== "dropped") || retry(v)).forEach(v => {
    const st = v.stage, t: [string, number] = retry(v) ? [v.directorStatus === "analyzing" ? "Check analysis" : "Retry analysis", 1]
      : st === "variants" ? ["Pick the version to post", 3] : st === "review" ? ["Watch the edit and approve it", 5] : st === "cut" ? ["Approve the cut", 4] : ["Approve the storyboard", 4];
    add(t[0], v.title || "", t[1], () => go("videos", v));
  });
  vids.filter(v => v.retest && !v.retest.approved && isHttps(v.retest.approveUrl)).forEach(v => add("Approve the tighter cut", v.title || "", 2, () => go("videos", v)));
  d.cars.filter(c => !c.pickedVersion && c.status !== "posted" && c.status !== "skipped").forEach(c => add("Pick a carousel version", String(c.title || ""), 2, () => go("plan", undefined, c.id)));
  const live = d.scripts.filter(x => x.status === "new");

  room.lab.posts.filter(p => due(p.postDate, p.stage, workOf(p).results)).slice(0, 1).forEach(p => add("Add the 48-hour numbers", p.title, 2, () => onRoom(p.id)));
  const unr = d.inbox.filter(m => !m.read).length;
  vids.forEach(v => { if (!v.engineId && v.stage === "dropped" && v.code && v.upload?.done && hoursSince((v.upload as any).at) > 20) add("A clip never arrived", v.title || "", 1, () => go("videos", v), true); });
  const ready = live.filter(x => x.approved) as Script[], day = todayLA(), set = ready.filter(x => x.filmDate === day), toFilm = (n: number) => `Film ${n} ${n === 1 ? "script" : "scripts"}`;
  if (set.length) add(toFilm(set.length) + " today", byPlace(set).map(x => x.place).join(", "), set.length * 6, () => go("scripts"));
  byPlace(unplanned(ready, day)).slice(0, 3).forEach(x => add(`${toFilm(x.scripts.length)}: ${x.place}`, "", x.scripts.length * 6, () => go("scripts")));
  const unread = live.filter(x => !x.approved).length; if (unread) add(`Read ${unread} ${unread === 1 ? "script" : "scripts"} to approve`, "", unread, () => go("scripts"));
  const booked = Array.isArray(d.cal?.upcoming) ? d.cal!.upcoming : [], mains = booked.filter((x: any) => x.role !== "drip" && new Date(x.at).getTime() > Date.now());
  if (d.cal && !mains.length) add("Nothing new is scheduled to post", "Pick a version or drop a clip", 0, () => go("calendar"), true);
  TEAM.forEach(([id, name]) => { const h = d.health.find(x => x.id === id); if (h && (h.ok === false || hoursSince(h.at) > STALE[id])) add("Check on " + name, h.ok === false ? String(h.note || "The last run reported a problem") : "No check-in since " + fmtDay(new Date(String(h.at))), 0, () => go("team"), true); });
  todos.forEach((t, i) => { if (t && t.text) items.push({ title: String(t.text), p: (Number(t.p) || 2) - 0.5 + (t.done ? 10 : 0), todo: i }); });
  items.sort((a, b) => a.p - b.p);
  // classic hello(): day N of D, counted from midnight of startDate and capped at D
  const goal = d.goal, start = goal?.startDate ? new Date(String(goal.startDate) + "T00:00:00") : null;
  const dayN = start && !isNaN(+start) && Number(goal?.days) > 0 ? Math.max(1, Math.min(Math.floor((Date.now() - +start) / 86400000) + 1, Number(goal!.days))) : null;

  const hour = new Date().getHours(), hello = hour < 5 ? "Late night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening", today = room.lab.today;
  const line = inOrder([...room.lab.posts.map(p => postItem(seenCut(p, cuts.has(p.id)), today)), ...d.videos.map(v => videoItem(v, statusOf(v)))]), up = line[0], cards = line.filter(i => !blank(i)).slice(0, 8);
  const open = (i: Project) => i.post ? onRoom(i.post.id) : go("videos", i.video);
  // The three that matter most. What the big card already says isn't said twice.
  const seen = up?.video?.title, rest = items.filter(x => !(up?.video && x.sub === seen && x.p === 1)), top = rest.filter(x => !(x.todo !== undefined && todos[x.todo].done)).slice(0, 3), later = rest.filter(x => !top.includes(x));
  const count = d.notes ? readings(d.notes).slice(-1)[0] : undefined, seven = week(room.lab.posts, d.cal?.upcoming, Array.from({ length: 7 }, (_, i) => plus(today, i))), full = seven.filter(x => x.titles.length).length;
  function ask(e: React.FormEvent) { e.preventDefault(); const t = idea.trim(); if (!t) return; try { sessionStorage.setItem(ASK, t); } catch { /* the talk box opens empty, the words stay here */ return onTalk(); } setIdea(""); onTalk(); }
  const row = (it: Item, k: number) => it.todo !== undefined ? <li key={"t" + k} className="vh-row">
      <button className={"ck" + (todos[it.todo].done ? " on" : "")} aria-label={todos[it.todo].done ? "Mark not done" : "Mark done"}
        onClick={() => { const one = todos[it.todo!], done = !one.done; saveTodos(l => l.map(x => sameTodo(x, one) ? { ...x, done } : x)); }}>{todos[it.todo].done ? <Icon n="check" size={18} /> : null}</button>
      <b className={todos[it.todo].done ? "x done" : "x"}>{it.title}</b>
      <button className="link" onClick={() => { const one = todos[it.todo!]; saveTodos(l => l.filter(x => !sameTodo(x, one))); }}>Remove</button>
    </li> : <li key={k}><button className={"vh-row" + (it.alert ? " alert" : "")} onClick={it.go}>
      <span className="x"><b>{it.title}</b>{it.sub ? <small>{it.sub}</small> : null}</span>{it.mins ? <small className="m">{it.mins} min</small> : null}<Icon n="right" size={20} /></button></li>;
  return <section className="vh">
    <header className="vh-hello"><h2>{hello}, <span>where should we start?</span></h2><svg viewBox="0 0 200 8" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6C60 0 140 0 200 4 140 2 60 3 0 8z" /></svg></header>
    <button className="vh-road" onClick={onGrowth}><Icon n="target" size={26} /><b>Road to 20K</b>
      {d.notes === null ? <span>Didn't load</span> : count ? <span title={"Recorded " + showDay(count.day)}>{count.count.toLocaleString("en-US")} / {GOAL.toLocaleString("en-US")}</span> : <span>Add your count</span>}
      <i aria-hidden="true"><i style={{ width: (count ? toGoal(count.count).share : 0) + "%" }} /></i></button>
    {up ? <div className="vh-next"><Icon n="clap" size={30} /><p><span>Up next</span> <b>{up.title}</b>{up.date ? <small>{when(up, today)}</small> : null}</p>
        <ol className="vh-steps" aria-label={`Step ${up.step + 1} of 6, ${STEPS[up.step]}`}>{STEPS.map((x, i) => <li key={x} className={i < up.step ? "done" : i === up.step ? "now" : ""}><span>{x}</span></li>)}</ol>
        <button className="vh-go" onClick={() => open(up)}><span>{up.go}</span><Icon n="right" size={20} /></button></div>
      : room.state === "loading" ? null : <div className="vh-next"><Icon n="clap" size={30} /><p><b>Nothing in the works yet</b></p><button className="vh-go" onClick={onNew}><span>Start a video</span><Icon n="right" size={20} /></button></div>}
    {room.state === "bad" ? <p className="warn vh-wide" role="alert">Your Cinematic projects didn't load. <button className="link" onClick={room.load}>Try again</button></p> : null}
    {cards.length ? <Shelf items={cards} cuts={cuts} open={open} all={() => go("videos")} today={today} /> : room.state === "loading" ? <div className="skel vh-wide" role="status"><span className="sr-only">Loading your projects</span><i /></div> : null}
    <form className="vh-ask" onSubmit={ask}>
      <h3>Director</h3><p className="meta vh-say">Say an idea, ask for a script, or talk it through.</p>
      <Icon n="spark" size={24} /><label className="sr-only" htmlFor="qi-in">Tell your Director what to create</label>
      <input id="qi-in" maxLength={600} value={idea} placeholder="Tell your Director an idea" autoComplete="off" onChange={e => setIdea(e.target.value)} />
      <Mic value={idea} set={x => setIdea(x.slice(0, 600))} tell={setSay} name="Say it" /><button className="vh-send" type="submit" aria-label="Ask the Director" disabled={!idea.trim()}><Icon n="send" size={24} /></button>
      {idea.trim() ? <button className="link" type="button" onClick={() => void quickIdea()}>Just save it as an idea</button> : null}
      {say ? <p className="say" role="status">{say}</p> : null}
    </form>
    <div className="vh-card vh-today"><h3>Today</h3>
      {top.length ? <ul>{top.map(row)}</ul> : <p className="meta">{unr ? "Your team left an update." : "Nothing needs you right now."}</p>}
      <details><summary>{later.length ? `${later.length} more, and your to-dos` : "Add a to-do"}</summary>
        <p className="meta">{mins ? `About ${mins} minutes in all.` : ""}{todos.some(x => x && x.done) ? <button className="link" onClick={() => saveTodos(l => l.filter(x => x && !x.done))}>Clear done</button> : null}</p>
        {later.length ? <ul>{later.map((x, k) => row(x, k + 3))}</ul> : null}
        <form className="qi dk" onSubmit={e => { e.preventDefault(); const tx = td.trim(); if (!tx) return; const one = { text: tx.slice(0, 140), p: Number(tp) || 2, done: false, at: new Date().toISOString() }; saveTodos(l => [...l, one], () => setTd(t => t || tx)); setTd(""); }}>
          <label className="sr-only" htmlFor="td-in">New to-do</label>
          <input id="td-in" maxLength={140} value={td} placeholder="Add a to-do" autoComplete="off" onChange={e => setTd(e.target.value)} />
          <select aria-label="Priority" value={tp} onChange={e => setTp(e.target.value)}><option value="1">P1</option><option value="2">P2</option><option value="3">P3</option></select>
          <button className="btn" type="submit" disabled={!td.trim()}>Add</button>
        </form></details>
    </div>
    <div className="vh-card vh-week"><h3>Next 7 days</h3><p className="meta">{full === 7 ? "Every day has a video." : `${full} of 7 days have a video.`}{dayN ? ` Day ${dayN} of ${Number(goal!.days)}.` : ""}</p>
      <button className="vh-days" aria-label={"Open the calendar. " + (seven.filter(x => x.titles.length).map(x => `${long(x.day)}, ${x.titles.join(", ")}`).join(". ") || "Nothing planned yet")} onClick={onMonth}><ul aria-hidden="true">{seven.map(x => <li key={x.day} className={x.titles.length ? "on" : ""}><span>{x.day === today ? "Today" : sayDay(x.day, { weekday: "short" })}</span><b>{dayObj(x.day).getDate()}</b><i /></li>)}</ul></button>
      {(() => { const n = line.filter(i => i.date && i.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]; return n ? <button className="vh-row" onClick={() => open(n)}><span className="x"><b>{n.title}</b><small>Posts {near(n.date, today)}, {n.state.toLowerCase()}</small></span><Icon n="right" size={20} /></button> : null; })()}</div>
    <details className="vh-more vh-wide"><summary>Your numbers, goal and how it works</summary>
      <Numbers videos={vids} scripts={d.scripts} saved={d.nums} onScripts={() => go("scripts")} onVideos={() => go("videos")} onKit={() => go("postkit")} />
      <Goal goal={goal} say={setSay} /><HowItWorks /><button className="btn ghost" onClick={onUpload}>Upload a video</button></details>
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
