import { WatchLink } from "./WatchLink";
import { SaveVideo } from "./SaveVideo";
import { storyName } from "../lib/saveFile";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { forget } from "../lib/cache";
import { dropStills } from "../lib/stills";
import { deleteVideoAndFiles, saveVideo, sendFeedback, type Patch, type Video } from "../lib/labDocs";
import { loadCollection, loadDoc, updateDoc, restoreDoc } from "../lib/studioDocs";
import { sb, SUPABASE_URL } from "../lib/supabase";
import {
  ASK, CBG, COLORS, CTEXT, HOOKFX, MIX, NOT_IN_RENDERS, VIS, VISUALS_MAX, activity, addWord, blobUrl, byHand, checklist, directed, coverPatch, coverStart,
  cutTotals, flipLine, followCheck, hexOf, mediaMap, isHttps, layName, layWhat, layouts, mmss, okDate, okId, parseTime, secName,
  snapPrev, sugEdits, sugLive, sugLoose, sugOf, sugState, sugTop, toggleVisual, visInfo, visName,
  styleLabel, type Card, type CoverEdit, type Style,
} from "../lib/videoCard";
import { loadBrands } from "../lib/brandStore";
import type { Brand } from "../lib/brands";
import { forBrand, putListBack } from "../lib/library";
import { addNote, dropNote, sameNote, type CutNote } from "../lib/project";

// The classic card's settings, moved into the Studio (index.html card(), colorSection … activitySection).
// Every button saves exactly what the classic one saves, through saveVideo (fresh read, top-level merge).

const Media = createContext<(id: string) => string>(blobUrl);
const PUB = SUPABASE_URL + "/storage/v1/object/public/reels/";

/** `onDecisions` goes to the Director's list on the project page. */
type Props = { video: Video; onSaved: (v: Video) => void; onDeleted?: (msg: string) => void; onDecisions?: () => void };

export function VideoSettings({ video, onSaved, onDeleted, onDecisions }: Props) {
  const v = video as unknown as Card;
  const map = useMemo(() => mediaMap(v, PUB), [v]);
  const media = (id: string) => map[id] || blobUrl(id);
  const [styles, setStyles] = useState<Style[]>([]);
  const [say, setSay] = useState("");
  const [undo, setUndo] = useState<null | { label: string; run: () => Promise<void> }>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    loadCollection("styles").then(list => setStyles(list.map(x => ({ id: x.id, name: x.name as string, what: x.what as string })))).catch(() => {});
  }, []);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  function offerUndo(label: string, run: () => Promise<void>) {
    clearTimeout(undoTimer.current);
    setUndo({ label, run });
    undoTimer.current = setTimeout(() => setUndo(null), 30000);
  }

  /** Classic save(v, patch): update, feedback, then Undo puts the old values back. */
  async function save(patch: Patch, done?: string, quiet = false, back?: Patch): Promise<boolean> {
    const prev = back || snapPrev(v, patch as Record<string, unknown>);
    try {
      const next = await saveVideo(v.id, patch);
      onSaved(next); setSay(done || "");
      if (!quiet) offerUndo(done || "Saved.", async () => { onSaved(await saveVideo(v.id, prev)); });
      return true;
    } catch { setSay("That change did not save. Check your connection and try again."); return false; }
  }

  const personal = v.source === "personal", posted = v.stage === "posted";
  const notes: CutNote[] = Array.isArray(v.notes) ? v.notes : [];
  const you = v.turn === "you" && v.stage !== "posted" && v.stage !== "dropped";
  const drafted = v.stage === "review" && v.draft && typeof v.draft === "object";
  const appliedMsg = drafted ? "Applied. Tap Redo the draft to see it." : "Applied to this video.";

  return <Media.Provider value={media}><details className="more vset" id={"vset-" + v.id}>
    <summary>Edit settings and notes</summary>
    {say ? <p className="say" role="status">{say}</p> : null}
    {undo ? <p className="say undo-row" role="status">{undo.label} <button className="link" onClick={async () => {
      const u = undo; setUndo(null); clearTimeout(undoTimer.current);
      try { await u.run(); setSay("Put back."); } catch { setSay("Undo did not save. Check your connection and try again."); }
    }}>Undo</button></p> : null}

    {v.projectType === "commercial" && (!personal || !!v.brandId) ? <MadeFor v={v} save={save} /> : null}
    <CutList v={v} setSay={setSay} />
    <SugNotes v={v} sec="cut" />
    <Storyboard v={v} setSay={setSay} />
    <Follow v={v} />
    {v.stage === "dropped" && !personal ? <Seg label="Show me a draft first" value={v.draftFirst ? "on" : "off"}
      options={[["on", "Yes, draft first"], ["off", "No, go straight to 3 versions"]]} onPick={c => void save({ draftFirst: c === "on" })} /> : null}
    {drafted ? <div className="field"><span className="label">Draft {Number(v.draft.n) || 1} of up to 3</span>
      <p className="para">This draft uses {String(v.draft.styleName || "your normal style")}{v.draft.fxName ? " with the " + String(v.draft.fxName) + " hook" : ""}. {directed(v) ? "Add notes" : "Change anything under Choose myself or add notes"}, then tap Redo the draft. Or tap Looks good and the Editor makes your three versions.</p></div> : null}
    <Suggestions v={v} styles={styles} save={save} applied={appliedMsg} />
    {!personal && !posted ? <Checklist v={v} styles={styles} /> : null}

    {directed(v) ? <Field label="Style and effects">
      <p className="meta">The AI Director made these versions. {v.directorPlan.catalog ? "Change the look, hook effect or graphics in its list, and that version renders again. To add a graphic, use Request changes." : "Its list shows what can be changed, and a changed version renders again."}</p>
      {onDecisions ? <button className="btn" onClick={onDecisions}>What the Director decided</button> : null}
    </Field> : <Mix v={v} styles={styles} save={save}>
      <Field id={"sec-color-" + v.id} label="Color for this edit">
        <Seg value={String(v.color || "")} options={COLORS} onPick={c => void save({ color: c })} />
        <SugBox v={v} sec="color" styles={styles} save={save} apply={() => save({ color: String(sugOf(v)!.color) }, appliedMsg)} />
      </Field>
      <StyleField v={v} styles={styles} save={save} applied={appliedMsg} />
      {!personal && !posted ? <HookField v={v} styles={styles} save={save} applied={appliedMsg} /> : null}
      {!personal && !posted ? <Visuals v={v} styles={styles} save={save} applied={appliedMsg} setSay={setSay} /> : null}
    </Mix>}
    {!personal && !posted ? <Field id={"sec-date-" + v.id} label="Planned post date">
      <input type="date" aria-label="Planned post date" value={okDate(v.postDate) ? v.postDate : ""}
        onChange={e => { const d = e.target.value; if (d === "" || okDate(d)) void save({ postDate: d }); }} />
      <p className="meta">Shows on your calendar. Nothing posts from this date.</p>
    </Field> : null}
    <Retest v={v} save={save} />
    <Covers v={v} save={save} />
    <CoverStudio v={v} save={save} setSay={setSay} />
    <SugNotes v={v} sec="cover" />
    <Stories v={v} />
    <SugNotes v={v} sec="stories" />
    {v.stage === "variants" || v.stage === "review" || v.stage === "posted" ? <WordFix setSay={setSay} /> : null}
    <SugNotes v={v} sec="caption" />
    <AudioCheck v={v} />

    <Notes v={v} notes={notes} save={save} setSay={setSay} />
    <Activity v={v} />

    <div className="actions">
      {you && drafted ? <button className="btn ghost" onClick={() => void save({ turn: "editor", redraft: new Date().toISOString() }, "Sent. The Editor makes a new draft with your changes on its next run.")}>Redo the draft with my changes</button> : null}
      {you && ASK[v.stage] ? <button className="btn primary" onClick={() => void save({ turn: "editor", approved: { [v.stage]: new Date().toISOString() } }, "Approved. It's back with the Editor.")}>{ASK[v.stage]}</button> : null}
      {you && !drafted && notes.some(n => !n.done) ? <button className="btn ghost" onClick={() => void save({ turn: "editor", fixRequested: new Date().toISOString() }, "Sent your notes to the Editor.")}>Send notes to the editor</button> : null}
      {isHttps(v.link) ? <WatchLink url={v.link}>{v.stage === "variants" ? "Open your versions" : "Watch it"}</WatchLink> : null}
    </div>
    <RemoveCard v={v} offerUndo={offerUndo} setSay={setSay} />
    {v.engineId || v.upload?.id ? <DeleteFiles v={v} setSay={setSay} onDeleted={onDeleted} /> : null}
  </details></Media.Provider>;
}

/** `back` is what Undo saves, for a patch that is a function of the fresh card. */
type Save = (patch: Patch, done?: string, quiet?: boolean, back?: Patch) => Promise<boolean>;

function Field({ id, label, children }: { id?: string; label: string; children: ReactNode }) {
  return <div className="field" id={id}><span className="label">{label}</span>{children}</div>;
}
function Seg({ label, value, options, onPick }: { label?: string; value: string; options: [string, string][]; onPick: (k: string) => void }) {
  const row = <div className="seg" role="group" aria-label={label || "Choose one"}>
    {options.map(([k, name]) => <button key={k} type="button" aria-pressed={value === k} className={value === k ? "chip on" : "chip"} onClick={() => onPick(k)}>{name}</button>)}
  </div>;
  return label ? <div className="field"><span className="label">{label}</span>{row}</div> : row;
}
function jump(id: string) {
  const el = document.getElementById(id), shut = el?.closest<HTMLDetailsElement>("details.mix"); if (shut) shut.open = true;
  el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

/** The Director mixes everything by itself; picking parts by hand stays possible, closed until wanted. */
function Mix({ v, styles, save, children }: { v: Card; styles: Style[]; save: Save; children: ReactNode }) {
  const { parts, back } = byHand(v);
  return <div className="field"><span className="label">Style: {styleLabel(v, styles)}</span>
    {parts.length ? <p className="meta">You chose the {parts.join(" and ")}. <button className="link" onClick={() => void save(back, "Back to the Director's mix.")}>Use {MIX}</button></p>
      : <p className="meta">The AI Director uses whatever fits this video.</p>}
    <details className="mix"><summary>Choose myself</summary><p className="meta">The Editor uses these. If the AI Director plans this video, it makes its own choices.</p>{children}</details></div>;
}

/** Who a commercial is for (`brandId`). None saved means AOB, as before. */
function MadeFor({ v, save }: { v: Card; save: Save }) {
  const [brands, setBrands] = useState<Brand[] | "bad" | null>(null), [tries, setTries] = useState(0), [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; setBrands(null); loadBrands().then(l => { if (live) setBrands(l); }, () => { if (live) setBrands("bad"); }); return () => { live = false; }; }, [tries]);
  const id = typeof v.brandId === "string" ? v.brandId : "", list = Array.isArray(brands) ? brands : [], here = list.some(b => b.id === (id || "aob"));
  async function pick(to: Brand) {
    let was: Record<string, unknown> = {}, now: Record<string, unknown> = {}, kept: string[] = []; setBusy(true);
    const change = (card: Record<string, unknown>) => { const r = forBrand(card, to, list); was = card; now = r.patch; kept = r.kept; return r.patch; };
    const back = (card: Record<string, unknown>) => ({ brandId: was.brandId ?? null, references: putListBack(card.references, was.references, now.references), notes: putListBack(card.notes, was.notes, now.notes) });
    forBrand(v, to, list).kept.forEach(k => kept.push(k));
    await save(change, `This commercial is for ${to.name} now.` + (kept.length ? ` You typed ${kept.length > 1 ? "these" : "this"} yourself, so ${kept.length > 1 ? "they" : "it"} stayed under References: ${kept.join(", ")}. Check ${kept.length > 1 ? "they fit" : "it fits"} ${to.name}.` : ""), false, back);
    setBusy(false);
  }
  return <Field id={"sec-client-" + v.id} label="Made for">
    {brands === "bad" ? <p className="warn" role="alert">Your brands didn't load, so this can't be changed right now. <button className="link" onClick={() => setTries(n => n + 1)}>Try again</button></p> : !brands ? <p className="meta" role="status">Loading your brands…</p> : <>
      <select aria-label="Who this commercial is made for" disabled={busy} value={here ? id || "aob" : ""} onChange={e => { const to = list.find(b => b.id === e.target.value); if (to) void pick(to); }}>
        {here ? null : <option value="">A brand that was removed</option>}{list.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <p className="meta">{here ? "" : "That brand is no longer saved, so the AI Director gets no brand words for this video. Pick who it is for. "}Versions already made stay as they are.</p></>}
  </Field>;
}

function Checklist({ v, styles }: { v: Card; styles: Style[] }) {
  const c = checklist(v, styles);
  return <Field label="Checklist for this video">
    <p className="meta">{sugOf(v) && !directed(v) ? (c.open ? c.open + (c.open === 1 ? " suggestion" : " suggestions") + " to look at. Tap a row to go to it." : "Every suggestion is answered.") : "Tap a row to change it."}</p>
    <ul className="vck">{c.rows.map(r => <li key={r.sec}><button type="button" className={r.isOpen ? "open" : ""}
      onClick={() => jump((r.sec === "hook" || r.sec === "word" ? "sec-hook-" : "sec-" + r.sec + "-") + v.id)}>
      <b>{r.label}: {r.value}</b>{r.status ? <span className="st">{r.status}</span> : null}</button></li>)}</ul>
    {c.loose ? <p className="meta">{c.loose} more edit {c.loose === 1 ? "idea" : "ideas"} in the Editor's picks above.</p> : null}
  </Field>;
}

function SugBox({ v, sec, styles, save, apply }: { v: Card; sec: string; styles: Style[]; save: Save; apply: () => Promise<boolean> }) {
  const st = sugState(v, styles).find(x => x.sec === sec), notes = sugLive(v) ? sugEdits(v, sec) : [];
  if (!st && !notes.length) return null;
  return <div className={"sug" + (st && !st.same && !st.kept ? "" : " ok")}>
    {st ? <b>{st.same ? "You're using the Editor's pick: " + st.name : (sugOf(v)?.by === "lab" ? "The AI suggests: " : "The Editor suggests: ") + st.name}</b> : null}
    {st && st.why && !st.same ? <span className="meta">{st.why}</span> : null}
    {st && !st.same ? <div className="actions">
      <button className="btn" onClick={() => void apply()}>Use it</button>
      {st.kept ? <span className="meta">You kept yours.</span> :
        <button className="btn ghost" onClick={() => void save({ sugKept: { ...(v.sugKept || {}), [sec]: true } })}>Keep mine</button>}
    </div> : null}
    {notes.length ? <><span className="meta">{st ? "Also for this part:" : "The Editor's ideas for this part:"}</span>
      <ul className="try">{notes.map((t, i) => <li key={i}>{t}</li>)}</ul></> : null}
  </div>;
}

function SugNotes({ v, sec }: { v: Card; sec: string }) {
  if (!sugLive(v) && !(sugOf(v) && v.stage === "variants")) return null;
  const n = sugEdits(v, sec); if (!n.length) return null;
  return <Field id={"sec-" + sec + "-" + v.id} label={secName(sec) + ": the Editor's ideas"}>
    <div className="sug ok"><ul className="try">{n.map((t, i) => <li key={i}>{t}</li>)}</ul>
      <span className="meta">Want one? Add it as a note below and send it.</span></div>
  </Field>;
}

function Suggestions({ v, styles, save, applied }: { v: Card; styles: Style[]; save: Save; applied: string }) {
  const g = sugOf(v); if (!g) return null;
  const picks = (Array.isArray(g.picks) ? g.picks : []).slice(0, 3), edits = sugLoose(v), miss: unknown[] = Array.isArray(g.missing) ? g.missing : [];
  if (!picks.length && !edits.length && !g.seen) return null;
  const can = v.stage !== "posted" && v.stage !== "variants";
  return <Field label={g.by === "ai-director" ? "AI Director recommendations" : g.by === "lab" ? "AI picks from your upload" : "The Editor's picks for this footage"}>
    {g.seen ? <p className="para">{String(g.seen)}</p> : null}
    {picks.map((k: any, i: number) => {
      const vis: string[] = (Array.isArray(k.visuals) ? k.visuals : []).filter((x: unknown) => typeof x === "string").slice(0, VISUALS_MAX);
      const lay = String(k.layout || ""), fx = String(k.hookFx || "");
      const same = String(v.layout || "full") === lay && String(v.hookFx || "") === fx;
      return <div className="pb" key={i}>
        <b>{i + 1}. {String(k.styleName || layName(lay, styles) || "Style")}{k.fxName ? " with " + String(k.fxName) : ""}</b>
        {k.why ? <span className="meta">{String(k.why)}</span> : null}
        {vis.length ? <span className="meta">Visuals: {vis.map(visName).join(", ")}</span> : null}
        {can && !directed(v) ? <button className={i === 0 && !same ? "btn" : "btn ghost"} disabled={same} onClick={() => {
          const p: Record<string, unknown> = {}; if (lay) p.layout = lay; p.hookFx = fx; if (k.color) p.color = k.color; if (vis.length) p.visuals = vis;
          void save(p, applied);
        }}>{same ? "In use" : "Use this pick"}</button> : null}
      </div>;
    })}
    {edits.length ? <><p className="label">Edit ideas</p><ul className="try">{edits.map((t, i) => <li key={i}>{t}</li>)}</ul></> : null}
    {miss.length ? <p className="meta">Next time, film: {miss.map(String).join(" ")}</p> : null}
    {can && edits.length ? <p className="meta">Want one of these edits? Add it as a note below and send it.</p> : null}
  </Field>;
}

function StyleField({ v, styles, save, applied }: { v: Card; styles: Style[]; save: Save; applied: string }) {
  const cur = String(v.layout || "full"), list = layouts(styles), g = sugOf(v), t = sugTop(v);
  const picks = sugLive(v) && g && Array.isArray(g.picks) ? g.picks.slice(1, 3).filter((k: any) => k && k.layout && String(k.layout) !== cur) : [];
  const w = layWhat(cur, styles);
  return <div className="field" id={"sec-style-" + v.id}>
    <label className="label" htmlFor={"st-" + v.id}>Style</label>
    <select id={"st-" + v.id} value={cur} onChange={e => void save({ layout: e.target.value })}>
      {list.map(([k, n]) => <option key={k} value={k}>{k === "full" ? MIX : n}</option>)}
      {!list.some(l => l[0] === cur) ? <option value={cur}>{cur}</option> : null}
    </select>
    {w && cur !== "full" ? <p className="meta">{w}</p> : null}
    <SugBox v={v} sec="style" styles={styles} save={save} apply={() => save({ layout: String(t!.layout) }, applied)} />
    {picks.length ? <div className="actions"><span className="meta">Runner-up picks:</span>
      {picks.map((k: any, i: number) => <button key={i} className="btn ghost" onClick={() => void save({ layout: String(k.layout) })}>{String(k.styleName || layName(String(k.layout), styles))}</button>)}
    </div> : null}
  </div>;
}

function HookField({ v, styles, save, applied }: { v: Card; styles: Style[]; save: Save; applied: string }) {
  const cur = String(v.hookFx || ""), hit = HOOKFX.find(f => f[0] === cur) || HOOKFX[0];
  const [word, setWord] = useState(String(v.hookWord || ""));
  useEffect(() => setWord(String(v.hookWord || "")), [v.hookWord]);
  const tp = sugTop(v), g = sugOf(v);
  return <div className="field" id={"sec-hook-" + v.id}>
    <span className="label">Hook effect, first 3 seconds</span>
    <div className="chips" role="group" aria-label="Hook effect">
      {HOOKFX.map(f => <button key={f[0]} type="button" className={cur === f[0] ? "chip on" : "chip"} aria-pressed={cur === f[0]}
        onClick={() => void save({ hookFx: f[0] })}>{f[0] ? f[1] : MIX}</button>)}
    </div>
    {cur ? <p className="meta">{hit[2]}</p> : null}
    <form className="addnote" onSubmit={e => { e.preventDefault(); void save({ hookWord: word.trim().slice(0, 24) }, "Saved. The Editor uses that word."); }}>
      <label className="fxword">Your big word (optional)<input maxLength={24} placeholder="Like DENIED or STOP" value={word} onChange={e => setWord(e.target.value)} /></label>
      <button className="btn ghost" type="submit">Save</button>
    </form>
    <SugBox v={v} sec="hook" styles={styles} save={save} apply={() => save({ hookFx: String(tp!.hookFx) }, applied)} />
    <SugBox v={v} sec="word" styles={styles} save={save} apply={() => save({ hookWord: String(g!.hookWord).slice(0, 24) }, applied)} />
  </div>;
}

function Visuals({ v, styles, save, applied, setSay }: { v: Card; styles: Style[]; save: Save; applied: string; setSay: (s: string) => void }) {
  const cur: string[] = Array.isArray(v.visuals) ? v.visuals.slice() : [];
  const [last, setLast] = useState("");
  const info = last ? visInfo(last) : null, tp = sugTop(v);
  return <div className="field vl" id={"sec-visuals-" + v.id}>
    <span className="label">Visuals for this edit{cur.length ? " (" + cur.length + " picked)" : ""}</span>
    {VIS.map(([group, items]) => <div key={group}>
      <span className="g">{group}</span>
      <div className="chips" role="group" aria-label={group}>{items.map(x => {
        const on = cur.includes(x[0]);
        return <button key={x[0]} type="button" className={on ? "chip on" : "chip"} aria-pressed={on} onClick={() => {
          setLast(x[0]); const c = toggleVisual(cur, x[0]);
          if (!c) { setSay(`${VISUALS_MAX} visuals is the most for one video. Take one off first.`); return; }
          setSay(""); void save({ visuals: c });
        }}>{x[1] + (NOT_IN_RENDERS[x[0]] ? " (not in renders yet)" : "")}</button>;
      })}</div>
    </div>)}
    <p className="meta">{info ? info[1] + ": " + info[2] : cur.length ? "The Editor uses them where your words call for them." : "None picked."}</p>
    <p className="meta">The AI Director uses Comment thread and the Delivered visuals only once a keyword is marked Tested under Library, Footage.</p>
    <SugBox v={v} sec="visuals" styles={styles} save={save} apply={() => {
      const c = cur.slice(); for (const x of (tp?.visuals || [])) if (typeof x === "string" && !c.includes(x)) c.push(x);
      return save({ visuals: c.slice(0, VISUALS_MAX) }, applied);
    }} />
  </div>;
}

function Follow({ v }: { v: Card }) {
  const f = followCheck(v); if (!f) return null;
  return <Field label={directed(v) ? "What the Editor left out" : f.isDraft ? "Does this draft match your picks?" : "Did the Editor use your picks?"}>
    {directed(v) ? null : <p className="para">{f.diff.length ? (f.isDraft ? "Not yet. You changed these since the draft was made: " + f.diff.join(", ") + ". Tap Redo the draft and the Editor rebuilds it." : "These differ from what is on this card: " + f.diff.join(", ") + ".") : (f.isDraft ? "Yes. This draft uses every pick on this card." : "Yes. The versions use every pick on this card.")}</p>}
    {f.skipped.length ? <ul className="try">{f.skipped.map((x, i) => <li key={i}>Left out: {String(x.what)}{x.why ? ". Why: " + String(x.why) : ""}</li>)}</ul> : null}
  </Field>;
}

type Line = { start?: number; end?: number; text?: string; keep?: boolean; byYou?: boolean; why?: string };
function CutList({ v, setSay }: { v: Card; setSay: (s: string) => void }) {
  const [doc, setDoc] = useState<{ lines: Line[] } | null>(null);
  const queue = useRef(Promise.resolve());
  useEffect(() => { loadDoc("cuts", v.id).then(d => setDoc(d && Array.isArray(d.lines) && d.lines.length ? d as { lines: Line[] } : null)).catch(() => {}); }, [v.id]);
  if (!doc) return null;
  const can = v.stage === "cut", { kept, total } = cutTotals(doc.lines);
  function flip(i: number) {
    const before = doc!.lines, lines = flipLine(before, i);
    setDoc({ ...doc!, lines });
    queue.current = queue.current.then(() => updateDoc("cuts", v.id, { lines, updatedAt: new Date().toISOString() })
      .then(() => { void sendFeedback(v.id, { cuts: before }, { cuts: lines }); }))
      .catch(() => setSay("That cut change did not save. Check your connection and try again."));
  }
  return <Field label={can ? "Cut list. Tap a line to cut it or put it back" : "Cut list"}>
    <p className={"len" + (kept > 90 ? " over" : "")}>Keeping {mmss(kept)} of {mmss(total)}{kept > 90 ? ". Over the 90 second limit" : ""}</p>
    <ul className="cutlist">{doc.lines.map((l, i) => <li key={i}>
      <button type="button" className={l.keep ? "" : "out"} aria-pressed={!!l.keep} disabled={!can} aria-label={(l.keep ? "Kept: " : "Cut: ") + String(l.text || "")} onClick={() => flip(i)}>
        <span className="t">{mmss(l.start)}</span><span className="tx">{String(l.text || "")}</span>
        <span className={"why" + (l.byYou ? " mine" : "")}>{l.byYou ? (l.keep ? "You kept" : "You cut") : (l.keep ? "" : String(l.why || "Cut"))}</span>
      </button></li>)}</ul>
  </Field>;
}

type Beat = { n?: number; start?: number; end?: number; says?: string; screen?: string; sound?: string; still?: string; framing?: string; ok?: boolean; note?: string };
function Storyboard({ v, setSay }: { v: Card; setSay: (s: string) => void }) {
  const url = useContext(Media);
  const [doc, setDoc] = useState<{ beats: Beat[] } | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const queue = useRef(Promise.resolve());
  useEffect(() => { loadDoc("boards", v.id).then(d => setDoc(d && Array.isArray(d.beats) && d.beats.length ? d as { beats: Beat[] } : null)).catch(() => {}); }, [v.id]);
  if (!doc) return null;
  const can = v.stage === "storyboard";
  const good = doc.beats.filter(x => x.ok === true).length, bad = doc.beats.filter(x => x.ok === false).length;
  function put(i: number, patch: Partial<Beat>) {
    const before = doc!.beats, beats = before.map((x, k) => k === i ? { ...x, ...patch } : { ...x });
    setDoc({ ...doc!, beats });
    queue.current = queue.current.then(() => updateDoc("boards", v.id, { beats, updatedAt: new Date().toISOString() })
      .then(() => { void sendFeedback(v.id, { storyboard: before }, { storyboard: beats }); }))
      .catch(() => setSay("That storyboard change did not save. Check your connection and try again."));
  }
  return <Field label="Storyboard">
    <p className="len">{doc.beats.length} beats · {good} good · {bad} to change</p>
    <ul className="beats">{doc.beats.map((x, i) => <li key={i} className={"beat" + (x.ok === false ? " bad" : "")}>
      {okId(x.still) ? <img className="still" src={url(x.still)} alt={"Still frame for beat " + (i + 1)} loading="lazy" /> : <div className="still">{String(x.framing || "No still yet")}</div>}
      <div className="info">
        <span className="num">Beat {x.n || i + 1} · {mmss(x.start)} to {mmss(x.end)}</span>
        <span className="says">{String(x.says || "")}</span>
        <span><span className="k">On screen </span>{String(x.screen || "")}</span>
        {x.sound ? <span><span className="k">Sound </span>{String(x.sound)}</span> : null}
        <div className="seg" role="group" aria-label={"Beat " + (i + 1)}>
          <button type="button" className={x.ok === true ? "chip on" : "chip"} aria-pressed={x.ok === true} disabled={!can} onClick={() => put(i, { ok: true, note: "" })}>Good</button>
          <button type="button" className={x.ok === false ? "chip on" : "chip"} aria-pressed={x.ok === false} disabled={!can} onClick={() => put(i, { ok: false })}>Change this</button>
        </div>
        {x.ok === false ? <form className="addnote" onSubmit={e => { e.preventDefault(); put(i, { note: (notes[i] ?? String(x.note || "")).trim() }); }}>
          <input maxLength={200} placeholder="What should change?" aria-label={"Change for beat " + (i + 1)} disabled={!can}
            value={notes[i] ?? String(x.note || "")} onChange={e => setNotes(n => ({ ...n, [i]: e.target.value }))} />
          <button className="btn ghost" type="submit" disabled={!can}>Save</button>
        </form> : null}
      </div>
    </li>)}</ul>
  </Field>;
}

function Retest({ v, save }: { v: Card; save: Save }) {
  const url = useContext(Media);
  const r = v.retest; if (!r || typeof r !== "object") return null;
  return <Field label="Tighter cut from the numbers">
    {r.why ? <p className="para">{String(r.why)}</p> : null}
    {okId(r.id) ? <video className="player" src={url(r.id)} controls playsInline preload="metadata" /> : null}
    <div className="actions">
      {isHttps(r.url) && !okId(r.id) ? <WatchLink url={r.url}>Watch it</WatchLink> : null}
      {r.approved ? <span className="pill done">Approved. Goes out as a Trial Reel</span> :
        isHttps(r.approveUrl) ? <a className="btn" href={r.approveUrl} target="_blank" rel="noopener" onClick={() => { void save({ retest: { approved: true } }, "", true); }}>Approve it as a Trial Reel</a> : null}
    </div>
  </Field>;
}

function Covers({ v, save }: { v: Card; save: Save }) {
  const url = useContext(Media);
  const vs: any[] = Array.isArray(v.variants) ? v.variants : [];
  const fr: string[] = (Array.isArray(v.coverFrames) ? v.coverFrames : []).filter(okId), covers = vs.filter(x => okId(x?.cover));
  if (!fr.length && !covers.length) return null;
  const can = v.stage === "variants" && !v.pickedVariant;
  return <Field id={"sec-cover-" + v.id} label="Covers">
    {covers.length ? <div className="grid6">{covers.map((x, i) => <img key={i} src={url(x.cover)} alt={"Cover for " + String(x.label || x.name || "")} loading="lazy" />)}</div> : null}
    {fr.length ? <p className="meta">{can ? "Want a different frame? Tap one and the Editor rebuilds the covers on its next run." : "The frame can be changed until you pick."}</p> : null}
    {fr.length ? <div className="frames" role="group" aria-label="Cover frame">{fr.map((id, i) =>
      <button key={id + i} type="button" aria-pressed={v.coverFrame === i} disabled={!can} aria-label={"Frame " + (i + 1)}
        onClick={() => void save({ coverFrame: i, coverRequested: new Date().toISOString() }, "The Editor rebuilds the covers on its next run.")}>
        <img src={url(id)} alt="" loading="lazy" /></button>)}</div> : null}
  </Field>;
}

function CoverStudio({ v, save, setSay }: { v: Card; save: Save; setSay: (s: string) => void }) {
  const url = useContext(Media);
  const vs: any[] = Array.isArray(v.variants) ? v.variants : [];
  const [i, setI] = useState(0);
  const [edits, setEdits] = useState<Record<number, CoverEdit>>({});
  if (!vs.length || v.source === "personal" || v.stage !== "variants" || v.pickedVariant) return null;
  const k = Math.min(i, vs.length - 1), cur = edits[k] || coverStart(vs[k]);
  const set = (p: Partial<CoverEdit>) => setEdits(e => ({ ...e, [k]: { ...cur, ...p } }));
  const fr: string[] = (Array.isArray(v.coverFrames) ? v.coverFrames : []).filter(okId), fid = fr[Number(v.coverFrame) || 0] || fr[0];
  async function send(all: boolean) {
    if (await save(card => {
      const now = Array.isArray(card.variants) ? card.variants : [], same = (a: any, b: any) => String(a?.label || a?.name || "") === String(b?.label || b?.name || "");
      if (!same(now[k], vs[k]) || !now[k]) throw new Error("The versions changed.");
      return { variants: coverPatch(now, k, cur, edits, all), coverRequested: new Date().toISOString() };
    }, "", true))
      setSay(all ? "Sent. The Editor rebuilds all three covers on its next run." : "Sent. The Editor rebuilds this cover on its next run.");
  }
  const sw = (list: [string, string, string][], key: "color" | "bg", label: string) => <div className="sw" role="group" aria-label={label}>
    {list.map(c => <button key={c[0]} type="button" aria-pressed={cur[key] === c[0]} aria-label={c[2]} style={{ background: c[1] }} onClick={() => set({ [key]: c[0] })} />)}</div>;
  return <Field label="Cover studio">
    <div className="seg" role="group" aria-label="Which version">{vs.map((q, n) =>
      <button key={n} type="button" className={n === k ? "chip on" : "chip"} aria-pressed={n === k} onClick={() => setI(n)}>{String(q.label || q.name || "Version " + (n + 1))}</button>)}</div>
    <div className="cs">
      <div className="cs-prev" role="img" aria-label="Cover preview" style={{ backgroundColor: cur.cutout ? hexOf(CBG, cur.bg) : "#191919" }}>
        {fid ? <img src={url(fid)} alt="" style={{ opacity: cur.cutout ? 0.3 : 1 }} /> : null}
        <div className="cs-txt" style={{ color: hexOf(CTEXT, cur.color), fontSize: Math.round(17 * cur.size / 100) + "px", top: cur.y + "%" }}>{cur.headline || "Your headline"}</div>
      </div>
      <div className="cs-ctl">
        <label>Headline<input maxLength={60} placeholder="3 to 6 words" value={cur.headline} onChange={e => set({ headline: e.target.value })} /></label>
        <span className="meta">Text color</span>{sw(CTEXT, "color", "Text color")}
        <label>Text size<input type="range" min={70} max={150} step={5} value={cur.size} onChange={e => set({ size: Number(e.target.value) })} /></label>
        <label>Move text up or down<input type="range" min={6} max={78} step={2} value={cur.y} onChange={e => set({ y: Number(e.target.value) })} /></label>
        <label className="cs-chk"><input type="checkbox" checked={cur.cutout} onChange={e => set({ cutout: e.target.checked })} />Cut me out onto a solid color</label>
        {cur.cutout ? sw(CBG, "bg", "Background color") : null}
      </div>
    </div>
    <p className="meta">{(fid ? "" : "The preview shows your frame once the Editor has added cover frames. ") + (cur.cutout ? "The preview fades your frame to show the color. The Editor does the real cutout. " : "") + "This is a close preview. The Editor builds the real cover in Playfair on its next run."}</p>
    <div className="actions">
      <button className="btn" onClick={() => void send(false)}>Send this cover to the Editor</button>
      <button className="btn ghost" onClick={() => void send(true)}>Use this look on all three</button>
    </div>
  </Field>;
}

function Stories({ v }: { v: Card }) {
  const url = useContext(Media);
  const ss: any[] = (Array.isArray(v.stories) ? v.stories : []).filter((q: any) => q && (okId(q.id) || isHttps(q.url)));
  if (!ss.length) return null;
  return <Field id={"sec-stories-" + v.id} label="Stories from this video">
    <p className="meta">Save each one and post it to your Story yourself. Nothing here posts Stories for you.</p>
    <div className="stories" tabIndex={0} role="group" aria-label="Story frames. Swipe to see all.">{ss.map((q, k) => <figure key={k}>
      {okId(q.id) ? (q.kind === "video" ? <video src={url(q.id)} controls playsInline preload="none" /> : <img src={url(q.id)} alt={"Story " + (k + 1) + (q.text ? ": " + String(q.text) : "")} loading="lazy" />) : null}
      <figcaption>{k + 1} of {ss.length}{q.text ? " · " + String(q.text) : ""}</figcaption>
      <SaveVideo url={isHttps(q.url) ? q.url : url(q.id)} title={v.title || ""} version="" file={storyName(v.title || "", k + 1, String(q.url || ""), q.kind)} className="btn ghost" label="Save" />
    </figure>)}</div>
  </Field>;
}

function WordFix({ setSay }: { setSay: (s: string) => void }) {
  const [wrong, setWrong] = useState(""), [right, setRight] = useState("");
  return <form className="field" onSubmit={async e => {
    e.preventDefault(); const w = wrong.trim(), r = right.trim(); if (!w || !r) return;
    try {
      const doc = await loadDoc("profile", "words");
      const list = addWord(Array.isArray(doc?.list) ? doc!.list as { wrong: string; right: string }[] : [], w, r, new Date().toISOString());
      const { error } = await sb.from("lab_docs").upsert({ collection: "profile", id: "words", data: { list, updatedAt: new Date().toISOString() } }, { onConflict: "collection,id" });
      forget();
      if (error) throw error;
      setWrong(""); setRight("");
      setSay(`Saved. The Editor spells it "${r}" from now on. Send a note if this video needs re-captioning.`);
    } catch { setSay("That did not save. Check your connection and try again."); }
  }}>
    <span className="label">Caption word wrong?</span>
    <div className="addnote">
      <input maxLength={40} placeholder="Wrong word" aria-label="The word the captions got wrong" value={wrong} onChange={e => setWrong(e.target.value)} />
      <input maxLength={40} placeholder="Right word" aria-label="How it should be spelled" value={right} onChange={e => setRight(e.target.value)} />
      <button className="btn ghost" type="submit">Fix</button>
    </div>
  </form>;
}

function AudioCheck({ v }: { v: Card }) {
  const a = v.directorPlan?.audio; if (!a || a.analyzed !== true) return null;
  const s = a.signals && typeof a.signals === "object" ? a.signals : {}, facts: string[] = [];
  if (s.audioPresent === false) facts.push("No audio detected");
  else {
    if (s.hasSpeech === true) facts.push("Speech detected"); else if (s.audioPresent === true) facts.push("No speech detected");
    if (s.language) facts.push("Language: " + String(s.language).slice(0, 40));
    if (Number(s.speechRateWpm) > 0) facts.push(Math.round(Number(s.speechRateWpm)) + " words per minute");
    if (s.estimatedBpm != null) { const c = Math.max(0, Math.min(1, Number(s.beatConfidence) || 0)); facts.push(c >= .55 ? "Approx. " + Math.round(Number(s.estimatedBpm)) + " BPM · " + Math.round(c * 100) + "% confidence" : "Beat estimate has low confidence"); }
    if (Number(s.pauseCount) > 0) facts.push(Math.round(Number(s.pauseCount)) + " pauses");
    if (s.averageLevelDbfs != null && isFinite(Number(s.averageLevelDbfs))) facts.push("Average level " + Math.round(Number(s.averageLevelDbfs)) + " dBFS");
    if (s.dynamicRangeDb != null && isFinite(Number(s.dynamicRangeDb))) facts.push("Dynamic range " + Math.round(Number(s.dynamicRangeDb)) + " dB");
  }
  const transcript = String(a.transcript || "").trim(), note = String(a.note || s.notes || "").trim(), energy = String(s.energyProfile || "").trim();
  return <details className="opt"><summary>Audio check</summary>
    <p className="meta">{facts.join(" · ") || a.note || "Audio analysis completed."}</p>
    {energy ? <p className="meta">Energy across the clip: {energy}</p> : null}
    {note && note !== a.note ? <p className="meta">{note}</p> : null}
    {transcript ? <details><summary>Read transcript</summary><p className="meta">{transcript}</p></details> :
      s.hasSpeech === true ? <p className="meta">Speech was detected, but no transcript was saved.</p> : null}
  </details>;
}

function Notes({ v, notes, save, setSay }: { v: Card; notes: CutNote[]; save: Save; setSay: (s: string) => void }) {
  const [t, setT] = useState(""), [x, setX] = useState("");
  return <Field label="Notes at the exact second">
    <ul className="notes">{notes.length ? notes.map((n, i) => <li key={i}>
      <span className="t">{mmss(n.t)}</span><span className={n.done ? "fixed" : ""}>{String(n.text || "")}</span>
      <button type="button" className="link" onClick={() => { let gone = n; void save(card => { gone = (Array.isArray(card.notes) ? card.notes : []).find((q: any) => sameNote(q, n)) || n; return { notes: dropNote(card.notes, n) }; }, "", false, card => ({ notes: addNote(card.notes, gone) })); }}>Remove</button>
    </li>) : <li className="meta">No notes yet.</li>}</ul>
    <form className="addnote" onSubmit={e => {
      e.preventDefault(); const s = parseTime(t), text = x.trim();
      if (s === null) { setSay("Write the time like 0:07 or 7."); return; } if (!text) return;
      const n = { t: s, text };
      void save(card => ({ notes: addNote(card.notes, n) }), "", false, card => ({ notes: dropNote(card.notes, n) })).then(ok => { if (ok) { setT(""); setX(""); } });
    }}>
      <input className="time" inputMode="numeric" placeholder="0:07" aria-label="Time in the video" value={t} onChange={e => setT(e.target.value)} />
      <input className="text" maxLength={200} placeholder="What should change here?" aria-label="Note" value={x} onChange={e => setX(e.target.value)} />
      <button className="btn ghost" type="submit">Add</button>
    </form>
  </Field>;
}

function Activity({ v }: { v: Card }) {
  const ev = activity(v); if (!ev.length) return null;
  const date = (t: number) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(t)); } catch { return new Date(t).toLocaleString(); } };
  return <details className="opt"><summary>Activity · {ev.length}</summary>
    <p className="meta">Recent milestones from dates already saved on this clip.</p>
    <ol className="activity-list">{ev.map((x, i) => <li key={i}><time dateTime={new Date(x.t).toISOString()}>{date(x.t)}</time> <span>{x.label}</span></li>)}</ol>
  </details>;
}

function RemoveCard({ v, offerUndo, setSay }: { v: Card; offerUndo: (l: string, run: () => Promise<void>) => void; setSay: (s: string) => void }) {
  const [arm, setArm] = useState(false);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(false), 6000); return () => clearTimeout(t); }, [arm]);
  return <button className="btn ghost danger" onClick={async () => {
    if (!arm) { setArm(true); return; }
    setArm(false);
    try {
      const copy = await loadDoc("videos", v.id);
      if (!copy) { setSay("That card is already gone."); return; }
      const { error } = await sb.from("lab_docs").delete().eq("collection", "videos").eq("id", v.id);
      forget();
      if (error) throw error;
      offerUndo("Card removed from the Lab. Your clip and files are kept. Go back to the list when you are done.", () => restoreDoc("videos", v.id, copy));
    } catch { setSay("That did not delete. Check your connection and try again."); }
  }}>{arm ? "Tap again to remove this card" : "Remove from the Lab"}</button>;
}

/** Classic "Delete video and files": tap twice; lab-delete removes the clip, every version and the card for good. No Undo. */
function DeleteFiles({ v, setSay, onDeleted }: { v: Card; setSay: (s: string) => void; onDeleted?: (msg: string) => void }) {
  const [arm, setArm] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(false), 6000); return () => clearTimeout(t); }, [arm]);
  return <>
    <button className="btn ghost danger" disabled={busy} onClick={async () => {
      if (!arm) { setArm(true); return; }
      setArm(false); setBusy(true); setSay("Deleting.");
      try {
        const d = await deleteVideoAndFiles(v.id); void dropStills(v as Video);
        const msg = "Deleted. The clip and " + (d?.removed ? d.removed + " file" + (d.removed === 1 ? "" : "s") : "its files") + " are gone for good.";
        setSay(msg); onDeleted?.(msg);
      } catch (e) { setSay(String((e as Error)?.message || "That did not delete. Try again.")); }
      setBusy(false);
    }}>{busy ? "Deleting…" : arm ? "Tap again to delete the clip and all its edits for good" : "Delete video and files"}</button>
    <p className="meta">Removes the clip, every version and this card for good. It can't be undone. Posts that are waiting or scheduled have to be cancelled first.</p>
  </>;
}
