import { useState } from "react";
import { tools, isReady, type Tool } from "../lib/registry";
import { REEL_FX } from "../lib/reelfx";
import type { PhoneClip } from "./PhoneEdits";
import { ReelFxLibrary } from "./ReelFx";
import { Fav, FavFull, useFavorites } from "./Fav";

// The effects the renderer really has, from the tool registry (docs/director-4/tool-registry.json).
const KINDS: [string, string][] = [["hook-effect", "Hook openers"], ["visual", "Visuals"], ["render-family", "Director's mix"], ["color", "Color"], ["captions", "Captions"], ["audio", "Sound"]];
const EDITOR = ["Zoom punch", "Shake", "Flash", "Black and white", "Vignette", "Film grain", "Glitch", "Light leak", "Film bars"];
/** What "Simple version" means here, only for tools the registry still marks approximate. */
const plainly = (kind: string) => kind === "color" ? "Simple version: one fixed grade, the same on every video." : "Simple version: drawn with plain text and shapes, so it looks plainer than it sounds.";
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
export function Effects({ onPhone }: { onPhone: (c: PhoneClip) => void }) {
  const [side, setSide] = useState<"reel" | "director">("reel");
  return <><div className="lib-tabs fxr-side" role="group" aria-label="Which effects"><button aria-pressed={side === "reel"} onClick={() => setSide("reel")}>Reel effects <small>{REEL_FX.length}</small></button><button aria-pressed={side === "director"} onClick={() => setSide("director")}>The Director's</button></div>
    {side === "reel" ? <ReelFxLibrary onPhone={onPhone} /> : <DirectorFx />}</>;
}
function DirectorFx() {
  const [kind, setKind] = useState("hook-effect"), favs = useFavorites();
  const list = tools.filter(t => t.category === kind && isReady(t)), mix = kind === "render-family";
  return <section className="fx-lib"><h2>Effects</h2>
    <FavFull favs={favs} />
    <div className="chips scroll" role="group" aria-label="Kind of effect">{KINDS.filter(k => tools.some(t => t.category === k[0] && isReady(t))).map(([id, label]) =>
      <button key={id} className={"chip" + (kind === id ? " on" : "")} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}</div>
    {mix ? <p>One style that mixes everything. The AI Director takes from these {list.length} looks, and every effect, visual and saved style, wherever each one fits.</p> : null}
    {list.some(t => t.status === "approximate") ? <p className="meta">{plainly(kind)}</p> : null}
    <ul className="fx-list">{list.map((t: Tool) => <li key={t.id} className="has-fav"><div><b>{cap(t.name)}</b>{t.status === "approximate" ? <span className="soft-tag">Simple version</span> : null}{t.description && !mix && t.description !== t.name ? <p>{t.description}</p> : null}</div><Fav favs={favs} kind="effect" id={t.id} name={t.name} /></li>)}</ul>
    <h3>Basics in the editor</h3>
    <div className="chips">{EDITOR.map(x => <span key={x} className="plain-chip">{x}</span>)}</div>
  </section>;
}
