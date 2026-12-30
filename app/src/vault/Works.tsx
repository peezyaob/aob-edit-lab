import { useMemo } from "react";
import type { Video } from "../lib/labDocs";
import { baseline, dedupe, pct, rate, snapshotOf, type Snapshot } from "../lib/analytics";
import { dayOf, showDay } from "../lib/growth";
import type { Lab } from "../room/Room";
import { makeOnce } from "./again";
import type { Post } from "../room/posts";
import { debriefOf } from "./Kit";
import { callOf, type Call } from "./hookKinds";

const SAY: Record<Call, [string, string]> = { remake: ["Remake", "Did well above your usual"], retest: ["Retest", "About your usual. Try a new first line"], retire: ["Retire", "Well under your usual. Let the idea rest"], early: ["Too early to say", "Needs views, a date and 5 posts before it"] };
/** The numbers he typed in for one of his posted projects, in the same shape as an uploaded video's. */
const snapOf = (p: Post): Snapshot[] => { const r = p.stage === "posted" ? debriefOf(p) : undefined; return r ? [{ videoId: p.id, title: p.title, platform: "instagram", format: "reel", window: "48h", postId: p.id, at: r.at, source: "Typed in", counts: { views: r.views, saves: r.saves, shares: r.shares, follows: r.follows, comments: null }, avgWatch: null, skipRate: null, kept: null }] : []; };
/** Each posted video against his own last ten. Suggestions only: nothing is deleted, hidden or changed. */
export function Works({ videos, lab, onOpen }: { videos: Video[]; lab: Lab; onOpen: (v: Video) => void }) {
  const rows = useMemo(() => { const all = dedupe([...videos.map(snapshotOf).filter((s): s is Snapshot => !!s), ...lab.posts.flatMap(snapOf)]); return all.map(s => { const b = baseline(s, all); return { s, b, call: callOf(b) }; }).sort((a, b) => String(b.s.at).localeCompare(String(a.s.at))); }, [videos, lab.posts]);
  const make = (s: Snapshot, how: "Remake" | "New hook") => void makeOnce(lab, how + s.videoId, "", `${how}: ${s.title}`, how === "Remake" ? `Same idea as “${s.title}”, told a fresh way.` : `Same video as “${s.title}” with a different first line.`, async () => undefined).then(id => { if (id) location.hash = "edit/" + id; }, () => lab.tell("That didn't start. Try again."));
  if (!rows.length) return <section className="vh-card"><p>No posted video has numbers yet. Once one does, this shows which to remake, retest or retire.</p></section>;
  return <section className="wk">{(Object.keys(SAY) as Call[]).map(c => { const l = rows.filter(r => r.call === c); return l.length ? <div key={c} className={"vh-card wk-" + c}><h2>{SAY[c][0]}</h2><p className="meta">{SAY[c][1]}.</p><ul>{l.map(({ s, b }) => <li key={s.videoId + s.window}>
    <button className="link" onClick={() => { const v = videos.find(x => x.id === s.videoId); if (v) onOpen(v); else location.hash = "edit/" + s.videoId; }}>{s.title}</button>
    <small className="meta">{[s.counts.views !== null ? `${s.counts.views.toLocaleString("en-US")} views` : "Views not recorded", b?.ratio != null ? `${b.ratio.toFixed(1)} times your usual, over ${b.sample} posts` : "", rate(s.counts.saves, s.counts.views) !== null ? `${pct(rate(s.counts.saves, s.counts.views))} saved` : "", s.at ? "read " + showDay(dayOf(s.at)) : ""].filter(Boolean).join(", ")}</small>
    {c === "remake" ? <button className="btn ghost" onClick={() => make(s, "Remake")}>Remake it</button> : c === "retest" ? <button className="btn ghost" onClick={() => make(s, "New hook")}>Try a new hook</button> : null}</li>)}</ul></div> : null; })}
    <p className="meta">Your own numbers only, same platform and same number of hours after posting. They show what happened, not why.</p></section>;
}
