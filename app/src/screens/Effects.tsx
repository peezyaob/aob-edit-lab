import { useEffect, useRef, useState } from "react";
import { tools, isReady } from "../lib/registry";
import { ALL_FX, allFx, findFx, FX_KINDS, type AnyFx, type FxKind } from "../lib/allFx";
import { inked, type ReelFx } from "../lib/reelfx";
import { usePickClip, type PhoneClip } from "./PhoneEdits";
import { FxThumb, ReelStage, still } from "./ReelFx";
import { Fav, FavFull, useFavorites } from "./Fav";
import { Icon } from "./icons";
import "./reelfx.css";

// One list (Peezy, 2027-01-02: "combine all of this with the reel effects section so it's all one category"). The 100 are drawn here by the code that
// saves the video. The Director's own are clips made by the real renderer (tools/effect-previews), so both show what a video really gets.
const films = import.meta.glob("../fx/*.mp4", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const stills = import.meta.glob("../fx/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const film = (x: AnyFx) => films[`../fx/${x.film}.mp4`], poster = (x: AnyFx) => stills[`../fx/${x.film}.webp`];
const EDITOR = ["Zoom punch", "Shake", "Flash", "Black and white", "Vignette", "Film grain", "Glitch", "Light leak", "Film bars"];
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** A clip of one of the Director's own effects. It loops, or tells the page when it has played once. */
function FilmStage({ x, onDone }: { x: AnyFx; onDone?: () => void }) {
  const el = useRef<HTMLVideoElement>(null), [on, setOn] = useState(false), [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); if (!still() || onDone) void el.current?.play().catch(() => undefined); }, [x.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="fxr-stage"><div className="fxr-screen">
    <video key={x.id} ref={el} src={film(x)} poster={poster(x)} muted playsInline loop={!onDone} preload="auto" aria-label={`${x.name}: ${x.what}`} onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={onDone} onError={() => { if (onDone) onDone(); else setBad(true); }} />
    <button className="fxr-play" aria-label={on ? "Stop" : `Play ${x.name}`} data-on={on || undefined} onClick={() => { const v = el.current; if (!v) return; if (v.paused) void v.play().catch(() => undefined); else v.pause(); }}><Icon n={on ? "pause" : "play"} size={26} /></button></div>
    {bad ? <p className="warn" role="alert">This clip didn't load. Check your connection and tap it again.</p> : null}
  </div>;
}

export function Effects({ onPhone }: { onPhone: (c: PhoneClip) => void }) {
  const favs = useFavorites(), [kind, setKind] = useState<FxKind | "favorites">("opener"), [q, setQ] = useState(""), [id, setId] = useState(ALL_FX[0].id), [all, setAll] = useState(false);
  const x = findFx(id)!, f = x.reel, [set, setSet] = useState<{ words: string; ink: string; strong: number }>({ words: "", ink: "", strong: 1 }), top = useRef<HTMLDivElement>(null);
  const words = q.trim(), list = words ? allFx(words) : kind === "favorites" ? ALL_FX.filter(e => favs.list.some(s => s.kind === "effect" && s.id === e.id)) : ALL_FX.filter(e => e.kind === kind);
  const use = usePickClip(c => { if (f) onPhone({ ...c, fx: { id: f.id, amount: set.strong, ...(f.text ? { text: set.words } : {}), ...(set.ink ? { color: set.ink } : {}) } }); });
  const show = (e: AnyFx) => { setId(e.id); setSet({ words: e.reel?.text || "", ink: "", strong: e.reel?.amount ?? 1 }); };
  const toTop = () => { if (matchMedia("(max-width: 899px)").matches) top.current?.scrollIntoView({ block: "start", behavior: still() ? "auto" : "smooth" }); };
  const pick = (e: AnyFx) => { setAll(false); show(e); toTop(); };
  /** Plays what is on the page one after another, then the next group, until the last effect or a tap. */
  const next = () => { const i = list.findIndex(e => e.id === id); if (list[i + 1]) { show(list[i + 1]); return; }
    const k = FX_KINDS.findIndex(g => g[0] === kind); if (words || kind === "favorites" || k < 0 || !FX_KINDS[k + 1]) { setAll(false); return; }
    setKind(FX_KINDS[k + 1][0]); show(ALL_FX.find(e => e.kind === FX_KINDS[k + 1][0])!); };
  const playAll = () => { if (all) { setAll(false); return; } if (list[0]) { show(list[0]); setAll(true); toTop(); } };
  const tab = (k: FxKind | "favorites") => { setAll(false); setQ(""); setKind(k); };
  const also = tools.filter(t => (t.category === "captions" || t.category === "audio") && isReady(t));
  return <><div className="fxr" ref={top}>
    {f ? <ReelStage key={all ? "all" : "one"} f={f as ReelFx} words={set.words} ink={set.ink} strong={set.strong} playing={all} onDone={all ? next : undefined} /> : <FilmStage x={x} onDone={all ? next : undefined} />}
    <div className="fxr-info"><div className="fxr-name"><h2>{x.name}</h2><Fav favs={favs} kind="effect" id={x.id} name={x.name} /></div><p>{x.what}</p>
      {f ? <>
        {f.text ? <label className="fxr-words">Words<textarea rows={Math.min(3, set.words.split("\n").length)} maxLength={120} value={set.words} onChange={e => setSet({ ...set, words: e.target.value })} /></label> : null}
        <label className="fxr-strong">Strength<input type="range" min={0.1} max={1} step={0.05} value={set.strong} onChange={e => setSet({ ...set, strong: Number(e.target.value) })} /></label>
        {inked(f) ? <label className="fxr-ink">Color<input type="color" value={(set.ink || f.ink || "#FFF8ED").toLowerCase()} onChange={e => setSet({ ...set, ink: e.target.value.toUpperCase() })} /></label> : null}
        {use.input}<button className="btn fxr-use" disabled={use.busy || (!!f.text && !set.words.trim())} onClick={use.pick}>{use.busy ? "Opening your video…" : "Use it on a video"}</button>
        {use.err ? <p className="warn" role="alert">{use.err}</p> : null}</> : <p className="fxr-auto">Your editor adds this one by itself, where it fits.</p>}
      <FavFull favs={favs} /></div>
    <div className="fxr-list"><p className="fxr-one">Your editor picks from all {ALL_FX.length} of these for every new Cinematic and Yap.</p>
      <div className="fxr-bar"><input type="search" aria-label="Find an effect" placeholder="Find an effect" value={q} onChange={e => { setAll(false); setQ(e.target.value); }} />
        <div className="lib-tabs" role="group" aria-label="Kind of effect">{FX_KINDS.map(([k, name]) => <button key={k} aria-pressed={!words && kind === k} onClick={() => tab(k)}>{name} <small>{ALL_FX.filter(e => e.kind === k).length}</small></button>)}
          <button aria-pressed={!words && kind === "favorites"} onClick={() => tab("favorites")}>Saved</button></div></div>
      {list.length ? <><button className="btn ghost fxr-all" aria-pressed={all} onClick={playAll}><Icon n={all ? "pause" : "play"} size={18} />{all ? "Stop" : "Play them all"}</button>
        <ul>{list.map(e => <li key={e.id}><button aria-pressed={e.id === id} onClick={() => pick(e)}>{e.reel ? <FxThumb f={e.reel} /> : <img src={poster(e)} alt="" loading="lazy" decoding="async" width={135} height={240} />}<b>{e.name}</b></button></li>)}</ul></>
        : <p className="empty">{words ? "No effect matches that." : "Nothing saved yet. Tap the bookmark on one you like."}</p>}</div>
  </div>
  <section className="fx-lib"><h3>Also in every edit</h3><div className="chips">{also.map(t => <span key={t.id} className="plain-chip">{cap(t.name)}</span>)}</div>
    <h3>Basics in the editor</h3><div className="chips">{EDITOR.map(e => <span key={e} className="plain-chip">{e}</span>)}</div></section></>;
}
