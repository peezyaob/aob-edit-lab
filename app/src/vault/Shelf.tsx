import { useEffect, useRef, useState } from "react";
import { Icon } from "../screens/icons";
import { Thumb } from "../screens/Projects";
import { watchCuts, VIDEOS2 } from "../room/clips";
import { workOf, type Post } from "../room/posts";
import type { From } from "../lib/stills";
import { when, type Item } from "./items";

// A finished cut's link ends after an hour, so an answer is kept for half of that. "Not done yet" is never kept.
const KEEP = 30 * 60000, asked = new Map<string, { at: number; cut: Promise<From | null> }>();
/** The finished cut of a Cinematic, Yap or Music video: the one he picked, or else the first that is done. Only reads. */
function cutOf(p: Post): Promise<From | null> {
  const w = workOf(p), id = w.clips?.id; if (!id) return Promise.resolve(null);
  const key = [p.id, id, w.cut ?? "", p.updatedAt].join("/"), had = asked.get(key); if (had && Date.now() - had.at < KEEP) return had.cut;
  const cut = watchCuts(p.id, id, p.mode === "music" ? VIDEOS2 : undefined).then(({ cuts }) => {
    const done = cuts.filter(c => c.state === "done" && c.url), c = done.find(x => x.index === w.cut) || done[0];
    if (!c) asked.delete(key);
    return c ? { key: `room/${id}/${c.index}/${c.at}`, url: c.url } : null;
  }, () => { asked.delete(key); return null; });
  asked.set(key, { at: Date.now(), cut }); return cut;
}
/** Which of these projects have a finished cut, and where it is. */
export function useCuts(posts: Post[]): Map<string, From> {
  const [cuts, setCuts] = useState(new Map<string, From>()), want = posts.filter(p => p.stage === "filmed" || p.stage === "cut" || p.stage === "approved");
  const key = want.map(p => p.id + p.updatedAt).join();
  useEffect(() => {
    let live = true;
    want.forEach(p => void cutOf(p).then(c => { if (live && c) setCuts(m => m.get(p.id)?.key === c.key ? m : new Map(m).set(p.id, c)); }));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return cuts;
}

/** One project: a picture from the video itself, or its name on paper while there is no footage. Never a stock or made-up person. */
export function VideoCard({ item, from, today, open }: { item: Item; from?: From; today: string; open: (i: Item) => void }) {
  return <button className="pj" aria-label={`${item.title}. ${item.state}. ${item.go}`} onClick={() => open(item)}>
    {item.video || from ? <Thumb v={item.video} from={from} cover /> : null}
    <span className={"pj-state" + (item.rank < 2 ? " you" : "")}>{item.state}</span>
    {item.preview ? <i className="pj-play" aria-hidden="true"><Icon n="play" size={20} /></i> : null}
    <span className="pj-name"><b>{item.title}</b>{item.date ? <small>{when(item, today)}</small> : null}<em aria-hidden="true">{item.go}<Icon n="right" size={16} /></em></span>
  </button>;
}

/** The projects in a row, the one that needs him first. */
export function Shelf({ items, cuts, open, all, today }: { items: Item[]; cuts: Map<string, From>; open: (i: Item) => void; all: () => void; today: string }) {
  const row = useRef<HTMLUListElement>(null), [ends, setEnds] = useState({ left: true, right: true });
  const look = () => { const r = row.current; if (r) setEnds({ left: r.scrollLeft < 8, right: r.scrollLeft + r.clientWidth > r.scrollWidth - 8 }); };
  useEffect(() => { look(); addEventListener("resize", look); return () => removeEventListener("resize", look); }, [items.length]);
  const turn = (by: number) => row.current?.scrollBy({ left: by * row.current.clientWidth * .8, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return <section className="vs" aria-label="Your videos">
    <header><h3>Your videos</h3><button className="link" onClick={all}>See all</button>
      {ends.left && ends.right ? null : <span className="vs-turn"><button aria-label="Videos before" disabled={ends.left} onClick={() => turn(-1)}><Icon n="left" size={20} /></button><button aria-label="More videos" disabled={ends.right} onClick={() => turn(1)}><Icon n="right" size={20} /></button></span>}</header>
    <ul ref={row} onScroll={look}>{items.map(x => <li key={x.key}><VideoCard item={x} from={x.post && cuts.get(x.post.id)} today={today} open={open} /></li>)}</ul>
  </section>;
}
