import { useEffect, useMemo, useState } from "react";
import { loadCollection, loadDoc, type Doc } from "../lib/studioDocs";
import type { Video } from "../lib/labDocs";
import { snapshotOf, dedupe, inWindow, aggregateRate, rate, pct, nextExperiment, baseline, type Snapshot } from "../lib/analytics";
import { comparable, dayOf, dimsOf, nextSteps, patterns, readings, type Row } from "../lib/growth";
import type { Script } from "../lib/scriptModel";
import { Common, Followers, Leads, PerVideo, Sources, Steps } from "./GrowthParts";

// Batch 6: recorded results across posted videos, from the debriefs already in the Lab, and since 2026-12-23
// the growth center around them (lib/growth.ts, GrowthParts.tsx).
// Observed numbers only: nothing is estimated, polled or tracked here. The only write is a follower
// count Peezy types, saved as a normal note to Joan.

const DAYS = [7, 30, 90] as const;
const n = (v: number | null) => v === null ? "—" : v.toLocaleString();

export function Results({ videos, onOpen, onBack }: { videos: Video[]; onOpen: (v: Video) => void; onBack?: () => void }) {
  const [days, setDays] = useState<number>(30);
  const [hookscores, setHookscores] = useState<Record<string, unknown> | null>(null);
  useEffect(() => { loadDoc("profile", "hookscores").then(setHookscores, () => {}); }, []);
  // undefined while loading or when it failed; `tried` tells the two apart.
  const [more, setMore] = useState<{ scripts?: Doc[]; notes?: Doc[]; reports?: Doc[]; keywords?: Record<string, unknown> | null }>({}), [tried, setTried] = useState(false);
  useEffect(() => {
    let live = true; const get = <T,>(x: Promise<T>) => x.then(y => y, () => undefined);
    void Promise.all([get(loadCollection("scripts")), get(loadCollection("notes")), get(loadCollection("reports")), get(loadDoc("profile", "keywords"))])
      .then(([scripts, notes, reports, keywords]) => { if (live) { setMore({ scripts, notes, reports, keywords }); setTried(true); } });
    return () => { live = false; };
  }, []);
  const all = useMemo(() => dedupe(videos.map(snapshotOf).filter((s): s is Snapshot => !!s)), [videos]);
  const list = useMemo(() => inWindow(all, days).sort((a, b) => String(b.at).localeCompare(String(a.at))), [all, days]);
  const follow = useMemo(() => more.notes ? readings(more.notes) : tried ? null : undefined, [more.notes, tried]);
  const share = useMemo(() => {
    const rows: Row[] = all.map(snap => { const v = videos.find(x => x.id === snap.videoId) as Record<string, unknown>; return { snap, dims: dimsOf(v, more.scripts?.find(x => v.scriptId && x.id === v.scriptId) as Script | undefined) }; });
    const c = comparable(rows), days = c.rows.map(r => dayOf(r.snap.at)).sort();
    return { ...c, found: patterns(c.rows), from: days[0] || "", to: days[days.length - 1] || "", where: c.rows.length ? `All ${c.window} numbers${c.platform !== "unknown" ? " from " + c.platform[0].toUpperCase() + c.platform.slice(1) : ", platform not recorded"}.` : "" };
  }, [all, videos, more.scripts]);
  const steps = useMemo(() => nextSteps({ follow: follow || null, found: share.found, rows: share.rows, videos }), [follow, share, videos]);
  const undated = all.filter(s => !s.at).length;
  const saves = aggregateRate(list, "saves"), shares = aggregateRate(list, "shares"), follows = aggregateRate(list, "follows");
  const idea = nextExperiment(list);
  const maxViews = Math.max(1, ...list.map(s => s.counts.views || 0));
  const trend = list.slice().reverse().filter(s => s.counts.views !== null);

  return <section className="results">
    {onBack ? <button className="link" onClick={onBack}>All videos</button> : null}
    <h2>Results</h2>
    <p className="meta">Observed numbers from your recorded 48-hour debriefs. Personal videos are never included. A dash means not recorded; 0 means zero.</p>
    <Followers list={follow} onSent={n => setMore(m => ({ ...m, notes: [n, ...(m.notes || [])] }))} />
    {tried ? <Steps steps={steps} videos={videos} onOpen={onOpen} /> : <p className="meta wait">Reading what worked…</p>}
    <h3>Recent posts</h3>
    <div className="seg" role="radiogroup" aria-label="Time window">
      {DAYS.map(d => <button key={d} role="radio" aria-checked={days === d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>{d} days</button>)}
    </div>
    {!list.length ? <p className="meta">No recorded results in the last {days} days.{undated ? ` ${undated} result${undated > 1 ? "s have" : " has"} no date and can't be placed in a window.` : ""}</p> : <>
      <dl className="result-grid">
        <div><dt>Posts</dt><dd>{list.length}</dd></div>
        <div><dt>Save rate</dt><dd>{pct(saves.rate)}</dd><small>{saves.posts} post{saves.posts === 1 ? "" : "s"}</small></div>
        <div><dt>Share rate</dt><dd>{pct(shares.rate)}</dd><small>{shares.posts} post{shares.posts === 1 ? "" : "s"}</small></div>
        <div><dt>Follow rate</dt><dd>{pct(follows.rate, 2)}</dd><small>{follows.posts} post{follows.posts === 1 ? "" : "s"}</small></div>
      </dl>
      <p className="meta">Rates are total saves, shares or follows ÷ total views × 100, over posts that recorded both.</p>
      {trend.length >= 2 ? <figure className="trend" aria-label="Views per post, oldest to newest">
        <svg viewBox={`0 0 ${trend.length * 14} 60`} preserveAspectRatio="none" role="img" aria-hidden="true">
          {trend.map((s, i) => <rect key={s.videoId} x={i * 14 + 2} y={60 - 58 * (s.counts.views! / maxViews)} width="10" height={58 * (s.counts.views! / maxViews)} />)}
        </svg>
        <figcaption className="meta">Views per post, oldest to newest. The table below has the exact numbers.</figcaption>
      </figure> : null}
      {idea ? <div className="say"><b>Next experiment.</b> {idea}</div> : <p className="meta">A next experiment shows once 3 posts in this window have views and saves.</p>}
      <PerVideo list={list} days={days} />
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Results table">
        <table>
          <caption className="sr-only">Recorded results, newest first</caption>
          <thead><tr><th scope="col">Video</th><th scope="col">Views</th><th scope="col">Saves</th><th scope="col">Shares</th><th scope="col">Comments</th><th scope="col">Follows</th><th scope="col">vs usual</th></tr></thead>
          <tbody>{list.map(s => {
            const b = baseline(s, all);
            const v = videos.find(x => x.id === s.videoId);
            return <tr key={s.videoId + s.window}>
              <th scope="row"><button className="link" onClick={() => v && onOpen(v)}>{s.title}</button>
                <small className="meta">{[s.platform !== "unknown" ? s.platform : "", s.window, dayOf(s.at)].filter(Boolean).join(" · ")}</small></th>
              <td>{n(s.counts.views)}</td>
              <td>{n(s.counts.saves)}<small>{pct(rate(s.counts.saves, s.counts.views))}</small></td>
              <td>{n(s.counts.shares)}<small>{pct(rate(s.counts.shares, s.counts.views))}</small></td>
              <td>{n(s.counts.comments)}<small>{pct(rate(s.counts.comments, s.counts.views))}</small></td>
              <td>{n(s.counts.follows)}<small>{pct(rate(s.counts.follows, s.counts.views), 2)}</small></td>
              <td>{b && b.ratio !== null ? <>{b.ratio.toFixed(1)}×<small>median of {b.sample}</small></> : "—"}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="meta">“vs usual” compares views with the median of the 10 posts before it on the same platform and window. It needs at least 5 earlier posts.</p>
    </>}
    {tried ? <><Common found={share.found} videos={share.rows.length} left={share.left} from={share.from} to={share.to} where={share.where} partial={!more.scripts} />
      <Leads keywords={more.keywords} reports={more.reports} /></> : null}
    <Sources list={all} />
    <Scoreboard videos={videos} hookscores={hookscores} />
  </section>;
}

// Scoreboard, moved from the classic page (renderScore0 / renderScore): average views and saves + shares
// per 1,000 views by format, hook type and picked version, plus hook-effect skip rates from
// profile/hookscores. Read-only. Uses the classic page's own math so the two pages agree.
const KIND: Record<string, string> = { straight: "Straight talk", yap: "Yap", storytime: "Storytime" };
export function Scoreboard({ videos, hookscores }: { videos: Video[]; hookscores: Record<string, unknown> | null }) {
  const rows = (videos as (Video & Record<string, any>)[]).filter(v => v.debrief && isFinite(Number(v.debrief.views)) && Number(v.debrief.views) > 0);
  const table = (title: string, keyFn: (v: Video & Record<string, any>) => string) => {
    const g: Record<string, { n: number; views: number; ss: number }> = {};
    rows.forEach(v => { const k = keyFn(v); if (!k) return; const d = v.debrief as any, o = g[k] || (g[k] = { n: 0, views: 0, ss: 0 }); o.n++; o.views += Number(d.views); o.ss += (Number(d.saves) || 0) + (Number(d.shares) || 0); });
    const keys = Object.keys(g).sort((a, b) => g[b].views / g[b].n - g[a].views / g[a].n);
    if (!keys.length) return null;
    return <div className="table-wrap" key={title}><table><caption>{title}</caption>
      <thead><tr><th scope="col"></th><th scope="col">Videos</th><th scope="col">Avg views</th><th scope="col">Saves + shares per 1,000</th></tr></thead>
      <tbody>{keys.map(k => { const o = g[k]; return <tr key={k}><th scope="row">{k}</th><td>{o.n}</td><td>{Math.round(o.views / o.n).toLocaleString()}</td><td>{(o.views ? o.ss / o.views * 1000 : 0).toFixed(1)}</td></tr>; })}</tbody></table></div>;
  };
  const L = Array.isArray((hookscores as any)?.list) ? ((hookscores as any).list as any[]).filter(x => x && x.name)
    .slice().sort((a, b) => (Number.isFinite(Number(a.skip)) ? Number(a.skip) : Infinity) - (Number.isFinite(Number(b.skip)) ? Number(b.skip) : Infinity)) : [];
  return <details className="box-s"><summary>Scoreboard</summary>
    {!rows.length ? <p>Shows up after your first 48-hour debrief.</p> : <>
      <p>From {rows.length} {rows.length === 1 ? "video" : "videos"} with a debrief. Small numbers, so treat it as a hint until there are 5 or more per row.</p>
      {table("By format", v => KIND[v.kind] || "")}
      {table("By hook type", v => v.hookType ? String(v.hookType) : "")}
      {table("By version you picked", v => { const m = (Array.isArray(v.variants) ? v.variants : []).find((x: any) => String(x.name || x.label) === v.pickedVariant); return m ? String(m.label || m.name) : ""; })}
    </>}
    {!L.length ? <p className="meta">Hook effect scores show up here after Joan's Monday report has posts to count.</p> : <>
      <div className="table-wrap"><table><caption>By hook effect (lowest skip rate first)</caption>
        <thead><tr><th scope="col"></th><th scope="col">Posts</th><th scope="col">Skip rate</th><th scope="col">Avg views</th></tr></thead>
        <tbody>{L.map((o, i) => <tr key={i}><th scope="row">{String(o.name)}</th><td>{String(o.posts || 0)}</td><td>{o.skip == null ? "n/a" : Number(o.skip).toFixed(0) + "%"}</td><td>{o.views == null ? "n/a" : Math.round(Number(o.views)).toLocaleString()}</td></tr>)}</tbody></table></div>
      <p className="meta">Skip rate is how many people swiped away in the first seconds. Lower is better. Treat it as a hint until an effect has 3 or more posts.</p></>}
  </details>;
}
