import { useEffect, useMemo, useState } from "react";
import { BASE_LAYOUTS, BASE_WHAT } from "../lib/catalog";
import { KINDS, make, TEMPLATES } from "../lib/design";
import { keepDesign } from "../lib/designStore";
import { loadCollection, type Doc } from "../lib/studioDocs";
import { lookFor, Preview, useBrands } from "./DesignPreview";
import type { DesignStart } from "./Design";
import "./library.css";

const words = (x: unknown): string[] => (Array.isArray(x) ? x : [x]).map(y => typeof y === "string" ? y.trim() : "").filter(Boolean);
/** Assets, Templates: the starting points Design Studio has, and the video styles the AI Director picks from. */
export function Templates({ onDesign, onBrand, onVideos }: { onDesign: (start?: DesignStart) => void; onBrand: () => void; onVideos: () => void }) {
  const { brand, state, retry } = useBrands(), [kind, setKind] = useState("cover"), [warn, setWarn] = useState("");
  const [styles, setStyles] = useState<Doc[] | null>(null), [bad, setBad] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => { let live = true; setBad(false); loadCollection("styles").then(l => { if (live) setStyles(l); }, () => { if (live) setBad(true); }); return () => { live = false; }; }, [tries]);
  const look = lookFor(brand), sig = JSON.stringify(look), kinds = KINDS.filter(k => TEMPLATES.some(t => t.kind === k.id));
  const list = useMemo(() => TEMPLATES.filter(t => t.kind === kind).map(t => ({ t, d: make(t.kind, look, 0, { template: t.id, brand }) })), [kind, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  function start(id: string) {
    const t = TEMPLATES.find(x => x.id === id)!, d = make(t.kind, look, Date.now(), { template: t.id, brand });
    if (keepDesign(d)) onDesign({ open: d.id }); else setWarn("This browser has no room for another design. Delete one first.");
  }
  return <section className="lib"><h2>Design templates</h2>
    <p className="meta">Tap one to start a new design with it, for {brand.name}. {state === "loading" ? "Loading your brands…" : state === "bad" ? <>Your saved brands didn't load, so these are the starting ones. <button className="link" onClick={retry}>Try again</button></> : null}</p>
    {warn ? <p className="warn" role="alert">{warn}</p> : null}
    <div className="chips scroll" role="group" aria-label="Kind of template">{kinds.map(k => <button key={k.id} className={"chip" + (kind === k.id ? " on" : "")} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.name}</button>)}</div>
    <ul className="ds-list">{list.map(({ t, d }) => <li key={t.id}><button className="ds-thumb" disabled={state === "loading"} onClick={() => start(t.id)}><Preview d={d} /><b>{t.name}</b>{d.pages.length > 1 ? <small>{d.pages.length} pages</small> : null}</button></li>)}</ul>
    <h2>Video styles</h2>
    <p className="meta">What the AI Director chooses from when it plans a video. To use one yourself, open a video, then Edit settings and notes, then Style.</p>
    <div className="chips"><button className="chip" onClick={onVideos}>Go to your videos</button><button className="chip" onClick={onBrand}>Mix a new style</button></div>
    {bad ? <p className="warn" role="alert">Your saved styles didn't load. <button className="link" onClick={() => setTries(n => n + 1)}>Try again</button></p> : !styles ? <p className="meta" role="status">Loading your saved styles…</p> : null}
    <ul className="lib-rows">{[...BASE_LAYOUTS.map(([id, name]) => ({ id, name, what: BASE_WHAT[id] || "", film: [] as string[], rules: [] as string[], mix: false })), ...(styles || []).map(s => ({ id: s.id, name: String(s.name || "Saved style"), what: String(s.what || ""), film: words(s.film), rules: words(s.rules), mix: s.from === "mix" }))].map(s => <li key={s.id}>
      {s.film.length || s.rules.length ? <details><summary><b>{s.name}</b><small>{s.mix ? "Your mix. " : ""}Details</small></summary>{s.what ? <p>{s.what}</p> : null}
        {s.film.length ? <><h4>How to film it</h4>{s.film.map((x, i) => <p key={i}>{x}</p>)}</> : null}{s.rules.length ? <><h4>Rules</h4>{s.rules.map((x, i) => <p key={i}>{x}</p>)}</> : null}</details>
        : <><b>{s.name}</b>{s.what ? <p>{s.what}</p> : null}</>}</li>)}</ul>
  </section>;
}
