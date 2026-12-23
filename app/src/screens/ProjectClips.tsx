import { useEffect, useState } from "react";
import { direction } from "../../../supabase/functions/_shared/performer.ts";
import { effectClips, requestClips, type ProjectClip } from "../lib/projectClips";
import { loadCollection } from "../lib/studioDocs";
import { sb } from "../lib/supabase";
import { clock } from "../lib/recipeView";
import { CompareEffect } from "./CompareEffect";

type Found = "yes" | "no" | "slow";
/** Can this device play it, and read its picture? The editor needs both, and a saved link can also be a web page. */
const probe = (url: string) => new Promise<Found>(done => {
  const v = document.createElement("video"), end = (x: Found) => { clearTimeout(late); v.onloadedmetadata = v.onerror = null; v.removeAttribute("src"); v.load(); done(x); }, late = setTimeout(() => end("slow"), 15000);
  v.crossOrigin = "anonymous"; v.muted = true; v.playsInline = true; v.preload = "metadata"; v.onloadedmetadata = () => end(v.videoWidth > 0 && v.duration > 0 ? "yes" : "no"); v.onerror = () => end("no"); v.src = url;
});
// One at a time: phones allow few videos at once, and the page's own player comes first.
let line: Promise<unknown> = Promise.resolve();
const playable = (url: string, wanted: () => boolean) => { const mine = line.then(() => wanted() ? probe(url) : "slow" as Found); line = mine; return mine; };
/** Finished AI clips of this video. Making, pricing and approving stay where they were. */
export function ProjectClips({ videoId, uploadId, onUse }: { videoId: string; uploadId: string; onUse?: (clip: { name: string; url: string }) => void }) {
  const [list, setList] = useState<ProjectClip[]>([]), [missed, setMissed] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true; setMissed(false);
    const effects = sb.functions.invoke("aob-ai-director", { body: { action: "fx-list", contentVideoId: uploadId } }).then(({ data, error }) => { if (error || data?.error) throw new Error("list"); return effectClips(data?.items, p => direction(p)); });
    void Promise.allSettled([loadCollection("higgsfield").then(d => requestClips(d, { id: videoId, uploadId })), effects]).then(r => { if (live) { setList(r.flatMap(x => x.status === "fulfilled" ? x.value : [])); setMissed(r.some(x => x.status === "rejected")); } });
    return () => { live = false; };
  }, [videoId, uploadId, tries]);
  if (!list.length && !missed) return null;
  return <section className="card extras" id="ai-clips"><h3>Finished AI clips</h3>
    {missed ? <p className="meta" role="status">Some AI clips didn't load. <button className="link" onClick={() => setTries(n => n + 1)}>Try again</button></p> : null}
    {list.length ? <ul className="fxlist">{list.map(c => <Clip key={c.key + tries} c={c} uploadId={uploadId} onUse={onUse} />)}</ul> : null}
  </section>;
}
function Clip({ c, uploadId, onUse }: { c: ProjectClip; uploadId: string; onUse?: (clip: { name: string; url: string }) => void }) {
  const [ok, setOk] = useState<Found | null>(null), [n, again] = useState(0);
  useEffect(() => { if (!c.url) return; let live = true; setOk(null); void playable(c.url, () => live).then(x => { if (live) setOk(x); }); return () => { live = false; }; }, [c.url, n]);
  return <li><b>{c.name}</b>
    {c.start !== null && c.seconds ? <span className="meta">Covers {clock(c.start)} to {clock(c.start + c.seconds)} of the original footage.</span> : null}
    {!c.url ? <p className="meta">Marked done, but no clip link was saved, so there is nothing to play or add.</p> : ok === null ? <p className="meta" role="status">Checking the file…</p>
      : ok === "yes" ? <>{c.start !== null && c.seconds ? <CompareEffect id={uploadId} start={c.start} seconds={c.seconds} result={c.url} /> : <><video src={c.url} controls playsInline preload="metadata" /><p className="meta">No start second was saved, so it can't be lined up with the original.</p></>}
        {onUse ? <button className="btn" onClick={() => onUse({ name: c.name, url: c.url })}>Put it in the edit</button> : <p className="meta">It can go in the edit once a version is finished.</p>}</>
      : <><p className="meta">{ok === "slow" ? "The file didn't load in time, so it can't go in the edit yet. Check your connection." : "This link isn't a video the editor can open here, so it can't go in the edit yet."}</p><div className="chips"><a className="btn ghost" href={c.url} target="_blank" rel="noopener">Open the link</a><button className="btn ghost" onClick={() => again(n + 1)}>Check again</button></div></>}
  </li>;
}
