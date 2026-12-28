import { NO_TOPIC, topicOf } from "../lib/scriptTopics.ts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import "./scriptStudio.css";
import { recordGroups, type RecData } from "../lib/record";
import { ago } from "../lib/inbox";
import { aiIsOlder, autoNote, forBoard, isAuto, marksOf, notesKey } from "../lib/scriptAuto.ts";
import { loadNotes, sendNote, type Note } from "../lib/notes";
import { closerLines, FILMHOOKS, FILMHOW, hookList, okDate, scriptFormats, type Script } from "../lib/scripts";
import { allLines, attach, estimate, moveNote, placeShots, scenesOf, setNote, settle, stressParts, totalSecs, type NoteKey, type Shot } from "../lib/scenes.ts";
import { ASKS, askText, baseFor, formPatch, linesOfNotes, NEEDS, paidWaits, plainStart, settled, typed, typedPatch, wordsStart, type EditKey, type Edits, type PlainKey } from "../lib/scriptForm.ts";
import { cueText, docOf, draftDoc, pageOf, readPage, SECTIONS, withCues, type Cue } from "../lib/scriptDoc.ts";
import { draftScript, sectionScript } from "../lib/labDocs";
import { getDraft, putDraft, type Draft } from "../lib/scriptDrafts.ts";

// One opened script. The words, a storyboard of scenes, the shoot and the post, with one Save for everything typed.
// The buttons save exactly what they saved in the old card; typed text sends only the fields that changed.
// `s` already has the Lab's own text in its blanks (lib/scriptAuto.ts), so that text is never an unsaved change.
export type SaveResult = "ok" | "fail" | { clash: string[] };
/** How a call to the AI ended. An empty `say` means its text did not save and waits with the typed text. */
export type AiResult = { say: string; bad?: boolean };
export const KEPT = "The AI text did not save. It is kept here. Tap Save to try again.";
export type Part = "words" | "scenes" | "shoot" | "post";
const PARTS: [Part, string][] = [["words", "Words"], ["scenes", "Scenes"], ["shoot", "Shoot"], ["post", "Post"]];
const NAMES: Record<string, string> = { hook: "hook", hooks: "hooks", hookPick: "picked hook", beats: "sections and cues", body: "script", cta: "call to action", sceneNotes: "scene notes", shots: "shot list", title: "title", setup: "location", filming: "filming plan", cover: "cover headline", caption: "post caption",
  onScreenHook: "on-screen hook", keyFacts: "key facts", delivery: "delivery notes", deliveryNotes: "delivery notes", props: "props", wardrobe: "wardrobe", lighting: "lighting", stressWords: "words to stress", targetSec: "target length", cameraAngles: "camera angles", graphics: "on-screen graphics", interrupts: "pattern interrupts", editNotes: "editing notes" };
const about = (n: number) => n ? "about " + n + " s" : "no words yet";

const draftOf = (s: Script): Draft => { const g = settled(s, getDraft(s.id)), { delivery, ...e } = g.edits; // typed when the box still showed the code
  return delivery != null && notesKey(s) === "deliveryNotes" && !e.deliveryNotes ? { ...g, edits: { ...e, deliveryNotes: delivery } } : g; };

export function ScriptStudio({ s, topics = [], start = "words", onSet, onSave, onTrash, onCopy, onTp, onAi, writing, ai, made }: {
  s: Script; /** Every topic in use, to pick from. */ topics?: string[]; start?: Part; onSet: OnSet; onSave: (p: Record<string, unknown>, base: Record<string, unknown>, spoken: boolean) => Promise<SaveResult>;
  onTrash: () => Promise<void>; onCopy: () => Promise<void>; onTp: (s: Script, at?: number) => void; made: RecData | null;
  onAi: () => void; writing: boolean; ai?: AiResult;
}) {
  const filmed = s.status === "filmed", dk = notesKey(s), marks = marksOf(s);
  const [part, setPart] = useState<Part>(start);
  const [d, setD] = useState<Draft>(() => draftOf(s));
  const [held, setHeld] = useState(true);
  const live = useRef(d); live.current = d;
  const keep = (n: Draft) => { live.current = n; setD(n); setHeld(putDraft(s.id, n)); };
  const type = <K extends EditKey>(k: K, v: Edits[K]) => { const c = live.current; setMsg(""); setClash([]); keep({ ...c, ...typed(s, c, k, v, k === "sceneNotes" ? allLines(view) : undefined) }); };
  const [editing, setEditing] = useState(() => !filmed && ["hooks", "body", "cta", "title"].some(k => k in d.edits));
  const blankOne = !s.hook && !hookList(s).length && !(Array.isArray(s.body) && s.body.length), [paging, setPaging] = useState(() => !filmed && ("doc" in d.edits || blankOne));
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
    const r = await onSave(typedPatch(s, sent).patch, base, spoken); lock.current = false; setBusy(false);
    if (r === "ok") {
      // Anything typed while it was saving stays.
      const now = live.current, left = Object.fromEntries(Object.entries(now.edits).filter(([k, v]) => v !== sent[k as EditKey])) as Edits;
      const saved = { ...s, ...patch } as Script; let b = {}; for (const k of Object.keys(left)) b = baseFor(b, saved, k as EditKey);
      keep({ ...now, edits: left, base: b }); if ((spoken || "doc" in sent) && !Object.keys(left).length) { setEditing(false); setPaging(false); }
    } else if (r === "fail") setMsg((spoken ? "Your edit did not save." : "That did not save.") + " Your text is still here. Check your connection and try again.");
    else setClash(r.clash);
  }
  const saveMine = () => { const b = { ...live.current.base }; clash.forEach(k => { b[k] = s[k] ?? null; }); keep({ ...live.current, base: b }); void save(b); };
  const takeTheirs = () => {
    const gone = new Set<string>(clash.flatMap(k => k === "beats" ? ["doc"] : k === "hook" || k === "hooks" ? ["hooks", "doc"] : k === "body" || k === "cta" ? ["body", "cta", "doc"] : k === "sceneNotes" ? [k, "sceneLines"] : [k])), c = live.current;
    const b = { ...c.base }; clash.forEach(k => delete b[k]);
    keep({ ...c, edits: Object.fromEntries(Object.entries(c.edits).filter(([k]) => !gone.has(k))) as Edits, base: b }); setClash([]);
  };
  const discard = () => { if (armed !== "discard") { setArmed("discard"); return; } setArmed(""); setClash([]); setMsg(""); keep({ ...live.current, edits: {}, base: {} }); setEditing(false); setPaging(false); };
  const plain = (k: PlainKey) => { const value = d.edits[k] ?? plainStart(s, k); return { value, onChange: (v: string) => type(k, v), auto: !!value && value === marks[k] }; };
  // AI text that did not save was put in the kept draft, maybe by a screen that is closed by now.
  useEffect(() => { if (ai?.bad && !ai.say) keep(draftOf(s)); }, [ai]); // eslint-disable-line react-hooks/exhaustive-deps
  const aiSay = writing ? "" : dirty && paidWaits(d.edits) ? KEPT : ai?.say || "", aiBad = aiSay === KEPT || !!ai?.bad;
  const aiNote = aiSay ? <p className={aiBad ? "warn" : "say"} role={aiBad ? "alert" : "status"}>{aiSay}</p> : null;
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
    <div className="ss-tabs" role="group" aria-label="Parts of this script">{PARTS.map(([k, l]) =>
      <button key={k} aria-pressed={part === k} onClick={() => setPart(k)}>{l}</button>)}</div>
    {aiBad && part !== "shoot" ? aiNote : null}

    {part === "words" ? <div className="ss-cols">
      <div className="ss-main">
        {paging && !filmed ? <WritePage s={s} value={d.edits.doc ?? docOf(view)} title={plain("title")} onType={v => type("doc", v)} onDone={() => setPaging(false)} /> : editing && !filmed ? <EditWords s={s} edits={d.edits} type={type} title={plain("title")} onSetup={() => setEditing(false)} /> : <>
          <HookPick s={s} onSet={onSet} />
          <Field label="What you say"><ScriptPage s={view} />
            <p className="meta">{secs ? "About " + secs + " seconds out loud." : ""}{target && secs ? " Target " + target + "." : ""}</p></Field>
          {filmed ? null : <div className="ss-acts"><button className="btn" onClick={() => { setEditing(false); setPaging(true); }}>Write in sections</button>
            {"doc" in d.edits ? null : <button className="btn ghost ss-left" aria-expanded={false} onClick={() => setEditing(true)}>Edit</button>}</div>}
        </>}
        {!filmed && s.prevText && typeof s.prevText === "object" && s.prevText.hook ? <button className="btn ghost wide" onClick={() => {
          const p = s.prevText!;
          void onSet({ hook: String(p.hook || ""), hooks: Array.isArray(p.hooks) ? p.hooks : [], body: Array.isArray(p.body) ? p.body : [], cta: String(p.cta || ""),
            onScreenHook: String(p.onScreenHook || ""), cover: String(p.cover || ""), prevText: null, recheck: false, regenAt: null }, "Saved.");
        }}>Undo the rewrite</button> : null}
        {s.hook3 && (s.hook3.see || s.hook3.read || s.hook3.hear) ? <Field label="Your hook in three parts"><dl className="facts">
          {(["See", "Read", "Hear"] as const).map(k => { const v = s.hook3?.[k.toLowerCase() as "see"]; return v ? <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div> : null; })}
        </dl></Field> : null}
      </div>
      <div className="ss-side">
        {topics.length ? <label className="field"><span className="label">Topic</span><select value={topicOf(s) === NO_TOPIC ? "" : topicOf(s)} onChange={e => void onSet({ topic: e.target.value }, "Topic saved.")}>
          <option value="">{NO_TOPIC}</option>{topics.map(t => <option key={t} value={t}>{t}</option>)}</select></label> : null}
        <Text label="Words to stress" hint="Separate them with commas." max={300} {...plain("stressWords")} />
        <Text label="Delivery notes" rows={3} {...plain(dk)} />
        <Text label="Key facts" rows={3} {...plain("keyFacts")} />
        <Text label="Target length in seconds" num {...plain("targetSec")} />
        {s.angle ? <Field label="Why this angle"><p>{String(s.angle)}</p></Field> : null}
        <Personal s={s} onSet={onSet} typed={d.answers} keep={a => keep({ ...live.current, answers: a })} />
        <AskDon s={s} text={d.ask || ""} keep={t => keep({ ...live.current, ask: t || undefined })} />
      </div>
    </div> : null}

    {part === "scenes" ? <Scenes s={s} view={view} edits={d.edits} type={type} onTp={filmed && !scenes.length ? undefined : tp} secs={secs} target={target} filmed={filmed} /> : null}

    {part === "shoot" ? <div className="ss-grid">
      {filmed ? null : <div className="field ss-wide ss-ai"><button className="btn ghost ss-left" disabled={writing} onClick={onAi}>{writing ? "Writing" : "Write these with AI"}</button>
        <span className="meta">Uses your AI account. Covers Shoot and Post. Your own text stays.</span>
        {aiIsOlder(s) && !writing ? <span>Your words changed since the AI wrote these. Read them over.</span> : null}
        {aiNote}</div>}
      <Text label="Location" max={60} {...plain("setup")} />
      <Text label="Camera angles" rows={3} {...plain("cameraAngles")} />
      <Text label="Props" rows={2} {...plain("props")} />
      <Text label="Wardrobe" rows={2} {...plain("wardrobe")} />
      <Text label="Lighting" rows={2} {...plain("lighting")} />
      <Text label="Filming plan" rows={4} {...plain("filming")} />
      <Shots auto={!d.edits.shots && isAuto(s, "shots")} list={d.edits.shots || (Array.isArray(s.shots) ? s.shots : []) as Shot[]} onChange={l => type("shots", l)} />
      {filmed ? null : <FilmHook s={s} onSet={onSet} />}
    </div> : null}

    {part === "post" ? <div className="ss-grid">
      {!filmed && !writing && aiIsOlder(s) ? <p className="meta ss-wide">Your words changed since the AI wrote these. Read them over.</p> : null}
      {filmed ? null : <><PlanDate s={s} onSet={onSet} k="filmDate" label="Filming day" /><PlanDate s={s} onSet={onSet} k="postDate" label="Planned post date" note="Your plan only. Nothing posts from this date." /></>}
      <Text label="On-screen hook" max={90} {...plain("onScreenHook")} />
      <Text label="Cover headline" max={60} {...plain("cover")} />
      <Text label="Post caption" max={2200} rows={5} {...plain("caption")} />
      <Text label="On-screen graphics" rows={3} {...plain("graphics")} />
      <Text label="Pattern interrupts" rows={3} {...plain("interrupts")} />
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
        : <p>{held ? "Not saved yet. Kept on this device." : "Not saved yet. This browser can't keep it, so save before you leave."}</p>}
      <div className="msg-actions">{clash.length ? <>
        <button className="btn" disabled={busy} onClick={saveMine}>Save mine over it</button><button className="btn ghost" onClick={takeTheirs}>Keep theirs</button></> : <>
        <button className="btn" disabled={busy || !!error} onClick={() => void save()}>{busy ? "Saving" : spoken || error === NEEDS ? "Save my edit" : "Save"}</button>
        <button className="btn ghost" disabled={busy} onClick={discard}>{armed === "discard" ? "Tap again to discard" : "Discard"}</button></>}</div>
    </div> : null}
  </div>;
}

const show = (v: unknown): string => Array.isArray(v) ? v.map(x => x && typeof x === "object" ? String((x as Shot).what ?? (x as { text?: string }).text ?? (x as { says?: string }).says ?? "") : String(x)).filter(Boolean).join("\n\n") || "Empty" : String(v ?? "") || "Empty";

/** A box as tall as its text, so nothing written in it is hidden. */
function Area(p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const el = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const e = el.current; if (!e) return; const y = window.scrollY; e.style.height = "auto"; e.style.height = e.scrollHeight + 2 + "px"; if (window.scrollY !== y) window.scrollTo(0, y); }, [p.value]);
  return <textarea ref={el} {...p} />;
}
const Auto = () => <small className="ss-auto">Filled in for you</small>;
function Text({ label, hint, value, onChange, rows, max = 2000, num, auto }: { label: string; hint?: string; auto?: boolean; value: string; onChange: (v: string) => void; rows?: number; max?: number; num?: boolean }) {
  return <label className="field"><span className="label">{label}{auto ? <> <Auto /></> : null}</span>
    {rows ? <Area rows={rows} maxLength={max} value={value} onChange={e => onChange(e.target.value)} />
      : <input type="text" inputMode={num ? "numeric" : undefined} maxLength={num ? 3 : max} value={value} onChange={e => onChange(num ? e.target.value.replace(/\D/g, "") : e.target.value)} />}
    {hint ? <span className="meta">{hint}</span> : null}</label>;
}

const CUE = { section: "ss-sec", move: "ss-move", do: "ss-do" };
const Cues = ({ list }: { list: Cue[] }) => <>{list.map((c, i) => <p key={i} className={CUE[c.k]}>{c.k === "section" ? c.t : c.k === "do" ? "[" + c.t + "]" : cueText(c)}</p>)}</>;
/** The script as a page: section names, orange for where he goes, blue for what he does, then the words. */
function ScriptPage({ s }: { s: Script }) {
  const page = pageOf(s), any = page.some(x => [...x.cues, ...x.end].some(c => c.k !== "section"));
  return <><div className="ss-read">{page.map((x, i) => <div key={i} className="ss-beat"><Cues list={x.cues} />
    <p>{stressParts(x.line, s.stressWords).map((p, j) => p.on ? <strong key={j}>{p.t}</strong> : p.t)}</p><Cues list={x.end} /></div>)}</div>
    {any ? <p className="meta"><span className="ss-move">Orange</span> is where you go. <span className="ss-do">Blue</span> is what you do while you say it.</p> : null}</>;
}

/** One page to write on. The buttons put a section or a cue on its own line where the cursor is. */
function WritePage({ s, value, title, onType, onDone }: { s: Script; value: string; title: { value: string; onChange: (v: string) => void }; onType: (v: string) => void; onDone: () => void }) {
  const el = useRef<HTMLTextAreaElement>(null), now = useRef(value), [busy, setBusy] = useState(false), [say, setSay] = useState(""), lock = useRef(false), on = useRef(true); now.current = value;
  useEffect(() => { on.current = true; return () => { on.current = false; }; }, []);
  /** `back` is how far before the end of the new text the cursor goes. */
  function put(text: string, back = 0) {
    const e = el.current; if (!e) return; const at = e.selectionStart, v = e.value, a = v.slice(0, at), b = v.slice(at);
    const head = !a || a.endsWith("\n") ? "" : "\n", tail = !b || b.startsWith("\n") ? "" : "\n", spot = (a + head + text).length - back;
    onType(a + head + text + tail + b); requestAnimationFrame(() => { e.focus({ preventScroll: true }); e.setSelectionRange(spot, spot); });
  }
  /** A paid AI call, so only from its button and once per tap. */
  async function sort() {
    const page = readPage(now.current); if (!page.hook) { setSay("Write your first line, then tap this."); return; }
    if (lock.current) return; lock.current = true; setBusy(true); setSay("");
    try { const sent = now.current, r = await sectionScript(title.value, [page.hook, ...page.rest]); if (!on.current) return;
      if (now.current !== sent) setSay("You kept writing, so nothing was changed. Tap it again when you're done.");
      else { const next = withCues(s, sent, r.beats || []); if (next === sent) setSay("Your own cues are already on every line."); else { onType(next); setSay("Done. Your words are the same. Change any cue you don't like, then save."); } } }
    catch (e) { if (on.current) setSay(String((e as Error)?.message || "The AI did not answer.") + " Your script is unchanged."); }
    lock.current = false; if (on.current) setBusy(false);
  }
  const [idea, setIdea] = useState(""), [secs, setSecs] = useState(30), [check, setCheck] = useState<string[]>([]), empty = !readPage(value).hook;
  /** Also paid: one call per tap, and only onto a page with no words on it. */
  async function draft() {
    if (!idea.trim()) { setSay("Type your idea first."); return; }
    if (lock.current) return; lock.current = true; setBusy(true); setSay("");
    try { const r = await draftScript(idea.trim(), secs), doc = draftDoc(r.beats); if (!on.current) return;
      if (readPage(now.current).hook) setSay("You started writing, so the draft was not put over it.");
      else if (!doc) setSay("The AI's draft was empty. Try again.");
      else { onType(doc); if (r.title && ["", "New script", "New script (copy)"].includes(title.value.trim())) title.onChange(r.title); setCheck(Array.isArray(r.check) ? r.check : []); setSay("Here's a first draft. Change anything, then save."); } }
    catch (e) { if (on.current) setSay(String((e as Error)?.message || "The AI did not answer.") + " Nothing was changed."); }
    lock.current = false; if (on.current) setBusy(false);
  }
  const hold = { onPointerDown: (e: React.PointerEvent) => e.preventDefault() }; // the keyboard stays up
  return <div className="ss-edit">
    <Text label="Title" max={120} {...title} />
    {empty ? <div className="field ss-ai"><label className="field"><span className="label">Start from an idea</span><textarea rows={3} maxLength={1500} value={idea} placeholder="Why paying your card on the due date can still hurt your score" onChange={e => { setIdea(e.target.value); setSay(""); }} /></label>
      <div className="ss-put" role="group" aria-label="How long">{[15, 30, 60, 90].map(n => <button key={n} className="chip" aria-pressed={secs === n} onClick={() => setSecs(n)}>{n} sec</button>)}</div>
      <button className="btn ss-left" disabled={busy} onClick={() => void draft()}>{busy ? "Writing" : "Write a first draft"}</button><span className="meta">Uses your AI account. Or skip this and write below.</span>{say ? <p role="status">{say}</p> : null}</div> : null}
    {check.length ? <div className="sug" role="note"><b>Check these before you film</b>{check.map((x, i) => <span key={i} className="meta">{x}</span>)}</div> : null}
    <div className="field"><span className="label">Your script</span><span className="meta">Pick a section, then type what you say. Your first line is the hook. Text in [brackets] is never read out.</span>
      <div className="ss-put" role="group" aria-label="Add to the script">
        {SECTIONS.map(x => <button key={x} className="chip" {...hold} onClick={() => put(x.toUpperCase() + "\n")}>{x}</button>)}
        <button className="chip ss-move" {...hold} onClick={() => put("[]", 1)}>Where you go</button><button className="chip ss-do" {...hold} onClick={() => put("[do: ]", 1)}>What you do</button></div>
      <Area2 el={el} value={value} onType={onType} /></div>
    {empty ? null : <div className="field ss-ai"><button className="btn ghost ss-left" disabled={busy} onClick={() => void sort()}>{busy ? "Working" : "Add sections and cues for me"}</button>
      <span className="meta">Uses your AI account. Your words don't change.</span>{say ? <p role="status">{say}</p> : null}</div>}
    <button className="btn ghost ss-left" onClick={onDone}>See it in color</button>
  </div>;
}
function Area2({ el, value, onType }: { el: React.RefObject<HTMLTextAreaElement>; value: string; onType: (v: string) => void }) {
  useLayoutEffect(() => { const e = el.current; if (!e) return; const y = window.scrollY; e.style.height = "auto"; e.style.height = e.scrollHeight + 2 + "px"; if (window.scrollY !== y) window.scrollTo(0, y); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <textarea ref={el} className="ss-big" aria-label="Your script" maxLength={8000} value={value} onChange={e => onType(e.target.value)} />;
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
    <label className="field"><span className="label">Main script</span><span className="meta">Leave a blank line between parts.</span>
      <textarea className="ss-big" aria-label="Main script" maxLength={4000} rows={10} value={edits.body ?? was.body} onChange={e => type("body", e.target.value)} /></label>
    <label className="field"><span className="label">Call to action</span>
      <textarea aria-label="Call to action" maxLength={600} rows={2} value={edits.cta ?? was.cta} onChange={e => type("cta", e.target.value)} /></label>
    <button className="btn ghost ss-left" aria-expanded={true} onClick={onSetup}>Close edit</button>
  </div>;
}

const NOTE: [NoteKey, string][] = [["angle", "Camera angle"], ["place", "Location"], ["graphic", "On-screen graphic"], ["interrupt", "Pattern interrupt"]];
/** The storyboard: one card per spoken line, with its shots and notes. Notes follow their line when the words change. */
function Scenes({ s, view, edits, type, onTp, secs, target, filmed }: {
  s: Script; view: Script; edits: Edits; type: <K extends EditKey>(k: K, v: Edits[K]) => void; onTp?: (at?: number) => void; secs: number; target: number; filmed: boolean;
}) {
  const scenes = scenesOf(view), lines = allLines(view), notes = settle(edits.sceneNotes || s.sceneNotes, linesOfNotes(s, edits), lines), { by, loose: all } = attach(notes, lines), loose = all.filter(n => !autoNote(s, n)), shots = placeShots(forBoard(view), scenes);
  const was = wordsStart(s), parts = (edits.body ?? was.body).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const [open, setOpen] = useState<number | null>(null);
  const swap = (i: number, j: number) => { const p = parts.slice(); [p[i], p[j]] = [p[j], p[i]]; type("body", p.join("\n\n")); setOpen(null); };
  const shot = (x: Shot, i: number) => <li key={i}><Icon n="video" size={18} /><span>{String(x.what || "")}{x.where ? <span className="meta"> · {String(x.where)}</span> : null}</span></li>;
  return <div className="ss-board">
    <p className="meta">{scenes.length} {scenes.length === 1 ? "scene" : "scenes"}, about {secs} seconds{view.hookPick === "all" ? " with one hook" : ""}{target ? ", target " + target : ""}. Estimated from the word count.</p>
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
function Shots({ list, onChange, auto }: { auto: boolean; list: Shot[]; onChange: (l: Shot[]) => void }) {
  const put = (i: number, p: Shot) => onChange(list.map((x, j) => j === i ? { ...x, ...p } : x));
  return <div className="field ss-wide"><span className="label">Shot list{auto && list.length ? <> <Auto /></> : null}</span>
    {list.length ? <ol className="ss-shotlist">{list.map((x, i) => <li key={i}>
      <Area aria-label={"Shot " + (i + 1)} rows={2} maxLength={400} placeholder="What the shot shows" value={String(x?.what || "")} onChange={e => put(i, { what: e.target.value })} />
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
    <p className="meta">Don reads this at the start of the next run.</p>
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

/** Classic dateField: your plan for the calendar, not a schedule. Saves {postDate} or {filmDate} ("" clears it). */
function PlanDate({ s, onSet, k, label, note }: { s: Script; onSet: OnSet; k: "postDate" | "filmDate"; label: string; note?: string }) {
  const was = okDate(s[k]) ? String(s[k]) : "", [v, setV] = useState(was);
  useEffect(() => setV(was), [was]);
  const id = (k === "postDate" ? "pd-s-" : "fd-s-") + s.id;
  return <div className="field">
    <label className="label" htmlFor={id}>{label}</label>
    <input id={id} type="date" value={v} onChange={e => { const d = e.target.value; setV(d); if (d === "" || okDate(d)) void onSet({ [k]: d }); }} />
    {note ? <p className="meta">{note}</p> : null}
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
    {cur && FILMHOW[cur] ? <p>{FILMHOW[cur]}</p> : null}
    {ends.length ? <div className="sug ok"><b>How to end this one</b>{ends.map((l, i) => <span key={i} className="meta">{l}</span>)}</div> : null}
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
    <p className="meta">Don rewrites the script with your answers on his next run.</p>
    <form className="field msg-form" onSubmit={save}>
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
