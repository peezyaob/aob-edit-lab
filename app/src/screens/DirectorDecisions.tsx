import "./directorDecisions.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { decideCut, reviseCut, type LivePlan, type Treatment } from "../lib/labDocs";
import { isReady, tool } from "../lib/registry";
import { MODES, NOTE_LIMIT, applyDecisions, clockAt, contextOf, decisionsOf, edit, keepMode, missed, noteFor, playAt, savedMode, split, stampOf, summary,
  type Change, type Decision, type Mode, type Pending } from "../lib/decisions";
import { LIMITS, canPutBack } from "../../../supabase/functions/aob-ai-director/decide.ts";
import { Icon } from "./icons";

const why = (e: unknown, other: string) => e instanceof Error ? e.message : other;
const AGAIN = "It's rendering again now (about 25–40 minutes). You can leave this screen.";

type Props = {
  uploadId: string; index: number; t: Treatment;
  /** The plan the server holds. null while it's being checked. */
  live: LivePlan | null; said: string; music: boolean; duration: number;
  /** Why changes can't be applied right now, or "". */
  wait: string; working: string; setWorking: (x: string) => void;
  pending?: Pending; setPending: (p?: Pending) => void;
  onSeek?: (seconds: number) => void; onApplied: (version: Treatment, stamp?: string) => void; onStale: () => void;
  liked: Record<string, boolean>; onLike?: (id: string) => void; canLike: (id: string) => boolean;
};

/** Every decision in this version's plan, each one changeable on its own; applied together because each apply renders again. */
export function DirectorDecisions(p: Props) {
  const { t, live, index, pending } = p, row = live?.versions[index], exact = !!live?.exact && !!row?.stamp;
  const [mode, setMode] = useState<Mode>(savedMode), [open, setOpen] = useState(""), [review, setReview] = useState(false), [say, setSay] = useState(""), [sure, setSure] = useState(false);
  const lock = useRef(false);
  useEffect(() => { setOpen(""); setReview(false); setSay(""); setSure(false); }, [index]);
  const base = useMemo(() => row?.stamp || stampOf(t), [row?.stamp, t]);
  const ctx = useMemo(() => contextOf(live?.catalog, row?.end || p.duration, p.said, (k, id) => isReady(tool(k, id))), [live?.catalog, row?.end, p.duration, p.said]);
  const stale = !!pending && !!live && pending.base !== base, changes = pending && live && !stale ? pending.changes : [];
  // The same check the server makes. A problem keeps every change waiting and says which rule it broke.
  const result = useMemo(() => { if (!changes.length) return null; try { return { ok: applyDecisions(t, changes, ctx), bad: "" }; } catch (e) { return { ok: null, bad: why(e, "Those changes don't fit together.") }; } }, [t, changes, ctx]);
  const list = useMemo(() => decisionsOf(t, ctx, p.music, result?.ok?.version), [t, ctx, p.music, result]);
  const { whole, timed } = split(list), of = (id: string) => changes.find(c => c.id === id), locked = !!p.working || !live;
  const single = (c: Change) => { try { return { row: applyDecisions(t, [c], ctx).rows[0], bad: "" }; } catch (e) { return { row: null, bad: why(e, "") }; } };
  const lines = changes.map(c => { const s = single(c), d = list.find(x => x.id === c.id); return { id: c.id, d, what: s.row?.what || d?.name || "Change", before: s.row?.before || d?.now || "", after: s.row?.after || "Not possible yet", bad: s.bad }; });
  function change(d: Decision, patch: Partial<Change> | null) {
    if (locked) return;
    const next = edit(changes, d, patch); setSay("");
    if (!next.length) setReview(false);
    p.setPending(next.length ? { base, changes: next, lines: next.map(c => { const s = single(c).row; return s ? `${s.what}: ${s.before} to ${s.after}` : d.name; }) } : undefined);
  }
  const note = result?.ok && !exact ? noteFor(t, result.ok.version, changes) : "", over = note.length - NOTE_LIMIT;

  async function run(job: () => Promise<string>) {
    if (lock.current || p.working) return;
    lock.current = true; p.setWorking("decide"); setSay("");
    try { setSay(await job()); setReview(false); setSure(false); }
    catch (e) { setSay(why(e, "That didn't go through. Your changes are still here.")); if ((e as { conflict?: boolean })?.conflict) p.onStale(); }
    lock.current = false; p.setWorking("");
  }
  const apply = () => run(async () => {
    const ready = result?.ok; if (!ready) return "";
    if (exact) { const out = await decideCut(p.uploadId, index, row!.stamp!, { changes }); p.setPending(); p.onApplied(out.version, out.stamp); return `Applied exactly. ${AGAIN}`; }
    const out = await reviseCut(p.uploadId, index, note, []), left = missed(t, ready.version, { ...t, ...out.version }, ready.rows);
    p.setPending(); p.onApplied({ ...t, ...out.version });
    return left.length ? `The Director changed the plan but did not follow ${left.length === 1 ? "this one" : "these"}: ${left.join("; ")}. ${AGAIN}` : `The Director made the changes you listed. ${AGAIN}`;
  });
  const back = () => run(async () => { const out = await decideCut(p.uploadId, index, row!.stamp!, { putBack: true }); p.onApplied(out.version, out.stamp); return `${out.summary} ${AGAIN}`; });

  const time = (d: Decision) => d.at === undefined ? null : p.onSeek
    ? <button className="dd-at" aria-label={`Play from ${clockAt(d.at)}, ${d.now}`} onClick={() => p.onSeek!(playAt(d.at!, t, p.music))}>{clockAt(d.at)}</button> : <span className="dd-at">{clockAt(d.at)}</span>;
  const item = (d: Decision) => {
    const c = of(d.id), s = c ? single(c) : null, isOpen = mode === "pro" && open === d.id, can = !!d.off || !!d.options || !!d.time;
    const remember = d.like && p.onLike && p.canLike(d.like) && !c ? <button className={p.liked[d.like] ? "chip on" : "chip"} aria-pressed={!!p.liked[d.like]} disabled={!!p.liked[d.like]} onClick={() => p.onLike!(d.like!)}>{p.liked[d.like] ? "Remembered for next time" : "Remember this"}</button> : null;
    return <li key={d.id} className={c ? "dd-item changed" : "dd-item"}>
      <div className="dd-row">{time(d)}<div><b>{d.name}: {s?.row ? s.row.after : d.now}</b>{s?.row ? <small className="dd-was">Was: {s.row.before}</small> : d.why ? <small>{d.why}</small> : null}</div>
        {mode === "pro" && can ? <button className="link" aria-expanded={isOpen} aria-label={`${isOpen ? "Close" : "Change"} ${d.name}, ${d.now}`} onClick={() => setOpen(isOpen ? "" : d.id)}>{isOpen ? "Close" : "Change"}</button> : null}</div>
      {mode === "assisted" && (d.off || c || remember) ? <div className="dd-acts">
        {d.off || c ? <button className={c ? "chip" : "chip on"} aria-pressed={!c} disabled={locked} onClick={() => change(d, null)}>Keep</button> : null}
        {d.off ? <button className={isOff(d, c) ? "chip on" : "chip"} aria-pressed={isOff(d, c)} disabled={locked} onClick={() => change(d, d.off!.change)}>{d.off.label}</button> : null}
        {c && !isOff(d, c) ? <span className="meta">Changed in Professional</span> : null}
        {remember}
      </div> : null}
      {s?.bad ? <p className="dd-bad" role="alert">{s.bad}</p> : null}
      {isOpen ? <Controls d={d} c={c} end={ctx.end} locked={locked} change={x => change(d, x)} /> : d.note && mode === "pro" && !can ? <p className="meta">{d.note}</p> : null}
      {isOpen ? remember : null}
    </li>;
  };

  return <section className="dd" id="decisions" aria-label="The Director's decisions">
    <div className="dd-head"><h3>What the Director decided</h3>{changes.length ? <span className="meta">{changes.length} not applied</span> : null}</div>
    <div className="seg" role="group" aria-label="How much to control">{MODES.map(m => <button key={m.id} className={mode === m.id ? "on" : ""} aria-pressed={mode === m.id} onClick={() => { setMode(m.id); keepMode(m.id); }}>{m.label}</button>)}</div>
    {live?.unchecked ? <p className="meta">Couldn't check the newest plan, so this is the one saved with the video. Times may have moved since.</p> : live === null ? <p className="meta">Checking the newest plan…</p> : null}

    {mode === "auto" ? <>
      <p>{summary(list)}</p>
      {!changes.length && !stale ? <button className="btn ghost wide" onClick={() => { setMode("assisted"); keepMode("assisted"); }}>Go through the decisions</button> : null}
    </> : <>
      <p className="meta">{mode === "assisted" ? "Keep each one or turn it off. Professional has every other setting." : p.onSeek && timed.length ? "Tap a time to see that moment. Where pauses were cut, graphics can land a little earlier than their time here." : "Times are from your original clip."}</p>
      {!t.recipe ? <p className="meta">This plan is from before exact settings. For captions, pace or camera, use Request changes.</p> : null}
      <h4>Whole video</h4><ul className="dd-list">{whole.map(item)}</ul>
      <h4>At a set time</h4>{timed.length ? <ul className="dd-list">{timed.map(item)}</ul> : <p className="meta">No timed edits, animations or graphics in this version.</p>}
    </>}

    {stale ? <div className="dd-foot" role="status"><b>The plan changed since you made {pending!.changes.length === 1 ? "this change" : "these changes"}</b>
      <p>Nothing here was applied, and it isn't safe to move over. Make it again if you still want it:</p>
      <ul className="dd-diff">{pending!.lines.map((x, i) => <li key={i}><span>{x}</span></li>)}</ul>
      <button className="btn ghost wide" onClick={() => p.setPending()}>Clear</button></div> : null}

    {changes.length ? <div className="dd-foot">
      {!review ? <div className="ed-tools two"><button className="btn primary" onClick={() => setReview(true)}>Review {changes.length} change{changes.length === 1 ? "" : "s"}</button>
        <button className="btn ghost" disabled={locked} onClick={() => { p.setPending(); setSay("Reset. The plan is as it was."); }}>Reset</button></div> : <>
        <b>Before and after</b>
        <ul className="dd-diff">{lines.map(x => <li key={x.id}><span>{x.what}: <del>{x.before}</del> <Icon n="right" size={14} /><span className="sr-only"> changes to </span> <ins>{x.after}</ins></span>
          <button className="icon-btn" disabled={locked} aria-label={`Take out this change: ${x.what}, ${x.after}`} onClick={() => x.d ? change(x.d, null) : p.setPending()}><Icon n="close" size={18} /></button></li>)}</ul>
        {result?.bad ? <p className="dd-bad" role="alert">{result.bad}</p> : null}
        <p className="meta">{exact ? "Applied exactly as listed. You can put the old settings back afterwards." : "This goes to the AI Director as a note. It will interpret it, so the result can differ from this list. There's no one-tap way back afterwards; you'd ask for the old settings."} Only this version renders again. Your footage stays as it is.</p>
        {over > 0 ? <p className="dd-bad" role="alert">That's too much for one note: {note.length} of {NOTE_LIMIT} letters. Take out a change or two and send the rest after this render.</p> : null}
        {p.wait ? <p className="meta">{p.wait}</p> : null}
        <button className="btn primary wide" disabled={locked || !!p.wait || !result?.ok || over > 0} onClick={() => void apply()}>{p.working === "decide" ? "Applying…" : exact ? "Apply and render again" : "Send to the Director"}</button>
        <div className="ed-tools two"><button className="btn ghost" onClick={() => setReview(false)}>Keep changing</button><button className="btn ghost" disabled={locked} onClick={() => { p.setPending(); setReview(false); setSay("Reset. The plan is as it was."); }}>Reset</button></div>
      </>}
    </div> : null}

    {exact && !changes.length && canPutBack(row!.version) && !p.wait ? sure
      ? <div className="dd-foot"><p>Put back the settings from before the last change? This version renders again.</p><div className="ed-tools two"><button className="btn primary" disabled={locked} onClick={() => void back()}>{p.working === "decide" ? "Putting back…" : "Put back"}</button><button className="btn ghost" onClick={() => setSure(false)}>Cancel</button></div></div>
      : <button className="link" disabled={locked} onClick={() => setSure(true)}>Put back the settings from before the last change</button> : null}
    {say ? <p className="say" role="status">{say}</p> : null}
  </section>;
}

const isOff = (d: Decision, c?: Change) => !!c && !!d.off && (d.off.change.off ? !!c.off : c.value === d.off.change.value);

function Controls({ d, c, end, locked, change }: { d: Decision; c?: Change; end: number; locked: boolean; change: (x: Partial<Change> | null) => void }) {
  const field = d.field || "value", value = String(c?.[field] ?? d.value ?? ""), type = field === "type" ? value : "", limit = !d.time ? undefined : field === "type" ? LIMITS[type] : d.time;
  const len = d.until !== undefined ? Math.round((d.until - d.at!) * 100) / 100 : 0, now = limit?.len ? c?.len ?? Math.min(limit.len[1], Math.max(limit.len[0], len)) : 0, off = !!c?.off;
  const label = d.id.startsWith("edit") ? "Type and strength" : d.id.startsWith("anim") ? "Animation" : d.name;
  return <div className="dd-form">
    {d.options && !off ? <div><label htmlFor={"dd-" + d.id}>{label}</label><select id={"dd-" + d.id} value={value} disabled={locked} onChange={e => change({ [field]: e.target.value })}>
      {d.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div> : null}
    {type === "word-pop" && !off ? <div><label htmlFor={"dd-w-" + d.id}>Word, as you say it</label><input id={"dd-w-" + d.id} maxLength={24} value={c?.text ?? d.word ?? ""} disabled={locked} onChange={e => change({ text: e.target.value })} /></div> : null}
    {limit && !off ? <div className="dd-pair">
      <Num id={"dd-a-" + d.id} label="Starts at (seconds)" value={c?.at ?? d.at!} min={limit.from} max={end || 3600} step={0.5} locked={locked} set={at => change({ at })} />
      {limit.len ? <Num id={"dd-l-" + d.id} label="Lasts (seconds)" value={now} min={limit.len[0]} max={limit.len[1]} step={limit.len[1] > 3 ? 0.5 : 0.1} locked={locked} set={x => change({ len: x })} /> : <p className="meta">A flash is always about a tenth of a second.</p>}
    </div> : null}
    {d.note ? <p className="meta">{d.note}</p> : null}
    <div className="dd-acts">
      {d.off && !d.off.change.value ? <button className={off ? "chip on" : "chip"} aria-pressed={off} disabled={locked} onClick={() => change(off ? null : { off: true })}>{off ? "Turned off" : d.off.label}</button> : null}
      {c ? <button className="chip" disabled={locked} onClick={() => change(null)}>Undo this change</button> : null}
    </div>
  </div>;
}

function Num({ id, label, value, min, max, step, locked, set }: { id: string; label: string; value: number; min: number; max: number; step: number; locked: boolean; set: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(x => Number(x) === value ? x : String(value)), [value]);
  const go = (n: number) => { const v = Math.round(Math.min(max, Math.max(min, n)) * 100) / 100; setText(String(v)); set(v); };
  return <div className="dd-num"><span id={id + "-l"}>{label}</span><div className="dd-step" role="group" aria-labelledby={id + "-l"}>
    <button type="button" aria-label="Less" disabled={locked || value <= min} onClick={() => go(value - step)}>−</button>
    <input id={id} aria-labelledby={id + "-l"} inputMode="decimal" value={text} disabled={locked} onChange={e => setText(e.target.value.replace(",", "."))}
      onBlur={() => { const n = Number(text); if (text.trim() && Number.isFinite(n)) go(n); else setText(String(value)); }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    <button type="button" aria-label="More" disabled={locked || value >= max} onClick={() => go(value + step)}>+</button>
  </div></div>;
}
