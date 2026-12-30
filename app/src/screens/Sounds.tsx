import { useEffect, useState } from "react";
import { changeDoc, loadDoc, rowsOf } from "../lib/studioDocs";
import { nextSound, poolOf, PROMPTS, SOUNDS, soundsOn, type Pool } from "../lib/postKit.ts";
import { CopyPrompt } from "./CopyPrompt";
import type { PhoneClip } from "./PhoneEdits";
import { SoundFxLibrary } from "./SoundFx";
import "./library.css";
import "./postKit.css";

// Library, Sounds: the 50 sound effects, then his short list: which of the approved sounds are in play, and which one comes next. Saves only the new document
// profile/sounds {off: [names], last, updatedAt}. The AI Director and the renderer don't read it, and the page says so.
export function Sounds({ onPhone }: { onPhone: (c: PhoneClip) => void }) {
  return <section className="lib kit"><h2 className="sr-only">Sounds</h2><SoundFxLibrary onPhone={onPhone} />
    <details className="sfx-pool"><summary>My short list for an editor</summary><ShortList /></details></section>;
}
function ShortList() {
  const [pool, setPool] = useState<Pool | null>(null), [rules, setRules] = useState<{ label?: unknown; value?: unknown }[]>([]), [bad, setBad] = useState(false), [tries, setTries] = useState(0), [say, setSay] = useState("");
  useEffect(() => {
    let live = true; setBad(false);
    Promise.all([loadDoc("profile", "sounds"), loadDoc("profile", "style")]).then(([d, st]) => { if (live) { setPool(poolOf(d)); setRules(rowsOf(st, "rules")); } }, () => { if (live) setBad(true); });
    return () => { live = false; };
  }, [tries]);
  async function save(change: (p: Pool) => Partial<Pool>) {
    setSay("");
    try { setPool(poolOf(await changeDoc("profile", "sounds", d => ({ ...change(poolOf(d)), updatedAt: new Date().toISOString() })))); }
    catch { setSay("That did not save. Check your connection and try again."); }
  }
  const flip = (name: string, on: boolean) => void save(p => ({ off: on ? p.off.filter(x => x !== name) : [...p.off.filter(x => x !== name), name] }));
  if (bad) return <div><p className="warn" role="alert">Your short list didn't load. Check your connection.</p><button className="btn ghost" onClick={() => setTries(n => n + 1)}>Try again</button></div>;
  if (!pool) return <div><p className="meta" role="status">Loading…</p></div>;
  const on = soundsOn(pool), last = SOUNDS.find(x => x[0] === pool.last);
  return <div>
    <p>Your sound pool for edits you make yourself or hand to an editor. The AI Director doesn't use this list.</p>
    {say ? <p className="warn" role="alert">{say}</p> : null}
    <div className="box-s"><h3>Next sound</h3>
      <div role="status">{last ? <><p className="sound-next">{last[0]}</p><p className="meta">Use it for {last[1]}.</p></> : <p className="meta">Tap the button to pick one.</p>}</div>
      <div className="kit-acts"><button className="btn" disabled={!on.length} onClick={() => void save(p => ({ last: nextSound(p) || "" }))}>Pick my next sound</button></div>
      <p className="meta">{on.length ? on.length > 1 ? "Never the same sound twice in a row." : "Only one sound is on, so it repeats." : "Turn on at least one sound."}</p></div>
    <div className="box-s"><h3>{on.length} of {SOUNDS.length} on</h3>
      <div>{SOUNDS.map(([name, use]) => { const is = !pool.off.includes(name); return <button key={name} className="sound-row" role="switch" aria-checked={is} aria-label={name} onClick={() => flip(name, !is)}><span><b>{name}</b><small>For {use}</small></span><i aria-hidden="true" /></button>; })}</div></div>
    <div className="box-s"><h3>Hand it to an editor</h3><p className="meta">Your house style rules and the sounds that are on, ready to paste into Claude or send.</p>
      <CopyPrompt label="Copy my editing rules" text={() => PROMPTS.edit(rules, pool)} /></div>
  </div>;
}
