import { useState } from "react";
import { tools, isReady, type Tool } from "../lib/registry";
import { Fav, FavFull, useFavorites } from "./Fav";

// The effects the renderer really has, from the tool registry (docs/director-4/tool-registry.json).
const KINDS: [string, string][] = [["hook-effect", "Hook openers"], ["visual", "Visuals"], ["render-family", "Edit styles"], ["color", "Color"], ["captions", "Captions"], ["audio", "Sound"]];
const EDITOR = ["Zoom punch", "Shake", "Flash", "Black and white", "Vignette", "Film grain", "Glitch", "Light leak", "Film bars"];
export function Effects() {
  const [kind, setKind] = useState("hook-effect"), favs = useFavorites();
  const list = tools.filter(t => t.category === kind && isReady(t)), waiting = tools.filter(t => KINDS.some(k => k[0] === t.category) && !isReady(t)).length;
  return <section className="fx-lib"><h2>Effects</h2>
    <p className="meta">What the AI Director can use in a finished video. Choose them on a video's settings.</p><FavFull favs={favs} />
    <div className="chips scroll" role="group" aria-label="Kind of effect">{KINDS.filter(k => tools.some(t => t.category === k[0] && isReady(t))).map(([id, label]) =>
      <button key={id} className={"chip" + (kind === id ? " on" : "")} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}</div>
    <ul className="fx-list">{list.map((t: Tool) => <li key={t.id} className="has-fav"><div><b>{t.name}</b>{t.status === "approximate" ? <span className="soft-tag">Simplified</span> : null}{t.description ? <p>{t.description}</p> : null}</div><Fav favs={favs} kind="effect" id={t.id} name={t.name} /></li>)}</ul>
    <h3>In the editor</h3>
    <p className="meta">Placed by you on the timeline, with the length and strength you pick.</p>
    <div className="chips">{EDITOR.map(x => <span key={x} className="plain-chip">{x}</span>)}</div>
    {waiting ? <p className="meta">{waiting} more are planned and don't work in renders yet, so they aren't listed.</p> : null}
  </section>;
}
