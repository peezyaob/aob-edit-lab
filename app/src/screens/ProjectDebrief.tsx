import type { Video } from "../lib/labDocs";
import { snapshotOf, rate, pct } from "../lib/analytics";

// Recorded 48-hour results for one video (batch 6). Observed numbers only; a dash is "not recorded",
// a 0 is a real zero. Rates use positive views only. Personal videos never show results.
const COUNTS = [["views", "Views"], ["saves", "Saves"], ["shares", "Shares"], ["follows", "Follows"], ["comments", "Comments"]] as const;

export function ProjectDebrief({ video }: { video: Video }) {
  const s = snapshotOf(video);
  const d = video.debrief;
  const next = Array.isArray(d?.tryNext) ? d!.tryNext.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  if (!d || video.source === "personal" || (!s && !next.length && !d.read)) return null;
  const v = s?.counts.views ?? null;
  return <details className="transcript-review" id="results">
    <summary>Recorded results</summary>
    <p className="meta">Observed · {s?.window || "48h"} window{s?.platform && s.platform !== "unknown" ? " · " + s.platform : ""}
      {d.source ? " · from " + d.source : ""}{d.at ? " · last read " + String(d.at).slice(0, 10) : ""}</p>
    {s ? <dl className="result-grid">
      {COUNTS.map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{s.counts[k] === null ? "—" : s.counts[k]!.toLocaleString()}</dd></div>)}
      <div><dt>Save rate</dt><dd>{pct(rate(s.counts.saves, v))}</dd></div>
      <div><dt>Share rate</dt><dd>{pct(rate(s.counts.shares, v))}</dd></div>
      <div><dt>Follow rate</dt><dd>{pct(rate(s.counts.follows, v), 2)}</dd></div>
      {s.avgWatch ? <div><dt>Average watch</dt><dd>{/^\d+(\.\d+)?$/.test(s.avgWatch) ? s.avgWatch + " s" : s.avgWatch}</dd></div> : null}
      {s.skipRate ? <div><dt>Skipped</dt><dd>{/^\d+(\.\d+)?$/.test(s.skipRate) ? s.skipRate + "%" : s.skipRate}</dd></div> : null}
      {s.kept ? <div><dt>Watched to end</dt><dd>{/^\d+(\.\d+)?$/.test(s.kept) ? s.kept + "%" : s.kept}</dd></div> : null}
    </dl> : null}
    {d.read && <p>{d.read}</p>}
    {next.length > 0 && <><h3>Try next</h3><ul>{next.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
  </details>;
}
