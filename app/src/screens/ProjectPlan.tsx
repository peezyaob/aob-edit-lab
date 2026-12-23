import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { saveVideo, type Video } from "../lib/labDocs";
import { loadCollection, loadDoc, type Doc } from "../lib/studioDocs";
import { FILMHOOKS, FILMHOW, setupOf, type Script } from "../lib/scriptModel.ts";
import { allLines, attach, norm, placeShots, scenesOf, totalSecs, type Shot } from "../lib/scenes.ts";
import { plainStart, type PlainKey } from "../lib/scriptForm.ts";
import { addReference, applyTaps, dropReference, filmedLines, makeReference, referencesOf, tap, videoFor, type Reference, type Toggle } from "../lib/project.ts";
import { footageIn, phaseOf } from "../lib/phases";
import { Icon } from "./icons";
import { Teleprompter } from "./Teleprompter";
import "./scriptStudio.css"; // the teleprompter's Start from list is styled there
import "./production.css";

// Plan and filming on the video page. The script is only read here and is edited in Script Studio. What it saves is on the video card:
// `scriptId` (the field the upload already uses), `filmedScenes` and `references`. The ticks belong to this video, not to the script,
// because one script can be filmed twice; they are saved so the phone at the shoot and the Mac at the desk agree.
export type Planned = Video & { scriptId?: string; filmedScenes?: unknown; references?: unknown };
const key = (id: string) => "studio.filmed.v1." + id;
const held = (id: string): Toggle[] => { try { const l = JSON.parse(localStorage.getItem(key(id)) || "[]"); return Array.isArray(l) ? l.filter(t => t && typeof t.says === "string") : []; } catch { return []; } };
const hold = (id: string, l: Toggle[]) => { try { if (l.length) localStorage.setItem(key(id), JSON.stringify(l)); else localStorage.removeItem(key(id)); return true; } catch { return false; } };
const SHOOT: [PlainKey, string][] = [["cameraAngles", "Camera angles"], ["props", "Props"], ["wardrobe", "Wardrobe"], ["lighting", "Lighting"], ["filming", "Filming plan"], ["delivery", "How to say it"]];
const FAIL = "That did not save. Check your connection and try again.";

export function ProjectPlan({ video, onSaved, onScript }: { video: Planned; onSaved: (v: Video) => void; onScript?: (id: string, filmed: boolean) => void }) {
  const [open, setOpen] = useState(() => { const p = phaseOf(video); return p === "plan" || p === "capture"; });
  const waiting = held(video.id).length;
  return <details className="more pp" id="plan" open={open} onToggle={e => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }}>
    <summary>Plan and filming{video.scriptId ? "" : " · No script"}{!open && waiting ? " · Ticks not saved yet" : ""}</summary>
    {open ? <Inside video={video} onSaved={onSaved} onScript={onScript} /> : null}
  </details>;
}

function Inside({ video, onSaved, onScript }: { video: Planned; onSaved: (v: Video) => void; onScript?: (id: string, filmed: boolean) => void }) {
  const sid = String(video.scriptId || "");
  const [scripts, setScripts] = useState<Script[] | null>(null), [videos, setVideos] = useState<Doc[]>([]), [err, setErr] = useState(false), [tries, setTries] = useState(0);
  const [pick, setPick] = useState(""), [busy, setBusy] = useState(false), [warn, setWarn] = useState(""), [read, setRead] = useState(false);
  const [undo, setUndo] = useState<{ label: string; run: () => Promise<Record<string, unknown>> } | null>(null);
  useEffect(() => { let live = true; setErr(false); Promise.all([loadCollection("scripts"), loadCollection("videos").catch(() => [])]).then(([s, v]) => { if (live) { setScripts(s as Script[]); setVideos(v); } }, () => { if (live) setErr(true); }); return () => { live = false; }; }, [tries]);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 30000); return () => clearTimeout(t); }, [undo]);

  async function put(patch: () => Promise<Record<string, unknown>>, label = "", back?: () => Promise<Record<string, unknown>>) {
    if (busy) return false; setBusy(true); setWarn("");
    try { onSaved(await saveVideo(video.id, await patch())); setUndo(back ? { label, run: back } : null); return true; } catch { setWarn(FAIL); return false; } finally { setBusy(false); }
  }
  const link = (id: string) => put(async () => ({ scriptId: id }), id ? "Script linked." : "Script unlinked. The script itself is unchanged.", async () => ({ scriptId: sid }));
  const refs = async () => { const d = await loadDoc("videos", video.id); if (!d) throw new Error("gone"); return d.references; };
  const s = scripts?.find(x => x.id === sid), choices = (scripts || []).filter(x => x.status !== "skipped").sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

  return <div className="pp-in">
    {warn ? <p className="warn" role="alert">{warn}</p> : null}
    {undo ? <p className="say" role="status">{undo.label} <button className="link" disabled={busy} onClick={() => void put(undo.run)}>Undo</button></p> : null}
    {err ? <p className="warn" role="alert">Your scripts did not load. <button className="link" onClick={() => setTries(n => n + 1)}>Try again</button></p> : !scripts ? <p className="meta" role="status">Loading the script…</p>
      : !sid ? <div className="pp-link">
        <label className="field">Link a script<select value={pick} disabled={busy} onChange={e => setPick(e.target.value)}><option value="">Choose a script</option>
          {choices.map(x => { const v = videoFor(videos.filter(y => y.id !== video.id), x.id); return <option key={x.id} value={x.id}>{String(x.title || "Untitled script").slice(0, 60) + (v ? " (has another video)" : "")}</option>; })}</select></label>
        <button className="btn ghost" disabled={busy || !pick} onClick={() => void link(pick).then(ok => { if (ok) setPick(""); })}>{busy ? "Saving…" : "Link it"}</button>
        {video.directorPlan ? <p className="meta">The cuts you have don't change. The AI Director reads the script only when it plans a video.</p> : null}
      </div>
      : !s ? <><p className="meta">The script linked here is no longer in the Lab.</p><button className="btn ghost" disabled={busy} onClick={() => void link("")}>Unlink it</button></>
      : <>
        <div className="pp-top"><h3>{String(s.title || "Untitled script")}</h3><div className="chips">
          {onScript ? <button className="chip" onClick={() => onScript(s.id, s.status === "filmed")}>Open the script</button> : null}
          <button className="chip" onClick={() => setRead(true)}>Teleprompter</button>
          <button className="chip" disabled={busy} onClick={() => void link("")}>Unlink</button></div></div>
        {s.recheck || s.gate?.verdict === "FIX" ? <p className="meta">This script still needs a safety check.</p> : null}
        <Scenes s={s} video={video} onSaved={onSaved} />
        <Shoot s={s} />
      </>}
    <References video={video} busy={busy} add={r => put(async () => ({ references: addReference(await refs(), r) }))}
      drop={r => void put(async () => ({ references: dropReference(await refs(), r) }), "Reference removed.", async () => ({ references: addReference(await refs(), r) }))} />
    {read && s ? createPortal(<Teleprompter list={[s]} onClose={() => setRead(false)} />, document.querySelector("main.shell") || document.body) : null}
  </div>;
}

/** What to say, line by line, with what was planned for it and a tick when it's filmed. */
function Scenes({ s, video, onSaved }: { s: Script; video: Planned; onSaved: (v: Video) => void }) {
  const lines = allLines(s), scenes = scenesOf(s).filter(x => norm(x.text)), { by } = attach(s.sceneNotes, lines), shots = placeShots(s, scenes);
  const [taps, setTaps] = useState(() => held(video.id)), [state, setState] = useState<"" | "saving" | "kept" | "lost">("");
  const live = useRef(taps), running = useRef(false), saved = useRef(onSaved); saved.current = onSaved;
  const keep = (l: Toggle[]) => { live.current = l; setTaps(l); return hold(video.id, l); };
  // One save at a time, each on a fresh copy of the card. A shoot can have no signal, so ticks wait on this phone until they are saved.
  async function flush() {
    if (running.current || !live.current.length) return; running.current = true; setState("saving");
    try {
      while (live.current.length) {
        const now = live.current, doc = await loadDoc("videos", video.id); if (!doc) throw new Error("gone");
        saved.current(await saveVideo(video.id, { filmedScenes: applyTaps(doc.filmedScenes, now) })); keep(live.current.slice(now.length));
      }
      setState("");
    } catch { setState(hold(video.id, live.current) ? "kept" : "lost"); }
    running.current = false;
  }
  useEffect(() => { void flush(); const on = () => void flush(); addEventListener("online", on); return () => removeEventListener("online", on); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ticks = applyTaps(video.filmedScenes, taps), marks = filmedLines(ticks, lines), done = scenes.filter(x => marks.get(x.li)?.state === "filmed").length, secs = totalSecs(scenes);
  if (!scenes.length) return <p className="meta">This script has no words yet.</p>;
  return <section aria-labelledby="pp-scenes">
    <div className="pp-count"><h4 id="pp-scenes">Scenes</h4><b role="status">{done} of {scenes.length} filmed</b></div>
    <p className="meta">Your own checklist. It doesn't check the footage.{secs ? ` About ${secs} s out loud, estimated from the word count.` : ""}</p>
    {state === "kept" ? <p className="warn" role="alert">Your last ticks are kept on this phone, not in the Lab yet. <button className="link" onClick={() => void flush()}>Save them now</button></p>
      : state === "lost" ? <p className="warn" role="alert">Your last ticks did not save. Keep this page open. <button className="link" onClick={() => void flush()}>Try again</button></p> : null}
    <ol className="pp-scenes">{scenes.map((x, i) => { const m = marks.get(x.li)?.state, n = by.get(x.li), plan = [n?.place && "Place: " + n.place, n?.angle && "Angle: " + n.angle, n?.graphic && "On screen: " + n.graphic, n?.interrupt && "Change: " + n.interrupt].filter(Boolean) as string[];
      return <li key={x.li} className={m === "filmed" ? "on" : ""}>
        <label><input type="checkbox" checked={m === "filmed"} onChange={e => { keep([...live.current, ...tap(ticks, lines, x.li, e.target.checked)]); void flush(); }} /><span><b>{x.label}</b><small>about {x.secs} s</small></span><span className="pp-tick">{m === "filmed" ? "Filmed" : "Not filmed"}</span></label>
        <p>{x.text}</p>
        {m === "changed" ? <p className="meta">The words changed after you ticked this one.</p> : null}
        {plan.length || shots.by.get(i) ? <ul className="pp-shots">{plan.map(t => <li key={t}>{t}</li>)}{(shots.by.get(i) || []).map((y, j) => <li key={"s" + j}>{shotText(y)}</li>)}</ul> : null}
      </li>; })}</ol>
    {shots.loose.length ? <><h4>Other shots</h4><ul className="pp-shots">{shots.loose.map((y, j) => <li key={j}>{shotText(y)}</li>)}</ul></> : null}
  </section>;
}
const shotText = (x: Shot) => "Shot: " + [x.what, x.where].map(t => String(t || "").trim().replace(/[.,;]+$/, "")).filter(Boolean).join(", ");

function Shoot({ s }: { s: Script }) {
  const gather = (s.plan as { gather?: unknown[] } | undefined)?.gather, move = String(s.filmHook || "");
  const rows: [string, string][] = [["Location", s.setup || setupOf(s) !== "Any spot" ? setupOf(s) : ""], ...SHOOT.map(([k, l]) => [l, plainStart(s, k).trim()] as [string, string]),
    ["First second", move && FILMHOW[move] ? `${FILMHOOKS.find(f => f[0] === move)?.[1]}. ${FILMHOW[move]}` : ""], ["Bring", Array.isArray(gather) ? gather.map(String).join(", ") : ""]];
  const full = rows.filter(r => r[1]);
  return <section><h4>Shoot plan</h4>{full.length ? <dl className="facts pp-facts">{full.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <p className="meta">Nothing planned yet. Fill it in under Shoot in the script.</p>}</section>;
}

function References({ video, busy, add, drop }: { video: Planned; busy: boolean; add: (r: Reference) => Promise<boolean>; drop: (r: Reference) => void }) {
  const [on, setOn] = useState(false), [link, setLink] = useState(""), [note, setNote] = useState(""), [err, setErr] = useState(""), list = referencesOf(video.references);
  async function save(e: React.FormEvent) {
    e.preventDefault(); const r = makeReference(link, note); if (typeof r === "string") { setErr(r); return; }
    setErr(""); if (await add(r)) { setLink(""); setNote(""); setOn(false); }
  }
  return <section><h4>References</h4>
    {list.length ? <ul className="pp-refs">{list.map((r, i) => <li key={i}><div>{r.link ? <a href={r.link} target="_blank" rel="noopener noreferrer">{r.link.replace(/^https:\/\/(www\.)?/i, "").slice(0, 60)}</a> : null}{r.note ? <p>{r.note}</p> : null}</div>
      <button className="icon-btn" aria-label={"Remove reference " + (i + 1)} disabled={busy} onClick={() => drop(r.saved)}><Icon n="trash" size={20} /></button></li>)}</ul> : on ? null : <p className="meta">None yet.{footageIn(video) ? "" : " A link or a note to look at while you film."}</p>}
    {on ? <form className="sp-form" onSubmit={e => void save(e)}>
      <label className="field">Link<input inputMode="url" maxLength={300} value={link} placeholder="https://" autoComplete="off" onChange={e => setLink(e.target.value)} /></label>
      <label className="field">Note<textarea rows={2} maxLength={600} value={note} onChange={e => setNote(e.target.value)} /></label>
      <p className="meta">For you to look at. The AI Director doesn't read it.</p>{err ? <p className="warn" role="alert">{err}</p> : null}
      <div className="chips"><button className="btn" disabled={busy || (!link.trim() && !note.trim())}>Save</button><button type="button" className="btn ghost" onClick={() => { setOn(false); setErr(""); }}>Cancel</button></div>
    </form> : <button className="chip" onClick={() => setOn(true)}>Add a reference</button>}
  </section>;
}
