import { useState } from "react";
import { Icon } from "../screens/icons";
import { NewIdea } from "../room/parts";
import { comingUp, waiting } from "../room/posts";
import type { ModeId } from "../room/modes";
import type { Lab } from "../room/Room";
import { near } from "../room/dates";
import { useCuts, VideoCard } from "./Shelf";
import { postItem, seenCut, STEPS } from "./items";

/** Every Cinematic, Yap and Music video that isn't out yet, by the step it is on. Starting one opens it. */
export function RoomProjects({ lab, onOpen }: { lab: Lab; onOpen: (id: string) => void }) {
  const [mode, setMode] = useState<ModeId>("cinematic"), [step, setStep] = useState(-1), cuts = useCuts(lab.posts);
  const all = [...comingUp(lab.posts), ...waiting(lab.posts)].flatMap(p => { const i = postItem(seenCut(p, cuts.has(p.id)), lab.today); return i ? [i] : []; }), here = all.filter(i => step < 0 || i.step === step), out = lab.posts.filter(p => p.stage === "posted");
  return <section className="rp">
    <NewIdea lab={lab} mode={mode} setMode={setMode} button="Start" done={p => onOpen(p.id)} />
    {all.length ? <><div className="rp-steps" role="group" aria-label="Show one step">{["All", ...STEPS].map((name, i) => { const n = i ? all.filter(x => x.step === i - 1).length : all.length; return i && !n ? null : <button key={name} aria-pressed={step === i - 1} onClick={() => setStep(i - 1)}>{name} <small>{n}</small></button>; })}</div>
      <ul className="rp-list">{here.map(i => <li key={i.key}><VideoCard item={i} from={cuts.get(i.post!.id)} today={lab.today} open={x => onOpen(x.post!.id)} /></li>)}</ul></> : null}
    {out.length ? <details className="rp-out"><summary>Posted, {out.length}</summary><ul>{out.map(p => <li key={p.id}><button className="vh-row" onClick={() => onOpen(p.id)}><span className="x"><b>{p.title}</b>{p.postDate ? <small>{near(p.postDate, lab.today)}</small> : null}</span><Icon n="right" size={20} /></button></li>)}</ul></details> : null}
  </section>;
}
