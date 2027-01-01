import { useEffect, useRef, useState } from "react";
import { changeDoc, loadDoc, rowsOf } from "../lib/studioDocs";
import { adSuggestion, brief, daysAgo, each, funnel, lastDays, NONE, perLead, readAds, readParts, readiness, SAYS, share, total, usd, usual, type Fix } from "./ads";
import "./ads.css";

const n = (x: number | null) => x === null ? NONE : x.toLocaleString("en-US");
const many = (x: number | null, one: string) => `${n(x)} ${one}${x === 1 ? "" : "s"}`;
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const date = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const due = (day: string, now: number) => { const d = new Date(day + "T12:00:00"); return d.toDateString() === new Date(now).toDateString() ? "Today" : "By " + date(d); };
/** Two columns need about 900px beside the computer menu. Under that it is one column, in the phone's order. */
const ROOMY = "(min-width:1180px)";

/** His Facebook ads on one page (Direction C, 2027-01-01): today's call, what a lead costs, each ad, the funnel, what to
 *  fix. It reads one record and only saves a tick on a fix. It is advice: nothing here can change an ad or a budget. */
export function Ads({ tell }: { tell: (text: string, undo?: () => void) => void }) {
  const [doc, setDoc] = useState<Record<string, unknown> | null | undefined>(undefined), [bad, setBad] = useState(false), [all, setAll] = useState(false);
  const [now, setNow] = useState(Date.now), [roomy, setRoomy] = useState(() => matchMedia(ROOMY).matches), order = useRef<string[]>([]);
  const load = () => { setBad(false); setDoc(undefined); return loadDoc("ads", "current").then(fresh => { setNow(Date.now()); setDoc(fresh); }, () => setBad(true)); };
  useEffect(() => { void load(); }, []);
  // Left open overnight, the page must not keep saying "today". This only looks at the clock again: it reads nothing.
  useEffect(() => {
    const see = () => setNow(Date.now()), timer = window.setInterval(see, 1000);
    document.addEventListener("visibilitychange", see); window.addEventListener("focus", see);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", see); window.removeEventListener("focus", see); };
  }, []);
  useEffect(() => { const m = matchMedia(ROOMY), see = () => setRoomy(m.matches); see(); m.addEventListener("change", see); return () => m.removeEventListener("change", see); }, []);
  async function tick(f: Fix, done: string) {
    try {
      setDoc(await changeDoc("ads", "current", fresh => { if (!fresh) throw new Error("gone"); return { fixes: rowsOf<Fix>(fresh, "fixes").map(x => x.id === f.id ? { ...x, done } : x) }; }));
      setNow(Date.now());
      if (done) tell("Marked done.", () => void tick(f, ""));
    } catch { tell("That didn't save. Try again."); }
  }

  // `a` is a successful read. `parts` is whatever the record holds, so a fix or a sale that is known still shows without one.
  const a = readAds(doc || null), parts = readParts(doc || {}), status = readiness(a, now), old = status.state === "old", ready = status.state === "ready", call = brief(a, now), recent = a && lastDays(a, 3), u = a && usual(a);
  const knownStatus = !!a?.ads?.every(x => x.on !== null), running = a?.ads?.filter(x => x.on === true).sort((x, y) => (y.leads || 0) - (x.leads || 0) || (y.spent || 0) - (x.spent || 0)), steps = funnel(a), camps = parts.campaigns;
  // Open fixes come first when the page opens. After that a ticked row stays where it is, so the same tap takes it back.
  const fixes = parts.fixes; if (fixes && !order.current.length) order.current = [...fixes].sort((x, y) => +!!x.done - +!!y.done).map(f => f.id);
  const place = (f: Fix) => { const i = order.current.indexOf(f.id); return i < 0 ? order.current.length : i; }, todo = fixes && [...fixes].sort((x, y) => place(x) - place(y));

  const adsNow = <section key="ads"><header><h2>Ads running{old ? " · Last read" : ""}</h2>{running && knownStatus && !old ? <p>{running.length} running · by lead cost</p> : null}</header>
    {running?.length ? <ul className="ad-box ad-list">{running.map((x, i) => { const j = adSuggestion(a, x, now); return <li key={x.id + ":" + i}>
      <p className="ad-who"><b>{x.name}</b>{x.set ? <span>{x.set}</span> : null}</p><span className={"ad-say is-" + j}>{SAYS[j]}</span>
      <p className="ad-n"><b>{n(x.leads)}</b> <span>{x.leads === 1 ? "Lead" : "Leads"}</span></p><p className="ad-n"><b>{perLead(each(x.spent, x.leads))}</b> <span>Cost per lead</span></p></li>; })}</ul>
      : <p className="ad-box ad-none">{!running || !knownStatus ? "Ad data is not available yet." : old ? "No ads were running at the last read." : "No ads are running. Review all campaigns below."}</p>}</section>;

  const theFunnel = <section key="funnel"><header><h2>The funnel</h2>{old ? <p>Last known</p> : status.state === "incomplete" ? <p>Check numbers</p> : null}</header>
    <div className="ad-box ad-fun"><ol>{steps.map((s, i) => <li key={s.name}><span>{i === 3 ? "Bought · lead to sale" : s.name}</span><b>{n(s.n)}</b><small>{i ? share(s.of) : ""}</small></li>)}</ol>
      <p>{a?.campaigns && a.campaigns.every(c => c.on !== null && c.kind !== null) && !a.campaigns.some(c => c.on && c.kind === "leads") ? "No lead campaign is on." : "Each % is the share of the previous step. Sales use running lead campaigns only."}</p></div></section>;

  const checklist = todo?.length ? <ul className="ad-box ad-fix">{todo.map((f, i) => <li key={f.id}><button role="checkbox" aria-checked={!!f.done} aria-labelledby={"ad-fix-" + i} aria-describedby={`ad-why-${i} ad-by-${i}`} disabled={bad} onClick={() => void tick(f, f.done ? "" : new Date().toISOString())}>
      <i aria-hidden="true" /><span className="ad-who"><b id={"ad-fix-" + i}>{f.title}</b><span id={"ad-why-" + i}>{f.why}</span></span><small id={"ad-by-" + i}>{f.by ? due(f.by, now) : ""}</small></button></li>)}</ul>
      : <p className="ad-box ad-none">{fixes ? "Nothing to fix right now." : "No checklist available yet."}</p>;
  // Fixes are carried forward by the reader, and have no source timestamp. Never present them as today's new advice.
  const currentTasks = ready && a?.sales.count !== 0;
  const fixNext = <section key="fix"><header><h2>Saved checklist</h2>{currentTasks && todo?.length ? <p>Check against today's call.</p> : null}</header>
    {!currentTasks && todo?.length ? <details className="ad-box ad-saved"><summary>Past tasks · not current advice</summary><p>Check the numbers before acting.</p>{checklist}</details> : checklist}</section>;

  const lead = (camps || []).filter(c => c.kind === "leads"), noLeads = (running || []).filter(x => x.leads === 0 && x.spent !== null);
  const campaigns = <section key="all" className="ad-box ad-all"><h2><button aria-expanded={all} aria-controls="ad-all" onClick={() => setAll(!all)}>All campaigns<i aria-hidden="true" /></button></h2>
    <div id="ad-all" hidden={!all}>{!camps ? <p>Campaign data is not available yet.</p> : !camps.length ? <p>No campaigns found.</p> : <>
      {old && a ? <p className="ad-was">Last known, read {date(new Date(a.at))} at {time(a.at)}.</p> : null}
      <ul>{camps.map((c, i) => <li key={c.name + i}><p className="ad-who"><b>{c.name}</b><span>{c.on === null ? "Unknown" : c.on ? "On" : "Off"}, {usd(c.spent)} spent</span></p>
        <p className="ad-who"><b>{many(c.results, c.kind === "leads" ? "lead" : c.kind === "messages" ? "chat" : "result")}</b>{c.results ? <span>{perLead(each(c.spent, c.results))} each</span> : null}</p></li>)}</ul>
      <dl>{([["Daily budget, campaigns that are on", usd(camps.some(c => c.on === null) ? null : total(camps.filter(c => c.on), c => c.budget))], ["Leads, all time", n(camps.some(c => c.kind === null) ? null : total(lead, c => c.results))], ["Your usual cost per lead", perLead(u)], ["Spent, all time", usd(total(camps, c => c.spent))], ["Sales money, all time", usd(parts.sales.allTimeMoney)],
        ...noLeads.map(x => [`${x.name}, spent with no leads`, usd(x.spent)])]).map(([what, much], i) => <div key={what + i}><dt>{what}</dt><dd>{much}</dd></div>)}</dl>
      <p>The Lab never changes ads or budgets. Use Ads Manager only after checking current numbers.</p></>}</div></section>;

  return <div className={"ad" + (roomy ? " roomy" : "")}>
    {bad ? <div className="ad-read none" role="alert"><p>Ad data is unavailable.</p><button className="btn ghost" onClick={() => void load()}>Try again</button></div>
      : old && a ? <div className="ad-old" role="alert"><b>Numbers are old</b><p>Last known values shown. Data through {a.through}.</p></div>
      : status.state === "incomplete" ? <p className="ad-read none" role="status">Numbers incomplete · check report</p>
      : <p className={"ad-read" + (a ? "" : " none")} role="status">{a ? `Last read ${daysAgo(a.at, now) ? date(new Date(a.at)) : "today"} at ${time(a.at)}` : doc === undefined ? "Reading ad data…" : "No successful read yet"}</p>}
    <div className="ad-top">
      <section className="ad-call" aria-labelledby="ad-call"><p id="ad-call">Today's call</p><h2>{call.head}</h2>{call.next ? <p className="ad-next">{call.next}</p> : null}<p className="ad-why">Why: {call.why}</p></section>
      <section className="ad-perf" aria-labelledby="ad-perf"><h2 id="ad-perf">Last 3 days{old ? " · Last known" : ""}</h2>
        <dl><div className="ad-cost"><dt>Cost per lead</dt><dd>{perLead(recent ? each(recent.spent, recent.leads) : null)}</dd></div><div className="ad-side"><div><dt>Spent</dt><dd>{usd(recent ? recent.spent : null)}</dd></div><div><dt>Leads</dt><dd>{n(recent ? recent.leads : null)}</dd></div></div>
          <div className="ad-sales"><dt>Sales · all time</dt><dd>{n(parts.sales.allTime)}</dd></div></dl></section>
    </div>
    {roomy ? <div className="ad-cols"><div>{adsNow}{fixNext}</div><div>{theFunnel}{campaigns}</div></div> : <>{adsNow}{theFunnel}{fixNext}{campaigns}</>}
  </div>;
}
