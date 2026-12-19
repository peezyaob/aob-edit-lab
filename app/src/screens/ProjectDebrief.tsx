import type { Video } from "../lib/labDocs";

const counts = [
  ["views", "Views"], ["saves", "Saves"], ["shares", "Shares"],
  ["follows", "Follows"], ["comments", "Comments"]
] as const;

function count(value: unknown): number | undefined {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

export function ProjectDebrief({ video }: { video: Video }) {
  const d = video.debrief;
  if (!d || video.source === "personal") return null;
  const measured: { label: string; value: string }[] = counts.flatMap(([key, label]) => {
    const n = count(d[key]);
    return n === undefined ? [] : [{ label, value: n.toLocaleString() }];
  });
  for (const [key, label] of [["avgWatch", "Average watch"], ["skipRate", "Skipped"], ["kept", "Watched to end"]] as const) {
    const raw = d[key];
    if (typeof raw === "string" && raw.trim() || typeof raw === "number" && Number.isFinite(raw))
      measured.push({ label, value: String(raw) });
  }
  const views = count(d.views), saves = count(d.saves), shares = count(d.shares);
  if (views && saves !== undefined && shares !== undefined)
    measured.push({ label: "Saves + shares per 1,000 views", value: ((saves + shares) * 1000 / views).toFixed(1) });
  const next = Array.isArray(d.tryNext) ? d.tryNext.filter((s): s is string => typeof s === "string" && !!s.trim()) : [];
  if (!measured.length && !next.length && !d.read) return null;
  return <details className="transcript-review">
    <summary>Recorded 48-hour results</summary>
    {d.source && <p className="meta">{d.source}{d.at ? " · " + d.at.slice(0, 10) : ""}</p>}
    <dl className="result-grid">{measured.map(m => <div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd></div>)}</dl>
    {d.read && <p>{d.read}</p>}
    {next.length > 0 && <><h3>Try next</h3><ul>{next.map((s,i) => <li key={i}>{s}</li>)}</ul></>}
  </details>;
}
