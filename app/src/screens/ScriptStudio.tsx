import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import "./scriptStudio.css";
import { recordGroups, type RecData } from "../lib/record";
import { ago } from "../lib/inbox";
import { loadNotes, sendNote, type Note } from "../lib/notes";
import { closerLines, FILMHOOKS, FILMHOW, hookList, okDate, scriptFormats, scriptText, setupOf, type Script } from "../lib/scripts";
import { allLines, attach, estimate, moveNote, placeShots, scenesOf, setNote, settle, stressParts, totalSecs, type NoteKey, type Shot } from "../lib/scenes.ts";
import { ASKS, askText, baseFor, formPatch, linesOfNotes, NEEDS, plainStart, typed, wordsStart, type EditKey, type Edits, type PlainKey } from "../lib/scriptForm.ts";
import { getDraft, putDraft, type Draft } from "../lib/scriptDrafts.ts";

// One opened script. The words, a storyboard of scenes, the shoot and the post, with one Save for everything typed.
// The buttons save exactly what they saved in the old card; typed text sends only the fields that changed.
export type SaveResult = "ok" | "fail" | { clash: string[] };
export type Part = "words" | "scenes" | "shoot" | "post";
const PARTS: [Part, string][] = [["words", "Words"], ["scenes", "Scenes"], ["shoot", "Shoot"], ["post", "Post"]];
const NAMES: Record<string, string> = { hook: "hook", hooks: "hooks", hookPick: "picked hook", body: "script", cta: "call to action", sceneNotes: "scene notes", shots: "shot list", title: "title", setup: "location", filming: "filming plan", cover: "cover headline", caption: "post caption",
  onScreenHook: "on-screen hook", keyFacts: "key facts", delivery: "delivery notes", stressWords: "words to stress", targetSec: "target length", cameraAngles: "camera angles", graphics: "on-screen graphics", interrupts: "pattern interrupts", editNotes: "editing notes" };
const about = (n: number) => n ? "about " + n + " s" : "no words yet";

export function ScriptStudio({ s, start = "words", onSet, onSave, onTrash, onCopy, onTp, made }: {
  s: Script; start?: Part; onSet: OnSet; onSave: (p: Record<string, unknown>, base: Record<string, unknown>, spoken: boolean) => Promise<SaveResult>;
  onTrash: () => Promise<void>; onCopy: () => Promise<void>; onTp: (s: Script, at?: number) => void; made: RecData | null;
}) {
  const filmed = s.status === "filmed", needsLook = s.gate?.verdict === "FIX" || !!s.gate?.fixes?.length;
  const [part, setPart] = useState<Part>(start);
  const [d, setD] = useState<Draft>(() => getDraft(s.id));
  const [held, setHeld] = useState(true);
  const live = useRef(d); live.current = d;
  const keep = (n: Draft) => { live.current = n; setD(n); setHeld(putDraft(s.id, n)); };
  const type = <K extends EditKey>(k: K, v: Edits[K]) => { const c = live.current; setMsg(""); setClash([]); keep({ ...c, ...typed(s, c, k, v, k === "sceneNotes" ? allLines(view) : undefined) }); };
  const [editing, setEditing] = useState(() => !filmed && ["hooks", "body", "cta", "title"].some(k => k in d.edits));
  const lock = useRef(false); // a second tap before the button greys out
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [clash, setClash] = useState<string[]>([]);
  const [armed, setArmed] = useState(""), [copying, setCopying] = useState(false);
  useEffect(() => { if (!armed) return; const t = window.setTimeout(() => setArmed(""), 6000); return () => window.clearTimeout(t); }, [armed]);

  const { patch, spoken, error } = formPatch(s, d.edits), dirty = !!error || Object.keys(patch).length > 0;
  // What the script reads like with the unsaved text in it: the scenes and the teleprompter use this.
  const view = { ...s, ...patch } as Script;
  // This browser would not keep the text, so ask before the page closes.
  useEffect(() => {
    if (!dirty || held) return;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", ask); return () => window.removeEventListener("beforeunload", ask);
  }, [dirty, held]);

  async function save(base = live.current.base) {
    if (error) { setMsg(error); return; }
    if (lock.current) return; lock.current = true;
    const sent = live.current.edits; setMsg(""); setClash([]); setBusy(true);
    const r = await onSave(patch, base, spoken); lock.current = false; setBusy(false);
    if (r === "ok") {
      // Anything typed while it was saving stays.
      const now = live.current, left = Object.fromEntries(Object.entries(now.edits).filter(([k, v]) => v !== sent[k as EditKey])) as Edits;
      const saved = { ...s, ...patch } as Script; let b = {}; for (const k of Object.keys(left)) b = baseFor(b, saved, k as EditKey);
      keep({ ...now, edits: left, base: b }); if (spoken && !Object.keys(left).length) setEditing(false);
    } else if (r === "fail") setMsg((spoken ? "Your edit did not save." : "That did not save.") + " Your text is still here. Check your connection and try again.");
    else setClash(r.clash);
  }
  const saveMine = () => { const b = { ...live.current.base }; clash.forEach(k => { b[k] = s[k] ?? null; }); keep({ ...live.current, base: b }); void save(b); };
  const takeTheirs = () => {
    const gone = new Set<string>(clash.flatMap(k => k === "hook" || k === "hooks" ? ["hooks"] : k === "body" || k === "cta" ? ["body", "cta"] : k === "sceneNotes" ? [k, "sceneLines"] : [k])), c = live.current;
    const b = { ...c.base }; clash.forEach(k => delete b[k]);
    keep({ ...c, edits: Object.fromEntries(Object.entries(c.edits).filter(([k]) => !gone.has(k))) as Edits, base: b }); setClash([]);
  };
  const discard = () => { if (armed !== "discard") { setArmed("discard"); return; } setArmed(""); setClash([]); setMsg(""); keep({ ...live.current, edits: {}, base: {} }); setEditing(false); };
  const plain = (k: PlainKey) => ({ value: d.edits[k] ?? plainStart(s, k), onChange: (v: string) => type(k, v) });
  const scenes = scenesOf(view), secs = totalSecs(scenes), target = Number(view.targetSec) || 0;
  const tp = (at?: number) => onTp(view, at);

  return <div className="script-body ss">
    <div className="ss-acts">
      <button className={"btn" + (s.approved || filmed ? "" : " ghost")} onClick={() => tp()}>Open teleprompter</button>
      <button className="btn ghost" aria-pressed={!!s.favorite} onClick={() => void onSet({ favorite: !s.favorite })}>{s.favorite ? "Favorited" : "Favorite"}</button>
      {filmed ? null : s.approved
        ? <button className="btn ghost" onClick={() => void onSet({ approved: false }, "Saved.")}>Approved. Undo</button>
        : <button className="btn" onClick={() => void onSet({ approved: true, approvedAt: new Date().toISOString() }, "Saved.")}>Approve</button>}
      {filmed ? <button className="btn ghost" onClick={() => void onSet({ status: "new" }, "Saved.")}>Not filmed yet</button>
        : <button className="btn ghost" onClick={() => void onSet({ status: "filmed" }, "Marked as filmed.")}>I filmed this</button>}
    </div>
    {s.recheck ? <p className="meta">You changed this script in the Lab. Don runs the safety check on it again on his next run.</p> : null}
    {needsLook ? <Gate s={s} /> : null}
    <div className="ss-tabs" role="group" aria-label="Parts of this script">{PARTS.map(([k, l]) =>
      <button key={k} aria-pressed={part === k} onClick={() => setPart(k)}>{l}</button>)}</div>

    {part === "words" ? <div className="ss-cols">
      <div className="ss-main">
        {editing && !filmed ? <EditWords s={s} edits={d.edits} type={type} title={plain("title")} onSetup={() => setEditing(false)} /> : <>
          <HookPick s={s} onSet={onSet} />
          <Field label="What you say"><div className="ss-read">{scriptText(view).map((p, i) => <p key={i}>{stressParts(p, view.stressWords).map((x, j) => x.on ? <strong key={j}>{x.t}</strong> : x.t)}</p>)}</div>
            <p className="meta">{secs ? "About " + secs + " seconds out loud. An estimate from the word count." : ""}{target && secs ? " Target " + target + "." : ""}</p></Field>
          {filmed ? null : <button className="btn ghost ss-left" aria-expanded={false} onClick={() => setEditing(true)}>Edit</button>}
        </>}
        {!filmed && s.prevText && typeof s.prevText === "object" && s.prevText.hook ? <button className="btn ghost wide" onClick={() => {
          const p = s.prevText!;
          void onSet({ hook: String(p.hook || ""), hooks: Array.isArray(p.hooks) ? p.hooks : [], body: Array.isArray(p.body) ? p.body : [], cta: String(p.cta || ""),
            onScreenHook: String(p.onScreenHook || ""), cover: String(p.cover || ""), prevText: null, recheck: false, regenAt: null }, "Saved.");
        }}>Undo the rewrite</button> : null}
        {s.hook3 && (s.hook3.see || s.hook3.read || s.hook3.hear) ? <Field label="Your hook in three parts"><dl className="facts">
          {(["See", "Read", "Hear"] as const).map(k => { const v = s.hook3?.[k.toLowerCase() as "see"]; return v ? <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div> : null; })}
        </dl></Field> : null}
        {needsLook ? null : <Gate s={s} />}
        <Grade s={s} />
      </div>
      <div className="ss-side">
        <Text label="Words to stress" hint="Separate them with commas. They stand out in the teleprompter." max={300} {...plain("stressWords")} />
        <Text label="Delivery notes" hint="How to say it. Pace, tone, where to pause." rows={2} {...plain("delivery")} />
        <Text label="Key facts" hint="The facts this script stands on. Not spoken." rows={3} {...plain("keyFacts")} />
        <Text label="Target length in seconds" num {...plain("targetSec")} />
        {s.angle ? <Field label="Why this angle"><p>{String(s.angle)}</p></Field> : null}
        <Personal s={s} onSet={onSet} typed={d.answers} keep={a => keep({ ...live.current, answers: a })} />
        <AskDon s={s} text={d.ask || ""} keep={t => keep({ ...live.current, ask: t || undefined })} />
      </div>
    </div> : null}

    {part === "scenes" ? <Scenes s={s} view={view} edits={d.edits} type={type} onTp={filmed && !scenes.length ? undefined : tp} secs={secs} target={target} filmed={filmed} /> : null}

    {part === "shoot" ? <div className="ss-grid">
      <Text label="Location" hint={s.setup ? "Film day groups scripts by this." : "Film day has this one under " + setupOf(s) + "."} max={60} {...plain("setup")} />
      <Text label="Camera angles" rows={2} {...plain("cameraAngles")} />
      <Text label="Props" hint={gather(s)} rows={2} {...plain("props")} />
      <Text label="Wardrobe" rows={2} {...plain("wardrobe")} />
      <Text label="Lighting" rows={2} {...plain("lighting")} />
      <Text label="Filming plan" rows={3} {...plain("filming")} />
      <Shots list={d.edits.shots || (Array.isArray(s.shots) ? s.shots : []) as Shot[]} onChange={l => type("shots", l)} />
      {filmed ? null : <FilmHook s={s} onSet={onSet} />}
    </div> : null}

    {part === "post" ? <div className="ss-grid">
      {filmed ? null : <PostDate s={s} onSet={onSet} />}
      <Text label="On-screen hook" hint={OWN} max={90} {...plain("onScreenHook")} />
      <Text label="Cover headline" hint={OWN} max={60} {...plain("cover")} />
      <Text label="Post caption" hint={OWN} max={2200} rows={5} {...plain("caption")} />
      <Text label="On-screen graphics" hint="For the whole video. Graphics for one line go in Scenes." rows={3} {...plain("graphics")} />
      <Text label="Pattern interrupts" hint="Changes that keep people watching: a cut, a new angle, a sound." rows={3} {...plain("interrupts")} />
      <Text label="Editing notes" rows={3} {...plain("editNotes")} />
      <Repurpose s={s} />
      <RecordBox s={s} made={made} />
    </div> : null}

    <div className="msg-actions ss-end">
      {filmed ? null : <button className="btn ghost" onClick={() => void onSet({ status: "skipped" }, "Script skipped.")}>Skip</button>}
      <button className="btn ghost" disabled={copying} onClick={async () => { if (lock.current) return; lock.current = true; setCopying(true); await onCopy(); lock.current = false; setCopying(false); }}>Duplicate</button>
      <button className="btn ghost" onClick={async () => { if (armed !== "trash") { setArmed("trash"); return; } setArmed(""); await onTrash(); }}>
        {armed === "trash" ? "Tap again to trash this script" : "Trash script"}</button>
    </div>

    {dirty ? <div className="ss-save" role="region" aria-label="Unsaved changes">
      {clash.length ? <div role="alert"><b>Someone changed this since you started typing.</b>
        <p>Changed: {[...new Set(clash.map(k => NAMES[k] || k))].join(", ")}. Nothing was saved over it.</p>
        <details><summary>See the saved version</summary>{clash.map(k => <p key={k}><small>{NAMES[k] || k}</small>{show(s[k])}</p>)}</details></div>
        : msg || error ? <p className="warn" role="alert">{msg || error}</p>
        : <p>{held ? "Not saved yet. Kept on this device." : "Not saved yet. This browser can't keep it, so save before you leave."}{spoken ? " Don rechecks the words after you save." : ""}</p>}
      <div className="msg-actions">{clash.length ? <>
        <button className="btn" disabled={busy} onClick={saveMine}>Save mine over it</button><button className="btn ghost" onClick={takeTheirs}>Keep theirs</button></> : <>
        <button className="btn" disabled={busy || !!error} onClick={() => void save()}>{busy ? "Saving" : spoken || error === NEEDS ? "Save my edit" : "Save"}</button>
        <button className="btn ghost" disabled={busy} onClick={discard}>{armed === "discard" ? "Tap again to discard" : "Discard"}</button></>}</div>
    </div> : null}
  </div>;
}

const OWN = "Changing this does not send the script back for a safety check.";
const gather = (s: Script) => { const g = (s.plan as { gather?: unknown[] } | undefined)?.gather; return Array.isArray(g) && g.length ? "From your filming plan: " + g.map(String).join(", ") + "." : undefined; };
const show = (v: unknown): string => Array.isArray(v) ? v.map(x => x && typeof x === "object" ? String((x as Shot).what ?? (x as { text?: string }).text ?? (x as { says?: string }).says ?? "") : String(x)).filter(Boolean).join("\n\n") || "Empty" : String(v ?? "") || "Empty";

function Text({ label, hint, value, onChange, rows, max = 2000, num }: { label: string; hint?: string; value: string; onChange: (v: string) => void; rows?: number; max?: number; num?: boolean }) {
  return <label className="field"><span className="label">{label}</span>
    {rows ? <textarea rows={rows} maxLength={max} value={value} onChange={e => onChange(e.target.value)} />
      : <input type="text" inputMode={num ? "numeric" : undefined} maxLength={num ? 3 : max} value={value} onChange={e => onChange(num ? e.target.value.replace(/\D/g, "") : e.target.value)} />}
    {hint ? <span className="meta">{hint}</span> : null}</label>;
}

/** The classic Edit, with every hook and the call to action in their own boxes. The save joins them back the classic way. */
function EditWords({ s, edits, type, title, onSetup }: { s: Script; edits: Edits; type: <K extends EditKey>(k: K, v: Edits[K]) => void; title: { value: string; onChange: (v: string) => void }; onSetup: () => void }) {
  const was = wordsStart(s), hooks = edits.hooks || was.hooks, types = hookList(s), pick = s.hookPick === "all" ? -1 : Number(s.hookPick) || 0;
  const put = (i: number, v: string) => type("hooks", hooks.map((h, j) => j === i ? v : h));
  return <div className="ss-edit">
    <Text label="Title" max={120} {...title} />
    {hooks.map((h, i) => <label key={i} className="field"><span className="label">{hooks.length > 1 ? "Hook " + (i + 1) : "Your hook"}{hooks.length > 1 && i === pick ? " (picked)" : ""}{types[i]?.type ? <small> {String(types[i].type)}</small> : null}</span>
      <textarea aria-label={hooks.length > 1 ? "Hook " + (i + 1) : "Your hook"} maxLength={300} rows={2} value={h} onChange={e => put(i, e.target.value)} /></label>)}
    {hooks.length < 3 ? <button className="btn ghost ss-left" onClick={() => type("hooks", [...hooks, ""])}>Add a hook</button> : null}
    <label className="field"><span className="label">Main script</span><span className="meta">Leave a blank line between parts. Each part is a scene.</span>
      <textarea className="ss-big" aria-label="Main script" maxLength={4000} rows={10} value={edits.body ?? was.body} onChange={e => type("body", e.target.value)} /></label>
    <label className="field"><span className="label">Call to action</span><span className="meta">Saved as the last part of the script.</span>
      <textarea aria-label="Call to action" maxLength={600} rows={2} value={edits.cta ?? was.cta} onChange={e => type("cta", e.target.value)} /></label>
    <button className="btn ghost ss-left" aria-expanded={true} onClick={onSetup}>Close edit</button>
  </div>;
}

const NOTE: [NoteKey, string][] = [["angle", "Camera angle"], ["place", "Location"], ["graphic", "On-screen graphic"], ["interrupt", "Pattern interrupt"]];
/** The storyboard: one card per spoken line, with its shots and notes. Notes follow their line when the words change. */
function Scenes({ s, view, edits, type, onTp, secs, target, filmed }: {
  s: Script; view: Script; edits: Edits; type: <K extends EditKey>(k: K, v: Edits[K]) => void; onTp?: (at?: number) => void; secs: number; target: number; filmed: boolean;
}) {
  const scenes = scenesOf(view), lines = allLines(view), notes = settle(edits.sceneNotes || s.sceneNotes, linesOfNotes(s, edits), lines), { by, loose } = attach(notes, lines), shots = placeShots(view, scenes);
  const was = wordsStart(s), parts = (edits.body ?? was.body).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const [open, setOpen] = useState<number | null>(null);
  const swap = (i: number, j: number) => { const p = parts.slice(); [p[i], p[j]] = [p[j], p[i]]; type("body", p.join("\n\n")); setOpen(null); };
  const shot = (x: Shot, i: number) => <li key={i}><Icon n="video" size={18} /><span>{String(x.what || "")}{x.where ? <span className="meta"> · {String(x.where)}</span> : null}</span></li>;
  return <div className="ss-board">
    <p className="meta">{scenes.length} {scenes.length === 1 ? "scene" : "scenes"}, about {secs} seconds{view.hookPick === "all" ? " with one hook" : ""}{target ? ", target " + target : ""}. Times are estimates from the word count.</p>
    {target && secs && Math.abs(secs - target) > Math.max(3, target * .15) ? <p className="say">{secs > target ? "Runs about " + (secs - target) + " seconds over your target." : "About " + (target - secs) + " seconds under your target."}</p> : null}
    <ol className="ss-scenes">{scenes.map((x, i) => { const n = by.get(x.li), on = open === i, id = "scene-" + s.id + "-" + i; return <li key={i}>
      <div className="ss-sh"><b>{x.label}</b><span>{about(x.secs)}</span></div>
      <p className="ss-says">{stressParts(x.text, view.stressWords).map((p, j) => p.on ? <strong key={j}>{p.t}</strong> : p.t)}</p>
      {shots.by.get(i) ? <ul className="ss-shots" aria-label="Shots">{shots.by.get(i)!.map(shot)}</ul> : null}
      {n && !on ? <dl className="ss-notes">{NOTE.map(([k, l]) => n[k] ? <div key={k}><dt>{l}</dt><dd>{String(n[k])}</dd></div> : null)}</dl> : null}
      {on ? <div className="ss-form" id={id}>{NOTE.map(([k, l]) => <Text key={k} label={l} max={200} value={String(n?.[k] || "")} onChange={v => type("sceneNotes", setNote(notes, lines, x.li, { [k]: v }))} />)}
        {!filmed && x.kind === "part" && parts.length > 1 && x.body != null && parts[x.body] === x.text ? <div className="msg-actions">
          <button className="btn ghost" disabled={!x.body} onClick={() => swap(x.body!, x.body! - 1)}>Move up</button>
          <button className="btn ghost" disabled={x.body >= parts.length - 1} onClick={() => swap(x.body!, x.body! + 1)}>Move down</button></div> : null}</div> : null}
      <div className="ss-row">
        <button aria-expanded={on} aria-controls={on ? id : undefined} aria-label={(on ? "Close notes for " : n ? "Edit notes for " : "Add notes to ") + x.label} onClick={() => setOpen(on ? null : i)}><Icon n={on ? "check" : n ? "edit" : "plus"} size={18} />{on ? "Done" : n ? "Edit notes" : "Add notes"}</button>
        {onTp ? <button aria-label={"Read from " + x.label} onClick={() => onTp(i)}><Icon n="play" size={18} />Read from here</button> : null}
      </div></li>; })}</ol>
    {shots.loose.length ? <Field label="Shots for the whole video"><ul className="ss-shots">{shots.loose.map(shot)}</ul></Field> : null}
    {loose.length ? <Field label="Notes whose line is gone"><p className="meta">These lines were changed or cut. Move each note to a scene, or remove it.</p>
      {loose.map((n, i) => <div key={i} className="ss-loose"><p>{String(n.says)}</p><p className="meta">{NOTE.filter(([k]) => n[k]).map(([k, l]) => l + ": " + String(n[k])).join(". ")}</p>
        <div className="msg-actions"><select aria-label={"Move note " + (i + 1) + " to a scene"} value="" onChange={e => { if (e.target.value) type("sceneNotes", moveNote(notes, lines, n, Number(e.target.value))); }}>
          <option value="">Move to a scene</option>{scenes.map(x => <option key={x.li} value={x.li}>{x.label}</option>)}</select>
          <button className="btn ghost" onClick={() => type("sceneNotes", notes.filter(m => m !== n))}>Remove</button></div></div>)}</Field> : null}
  </div>;
}

/** The shot list, `shots: [{what, where}]`. Anything else saved on a shot stays on it. */
function Shots({ list, onChange }: { list: Shot[]; onChange: (l: Shot[]) => void }) {
  const put = (i: number, p: Shot) => onChange(list.map((x, j) => j === i ? { ...x, ...p } : x));
  return <div className="field ss-wide"><span className="label">Shot list</span>
    {list.length ? <ol className="ss-shotlist">{list.map((x, i) => <li key={i}>
      <textarea aria-label={"Shot " + (i + 1)} rows={2} maxLength={400} placeholder="What the shot shows" value={String(x?.what || "")} onChange={e => put(i, { what: e.target.value })} />
      <input aria-label={"Where for shot " + (i + 1)} maxLength={120} placeholder="Where" value={String(x?.where || "")} onChange={e => put(i, { where: e.target.value })} />
      <button className="icon-btn" aria-label={"Remove shot " + (i + 1)} onClick={() => onChange(list.filter((_, j) => j !== i))}><Icon n="close" size={20} /></button></li>)}</ol> : <p className="meta">No shots yet.</p>}
    <button className="btn ghost ss-left" onClick={() => onChange([...list, { what: "", where: "" }])}>Add a shot</button>
  </div>;
}

/** Asks Don for another take with a normal team note, the same document "Tell your team" saves. Nothing is rewritten here. */
function AskDon({ s, text, keep }: { s: Script; text: string; keep: (t: string) => void }) {
  const [ask, setAsk] = useState("Rewrite"), [busy, setBusy] = useState(false), [say, setSay] = useState(""), [past, setPast] = useState<Note[]>([]), asked = useRef(false), lock = useRef(false);
  const look = () => { if (asked.current) return; asked.current = true; loadNotes().then(l => setPast(p => [...p, ...l.filter(n => String(n.text || "").includes("(" + s.id + ")"))].slice(0, 3)), () => { asked.current = false; }); };
  const tone = ask === "Change tone";
  async function send() {
    if (tone && !text.trim()) { setSay("Say which tone you want."); return; }
    if (lock.current) return; lock.current = true; setBusy(true);
    try { const n = await sendNote("don", askText(s, ask, tone ? "Tone: " + text.trim() : text)); setPast(l => [n, ...l].slice(0, 3)); keep(""); setSay("Sent to Don."); }
    catch { setSay("That did not send. Check your connection and try again."); }
    lock.current = false; setBusy(false);
  }
  return <details className="opt" onToggle={e => { if (e.currentTarget.open) look(); }}>
    <summary>Ask Don for another take</summary>
    <p className="meta">This sends Don a note with the script's name. Don reads it at the start of the next run. Nothing is rewritten on the spot.</p>
    <div className="ss-asks" role="group" aria-label="What you want">{ASKS.map(([l]) => <button key={l} className="chip" aria-pressed={ask === l} onClick={() => { setAsk(l); setSay(""); }}>{l}</button>)}</div>
    <label className="field"><span className="meta">{tone ? "Which tone" : "Anything Don should know (optional)"}</span>
      <textarea rows={2} maxLength={400} value={text} placeholder={tone ? "Calmer, like talking to a friend" : "Get to the point faster"} onChange={e => { setSay(""); keep(e.target.value); }} /></label>
    <button className="btn ghost ss-left" disabled={busy} onClick={() => void send()}>Send to Don</button>
    {say ? <p role="status">{say}</p> : null}
    {past.map(n => <p key={n.id} className="meta">{ago(n.at)}: {String(n.text || "").replace(/^Script ".*?" \([^)]*\): /, "")} {n.reply ? "Reply: " + String(n.reply) : n.seenBy && Object.keys(n.seenBy).length ? "Seen." : "Not seen yet."}</p>)}
  </details>;
}

export type OnSet = (p: Record<string, unknown>, label?: string, fail?: string) => Promise<boolean>;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="field"><span className="label">{label}</span>{children}</div>;
}

function Gate({ s }: { s: Script }) {
  const g = s.gate; if (!g || typeof g !== "object") return null;
  const fx = Array.isArray(g.fixes) ? g.fixes : [];
  return <Field label="Safety check">
    <p className={g.verdict === "FIX" ? "warn" : ""}>{g.verdict === "FIX" ? "Needs a look before you film or post." : "Passed. No risky promises or unverified claims found."}</p>
    {fx.length ? <ul>{fx.map((f, i) => <li key={i}>{String(f)}</li>)}</ul> : null}
  </Field>;
}

function Grade({ s }: { s: Script }) {
  const g = s.grade && typeof s.grade === "object" ? s.grade : null;
  const ck = (Array.isArray(s.check) ? s.check : []).filter(x => x && x.item).slice(0, 8);
  const n = g ? Number(g.score) : NaN, has = n >= 1 && n <= 10;
  if (!has && !ck.length) return null;
  return <Field label="Script score and checklist">
    {has ? <p><b>{Math.round(n)} out of 10</b></p> : null}
    {g?.strong ? <p>Strongest part: {String(g.strong)}</p> : null}
    {g?.weak ? <p>Weakest line: {String(g.weak)}</p> : null}
    {g?.rewrite ? <p>Try instead: {String(g.rewrite)}</p> : null}
    {ck.length ? <ul>{ck.map((x, i) => <li key={i} className={x.ok === false ? "warn" : ""}>{(x.ok === false ? "Fix: " : "Passed: ") + String(x.item) + (x.note ? ". " + String(x.note) : "")}</li>)}</ul> : null}
    <p className="meta">Don grades the writing before you film. It is his read, not a promise about views.</p>
  </Field>;
}

function HookPick({ s, onSet }: { s: Script; onSet: OnSet }) {
  const hs = hookList(s); if (hs.length < 2) return null;
  const cur = s.hookPick == null ? "0" : String(s.hookPick);
  return <Field label="Pick your hook"><div className="hookpick">
    {hs.map((x, i) => <button key={i} className="cut" aria-pressed={cur === String(i)} onClick={() => void onSet({ hookPick: String(i) })}>
      {x.type ? <small>{String(x.type)}</small> : null}{String(x.text)}</button>)}
    <button className="cut" aria-pressed={cur === "all"} onClick={() => void onSet({ hookPick: "all" })}>
      <small>Strongest test</small>Film all {hs.length}. Each version opens with a different one.</button>
  </div></Field>;
}

/** Classic dateField: your plan for the content calendar, not a schedule. Saves {postDate} ("" clears it). */
function PostDate({ s, onSet }: { s: Script; onSet: OnSet }) {
  const [v, setV] = useState(okDate(s.postDate) ? s.postDate : "");
  useEffect(() => setV(okDate(s.postDate) ? s.postDate : ""), [s.postDate]);
  const id = "pd-s-" + s.id;
  return <div className="field">
    <label className="label" htmlFor={id}>Planned post date</label>
    <input id={id} type="date" value={v} onChange={e => { const d = e.target.value; setV(d); if (d === "" || okDate(d)) void onSet({ postDate: d }); }} />
    <p className="meta">Shows on your content calendar under Projects, Calendar. It is your plan, not a schedule: nothing posts from this date.</p>
  </div>;
}

/** Classic "Visual hook to film": writes {filmHook}; "Use it" copies Don's filmHookPick.id. */
function FilmHook({ s, onSet }: { s: Script; onSet: OnSet }) {
  const cur = String(s.filmHook || ""), pick = s.filmHookPick && typeof s.filmHookPick === "object" ? s.filmHookPick as { id?: string; why?: string } : null;
  const pickId = pick && FILMHOW[String(pick.id)] ? String(pick.id) : "", usingPick = pickId !== "" && cur === pickId;
  const ends = closerLines(s);
  return <Field label="Visual hook to film">
    <div className="hookpick filmhook" role="group" aria-label="Visual hook to film">
      {FILMHOOKS.map(([k, name]) => <button key={k || "none"} className="cut" aria-pressed={cur === k} onClick={() => void onSet({ filmHook: k })}>{name}</button>)}
    </div>
    {cur && FILMHOW[cur] ? <p>{FILMHOW[cur]}</p> : <p className="meta">A move you do on camera in the first second. Optional, but filmed hooks beat edited ones.</p>}
    {ends.length ? <div className="sug ok"><b>How to end this one</b>{ends.map((l, i) => <span key={i} className="meta">{l}</span>)}
      <span className="meta">These are suggestions. The opinion has to be what you really think.</span></div> : null}
    {pickId ? <div className={"sug" + (usingPick ? " ok" : "")}>
      <b>{(usingPick ? "You're using Don's pick: " : "Don suggests: ") + (FILMHOOKS.find(f => f[0] === pickId) || ["", ""])[1]}</b>
      {pick?.why ? <span className="meta">{String(pick.why)}</span> : null}
      {usingPick ? null : <div className="msg-actions"><button className="btn" onClick={() => void onSet({ filmHook: pickId })}>Use it</button></div>}
    </div> : null}
  </Field>;
}

/** Classic qSection: Don's questions; saves {answers: {0: "...", ...}, answeredAt}. Optional. */
function Personal({ s, onSet, typed, keep }: { s: Script; onSet: OnSet; typed?: string[]; keep: (v?: string[]) => void }) {
  const qs = (Array.isArray(s.questions) ? s.questions : []) as unknown[];
  const had = s.answers && typeof s.answers === "object" ? s.answers as Record<string, unknown> : {};
  const vals = qs.map((_, i) => typed?.[i] ?? String(had[i] || ""));
  const [busy, setBusy] = useState(false), [saved, setSaved] = useState(false), [wasOpen] = useState(!!typed);
  if (!qs.length) return null;
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const out: Record<string, string> = {}; vals.forEach((v, i) => { out[i] = v.trim(); });
    const ok = await onSet({ answers: out, answeredAt: new Date().toISOString() }, undefined, "Your answers did not save. Check your connection and try again.");
    setBusy(false); setSaved(ok); if (ok) keep();
  }
  return <details className="opt" open={wasOpen || undefined}>
    <summary>Make it more personal (optional)</summary>
    <p className="meta">This script is ready as it is. Answer only if you want your own details in it. Don rewrites it with them on his next run.</p>
    <form className="field msg-form" onSubmit={save}>
      <span className="label">Your own details</span>
      {qs.map((q, i) => <label key={i} className="field"><span>{String(q)}</span>
        <textarea maxLength={600} placeholder="Your real answer. Leave blank to skip." value={vals[i] || ""}
          onChange={e => { const t = e.target.value; setSaved(false); keep(vals.map((x, j) => j === i ? t : x)); }} /></label>)}
      <button className="btn ghost" type="submit" disabled={busy}>{saved ? "Saved. Don uses these on his next run" : "Save my answers"}</button>
    </form>
  </details>;
}

/** Classic repurposeSection: copy the script as a caption or a carousel outline. Reads only. */
function Repurpose({ s }: { s: Script }) {
  const formats = scriptFormats(s);
  const [i, setI] = useState(0), [msg, setMsg] = useState("");
  if (!formats.length) return null;
  const cur = formats[Math.min(i, formats.length - 1)];
  async function copy() {
    try { await navigator.clipboard.writeText(cur[1]); setMsg("Copied."); } catch { setMsg("Copy did not work here. Press and hold the text to copy it."); }
  }
  return <details className="opt">
    <summary>Repurpose this script</summary>
    <select aria-label="Content format" value={String(i)} onChange={e => { setI(Number(e.target.value)); setMsg(""); }}>
      {formats.map((f, j) => <option key={j} value={String(j)}>{f[0]}</option>)}</select>
    <textarea className="edit-body" readOnly rows={6} aria-label="Formatted script" value={cur[1]} />
    <div className="msg-actions"><button className="btn ghost" onClick={() => void copy()}>Copy {cur[0].toLowerCase()}</button></div>
    {msg ? <p className="meta" role="status">{msg}</p> : null}
  </details>;
}

/** Classic recordBox: "Everything about this video", from the script, its video, idea, carousel and the posting calendar. Reads only. */
function RecordBox({ s, made }: { s: Script; made: RecData | null }) {
  if (!made) return null;
  const groups = recordGroups(s, made); if (!groups) return null;
  return <details className="opt recd">
    <summary>Everything about this video</summary>
    {groups.map(g => <div key={g.title} className="rec">
      <h3>{g.title}</h3>
      {g.rows.length ? <dl className="kv">{g.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
      {g.script ? <details className="opt"><summary>Read the script</summary>{g.script.map((p, i) => <p key={i}>{p}</p>)}</details> : null}
      {g.note ? <p className="meta">{g.note}</p> : null}
    </div>)}
  </details>;
}
