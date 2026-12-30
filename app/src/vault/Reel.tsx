import { useEffect, useRef, useState } from "react";
import { Icon } from "../screens/icons";
import { Thumb } from "../screens/Projects";
import { when, type Item } from "./items";

/** A plain figure where a project has no picture of its own yet. Never a stock or made-up person. */
export const Figure = () => <svg className="figure" viewBox="0 0 200 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><ellipse cx="100" cy="82" rx="33" ry="42" /><ellipse cx="67" cy="86" rx="6" ry="11" /><ellipse cx="133" cy="86" rx="6" ry="11" /><path d="M80 108h40v26c2 9 14 12 30 17 20 6 29 22 32 49H18c3-27 12-43 32-49 16-5 28-8 30-17z" /></svg>;
/** Which picture goes with what it is waiting on. */
const MARK = ["spark", "script", "video", "pencil", "eye", "send"];

/** One project held in a sheet of glass film. */
export function FilmCard({ item, today }: { item: Item; today: string }) {
  return <><span className="fc-pic"><Figure />{item.video ? <Thumb v={item.video} cover /> : null}{item.preview ? <i className="fc-play" aria-hidden="true"><Icon n="play" size={26} /></i> : null}
    <b className="fc-name">{item.title}{item.date ? <small>{when(item, today)}</small> : null}</b></span>
    <span className="fc-state"><Icon n={MARK[item.step]} size={18} />{item.state}</span></>;
}

/** The projects as a turn of film: the one that needs him in the middle. Tap a side one to bring it round, tap the middle one to open it. */
export function Reel({ items, mid, open, today }: { items: Item[]; mid: number; open: (i: Item) => void; today: string }) {
  const [at, setAt] = useState(mid), touched = useRef(false), from = useRef<number | null>(null), moved = useRef(false), n = Math.min(at, items.length - 1);
  // A list that loads in two parts settles on what matters most, until he turns it himself.
  useEffect(() => { if (!touched.current) setAt(mid); }, [mid, items.length]);
  const turn = (to: number) => { touched.current = true; setAt(Math.max(0, Math.min(items.length - 1, to))); };
  const end = (x: number) => { if (from.current === null) return; const d = x - from.current; from.current = null; if (Math.abs(d) > 40) { moved.current = true; turn(n + (d < 0 ? 1 : -1)); setTimeout(() => { moved.current = false; }, 60); } };
  return <div className="reel3" role="group" aria-roledescription="carousel" aria-label="Your projects" onKeyDown={e => { if (e.key === "ArrowLeft") turn(n - 1); else if (e.key === "ArrowRight") turn(n + 1); }}>
    <div className="r3-stage" onPointerDown={e => { from.current = e.clientX; }} onPointerUp={e => end(e.clientX)} onPointerCancel={() => { from.current = null; }} onPointerLeave={e => end(e.clientX)}>
      {items.map((x, i) => { const off = i - n, far = Math.abs(off) > 2; return <button key={x.key} className="film-card" data-off={Math.max(-3, Math.min(3, off))} tabIndex={off ? -1 : 0} aria-hidden={off ? true : undefined}
        style={{ zIndex: 9 - Math.abs(off), visibility: far ? "hidden" : undefined }} aria-label={`${x.title}. ${x.state}. ${x.go}`} onClick={() => { if (moved.current) return; if (off) turn(i); else open(x); }}><FilmCard item={x} today={today} /></button>; })}
    </div>
    {items.length > 1 ? <div className="r3-nav"><button aria-label="Project before" disabled={!n} onClick={() => turn(n - 1)}><Icon n="left" size={20} /></button>
      <span role="status"><span className="sr-only">{`${items[n].title}, ${n + 1} of ${items.length}`}</span>{items.map((x, i) => <i key={x.key} className={i === n ? "on" : ""} aria-hidden="true" />)}</span>
      <button aria-label="Next project" disabled={n === items.length - 1} onClick={() => turn(n + 1)}><Icon n="right" size={20} /></button></div> : null}
  </div>;
}
