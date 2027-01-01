import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react";
import { CHANGE_TAPS, renderLine, type RenderRow } from "../lib/labDocs";
import { finished, makeNote, nextFinished, notesFor, notReady, NOTE_MAX, sameMoment, stamp, tag, type CutNote, type Row, type ShownNote } from "../lib/project.ts";
import { nextActions, type NextAction, whyFailed } from "../lib/phases";
import { Icon } from "./icons";
import { SaveVideo } from "./SaveVideo";
import "./production.css";

// Full-screen review of the finished versions. It is a modal dialog, so the browser keeps focus inside, the page behind is
// out of reach and Escape closes it. It never asks for real full screen, which an iPhone gives only to its own player.
// Everything it saves goes through the project page: notes on the video card, "Choose <version>" and "Request changes".
export type TheaterProps = {
  title: string; names: string[]; renders: RenderRow[]; tab: number; start: number; notes: unknown; working: string; say: string;
  onTab: (i: number) => void; onClose: (at: number) => void;
  /** Asks for new links. Signed links stop working after an hour. */
  onFresh: () => Promise<RenderRow[]>;
  /** A new link to one finished version, for saving it. The players keep theirs. */
  onLink: (renderId: string) => Promise<string>;
  onNote: (n: CutNote) => Promise<void>; onRemoveNote: (n: CutNote) => Promise<void>;
  /** Missing when this version is already the pick, or a pick no longer applies. `picked` says why. */
  onUse?: () => void; picked: string;
  /** This version is his choice: show the same next steps as the project page. `at` is the second being watched. */
  chosen: boolean; personal: boolean; onNext: (id: "post" | "edit", at: number) => void;
  asks: string[]; onAsk: (id: string) => void; change: string; onChange: (t: string) => void; onRedo: () => void;
};
/** The real next steps for the finished video, the same on the project page and in the review. */
export function Chosen({ name, title, url, fresh, personal, onAct }: { name: string; title: string; url: string; fresh?: () => Promise<string>; personal: boolean; onAct: (id: Exclude<NextAction["id"], "save">) => void }) {
  const acts = nextActions(personal);
  return <div className="chosen">
    <p><b>This is your finished video.</b> It's the {name} style, and it looks the same as what you just watched.</p>
    <ul className="next-acts">{acts.map((a, i) => { const look = "btn" + (i ? " ghost" : " primary"), id = a.id; return <li key={id}>
      {id === "save" ? <SaveVideo key={url.split("?")[0]} className={look} url={url} title={title} version={name} label={a.label} hint={a.hint} fresh={fresh} />
        : <button className={look} onClick={() => onAct(id)}><b>{a.label}</b><small>{a.hint}</small></button>}</li>; })}</ul>
  </div>;
}
type Clock = MutableRefObject<number>;
const WIDE = "(min-width:700px)";
function useWide() {
  const [on, set] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => { const m = matchMedia(WIDE), f = () => set(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return on;
}

export function ReviewTheater(x: TheaterProps) {
  const { names, tab, renders } = x, rows = names.map((_, i) => renders.find(r => r.version_index === i) as Row | undefined);
  const box = useRef<HTMLDialogElement>(null), clock = useRef(x.start), want = useRef(false), els = useRef<(HTMLVideoElement | null)[]>([null, null]), touch = useRef<{ x: number; y: number } | null>(null);
  const [time, setTime] = useState(x.start), [dur, setDur] = useState(0), [playing, setPlaying] = useState(false), [msg, setMsg] = useState("");
  // Two places on screen. Tapping the other side changes which one you hear and act on, without loading either again.
  const [slots, setSlots] = useState<[number, number]>([tab, -1]), [on, setOn] = useState<0 | 1>(0), [pair, setPair] = useState(false);
  const [panel, setPanel] = useState<"" | "note" | "change">(""), [draft, setDraft] = useState({ t: 0, text: "", v: -1 }), [busy, setBusy] = useState(false), [last, setLast] = useState<CutNote | null>(null);
  const wide = useWide(), locked = !!x.working || busy, other = slots[on ? 0 : 1], both = pair && wide && other >= 0 && other !== tab && finished(rows[other]);
  const row = rows[tab], ready = finished(row), done = rows.filter(finished).length, name = names[tab] || `Version ${tab + 1}`;
  const { mine, general } = notesFor(x.notes, tab, name, row?.completed_at);
  const main = () => els.current[on];

  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
  // The phone keyboard covers the bottom of the page, so the theater is only as tall as what's left.
  useEffect(() => {
    const v = window.visualViewport; if (!v) return;
    const fit = () => { const d = box.current; if (!d || v.scale > 1.01) return; d.style.height = v.height + "px"; d.style.top = v.offsetTop + "px"; };
    fit(); v.addEventListener("resize", fit); v.addEventListener("scroll", fit); return () => { v.removeEventListener("resize", fit); v.removeEventListener("scroll", fit); };
  }, []);

  function play() {
    want.current = true; const m = main(); if (!m) return;
    if (m.ended) seek(0);
    m.play().then(() => setMsg(""), e => { if ((e as Error)?.name === "AbortError") return; want.current = false; setPlaying(false); setMsg("Tap play once more to start."); });
    if (both) void els.current[on ? 0 : 1]?.play().catch(() => undefined);
  }
  function pause() { want.current = false; els.current.forEach(e => e?.pause()); setPlaying(false); }
  function seek(t: number) {
    clock.current = t; setTime(t);
    els.current.forEach(e => { if (e && e.readyState >= 1) e.currentTime = sameMoment(t, e.duration); });
  }
  function show(i: number) {
    if (i < 0 || locked || i === tab || !finished(rows[i])) return;
    if (draft.text.trim() && panel === "note") { setMsg("Save or cancel your note first."); return; }
    setPanel(""); setLast(null); setMsg("");
    if (both && i === other) { setOn(on ? 0 : 1); const d = els.current[on ? 0 : 1]?.duration; setDur(d && Number.isFinite(d) ? d : 0); }
    else setSlots(s => { const n = [...s] as [number, number]; n[on] = i; return n; });
    x.onTab(i);
  }
  function compare() {
    if (both) { els.current[on ? 0 : 1]?.pause(); setPair(false); return; }
    const o = other >= 0 && other !== tab && finished(rows[other]) ? other : nextFinished(rows, tab, 1) >= 0 ? nextFinished(rows, tab, 1) : nextFinished(rows, tab, -1);
    if (o < 0) return; setSlots(s => { const n = [...s] as [number, number]; n[on ? 0 : 1] = o; return n; }); setPair(true);
  }
  function tick(t: number) {
    clock.current = t; setTime(t);
    const e = both ? els.current[on ? 0 : 1] : null;
    if (e && !e.seeking && e.readyState >= 2 && t < e.duration - 0.1 && Math.abs(e.currentTime - t) > 0.25) e.currentTime = t;
  }
  function leaveNote() { pause(); setLast(null); setDraft(d => d.text && d.v === tab ? d : { t: clock.current, text: d.text, v: tab }); setPanel("note"); }
  async function saveNote(e: React.FormEvent) {
    e.preventDefault(); if (!draft.text.trim() || busy) return; setBusy(true); setMsg("");
    const n = makeNote(draft.t, draft.text, tab, name);
    try { await x.onNote(n); setLast(n); setDraft({ t: 0, text: "", v: -1 }); setPanel(""); setMsg("Note saved on this video."); } catch { setMsg("That note did not save. Your words are still here. Try again."); }
    setBusy(false);
  }
  async function undo() { if (!last || busy) return; setBusy(true); try { await x.onRemoveNote(last); setLast(null); setMsg("Note removed."); } catch { setMsg("That did not save. Try again."); } setBusy(false); }
  function useNotes() {
    const l = mine.filter(n => !n.note.done).map(n => `${stamp(n.note.t)} ${n.text}`).filter(n => !x.change.includes(n)).join("; "), t = [x.change.trim(), l].filter(Boolean).join(". ");
    if (t.length > 600) setMsg("Your notes are too long for one request. Type the main ones."); else x.onChange(t);
  }
  const close = () => { pause(); if (draft.text.trim()) { setPanel("note"); setMsg("Save or cancel your note first."); return; } box.current?.close(); };
  function next(id: "post" | "edit" | "change") {
    pause(); if (id === "change") { setPanel("change"); return; }
    if (draft.text.trim()) { setPanel("note"); setMsg("Save or cancel your note first."); return; }
    x.onNext(id, clock.current);
  }
  const slotKeys: (0 | 1)[] = both ? [0, 1] : [on];
  const near = mine.find(n => Math.abs(n.note.t - time) < 1.2);

  return <dialog ref={box} className="rt" aria-labelledby="rt-h" onClose={() => x.onClose(clock.current)}
    onCancel={e => { if (panel) { e.preventDefault(); setPanel(""); } else if (draft.text.trim()) { e.preventDefault(); close(); } }}
    onKeyDown={e => { if (e.key !== " " || (e.target as HTMLElement).closest("button,input,textarea,select,summary")) return; e.preventDefault(); if (playing) pause(); else play(); }}>
    <div className={"rt-in" + (panel ? " has-panel" : "")}>
      <header><h2 id="rt-h">{x.title}</h2><button className="icon-btn" aria-label="Close review" onClick={close}><Icon n="close" /></button></header>
      <div className={"rt-stage" + (both ? " two" : "")}
        onTouchStart={e => { const a = e.touches[0]; touch.current = e.touches.length === 1 && a.clientX > 24 && a.clientX < innerWidth - 24 ? { x: a.clientX, y: a.clientY } : null; }}
        onTouchCancel={() => { touch.current = null; }}
        onTouchEnd={e => { const s = touch.current; touch.current = null; if (!s || both) return; const a = e.changedTouches[0], dx = a.clientX - s.x; if (Math.abs(dx) > Math.max(55, Math.abs(a.clientY - s.y) * 2)) show(nextFinished(rows, tab, dx < 0 ? 1 : -1)); }}>
        {ready ? slotKeys.map(k => { const i = k === on ? tab : slots[k]; return <div key={k} className={"rt-cut" + (k === on ? " on" : "")}>
          {both ? <button className="rt-name" aria-pressed={k === on} disabled={locked} onClick={() => show(i)}>{names[i]}<small>{k === on ? "Sound on" : "Tap for sound"}</small></button> : null}
          <Cut row={rows[i]!} name={names[i]} main={k === on} clock={clock} want={want} fresh={x.onFresh} hold={e => { els.current[k] = e; }}
            onTime={tick} onDur={setDur} onPlaying={p => { setPlaying(p); if (!p) els.current[k ? 0 : 1]?.pause(); }} onTap={() => { if (k !== on) show(i); else if (playing) pause(); else play(); }} />
          {k === on && near && !panel ? <p className="rt-near"><b>{stamp(near.note.t)}</b> {near.text}</p> : null}</div>; })
          : <p className="rt-none">{row?.status === "failed" ? `${name} didn't render: ${whyFailed(row.error)}` : row ? `${name} isn't finished: ${renderLine(row as RenderRow).toLowerCase()}.` : `${name} hasn't been rendered yet.`}</p>}
      </div>
      <div className="rt-panel">
        {rows.filter(Boolean).length < 2 ? null : <div className="rt-tabs" role="group" aria-label="Styles">{names.map((n, i) => { if (!rows[i]) return null; const no = notReady(rows[i]); return <button key={i} aria-pressed={i === tab} disabled={locked || (!!no && i !== tab)} onClick={() => show(i)}>{n}{no ? <small>{no}</small> : null}</button>; })}</div>}
        {ready ? <>
          <div className="rt-time">
            <button className="icon-btn rt-play" aria-label={playing ? "Pause" : "Play"} onClick={() => playing ? pause() : play()}>{playing ? <i className="rt-pause" aria-hidden="true" /> : <Icon n="play" />}</button>
            <div className="rt-scrub"><input type="range" aria-label="Move through the video" min={0} max={dur || 1} step={0.05} value={Math.min(time, dur || 1)} disabled={!dur} aria-valuetext={`${stamp(time)} of ${stamp(dur)}`} onChange={e => seek(Number(e.target.value))} />
              {dur ? mine.map((n, i) => n.note.t <= dur ? <i key={i} className={n.note.done ? "done" : ""} style={{ left: `calc(11px + (100% - 22px) * ${n.note.t / dur})` }} aria-hidden="true" /> : null) : null}</div>
            <span className="rt-clock">{stamp(time)} / {dur ? stamp(dur) : "–"}</span>
          </div>
          {both ? <p className="meta">Both play at the same second. They're cut differently, so the words can be apart.</p> : null}
        </> : null}
        {msg ? <p className="say" role="status">{msg}{last ? <> <button className="link" disabled={busy} onClick={() => void undo()}>Undo</button></> : null}</p> : null}
        {x.say ? <p className="say" role="status">{x.say}</p> : null}

        {panel === "note" ? <form className="sp-form" onSubmit={e => void saveNote(e)}>
          <label className="field">Note at {stamp(draft.t)} on {name}<textarea autoFocus rows={2} maxLength={NOTE_MAX - tag(name).length} value={draft.text} placeholder="What should change here?" onChange={e => setDraft({ ...draft, text: e.target.value })} /></label>
          <div className="rt-acts"><button className="btn" disabled={busy || !draft.text.trim()}>{busy ? "Saving…" : "Save note"}</button><button type="button" className="btn ghost" onClick={() => { setPanel(""); setDraft({ t: 0, text: "", v: -1 }); }}>Cancel</button></div>
        </form> : panel === "change" && ready ? <div className="sp-form">
          <h3>Request changes to {name}</h3>
          <div className="chips">{CHANGE_TAPS.map(c => <button key={c.id} className={x.asks.includes(c.id) ? "chip on" : "chip"} aria-pressed={x.asks.includes(c.id)} onClick={() => x.onAsk(c.id)}>{c.label}</button>)}</div>
          <label className="field">Or say it<textarea rows={2} maxLength={600} value={x.change} placeholder="Punchier opening, gold captions, no grade" onChange={e => x.onChange(e.target.value)} /></label>
          {mine.some(n => !n.note.done) ? <button className="chip" onClick={useNotes}>Add my notes on this version</button> : null}
          <div className="rt-acts"><button className="btn" disabled={locked || (!x.asks.length && !x.change.trim())} onClick={x.onRedo}>{x.working === "revise" ? "Revising…" : "Redo this version"}</button><button className="btn ghost" onClick={() => setPanel("")}>Not now</button></div>
        </div> : ready ? <>{x.chosen && row ? <Chosen name={name} title={x.title} url={row.output_url!} fresh={() => x.onLink(row.id)} personal={x.personal} onAct={next} /> : null}<div className="rt-acts">
          <button className="btn ghost" disabled={busy} onClick={leaveNote}>Note at {stamp(time)}</button>
          {x.chosen ? null : <button className="btn ghost" disabled={locked} onClick={() => { pause(); setPanel("change"); }}>Request changes</button>}
          {wide && done > 1 ? <button className="btn ghost" aria-pressed={both} disabled={locked} onClick={compare}>{both ? "Show one" : "Side by side"}</button> : null}
          {x.onUse ? <button className="btn" disabled={locked} onClick={x.onUse}>{x.working === "choose" ? "Saving…" : `Use ${name} instead`}</button> : null}
        </div></> : null}
        {!x.onUse && x.picked && ready && !x.say ? <p className="meta">{x.picked}</p> : null}
        {mine.length || general.length ? <details className="rt-notes"><summary>Notes ({mine.length + general.length})</summary>
          <Notes list={mine} go={ready ? t => { pause(); seek(t); } : undefined} />
          {general.length ? <><p className="meta">Not tied to a version:</p><Notes list={general} go={ready ? t => { pause(); seek(t); } : undefined} /></> : null}
          <p className="meta">Remove them under Edit settings and notes on the project page.</p></details> : null}
      </div>
    </div>
  </dialog>;
}

function Notes({ list, go }: { list: ShownNote[]; go?: (t: number) => void }) {
  return <ul>{list.map((n, i) => <li key={i}><button disabled={!go} onClick={() => go?.(Number(n.note.t) || 0)}><b>{stamp(Number(n.note.t) || 0)}</b><span>{n.text}{n.note.done ? <small>Fixed</small> : n.moved ? <small>Left before the newest render, so it may sit elsewhere now</small> : null}</span></button></li>)}</ul>;
}

/** One finished version. The first link is kept while it works, because every check of the renders signs a new one and swapping would restart the video. */
function Cut({ row, name, main, clock, want, fresh, hold, onTime, onDur, onPlaying, onTap }: {
  row: Row; name: string; main: boolean; clock: Clock; want: MutableRefObject<boolean>; fresh: () => Promise<RenderRow[]>; hold: (e: HTMLVideoElement | null) => void;
  onTime: (t: number) => void; onDur: (d: number) => void; onPlaying: (p: boolean) => void; onTap: () => void;
}) {
  const id = (r: Row) => r.id + "|" + (r.completed_at || "");
  const [link, setLink] = useState({ id: id(row), url: row.output_url || "", n: 0 }), [state, setState] = useState<"" | "fresh" | "dead">("");
  const el = useRef<HTMLVideoElement | null>(null), moving = useRef(true), tried = useRef(0), alive = useRef(true), cur = useRef(id(row)); cur.current = id(row);
  const use = link.id === id(row) ? link : { id: id(row), url: row.output_url || "", n: 0 };
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (link.id !== use.id) { setLink(use); setState(""); tried.current = 0; } }, [use.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new file reports 0:00 before it is ready. Ignore the clock until it is back at the same moment.
  useLayoutEffect(() => { moving.current = true; if (use.n) el.current?.load(); }, [use.id, use.url, use.n]);
  async function again(byHand: boolean) {
    const forId = use.id;
    if (!byHand && Date.now() - tried.current < 300000) { setState("dead"); if (main) onPlaying(false); return; }
    tried.current = Date.now(); setState("fresh");
    try {
      const r = (await fresh()).find(q => q.id === row.id) as Row | undefined; if (!alive.current || cur.current !== forId) return;
      if (!finished(r)) throw new Error("no link");
      setLink({ id: forId, url: r.output_url, n: use.n + 1 }); setState("");
    } catch { if (alive.current && cur.current === forId) { setState("dead"); if (main) onPlaying(false); } }
  }
  return <>
    <video ref={e => { el.current = e; hold(e); }} src={use.url} playsInline preload="metadata" muted={!main} aria-label={name} onClick={onTap}
      onEmptied={() => { moving.current = true; }}
      onLoadedMetadata={e => { const v = e.currentTarget; if (main) onDur(Number.isFinite(v.duration) ? v.duration : 0); v.currentTime = sameMoment(clock.current, v.duration); }}
      onSeeked={e => { const v = e.currentTarget; if (!moving.current) return; moving.current = false; if (main) onTime(v.currentTime); if (want.current) v.play().catch(() => { if (main) { want.current = false; onPlaying(false); } }); }}
      onTimeUpdate={e => { if (main && !moving.current && !e.currentTarget.seeking) onTime(e.currentTarget.currentTime); }}
      onPlay={() => { if (main) onPlaying(true); }} onPlaying={() => { moving.current = false; }} onPause={() => { if (main && !moving.current) { want.current = false; onPlaying(false); } }}
      onError={() => { if (state !== "fresh") void again(false); }} />
    {state ? <div className="rt-link" role="status">{state === "fresh" ? <p>Getting a new link…</p> : <><p>{name} didn't load. Check your connection.</p><button className="btn ghost" onClick={() => void again(true)}>Reload video</button></>}</div> : null}
  </>;
}
