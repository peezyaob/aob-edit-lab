import { useState } from "react";
import type { Video } from "../lib/labDocs";
import { pct, rate, type Snapshot } from "../lib/analytics";
import { sendNote } from "../lib/notes";
import { type Doc } from "../lib/studioDocs";
import { GOAL, MIN_KIND, PER, dayOf, followerCount, followerNote, leadsOf, perVideo, sayFinding, showDay as day, toGoal, type DimResult, type Reading, type Step } from "../lib/growth";
import "./growth.css";

// Parts of the growth center (Results.tsx). Bars are drawn from recorded counts only and each one has its
// number written beside it, so nothing depends on color, hover or the picture.
const num = (n: number) => n.toLocaleString("en-US");
const Bar = ({ share }: { share: number }) => <span className="gr-bar" aria-hidden="true"><i style={{ width: Math.max(0, Math.min(100, share)) + "%" }} /></span>;

export function Followers({ list, onSent }: { list: Reading[] | null | undefined; onSent: (n: Doc) => void }) {
  const [typed, setTyped] = useState(""), [busy, setBusy] = useState(false), [say, setSay] = useState("");
  const n = followerCount(typed), last = list?.[list.length - 1], first = list?.[0];
  async function send(e: React.FormEvent) {
    e.preventDefault(); if (n === null || busy) return;
    setBusy(true); setSay("");
    try { onSent({ ...await sendNote("joan", followerNote(n)) } as Doc); setTyped(""); setSay("Recorded, and sent to Joan as a note."); }
    catch { setSay("That did not save. Check your connection and try again."); }
    setBusy(false);
  }
  return <div className="gr-card" id="followers"><h3>Followers</h3>
    {list === undefined ? <p className="meta" role="status">Loading…</p> : list === null ? <p className="warn">Couldn't load your recorded counts. Check your connection.</p> : !last ? <p>No follower count is recorded in the Lab yet, so there is no progress to show.</p> : <>
      <p className="gr-hero"><b>{num(last.count)}</b> of {num(GOAL)}</p>
      <Bar share={toGoal(last.count).share} />
      <p>{toGoal(last.count).left ? `${num(toGoal(last.count).left)} to go. ${toGoal(last.count).share.toFixed(1)}% of the goal.` : "You reached the goal."}</p>
      <p className="meta">Recorded {day(last.day)}, from your note to Joan.{first && first !== last ? ` ${last.count >= first.count ? "Up" : "Down"} ${num(Math.abs(last.count - first.count))} since ${day(first.day)}.` : ""}</p>
      {list.length > 1 ? <details className="gr-fold"><summary>Every recorded count · {list.length}</summary><ul className="gr-bars">{list.slice().reverse().map((r, i, a) => {
        const was = a[i + 1], diff = was ? r.count - was.count : 0;
        return <li key={r.day}><span>{day(r.day)}</span><b>{num(r.count)} {was ? <small>{diff > 0 ? "+" : diff < 0 ? "−" : ""}{num(Math.abs(diff))}</small> : null}</b><Bar share={toGoal(r.count).share} /></li>;
      })}</ul></details> : null}</>}
    <form className="gr-form" onSubmit={send}>
      <label htmlFor="gr-count">Followers on Instagram today</label>
      <input id="gr-count" inputMode="numeric" autoComplete="off" maxLength={13} value={typed} placeholder="The full number" aria-describedby="gr-hint" onChange={e => setTyped(e.target.value)} />
      <button className="btn" type="submit" disabled={busy || n === null}>{busy ? "Saving…" : "Record it"}</button>
    </form>
    <p className="meta" id="gr-hint">{typed.trim() && n === null ? "Use the full number, like 12,480. Rounded ones like 12.4K don't count." : "This sends Joan a normal note with the number, and this page reads it back. Made a typo? Record it again the same day and the last one counts."}</p>
    <p className="gr-say" role="status">{say}</p>
  </div>;
}

export function Steps({ steps, videos, onOpen }: { steps: Step[]; videos: Video[]; onOpen: (v: Video) => void }) {
  return <div className="gr-card"><h3>What to do next</h3>
    {steps.length ? <ol className="gr-steps">{steps.map(x => {
      const v = x.videoId ? videos.find(y => y.id === x.videoId) : null;
      return <li key={x.key}><b>{x.do}</b><p>{x.why}</p>{v ? <button className="btn ghost" onClick={() => onOpen(v)}>Open {x.key === "missing" ? "the first one" : "the video"}</button> : null}</li>;
    })}</ol> : <p className="meta">Nothing yet. Steps show here once the recorded numbers say something.</p>}
  </div>;
}

const SHOW = 8;
export function PerVideo({ list, days }: { list: Snapshot[]; days: number }) {
  const [m, setM] = useState<(typeof PER)[number][0]>("saves"), [all, setAll] = useState(false);
  const label = PER.find(x => x[0] === m)![1], { rows, missing, max } = perVideo(list, m);
  return <div className="gr-card"><h3>Each video</h3>
    <div className="seg" role="radiogroup" aria-label="Number to show">{PER.map(([k, l]) => <button key={k} role="radio" aria-checked={m === k} className={m === k ? "on" : ""} onClick={() => setM(k)}>{l}</button>)}</div>
    {rows.length ? <ul className="gr-bars" aria-label={`${label} per video, last ${days} days, highest first`}>{rows.slice(0, all ? undefined : SHOW).map(x => {
      const r = rate(x.counts[m], x.counts.views);
      return <li key={x.videoId + x.window}><span>{x.title}</span><b>{num(x.counts[m]!)} {r !== null ? <small>{pct(r, m === "follows" ? 2 : 1)}</small> : null}</b><Bar share={x.counts[m]! / max * 100} /></li>;
    })}</ul> : <p>No {label.toLowerCase()} recorded in the last {days} days.</p>}
    {rows.length > SHOW ? <button className="btn ghost" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button> : null}
    <p className="meta">{rows.length ? `${label}, last ${days} days, highest first. The small number is ${label.toLowerCase()} ÷ views.` : ""}{missing && rows.length ? ` ${missing} video${missing === 1 ? " has" : "s have"} no ${label.toLowerCase()} recorded.` : ""}</p>
  </div>;
}

export function Common({ found, videos, left, from, to, where, partial }: { found: DimResult[]; videos: number; left: number; from: string; to: string; where: string; partial: boolean }) {
  const best = Math.max(0.01, ...found.flatMap(d => d.kinds.map(k => k.rate)));
  return <div className="gr-card"><h3>What your better videos share</h3>
    <p className="meta">{videos ? `${videos} video${videos === 1 ? "" : "s"} with views, saves and shares recorded${from ? `, read ${day(from)}${to !== from ? " to " + day(to) : ""}` : ""}. ${where}` : "No video has a date, views, saves and shares recorded yet."}
      {left ? ` ${left} left out: undated, a number missing, or from another platform or time window.` : ""} Better means more saves and shares for its views. This shows what went together, not why.</p>
    {partial ? <p className="warn">Your scripts didn't load, so pillars and hooks may be missing here.</p> : null}
    {found.map(d => <div key={d.key} className="gr-dim"><h4>{d.label}</h4>
      <p className={d.finding ? "" : "meta"}>{d.finding ? sayFinding(d.finding) : d.note}</p>
      {d.kinds.length ? <details className="gr-fold"><summary>See the numbers</summary><ul className="gr-bars">{d.kinds.map(k => <li key={k.value}><span>{k.value} <small>{k.videos} video{k.videos === 1 ? "" : "s"}{k.videos < MIN_KIND ? ", too few to compare" : ""}</small></span><b>{pct(k.rate)}</b><Bar share={k.rate / best * 100} /></li>)}</ul></details> : null}
    </div>)}
  </div>;
}

export function Leads({ keywords, reports }: { keywords: Record<string, unknown> | null | undefined; reports: Doc[] | null | undefined }) {
  const x = leadsOf(keywords || null, reports || []), failed = keywords === undefined || reports === undefined;
  return <div className="gr-card"><h3>Leads</h3>
    <p>The Lab doesn't record leads per video, so none are shown per video.</p>
    {failed ? <p className="warn">Some lead records didn't load.</p> : null}
    {x.list.length ? <><ul className="gr-bars" aria-label="Leads per keyword">{x.list.map(k => <li key={k.keyword}><span>{k.keyword}</span><b>{num(k.leads)}</b><Bar share={k.leads / Math.max(1, x.list[0].leads) * 100} /></li>)}</ul>
      <p className="meta">Leads so far per comment keyword, from your keywords list.{x.at ? ` List last changed ${day(x.at)}.` : " The list has no date."}</p></> : failed ? null : <p className="meta">No keyword has a lead count recorded.</p>}
    {x.report?.lines.length ? <><h4>From the weekly report</h4><p className="meta">{x.report.title}</p><ul>{x.report.lines.map((l, i) => <li key={i}>{l}</li>)}</ul></> : null}
  </div>;
}

export function Sources({ list }: { list: Snapshot[] }) {
  if (!list.length) return null;
  return <details className="box-s"><summary>Where each number comes from</summary><ul className="gr-src">{list.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).map(x =>
    <li key={x.videoId + x.window}><b>{x.title}</b><small>{x.source ? "From " + x.source : "Source not recorded"} · {x.window} window · {dayOf(x.at) ? "read " + day(dayOf(x.at)) : "no date recorded"}</small></li>)}</ul></details>;
}
