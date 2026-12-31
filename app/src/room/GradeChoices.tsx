import { useEffect, useState } from "react";
import { loadLooks, tableOf, type OwnLook } from "./looks";
import { gradeStyle, isAutoCandidate, measureGrade, readyForAdvice, recommendGrades, styleLabel, type Traits } from "./gradeAdvisor";

const BATCH = 12;
type Looks = Awaited<ReturnType<typeof loadLooks>>;
type Checked = Record<string, Traits | null>;

/** Free, deterministic advice before shooting. Keeps the existing LUT selection; only a tap writes it. */
export function GradeChoices({ lut, look, mood, pick }: { lut: string; look: string; mood: string; pick: (id: string) => Promise<boolean> }) {
  const [all, setAll] = useState<Looks | null>(null), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const [checked, setChecked] = useState<Checked>({}), [limit, setLimit] = useState(BATCH), [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    loadLooks().then(data => { if (live) { setAll(data); setChecked({}); setLimit(BATCH); setError(""); } },
      () => { if (live) setError("Your saved grades didn't load."); });
    return () => { live = false; };
  }, [retry]);
  useEffect(() => {
    if (!all || !readyForAdvice(all.camera)) return;
    let live = true;
    const work = all.looks.filter(isAutoCandidate).slice(0, limit).filter(l => !(l.id in checked));
    if (!work.length) { setScanning(false); return; }
    setScanning(true);
    void (async () => {
      const next: Checked = {};
      // Small batches limit memory and network traffic on mobile.
      for (let i = 0; i < work.length; i += 3) {
        if (!live) return;
        const found = await Promise.all(work.slice(i, i + 3).map(async l => [l.id, await tableOf(l.id).then(measureGrade, () => null)] as const));
        found.forEach(([id, traits]) => { next[id] = traits; });
      }
      if (live) { setChecked(prev => ({ ...prev, ...next })); setScanning(false); }
    })();
    return () => { live = false; };
  }, [all, limit, checked]);
  async function select(l?: OwnLook) {
    if (saving) return;
    setSaving(true); setError("");
    try {
      if (l) await tableOf(l.id);
      if (!await pick(l?.id || "")) setError("That choice didn't save. Try again.");
    } catch { setError("That LUT couldn't be loaded. Choose another or try again."); }
    finally { setSaving(false); }
  }
  if (!all) return <div className="r-own"><p role="status">{error || "Loading saved grades…"}</p>{error ? <button className="line-btn" onClick={() => { setError(""); setRetry(n => n + 1); }}>Try again</button> : null}</div>;
  const style = gradeStyle(look, mood), ready = readyForAdvice(all.camera), compatible = all.looks.filter(isAutoCandidate);
  const ranked = ready ? recommendGrades(compatible.flatMap(l => l.id in checked ? [{ ...l, traits: checked[l.id] }] : []), style) : [];
  const pending = ready && compatible.slice(0, limit).some(l => !(l.id in checked));
  const busy = scanning || pending;
  const reviewed = compatible.filter(l => l.id in checked).length, failed = compatible.filter(l => l.id in checked && !checked[l.id]).length;
  const selected = all.looks.find(l => l.id === lut);
  return <div className="r-own grade-choices">
    <b>Color grade</b>
    <div className="pair" role="group" aria-label="Color">
      <button disabled={saving} aria-pressed={!lut} onClick={() => void select()}>Director's pick</button>
    </div>
    {lut ? <p role="status">{selected ? `Selected: ${selected.name}` : "The selected grade isn't in your saved list. Choose another or Director's pick."}</p> : null}
    {!ready ? <p>Add DJI's conversion file before recommending creative grades. <a className="r-text r-file" href="#brain/color">Set up color</a></p> : null}
    {ready && compatible.length ? <section className="r-grade-advice" aria-busy={busy}>
      <h3>Best 3 saved grades</h3>
      <p>For {styleLabel(style)}. Measured on test swatches, not your footage.</p>
      {busy ? <p role="status">Checking saved LUTs…</p> : ranked.length ? <ul>{ranked.map((r, i) => <li key={r.id}><button aria-label={`Use ${r.name}`} aria-pressed={r.id === lut} disabled={saving} onClick={() => void select(all.looks.find(l => l.id === r.id)!)}><span className="r-swatch" aria-hidden="true">{r.swatches.map((c, j) => <i key={j} style={{ background: c }} />)}</span><b>{r.name}{i === 0 && r.close ? " · Best match" : ""}</b><small>{r.reason}</small></button></li>)}</ul> : <p>No suitable saved grade for this direction. Use Director's pick or browse your LUTs.</p>}
      <small>{reviewed} of {compatible.length} compatible LUTs reviewed.{failed ? ` ${failed} couldn't be read.` : ""}</small>
      {limit < compatible.length ? <button className="line-btn" disabled={busy || saving} onClick={() => setLimit(n => n + BATCH)}>Review more saved LUTs</button> : null}
      {failed ? <button className="r-text" disabled={busy || saving} onClick={() => setChecked(prev => Object.fromEntries(Object.entries(prev).filter(([, v]) => v !== null)))}>Retry unread LUTs</button> : null}
    </section> : ready ? <p>No saved Rec.709 grades to recommend yet. <a className="r-text r-file" href="#brain/color">Create or import one</a></p> : null}
    {all.looks.length ? <details className="r-grade-all" open={selected?.log || undefined}>
      <summary>All saved LUTs ({all.looks.length})</summary>
      <p>D-Log M-only LUTs are manual choices and skipped on clips the renderer identifies as normal. Verify the source profile.</p>
      <div className="pair" role="group" aria-label="All saved LUTs">{all.looks.map(l => <button key={l.id} aria-label={`Choose ${l.name}`} disabled={saving} aria-pressed={l.id === lut} onClick={() => void select(l)}>{l.name}{l.log ? " · D-Log M" : ""}</button>)}</div>
    </details> : null}
    {error && <p role="alert">{error}</p>}
  </div>;
}
