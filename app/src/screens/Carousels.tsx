import { useEffect, useState } from "react";
import { changeDoc, loadCollection, deleteDoc, restoreDoc, type Doc } from "../lib/studioDocs";

// Carousels, moved from the classic page (index.html renderCars). Same reads and the same writes:
// "Post this one" opens the version's pickUrl and saves {pickedVersion: label, updatedAt};
// "Approve this Reel" opens reel.approveUrl and saves {reel: {...reel, approved: now}, updatedAt};
// Delete is tap twice with a 30-second Undo that puts the whole document back.
// The content-engine links are only opened by Peezy's tap, never called in code.

const s = (x: unknown) => x == null ? "" : String(x);
const isHttps = (x: unknown): x is string => typeof x === "string" && x.startsWith("https://");
const okId = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{6,200}$/.test(x);
const img = (id: string) => isHttps(id) ? id : "/_blob/" + id; // same fallback as the classic blob()

export function Carousels({ focus }: { focus?: { id: string; n: number } | null } = {}) {
  const [cars, setCars] = useState<Doc[] | null>(null), [err, setErr] = useState("");
  const [n, setN] = useState(0), [say, setSay] = useState("");
  const [sel, setSel] = useState<Record<string, number>>({});
  const [arm, setArm] = useState(""), [undo, setUndo] = useState<{ id: string; data: Record<string, unknown> } | null>(null);
  useEffect(() => { let live = true; loadCollection("carousels").then(x => { if (live) setCars(x); }, e => { if (live) setErr(String(e?.message || e)); }); return () => { live = false; }; }, [n]);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 30000); return () => clearTimeout(t); }, [undo]);
  const reload = () => setN(x => x + 1);
  // Open from Decide or Today: scroll to that carousel and mark it for a moment.
  useEffect(() => {
    if (!cars || !focus?.id) return;
    const el = document.getElementById("car-" + focus.id);
    if (!el) return;
    el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    el.classList.add("focus"); const t = setTimeout(() => el.classList.remove("focus"), 2500); return () => clearTimeout(t);
  }, [cars, focus?.id, focus?.n]);
  const [bad, setBad] = useState("");
  const save = (id: string, patch: (now: Record<string, unknown>) => Record<string, unknown>) => { setBad(""); return changeDoc("carousels", id, now => { if (!now) throw new Error("gone"); return { ...patch(now), updatedAt: new Date().toISOString() }; }).then(reload, () => { setBad(id); reload(); }); };
  async function del(c: Doc) {
    if (arm !== c.id) { setArm(c.id); setTimeout(() => setArm(a => a === c.id ? "" : a), 6000); return; }
    setArm("");
    try { setUndo({ id: c.id, data: await deleteDoc("carousels", c) }); setSay("Carousel deleted."); reload(); }
    catch { setSay("That did not delete. Check your connection and try again."); }
  }
  async function copy(t: string) {
    try { await navigator.clipboard.writeText(t); setSay("Caption copied."); } catch { setSay("Copy did not work here. Press and hold the text to copy it."); }
  }
  if (!cars) return err ? <p className="warn">Couldn't load carousels: {err}</p> : <p className="meta">Loading carousels…</p>;
  const list = cars.slice().sort((a, b) => s(b.createdAt).localeCompare(s(a.createdAt)));
  return <div className="box-s carousels"><h2>Carousels</h2>
    {say ? <p className="say" role="status">{say}</p> : null}
    {undo ? <p className="say">Deleted. <button className="link" onClick={() => { const u = undo; setUndo(null); void restoreDoc("carousels", u.id, u.data).then(reload, () => setSay("Couldn't put it back.")); }}>Undo</button></p> : null}
    {!list.length ? <p className="meta">No carousels in the Lab yet. Stan's next ones land here on Wednesday, each in three versions to swipe and pick.</p> : list.map(c => {
      const vs = Array.isArray(c.versions) ? c.versions as Record<string, any>[] : [];
      const i = Math.min(sel[c.id] || 0, Math.max(0, vs.length - 1)), cur = vs[i] || {};
      const slides = (Array.isArray(cur.slides) ? cur.slides : []).filter((x: unknown) => okId(x) || isHttps(x)) as string[];
      const cap = s(cur.caption), key = s(cur.label) || "Version " + (i + 1), picked = !!c.pickedVersion;
      const gate = c.gate as Record<string, any> | undefined, reel = c.reel as Record<string, any> | undefined;
      return <article key={c.id} id={"car-" + c.id} className="car">
        <div className="st-row"><span className={"pill " + (picked ? "done" : "you")}>{picked ? "Picked" : "Your move"}</span>{gate?.verdict === "FIX" ? <span className="pill you">Needs a look</span> : null}</div>
        <b className="title">{s(c.title) || "Carousel"}</b>
        {c.from ? <span className="meta">From your Reel: {s(c.from)}</span> : c.why ? <span className="meta">{s(c.why)}</span> : null}
        {vs.length > 1 ? <div className="seg" role="radiogroup" aria-label="Version">{vs.map((x, k) =>
          <button key={k} role="radio" aria-checked={k === i} className={k === i ? "on" : ""} onClick={() => setSel(m => ({ ...m, [c.id]: k }))}>{s(x.label) || "Version " + (k + 1)}</button>)}</div> : null}
        {slides.length ? <div className="slides" tabIndex={0} role="group" aria-label="Slides. Swipe to see them.">{slides.map((id, k) =>
          <figure key={k}><img src={img(id)} alt={`Slide ${k + 1}`} loading="lazy" onError={e => { (e.target as HTMLImageElement).style.display = "none"; }} /><figcaption className="meta">{k + 1} of {slides.length}</figcaption></figure>)}</div>
          : <p className="meta">Slides are on the review page.</p>}
        {gate ? <div><p className="label">Safety check</p><p className={gate.verdict === "FIX" ? "warn" : ""}>{gate.verdict === "FIX" ? "Needs a look before you film or post." : "Passed. No risky promises or unverified claims found."}</p>
          {Array.isArray(gate.fixes) && gate.fixes.length ? <ul>{gate.fixes.map((f: unknown, k: number) => <li key={k}>{s(f)}</li>)}</ul> : null}</div> : null}
        {cap ? <p className="cap">{cap}</p> : null}
        {reel && (okId(reel.id) || isHttps(reel.url)) ? <div><p className="label">Reel made from this carousel</p>
          {isHttps(reel.url) ? <video className="player" src={reel.url} controls playsInline preload="metadata" /> : null}
          {reel.caption ? <p className="cap">{s(reel.caption)}</p> : null}
          <p className="meta">{reel.approved ? "Approved. It goes out as a Trial Reel at the next open slot." : "It only goes out if you approve it, and then as a Trial Reel."}</p>
          {!reel.approved && isHttps(reel.approveUrl) ? <a className="btn" href={reel.approveUrl} rel="noopener"
            onClick={() => void save(c.id, now => ({ reel: { ...(now.reel as object || reel), approved: new Date().toISOString() } }))}>Approve this Reel</a> : null}
        </div> : null}
        {bad === c.id ? <p className="warn" role="alert">That did not save. Check your connection and try again.</p> : null}
        <div className="st-row">
          {cap ? <button className="btn ghost" onClick={() => void copy(cap)}>Copy caption</button> : null}
          {isHttps(c.link) ? <a className="btn ghost" href={c.link} rel="noopener">Open the review page</a> : null}
          {!picked && isHttps(cur.pickUrl) ? <a className="btn" href={cur.pickUrl} rel="noopener" onClick={() => void save(c.id, () => ({ pickedVersion: key }))}>Post this one</a> : null}
          <button className={arm === c.id ? "btn" : "btn ghost"} onClick={() => void del(c)}>{arm === c.id ? "Tap again to delete" : "Delete carousel"}</button>
        </div>
      </article>;
    })}
  </div>;
}
