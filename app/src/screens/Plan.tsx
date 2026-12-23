import { useEffect, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";
import { Carousels } from "./Carousels";
import { Learn } from "./Learn";
import { changeDoc, loadCollection, loadDoc, rowsOf, updateDoc, addDoc, deleteDoc, restoreDoc, type Doc } from "../lib/studioDocs";

// Plan tab, moved from the classic page (index.html renderCC, renderPlan, renderTeam): content calendar
// (+ add an idea with a planned date), posting calendar, this week's mix, team check-ins, keywords and
// freebies, weekly report, old videos vault and B-roll library. Same reads and the same writes:
// ideas add {text, from: "calendar", status: "new", createdAt, postDate?}; profile/keywords update {list}
// with verified + verifiedAt; vault update {release: true, requestedAt}; vault delete with 30-second Undo.

const TZ = "America/Los_Angeles";
const fmtDay = (d: Date) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }).format(d); } catch { return d.toDateString(); } };
const fmtTime = (d: Date) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d); } catch { return ""; } };
const okDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
const ccDay = (s: string) => { const d = new Date(s + "T12:00:00"); return isNaN(+d) ? s : fmtDay(d); };
const mmss = (t: unknown) => { const n = Math.max(0, Math.round(Number(t) || 0)); return Math.floor(n / 60) + ":" + ("0" + n % 60).slice(-2); };
const s = (x: unknown) => x == null ? "" : String(x);
const TEAM: [string, string][] = [["don", "Don, scripts"], ["editor", "Editor, videos"], ["stan", "Stan, carousels"], ["joan", "Joan, weekly report"]];
const STALE: Record<string, number> = { don: 30, editor: 16, coach: 30, stan: 192, joan: 192 };
const hoursSince = (t: unknown) => { const d = new Date(String(t)).getTime(); return isNaN(d) ? 1e9 : (Date.now() - d) / 3600000; };
const needsYou = (v: Video & Record<string, any>) => (v.turn === "you" && v.stage !== "posted" && v.stage !== "dropped") || v.directorStatus === "needs_retry";

type Data = { videos: Video[]; ideas: Doc[]; scripts: Doc[]; reports: Doc[]; vault: Doc[]; broll: Doc[]; health: Doc[];
  cal: Record<string, any> | null; mix: Record<string, any> | null; kws: Record<string, any> | null };

/** One loader, shown in the place each part belongs: Projects, Assets or Intelligence. */
export function Plan({ part, focus }: { part: "carousels" | "calendar" | "library" | "team"; focus?: { id: string; n: number } | null }) {
  const [d, setD] = useState<Data | null>(null), [err, setErr] = useState("");
  const [n, setN] = useState(0), [say, setSay] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const [videos, ideas, scripts, reports, vault, broll, health, cal, mix, kws] = await Promise.all([
        loadVideos(), loadCollection("ideas"), loadCollection("scripts"), loadCollection("reports"), loadCollection("vault"), loadCollection("broll"),
        loadCollection("health"), loadDoc("calendar", "current"), loadDoc("profile", "mix"), loadDoc("profile", "keywords")]);
      return { videos, ideas, scripts, reports, vault, broll, health, cal, mix, kws } as Data;
    })().then(x => { if (live) setD(x); }, e => { if (live) setErr(String(e?.message || e)); });
    return () => { live = false; };
  }, [n]);
  const reload = () => setN(x => x + 1);
  if (!d) return err ? <p className="warn">Couldn't load your plan: {err}</p> : <p className="meta">Loading your plan…</p>;
  return <section className="plan">
    {say ? <p className="say" role="status">{say}</p> : null}
    {part === "carousels" ? <Carousels focus={focus} />
      : part === "calendar" ? <><ContentCalendar d={d} say={setSay} reload={reload} /><PostingCalendar cal={d.cal} /><Mix cal={d.cal} mix={d.mix} /></>
      : part === "library" ? <><Broll broll={d.broll} /><Keywords kws={d.kws} say={setSay} reload={reload} /><Vault vault={d.vault} say={setSay} reload={reload} /></>
      : <><CheckIns health={d.health} /><Report reports={d.reports} /><Learn /></>}
  </section>;
}

function ContentCalendar({ d, say, reload }: { d: Data; say: (m: string) => void; reload: () => void }) {
  const [text, setText] = useState(""), [date, setDate] = useState(""), [busy, setBusy] = useState(false);
  const rows: { d: string; k: string; t: string; s: string }[] = [];
  d.ideas.filter(x => x.status !== "done").forEach(x => rows.push({ d: okDate(x.postDate) ? x.postDate : "", k: "Idea", t: s(x.text).slice(0, 90), s: "Waiting on Don" }));
  d.scripts.filter(x => x.status !== "filmed" && x.status !== "skipped").forEach(x => rows.push({ d: okDate(x.postDate) ? x.postDate : "", k: "Script", t: s(x.title) || "Untitled script", s: "To film" }));
  (d.videos as (Video & Record<string, any>)[]).filter(x => x.stage !== "posted" && x.source !== "personal").forEach(x => rows.push({ d: okDate(x.postDate) ? x.postDate : "", k: "Video", t: x.title || "Untitled video", s: needsYou(x) ? "Your move" : "With the Editor" }));
  (Array.isArray(d.cal?.upcoming) ? d.cal!.upcoming : []).forEach((x: any) => {
    const dt = new Date(x?.at); if (isNaN(+dt)) return;
    const k = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(dt);
    rows.push({ d: k, k: "Scheduled", t: s(x.title || x.label || "Post"), s: fmtTime(dt) + (x.media === "images" ? ", carousel" : ", Trial Reel") });
  });
  const today = new Date(), td = today.getFullYear() + "-" + ("0" + (today.getMonth() + 1)).slice(-2) + "-" + ("0" + today.getDate()).slice(-2);
  const wk = (x: string) => { const n = Math.floor((+new Date(x + "T12:00:00") - +new Date(td + "T12:00:00")) / 86400000); return n < 0 ? "Past date, move it or post it" : n < 7 ? "Next 7 days" : n < 14 ? "The week after" : "Later"; };
  const dated = rows.filter(r => r.d).sort((a, b) => a.d.localeCompare(b.d)), und = rows.filter(r => !r.d);
  let lastW = "";
  async function add() {
    const t = text.trim(); if (!t || busy) return; setBusy(true);
    const o: Record<string, unknown> = { text: t, from: "calendar", status: "new", createdAt: new Date().toISOString() };
    if (okDate(date)) o.postDate = date;
    try { await addDoc("ideas", o); setText(""); setDate(""); say("Added. Don turns it into a script on his next run."); reload(); }
    catch { say("That did not save. Check your connection and try again."); }
    setBusy(false);
  }
  return <div className="box-s"><h2>Content calendar</h2><p className="meta">Every idea, script, video and scheduled post in one list, by date.</p>
    {!rows.length ? <p className="meta">Nothing here yet. Ideas, scripts and videos show up as you add them.</p> : null}
    {dated.map((r, i) => { const w = wk(r.d); const head = w !== lastW ? (lastW = w) : ""; return <div key={i}>
      {head ? <p className="cc-w">{head}</p> : null}
      <div className="cc-r"><span className="d">{ccDay(r.d)}</span><span className="t"><b>{r.t}</b><span className="meta">{r.k} · {r.s}</span></span></div></div>; })}
    {und.length ? <><p className="cc-w">No date yet ({und.length})</p>{und.slice(0, 30).map((r, i) =>
      <div key={i} className="cc-r"><span className="d">No date</span><span className="t"><b>{r.t}</b><span className="meta">{r.k} · {r.s}</span></span></div>)}</> : null}
    <form className="stack" onSubmit={e => { e.preventDefault(); void add(); }}>
      <label>Add an idea<input maxLength={200} value={text} placeholder="New Reel idea" onChange={e => setText(e.target.value)} /></label>
      <label>Post date (optional)<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <button className="btn" type="submit" disabled={busy || !text.trim()}>Add</button>
    </form></div>;
}

function PostingCalendar({ cal }: { cal: Record<string, any> | null }) {
  if (!cal) return <div className="box-s"><h2>Posting calendar</h2><p>Fills in after the Editor's next run.</p></div>;
  const now = Date.now();
  const fut = (Array.isArray(cal.upcoming) ? cal.upcoming : []).filter((x: any) => x && x.at && !isNaN(+new Date(x.at)) && new Date(x.at).getTime() >= now - 3600000)
    .sort((a: any, b: any) => +new Date(a.at) - +new Date(b.at));
  const mains = fut.filter((x: any) => x.role !== "drip"), lastMain = mains.length ? new Date(mains[mains.length - 1].at) : null;
  const days = lastMain ? Math.round((lastMain.getTime() - now) / 86400000) : -1;
  let last = "";
  return <div className="box-s"><h2>Posting calendar</h2>
    <p className={days < 4 ? "warn" : ""}>{!fut.length ? "Nothing is scheduled. Pick a version or drop a new clip." : !mains.length ? "Only Trial Reels are scheduled. No new main post is lined up."
      : days < 4 ? `Your last new post goes out ${fmtDay(lastMain!)}. Film or pick something in the next few days.` : `New posts are lined up through ${fmtDay(lastMain!)}.`}</p>
    {fut.slice(0, 40).map((x: any, i: number) => { const dt = new Date(x.at), day = fmtDay(dt), head = day !== last ? (last = day) : ""; return <div key={i}>
      {head ? <p className="cc-w">{head}</p> : null}
      <div className="slot"><span className="t">{fmtTime(dt)}</span><span className="x">{s(x.title || "Post")}{x.label ? ` (${s(x.label)})` : ""}</span>
        <span className="pill">{x.media === "images" ? "Carousel" : x.role === "drip" ? "Trial Reel" : "Reel"}</span></div></div>; })}
    {cal.updatedAt ? <p className="meta">As of {fmtDay(new Date(cal.updatedAt))} {fmtTime(new Date(cal.updatedAt))}. Updates twice a day.</p> : null}
  </div>;
}

function Mix({ cal, mix }: { cal: Record<string, any> | null; mix: Record<string, any> | null }) {
  const tg = mix?.targets || { reach: 2, trust: 2, lead: 1, offer: 1 }, cnt: Record<string, number> = { reach: 0, trust: 0, lead: 0, offer: 0 }, wk = Date.now() + 7 * 86400000;
  let un = 0;
  (Array.isArray(cal?.upcoming) ? cal!.upcoming : []).forEach((x: any) => { const t = new Date(x?.at).getTime(); if (!(t > Date.now() && t < wk)) return; const j = s(x.job).toLowerCase(); if (j in cnt) cnt[j]++; else un++; });
  return <div className="box-s"><h2>This week's mix</h2><p>Every post has one job. This counts what's scheduled for the next 7 days against your weekly target.</p>
    {[["reach", "Reach, gets you new eyes"], ["trust", "Trust, teaches and proves"], ["lead", "Lead, asks for the comment"], ["offer", "Offer, sells Standard Access"]].map(([k, l]) => {
      const n = cnt[k], t = Number(tg[k]) || 0;
      return <div key={k} className="slot"><span className="x">{l}</span><span className={"pill " + (n >= t ? "done" : "you")}>{n} of {t}</span></div>;
    })}
    {un ? <p className="meta">{un} scheduled {un === 1 ? "post has" : "posts have"} no job tagged yet.</p> : null}
  </div>;
}

function CheckIns({ health }: { health: Doc[] }) {
  return <div className="box-s"><h2>Team check-ins</h2><p>Each teammate checks in here when a run finishes. A missed check-in means that run didn't reach the Lab.</p>
    {TEAM.map(([id, name]) => {
      const d = health.find(x => x.id === id), bad = !!d && (d.ok === false || hoursSince(d.at) > STALE[id]);
      return <div key={id} className="slot"><span className="x">{name}{d?.note ? <span className="meta" style={{ display: "block" }}>{s(d.note)}</span> : null}</span>
        <span className={"pill" + (!d ? "" : bad ? " you" : " done")}>{!d ? "No check-in yet" : bad ? (d.ok === false ? "Problem" : "Overdue") : fmtDay(new Date(s(d.at))) + " " + fmtTime(new Date(s(d.at)))}</span></div>;
    })}
  </div>;
}

function Keywords({ kws, say, reload }: { kws: Record<string, any> | null; say: (m: string) => void; reload: () => void }) {
  const list: Record<string, any>[] = Array.isArray(kws?.list) ? kws!.list : [];
  const [busy, setBusy] = useState(false);
  async function tested(k: Record<string, any>) {
    if (busy) return; setBusy(true);
    // classic: mark this one verified with verifiedAt, update profile/keywords {list}. On a fresh copy, so new leads and words stay.
    let gone = false;
    try {
      await changeDoc("profile", "keywords", d => {
        const c = rowsOf<Record<string, any>>(d), i = c.findIndex(q => q?.keyword === k.keyword && !q.verified); gone = i < 0; if (gone) throw new Error("gone");
        return { list: c.map((q, n) => n === i ? { ...q, verified: true, verifiedAt: new Date().toISOString() } : q) };
      });
      reload();
    } catch { say(gone ? "That keyword changed since this page opened. Here is the newest list." : "That did not save. Check your connection and try again."); if (gone) reload(); }
    setBusy(false);
  }
  return <div className="box-s"><h2>Keywords and freebies</h2><p>A video should only tell people to comment a word when that word really delivers. Test each one yourself, then mark it.</p>
    {!list.length ? <p className="meta">No keywords saved yet.</p> : list.map((k, i) => <div key={i} className="slot">
      <span className="t">{s(k.keyword)}</span>
      <span className="x">{s(k.freebie)}{k.how ? <span className="meta" style={{ display: "block" }}>{s(k.how)}</span> : null}{k.leads != null ? <span style={{ display: "block" }}>{s(k.leads)} leads so far</span> : null}</span>
      {k.verified ? <span className="pill done">Tested</span> : <button className="btn ghost" disabled={busy} onClick={() => void tested(k)}>I tested it</button>}
    </div>)}
  </div>;
}

function Report({ reports }: { reports: Doc[] }) {
  const r = reports.slice().sort((a, b) => String(b.id).localeCompare(String(a.id)))[0];
  return <div className="box-s"><h2>Weekly report</h2>
    {!r ? <p>Your first one arrives Monday.</p> : <>
      <p className="cc-w">{s(r.title) || "Week of " + r.id}</p>{r.summary ? <p>{s(r.summary)}</p> : null}
      {([["What posted", r.posted], ["What worked", r.worked], ["What didn't", r.missed], ["Leads", r.leads], ["Sign-ups", r.money], ["Next week", r.next]] as [string, unknown][])
        .map(([label, v]) => Array.isArray(v) && v.length ? <div key={label}><p className="label">{label}</p><ul>{v.map((t, i) => <li key={i}>{s(t)}</li>)}</ul></div> : null)}
    </>}
  </div>;
}

function Vault({ vault, say, reload }: { vault: Doc[]; say: (m: string) => void; reload: () => void }) {
  const [arm, setArm] = useState(""), [undo, setUndo] = useState<{ id: string; data: Record<string, unknown> } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 30000); return () => clearTimeout(t); }, [undo]);
  async function release(x: Doc) {
    try { await updateDoc("vault", x.id, { release: true, requestedAt: new Date().toISOString() }); reload(); }
    catch { say("That did not save. Check your connection and try again."); }
  }
  async function del(x: Doc) {
    if (arm !== x.id) { setArm(x.id); return; }
    setArm("");
    try { setUndo({ id: x.id, data: await deleteDoc("vault", x) }); say("Removed from the vault."); reload(); }
    catch { say("That did not delete. Check your connection and try again."); }
  }
  return <div className="box-s"><h2>Old videos vault</h2><p>These stay on hold. Release one and the Editor makes its three versions on the next run. Nothing posts until you pick.</p>
    {undo ? <p className="say">Removed. <button className="link" onClick={() => { const u = undo; setUndo(null); void restoreDoc("vault", u.id, u.data).then(reload, () => say("Couldn't put it back.")); }}>Undo</button></p> : null}
    {!vault.length ? <p className="meta">Nothing on hold.</p> : vault.map(x => <div key={x.id} className="st-rule">
      <b>{s(x.title) || "Old video"}</b>{x.note ? <span className="meta">{s(x.note)}</span> : null}
      {x.status === "released" ? <span className="pill done">Released. Look for it in Projects</span> : x.release ? <span className="pill you">Requested. The Editor picks it up next run</span>
        : <div className="st-row"><button className="btn ghost" onClick={() => void release(x)}>Release this one for three versions</button></div>}
      <div className="st-row"><button className={arm === x.id ? "btn" : "btn ghost"} onClick={() => void del(x)}>{arm === x.id ? "Tap again to delete" : "Delete from the vault"}</button></div>
    </div>)}
  </div>;
}

function Broll({ broll }: { broll: Doc[] }) {
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const hits = broll.filter(x => !t || (s(x.desc) + " " + (Array.isArray(x.tags) ? x.tags.join(" ") : "")).toLowerCase().includes(t));
  return <div className="box-s"><h2>B-roll library</h2>
    <label className="sr-only" htmlFor="broll-q">Search B-roll</label>
    <input id="broll-q" type="search" value={q} placeholder="Search clips" onChange={e => setQ(e.target.value)} />
    {!broll.length ? <p className="meta">No clips yet.</p> : !hits.length ? <p className="meta">No clip matches that.</p>
      : hits.slice(0, 60).map(x => <div key={x.id} className="slot"><span className="x">{s(x.desc) || "Clip"}</span>{x.lengthSec ? <span className="t">{mmss(x.lengthSec)}</span> : null}</div>)}
  </div>;
}
