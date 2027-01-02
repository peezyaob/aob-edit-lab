import { useEffect, useMemo, useState } from "react";
import { cleanRoll, type Roll } from "../../../supabase/functions/_shared/broll";
import { loadCollection } from "../lib/studioDocs";
import { fitting, pick } from "../vault/broll";
import { limitsOf } from "./clips";
import { call } from "./director";
import type { ModeId, Work } from "./modes";
import { rework, workOf, type Post } from "./posts";
import type { Lab } from "./Room";

// Clips from his B-roll library, in a new video (owner, 2027-01-02: "reused when fit for a new video"), in every kind of video.
const roomFor = (w: Work, mode: ModeId) => { const { most, seconds } = limitsOf(mode); return { clips: most - (w.clips?.n || 0), seconds: w.clips?.secs ? seconds - w.clips.secs : w.clips ? 60 : seconds }; };
/** Saved clips go in once for an upload, so a second try never adds others. */
const chosen = (w: Work, all: Roll[], mode: ModeId) => w.roll?.in.length ? [] : fitting(pick(w.shots, all, w.roll?.off), roomFor(w, mode));
export type Link = { still?: string; clip?: string };
export const linksFor = (ids: string[], clips = false) => call<{ links: Record<string, Link> }>("lab-broll", { action: "links", ids, clips }).then(r => r.links);

/** Puts the saved clips on the video, right before its first cut. If anything goes wrong the cut goes on with his own clips. */
export async function addSaved(lab: Lab, id: string) {
  try {
    let post = null as Post | null; await lab.change(id, now => { post = now; return {}; }); const p = post as Post | null, w = p && workOf(p); if (!p || !w?.clips || w.from) return;
    const mine = chosen(w, (await loadCollection("broll")).map(cleanRoll), p.mode); if (!mine.length) return;
    const { used } = await call<{ used: { id: string; path: string; seconds: number }[] }>("lab-broll", { action: "use", postId: id, videoId: w.clips.id, ids: mine.map(m => m.roll.id) }); if (!used.length) return;
    const { n } = await call<{ n: number }>("room-cut", { action: "clips", postId: id, videoId: w.clips.id, title: p.title, paths: used.map(u => u.path) });
    await lab.change(id, now => rework({ ...now, mode: p.mode }, x => ({ clips: x.clips && { ...x.clips, n, ...(x.clips.secs ? { secs: x.clips.secs + used.reduce((a, u) => a + u.seconds, 0) } : {}) }, roll: { off: x.roll?.off || [], in: [...new Set([...x.roll?.in || [], ...used.map(u => u.id)])], put: [...x.roll?.put || [], ...used.map(u => { const m = mine.find(m => m.roll.id === u.id)!; return { file: u.path.split("/").pop()!, shot: m.shot, name: m.roll.desc }; })] } })));
  } catch { lab.tell("Your saved B-roll couldn't be added. The cut uses your new clips."); }
}

/** What goes in, and why, before he pays for a cut. */
export function Saved({ lab, post, w }: { lab: Lab; post: Post; w: Work }) {
  const [all, setAll] = useState<Roll[]>([]), [links, setLinks] = useState<Record<string, Link>>({});
  useEffect(() => { loadCollection("broll").then(l => setAll(l.map(cleanRoll)), () => undefined); }, []);
  const mine = useMemo(() => chosen(w, all, post.mode), [w, all, post.mode]), ids = mine.map(m => m.roll.id).join(), set = (how: (w: Work) => Partial<Work>, says?: string, undo?: () => void) => lab.change(post.id, now => rework(now, how)).then(ok => { if (ok && says) lab.tell(says, undo); });
  useEffect(() => { if (ids) linksFor(ids.split(",")).then(l => setLinks(o => ({ ...o, ...l })), () => undefined); }, [ids]);
  const put = (id: string, out: boolean) => set(x => ({ roll: { ...x.roll, in: x.roll?.in || [], off: out ? [...new Set([...x.roll?.off || [], id])] : (x.roll?.off || []).filter(o => o !== id) } }), out ? "Taken out of this video." : undefined, out ? () => void put(id, false) : undefined);
  const gone = w.roll?.in.length || 0;
  if (!mine.length) return gone ? <p className="sending">{gone === 1 ? "1 clip from your B-roll is in this video." : `${gone} clips from your B-roll are in this video.`}</p> : null;
  return <section className="saved-roll" aria-label="From your B-roll"><h3>From your B-roll</h3><p>{mine.length === 1 ? "This clip fits" : "These clips fit"} shots you haven't ticked as filmed. {mine.length === 1 ? "It goes" : "They go"} in with your clips.</p>
    <ul>{mine.map(m => <li key={m.roll.id}>{links[m.roll.id]?.still ? <img src={links[m.roll.id].still} alt="" /> : <i aria-hidden="true" />}<span><b>{m.roll.desc}</b><small>For: {m.shot}</small><small>{m.his ? m.why : `Fits: ${m.why}`}</small></span><button className="r-text" aria-label={"Take out " + m.roll.desc} onClick={() => void put(m.roll.id, true)}>Take out</button></li>)}</ul></section>;
}
