import { useEffect, useState } from "react";
import type { Script } from "../lib/scriptModel.ts";
import { updateDoc } from "../lib/studioDocs";
import { isNight, planned, proposeWeek, todayLA, unplanned, type FilmDay } from "../lib/filmPlan.ts";

// Which approved scripts to film on which day. Nothing is saved until "Save this plan", which writes one optional field on
// each script, `filmDate`. It never touches the planned post date.
const day = (d: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" }).format(new Date(d + "T12:00:00Z"));
const count = (n: number) => `${n} ${n === 1 ? "script" : "scripts"}`;

function Days({ days, off, busy }: { days: FilmDay[]; off?: (s: Script) => void; busy?: boolean }) {
  return <>{days.map(d => <div key={d.date} className="film-day"><p className="cc-w">{day(d.date)}</p>
    {d.stops.map(x => <div key={x.place}><p className="meta">{x.place} · {count(x.scripts.length)}</p>
      <ul>{x.scripts.map(s => <li key={s.id} className="slot"><span className="x">{s.title || "Untitled script"}{isNight(s) ? <span className="meta"> At night</span> : null}</span>
        {off ? <button className="btn ghost" disabled={busy} aria-label={"Take off this day: " + (s.title || "Untitled script")} onClick={() => off(s)}>Take off</button> : null}</li>)}</ul></div>)}</div>)}</>;
}

export function FilmPlan({ scripts, reload }: { scripts: Script[]; reload: () => void }) {
  const [offer, setOffer] = useState<ReturnType<typeof proposeWeek> | null>(null), [busy, setBusy] = useState(false), [say, setSay] = useState("");
  const [undo, setUndo] = useState<{ id: string; was: unknown }[] | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 30000); return () => clearTimeout(t); }, [undo]);
  const today = todayLA(), days = planned(scripts, today), open = unplanned(scripts, today), unread = scripts.filter(s => s.status === "new" && !s.approved).length;

  /** Saves each script's day. What did save can be undone, also when a later one failed. */
  async function put(rows: { id: string; date: unknown }[], done: string, back = true) {
    if (busy) return; setBusy(true); setSay("");
    const saved: { id: string; was: unknown }[] = []; let failed = 0;
    for (const r of rows) {
      const was = scripts.find(s => s.id === r.id)?.filmDate ?? "";
      try { await updateDoc("scripts", r.id, { filmDate: r.date, updatedAt: new Date().toISOString() }); saved.push({ id: r.id, was }); } catch { failed++; }
    }
    setUndo(back && saved.length ? saved : null); setSay(failed ? `${count(failed)} did not save. Check your connection and try again.` : done); setOffer(null); setBusy(false); reload();
  }

  return <div className="box-s film-plan"><h2>Filming plan</h2>
    {say || undo ? <p className="say" role="status">{say} {undo ? <button className="link" disabled={busy} onClick={() => void put(undo.map(u => ({ id: u.id, date: u.was })), "Undone.", false)}>Undo</button> : null}</p> : null}
    {offer ? <>
      <p>Here is a week to look over. Nothing is saved yet.</p><Days days={offer.days} />
      {offer.left.length ? <p className="meta">{count(offer.left.length)} left for the week after.</p> : null}
      <div className="st-row"><button className="btn" disabled={busy} onClick={() => void put(offer.days.flatMap(d => d.stops.flatMap(x => x.scripts.map(s => ({ id: s.id, date: d.date })))), "Filming plan saved.")}>{busy ? "Saving…" : "Save this plan"}</button>
        <button className="btn ghost" disabled={busy} onClick={() => setOffer(null)}>Cancel</button></div>
    </> : <>
      <Days days={days} busy={busy} off={s => void put([{ id: s.id, date: "" }], "Taken off.")} />
      {open.length ? <button className="btn" disabled={busy} onClick={() => { setSay(""); setUndo(null); setOffer(proposeWeek(scripts, today)); }}>Plan {count(open.length)} for this week</button>
        : days.length ? null : <p>{unread ? `Approve the scripts you want to film. ${count(unread)} waiting in Projects, Scripts.` : "No scripts to film."}</p>}
    </>}
  </div>;
}
