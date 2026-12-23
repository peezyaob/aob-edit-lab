import { useState } from "react";
import { KINDS } from "../lib/design";
import { savedDesigns } from "../lib/designStore";
import { Preview } from "./DesignPreview";
import { Fav, FavFull, useFavorites } from "./Fav";
import type { DesignStart } from "./OpenAt";

/** Projects, Designs: everything made in Design Studio on this browser. */
export function Designs({ onDesign }: { onDesign: (start?: DesignStart) => void }) {
  const [{ list, bad }] = useState(savedDesigns), [kind, setKind] = useState(""), favs = useFavorites();
  const kinds = KINDS.filter(k => list.some(d => d.kind === k.id)), shown = list.filter(d => !kind || d.kind === kind);
  return <section className="lib"><h2>Designs</h2>
    <p className="meta">Kept in this browser only. Clearing its data removes them, and other phones and the team can't see them.</p>
    <button className="btn wide" onClick={() => onDesign()}>New design</button>
    {bad ? <p className="meta warn">{bad} saved {bad === 1 ? "design" : "designs"} couldn't be read.</p> : null}<FavFull favs={favs} />
    {kinds.length > 1 ? <div className="chips scroll" role="group" aria-label="Kind of design">{[{ id: "", name: "All" }, ...kinds].map(k => <button key={k.id} className={"chip" + (kind === k.id ? " on" : "")} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.name}</button>)}</div> : null}
    {!list.length ? <p className="empty">Nothing made here yet.</p> : <ul className="ds-list">{shown.map(d => <li key={d.id}>
      <button className="ds-thumb" aria-label={`Open ${d.name}`} onClick={() => onDesign({ open: d.id })}><Preview d={d} /></button>
      <div className="lib-name"><span><b>{d.name}</b><small>{KINDS.find(k => k.id === d.kind)?.name}{d.pages.length > 1 ? `, ${d.pages.length} pages` : ""}</small></span><Fav favs={favs} kind="design" id={d.id} name={d.name} /></div></li>)}</ul>}
  </section>;
}
