import { useMemo, useState } from "react";
import type { Video } from "../lib/labDocs";
import { snapshotOf, dedupe, inWindow, aggregateRate, rate, pct, nextExperiment, baseline, type Snapshot } from "../lib/analytics";

// Batch 6: recorded results across posted videos. Read-only, from the debriefs already in the Lab.
// Observed numbers only: nothing is estimated, polled or tracked here.

const DAYS = [7, 30, 90] as const;
const n = (v: number | null) => v === null ? "—" : v.toLocaleString();

export function Results({ videos, onOpen, onBack }: { videos: Video[]; onOpen: (v: Video) => void; onBack: () => void }) {
  const [days, setDays] = useState<number>(30);
  const all = useMemo(() => dedupe(videos.map(snapshotOf).filter((s): s is Snapshot => !!s)), [videos]);
  const list = useMemo(() => inWindow(all, days).sort((a, b) => String(b.at).localeCompare(String(a.at))), [all, days]);
  const undated = all.filter(s => !s.at).length;
  const saves = aggregateRate(list, "saves"), shares = aggregateRate(list, "shares"), follows = aggregateRate(list, "follows");
  const idea = nextExperiment(list);
  const maxViews = Math.max(1, ...list.map(s => s.counts.views || 0));
  const trend = list.slice().reverse().filter(s => s.counts.views !== null);

  return <section className="results">
    <button className="link" onClick={onBack}>‹ All videos</button>
    <h2>Results</h2>
    <p className="meta">Observed numbers from your recorded 48-hour debriefs. Personal videos are never included. A dash means not recorded; 0 means zero.</p>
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
      <div className="table-wrap" tabIndex={0} aria-label="Results table">
        <table>
          <caption className="sr-only">Recorded results, newest first</caption>
          <thead><tr><th scope="col">Video</th><th scope="col">Views</th><th scope="col">Saves</th><th scope="col">Shares</th><th scope="col">Follows</th><th scope="col">vs usual</th></tr></thead>
          <tbody>{list.map(s => {
            const b = baseline(s, all);
            const v = videos.find(x => x.id === s.videoId);
            return <tr key={s.videoId + s.window}>
              <th scope="row"><button className="link" onClick={() => v && onOpen(v)}>{s.title}</button>
                <small className="meta">{[s.platform !== "unknown" ? s.platform : "", s.window, s.at?.slice(0, 10)].filter(Boolean).join(" · ")}</small></th>
              <td>{n(s.counts.views)}</td>
              <td>{n(s.counts.saves)}<small>{pct(rate(s.counts.saves, s.counts.views))}</small></td>
              <td>{n(s.counts.shares)}<small>{pct(rate(s.counts.shares, s.counts.views))}</small></td>
              <td>{n(s.counts.follows)}<small>{pct(rate(s.counts.follows, s.counts.views), 2)}</small></td>
              <td>{b && b.ratio !== null ? <>{b.ratio.toFixed(1)}×<small>median of {b.sample}</small></> : "—"}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="meta">“vs usual” compares views with the median of the 10 posts before it on the same platform and window. It needs at least 5 earlier posts.</p>
    </>}
  </section>;
}
