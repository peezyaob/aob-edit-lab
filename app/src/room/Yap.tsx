import { useState } from "react";
import { MOST_SECONDS } from "../../../supabase/functions/_shared/cut";
import { startCut, type Reel } from "./clips";
import type { Cuss } from "./modes";
import { reelPost, stageSays, workOf, type Post } from "./posts";
import type { Lab } from "./Room";

// What only a yap has (Peezy's answers, 2026-12-30): two ways in, the cussing question, and the Reels found inside the long one.
/** He just talks and the Lab finds the points, or the Director helps with a topic and a loose outline first. */
export const Ways = ({ talk, pick }: { talk: boolean; pick: (talk: boolean) => void }) => <div className="pair ways" role="group" aria-label="How do you want to do it">
  <button aria-pressed={!talk} onClick={() => talk && pick(false)}>Help me plan it</button><button aria-pressed={talk} onClick={() => !talk && pick(true)}>I'll just talk</button></div>;
export const TalkTips = () => <p className="tips">Set the camera and go, up to {MOST_SECONDS / 60} minutes. Move around. If you mess up, say the line again and the Lab keeps the best one.</p>;
/** Asked for every video, so nothing is picked for him. */
export const Cussing = ({ value, pick }: { value?: Cuss; pick: (c: Cuss) => void }) => <div className="r-own"><b>Cussing in this one?</b><div className="pair" role="group" aria-label="Cussing in this one">
  <button aria-pressed={value === "keep"} onClick={() => pick("keep")}>Keep it</button><button aria-pressed={value === "mute"} onClick={() => pick("mute")}>Mute it</button></div></div>;

/** The full yap always stays. Each Reel he wants becomes a video of its own, free, because the Director already cut it. */
export function Reels({ lab, post, reels }: { lab: Lab; post: Post; reels: Reel[] }) {
  const [busy, setBusy] = useState(0), madeOf = (r: Reel) => lab.posts.find(p => { const f = p.mode === "yap" && workOf(p).from; return f && f.post === post.id && f.cut === r.index; });
  if (!reels.length) return null;
  async function makeIt(r: Reel) {
    if (busy) return; setBusy(r.index);
    let p: Post; try { p = await reelPost(post, r); } catch { setBusy(0); return lab.tell("That didn't save. Try again."); }
    lab.add(p);
    try { await startCut(p.id, workOf(p).clips!.id, r.index); lab.tell(`Making "${r.name}".`); } catch (e) { lab.tell(e instanceof Error ? e.message : "It's saved, but it didn't start. Open it to try again."); }
    setBusy(0);
  }
  return <div className="found reels"><h3>{reels.length === 1 ? "A Reel in this yap" : `${reels.length} Reels in this yap`}</h3><ul>{reels.map(r => { const p = madeOf(r); return <li key={r.index}><span><b>{r.name}</b><small>{r.seconds} sec. {r.why}</small></span>
    {p ? <a className="line-btn" href={"#edit/" + p.id} aria-label={`Open ${p.title}, ${stageSays(p)}`}>Open it</a> : <button className="line-btn" disabled={!!busy} aria-label={`Make ${r.name}, free`} onClick={() => void makeIt(r)}>{busy === r.index ? "Starting" : "Make it"}</button>}</li>; })}</ul>
    {reels.some(r => !madeOf(r)) ? <small className="cost">Free. Each one is its own video, with its own day.</small> : null}</div>;
}
