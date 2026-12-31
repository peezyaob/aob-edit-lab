import { useEffect, useState } from "react";
import { changeDoc, loadDoc, rowsOf } from "../lib/studioDocs";
import { callOut, funnelWidth } from "./adsView";
import { callNow, each, funnel, judge, lastDays, readAds, SAYS, stale, usd, usual, type Ads as AdsNow, type Fix } from "./ads";
import "./ads.css";

const n = (x: number) => x.toLocaleString("en-US"), many = (x: number, one: string) => `${n(x)} ${one}${x === 1 ? "" : "s"}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const date = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** His Facebook ads on one page: what to do today, each ad, the funnel, and what to fix. It reads one record and only
 *  saves a tick on a fix. It can't turn an ad on or off or change a budget, and says so. */
export function Ads({ tell }: { tell: (text: string, undo?: () => void) => void }) {
  const [a, setA] = useState<AdsNow | null | undefined>(undefined), [bad, setBad] = useState(false);
  const load = () => { setBad(false); return loadDoc("ads", "current").then(d => setA(readAds(d)), () => setBad(true)); };
  useEffect(() => { void load(); }, []);
  async function tick(f: Fix, done: string) {
    try {
      const saved = await changeDoc("ads", "current", fresh => { if (!fresh) throw new Error("gone"); return { fixes: rowsOf<Fix>(fresh, "fixes").map(x => x.id === f.id ? { ...x, done } : x) }; });
      setA(readAds(saved)); if (done) tell("Marked done.", () => void tick(f, ""));
    } catch { tell("That didn't save. Try again."); }
  }
  if (bad) return <section className="vh-card" role="alert"><p>Your ad numbers didn't load.</p><button className="btn ghost" onClick={() => void load()}>Try again</button></section>;
  if (a === undefined) return <p role="status">Loading</p>;
  if (a === null) return <section className="vh-card"><p>No ad numbers yet. They show here after the first read of Ads Manager.</p></section>;

  const call = callNow(a), u = usual(a), recent = lastDays(a, 3), steps = funnel(a), old = stale(a, Date.now());
  const lead = a.campaigns.filter(c => c.kind === "leads"), live = a.campaigns.filter(c => c.on), spent = a.campaigns.reduce((s, c) => s + c.spent, 0), leads = lead.reduce((s, c) => s + c.results, 0);
  const budget = live.reduce((s, c) => s + (c.budget || 0), 0), ads = a.ads.filter(x => x.on).sort((x, y) => y.leads - x.leads || y.spent - x.spent), todo = a.fixes.filter(f => !f.done), did = a.fixes.filter(f => f.done);
  return <div className="ad">
    <section className="ad-call" aria-label="Today's call"><p>Today's call</p><h2>{call.head}{call.next ? <span> {call.next}</span> : null}</h2><p className="ad-why">{call.why}</p></section>
    <p className={"ad-as" + (old ? " old" : "")} role={old ? "alert" : undefined}>{old ? "These numbers are old. " : ""}Read from Ads Manager {when(a.at)}.</p>

    <ul className="ad-tiles">
      <li><b>{usd(recent ? recent.spent : null)}</b><span>Spent, last 3 days</span><small>{budget ? `${usd(budget)} a day` : "No daily budget read"}</small></li>
      <li><b>{recent ? n(recent.leads) : "Not read"}</b><span>Leads, last 3 days</span><small>{n(leads)} all time</small></li>
      <li><b>{usd(recent ? each(recent.spent, recent.leads) : null)}</b><span>Cost per lead, last 3 days</span><small>{u === null ? "No usual yet" : `${usd(u)} is your usual`}</small></li>
      <li><b>{n(a.sales.allTime)}</b><span>Sales, all time</span><small>{usd(a.sales.allTimeMoney)} back on {usd(spent)} spent</small></li>
    </ul>

    {ads.length ? <section className="vh-card"><h2>Ads running now</h2><ul className="ad-list">{ads.map(x => { const j = judge(x, u), c = each(x.spent, x.leads); return <li key={x.id}>
      <p><b>{x.name}</b>{x.set ? <small>{x.set}</small> : null}</p><p className="ad-n"><b>{many(x.leads, "lead")}</b><small>{c === null ? `${usd(x.spent)} spent` : `${usd(c)} each`}</small></p><span className={"ad-say is-" + j}>{SAYS[j]}</span></li>; })}</ul>
      <p className="meta">These are suggestions. To turn an ad on or off, use Ads Manager.</p></section> : null}

    {steps.length ? <section className="vh-card"><h2>The funnel</h2><p className="meta">The lead campaign running now.</p><ol className="ad-fun">{steps.map((s, i) => <li key={s.name} style={{ width: funnelWidth(i, steps.length) }}><b>{n(s.n)}</b><span>{s.name}</span>{s.of !== null ? <small>{callOut(s, steps[i - 1])}</small> : null}</li>)}</ol></section> : null}

    <section className="vh-card"><h2>Fix next</h2>{todo.length ? <ul className="ad-fix">{todo.map(f => <li key={f.id}><button className="ad-ck" role="checkbox" aria-checked={false} aria-label={"Done: " + f.title} onClick={() => void tick(f, new Date().toISOString())} /><p><b>{f.title}</b><span>{f.why}</span>{f.by ? <small>By {date(f.by)}</small> : null}</p></li>)}</ul> : <p>Nothing to fix right now.</p>}
      {did.length ? <details><summary>Done, {did.length}</summary><ul className="ad-fix">{did.map(f => <li key={f.id}><button className="ad-ck on" role="checkbox" aria-checked={true} aria-label={"Done: " + f.title} onClick={() => void tick(f, "")} /><p><b>{f.title}</b></p></li>)}</ul></details> : null}</section>

    {a.campaigns.length ? <section className="vh-card"><details><summary>Every campaign, {a.campaigns.length}</summary><ul className="ad-all">{a.campaigns.map((c, i) => <li key={c.name + i}><p><b>{c.name}</b><small>{c.on ? "On" : "Off"}, {usd(c.spent)} spent</small></p><p className="ad-n"><b>{c.kind === "leads" ? many(c.results, "lead") : many(c.results, "chat")}</b><small>{c.results ? usd(each(c.spent, c.results)) + " each" : "None"}</small></p></li>)}</ul></details></section> : null}
  </div>;
}
