import { useEffect, useMemo, useRef, useState } from "react";
import { SOUND_FX, SOUND_GROUPS, SOUND_ID, soundFx, wav, type SoundFx, type SoundGroup } from "../lib/soundfx";
import { canHandOver } from "../lib/saveFile.ts";
import { Fav, FavFull, useFavorites } from "./Fav";
import { usePickClip, type PhoneClip } from "./PhoneEdits";
import { Icon } from "./icons";
import "./reelfx.css";
import "./soundfx.css";

/** Plays one sound at a time, only when he taps it. */
export function useEarful(before?: () => void) {
  const [on, setOn] = useState(""), [bad, setBad] = useState(false), el = useRef<HTMLAudioElement | null>(null), url = useRef("");
  const stop = () => { el.current?.pause(); if (url.current) URL.revokeObjectURL(url.current); url.current = ""; setOn(""); };
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps
  function play(f: SoundFx) {
    if (on === f.id) { stop(); return; } stop(); before?.(); setBad(false);
    const a = el.current ??= new Audio(); a.onended = stop; url.current = URL.createObjectURL(wav(f)); a.src = url.current; setOn(f.id);
    a.play().catch(e => { if ((e as Error).name === "AbortError") return; stop(); setBad(true); });
  }
  return { on, bad, play, stop };
}
type Pick = SoundGroup | "saved";
/** Kinds, the search box and the list they leave. Used by the page and by the editor's Audio sheet. */
export function useSoundList() {
  const [group, setGroup] = useState<Pick>("whoosh"), [q, setQ] = useState(""), favs = useFavorites(), t = q.trim().toLowerCase();
  const list = useMemo(() => t ? SOUND_FX.filter(f => t.split(/\s+/).every(w => `${f.name} ${f.use} ${SOUND_GROUPS.find(g => g[0] === f.group)![1]}`.toLowerCase().includes(w))) : group === "saved" ? SOUND_FX.filter(f => favs.list.some(x => x.kind === "effect" && x.id === SOUND_ID + f.id)) : SOUND_FX.filter(f => f.group === group), [t, group, favs.list]);
  return { group, setGroup: (g: Pick) => { setQ(""); setGroup(g); }, q, setQ, favs, list, searching: !!t };
}
export function SoundTabs({ l }: { l: ReturnType<typeof useSoundList> }) {
  return <div className="fxr-bar"><input type="search" aria-label="Find a sound" placeholder="Find a sound" value={l.q} onChange={e => l.setQ(e.target.value)} />
    <div className="lib-tabs" role="group" aria-label="Kind of sound">{SOUND_GROUPS.map(([g, name]) => <button key={g} aria-pressed={!l.searching && l.group === g} onClick={() => l.setGroup(g)}>{name} <small>{SOUND_FX.filter(f => f.group === g).length}</small></button>)}
      <button aria-pressed={!l.searching && l.group === "saved"} onClick={() => l.setGroup("saved")}>Saved</button></div></div>;
}
const secs = (f: SoundFx) => (f.secs < 1 ? f.secs.toFixed(1) : String(+f.secs.toFixed(1))) + " s";
const nothing = (searching: boolean) => <p className="empty">{searching ? "No sound matches that." : "Nothing saved yet. Tap the bookmark on one you like."}</p>;

/** Library, Sounds: all 50, heard here and taken straight into the editor or saved as a file. */
export function SoundFxLibrary({ onPhone }: { onPhone: (c: PhoneClip) => void }) {
  const l = useSoundList(), ear = useEarful(), [id, setId] = useState(SOUND_FX[0].id), f = soundFx(id)!, [say, setSay] = useState(""), use = usePickClip(c => onPhone({ ...c, sound: id }));
  async function save() {
    setSay(""); const name = f.name.replace(/[^\w-]+/g, " ") + ".wav", b = wav(f);
    if (canHandOver(name)) { try { await navigator.share({ files: [new File([b], name, { type: "audio/wav" })] }); return; } catch (e) { if ((e as Error).name === "AbortError") return; } }
    const a = document.createElement("a"), u = URL.createObjectURL(b); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 30000); setSay("Saved to your downloads.");
  }
  return <div className="sfx">
    <div className="sfx-now"><button className="sfx-play" aria-label={ear.on === id ? "Stop" : `Play ${f.name}`} onClick={() => ear.play(f)}><Icon n={ear.on === id ? "pause" : "play"} size={26} /></button>
      <div><h3>{f.name}</h3><p>For {f.use}.</p></div>
      <div className="sfx-acts">{use.input}<button className="btn" disabled={use.busy} onClick={() => { ear.stop(); use.pick(); }}>{use.busy ? "Opening your video…" : "Use it on a video"}</button><button className="btn ghost" onClick={() => void save()}>Save the sound</button></div>
      {use.err ? <p className="warn" role="alert">{use.err}</p> : null}{ear.bad ? <p className="warn" role="alert">This browser didn't play it. Tap it again.</p> : null}{say ? <p className="meta" role="status">{say}</p> : null}<FavFull favs={l.favs} /></div>
    <SoundTabs l={l} />
    {l.list.length ? <ul className="sfx-list">{l.list.map(x => <li key={x.id}><button className="sfx-row" aria-pressed={x.id === id} onClick={() => { setId(x.id); setSay(""); ear.play(x); }}><Icon n={ear.on === x.id ? "pause" : "play"} size={20} /><span><b>{x.name}</b><small>{secs(x)}</small></span></button><Fav favs={l.favs} kind="effect" id={SOUND_ID + x.id} name={x.name} /></li>)}</ul> : nothing(l.searching)}
  </div>;
}
/** The same sounds inside the editor's Audio sheet: tap to hear, Add to drop it at the playhead. */
export function SoundPicker({ add, before }: { add: (f: SoundFx) => void; before: () => void }) {
  const l = useSoundList(), ear = useEarful(before);
  return <div className="sfx in-sheet"><SoundTabs l={l} />{ear.bad ? <p className="warn" role="alert">This browser didn't play it. Tap it again.</p> : null}
    {l.list.length ? <ul className="sfx-list">{l.list.map(x => <li key={x.id}><button className="sfx-row" aria-label={ear.on === x.id ? `Stop ${x.name}` : `Hear ${x.name}`} title={`For ${x.use}`} onClick={() => ear.play(x)}><Icon n={ear.on === x.id ? "pause" : "play"} size={20} /><span><b>{x.name}</b><small>{secs(x)}</small></span></button><button className="sfx-add" aria-label={`Add ${x.name}`} onClick={() => { ear.stop(); add(x); }}>Add</button></li>)}</ul> : nothing(l.searching)}</div>;
}
