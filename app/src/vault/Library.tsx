import { lazy, Suspense, useEffect, useState } from "react";
import { loadVideos, type Video } from "../lib/labDocs";
import { changeDoc, loadCollection, type Doc } from "../lib/studioDocs";
import { mmss } from "../lib/videoCard";
import type { Lab } from "../room/Room";
import { Icon } from "../screens/icons";
import { Thumb } from "../screens/Projects";
import { Broll } from "./Broll";
import { filesOf, find, KINDS, kindName, type File, type Kind, type Sort } from "./files";

const Plan = lazy(() => import("../screens/Plan").then(m => ({ default: m.Plan })));
const SHELF = "room_shelf", PAGE = 24;
type Data = { videos: Video[]; broll: Doc[]; shelf: Map<string, string> };

/** Every clip and finished video in one place (Creator Vault, built to Peezy's Library picture). A folder is a label he gives; the file itself never moves. */
export function Library({ lab, onOpen, onAdd }: { lab: Lab; onOpen: (v: Video) => void; onAdd: () => void }) {
  const [d, setD] = useState<Data | null>(null), [bad, setBad] = useState(false), [q, setQ] = useState(""), [kind, setKind] = useState<Kind | "none" | "">(""), [sort, setSort] = useState<Sort>("new"), [most, setMost] = useState(PAGE), [more, setMore] = useState(false);
  const load = () => { setBad(false); Promise.all([loadVideos(), loadCollection("broll"), loadCollection(SHELF)]).then(([videos, broll, shelf]) => setD({ videos, broll, shelf: new Map(shelf.map(x => [x.id, String(x.kind || "")])) }), () => setBad(true)); };
  useEffect(load, []);
  if (bad) return <div className="empty" role="alert"><p>Your library didn't load. Check your connection.</p><button className="btn" onClick={load}>Try again</button></div>;
  if (!d) return <div className="skel" role="status"><span className="sr-only">Loading your library</span><i /><i /><i /></div>;
  const files = filesOf(d.videos, d.broll, lab.posts, d.shelf), hit = find(files, q, kind, sort), count = (k: Kind | "none") => files.filter(f => k === "none" ? !f.kind : f.kind === k).length, loose = count("none");
  async function file(f: File, to: Kind | "", undo = true) {
    const was = f.kind as Kind | "", show = (k: string) => setD(x => x && { ...x, shelf: new Map(x.shelf).set(f.key, k) });
    try { await changeDoc(SHELF, f.key, () => ({ kind: to, updatedAt: new Date().toISOString() })); show(to); lab.tell(to ? `${f.title} is in ${kindName(to)}.` : `${f.title} is out of its folder.`, undo ? () => void file({ ...f, kind: to }, was, false) : undefined); }
    catch { lab.tell("That didn't save. Try again."); }
  }
  const open = (f: File) => { if (f.post) location.hash = "edit/" + f.post.id; else if (f.video) { const v = d!.videos.find(x => x.id === f.video!.id); if (v) onOpen(v); } };
  const go = (k: Kind | "none" | "") => { setKind(k); setMost(PAGE); };
  return <div className="lib">
    <header className="lib-top"><h1 className="page-h">Library</h1><label className="lib-find"><Icon n="search" size={20} /><span className="sr-only">Search your library</span><input type="search" value={q} placeholder="Search your library" onChange={e => { setQ(e.target.value); setMost(PAGE); }} /></label><button className="btn" onClick={onAdd}><Icon n="plus" size={22} />Add clips</button></header>
    <div className="lib-tabs" role="group" aria-label="Folder">{([["", "All files", files.length], ...KINDS.map(([k, name]) => [k, name, count(k)]), ...(loose ? [["none", "Not sorted", loose]] : [])] as [Kind | "none" | "", string, number][]).map(([k, name, n]) => <button key={k} aria-pressed={kind === k} onClick={() => go(k)}>{name} <small>{n}</small></button>)}</div>
    {!kind && !q.trim() && files.length ? <ul className="lib-folders">{KINDS.map(([k, name]) => <li key={k}><button onClick={() => go(k)}><i aria-hidden="true" /><span><b>{name}</b><small>{count(k) === 1 ? "1 file" : `${count(k)} files`}</small></span><Icon n="right" size={20} /></button></li>)}</ul> : null}
    <div className="lib-bar"><h2>{kind ? kind === "none" ? "Not sorted yet" : kindName(kind) : q.trim() ? "Found" : "Recent"}</h2>{files.length && kind !== "broll" ? <label>Sort <select value={sort} onChange={e => setSort(e.target.value as Sort)}><option value="new">Newest</option><option value="old">Oldest</option><option value="name">Name</option></select></label> : null}</div>
    {kind === "broll" ? <Broll lab={lab} q={q} /> : !files.length ? <div className="empty"><p>Nothing here yet. Clips you upload and videos you finish show up here.</p></div> : !hit.length ? <p role="status">{q.trim() ? "Nothing matches that." : "Nothing in this folder yet."}</p>
      : <ul className="lib-grid">{hit.slice(0, most).map(f => <li key={f.key}>
        {f.video ? <button className="lib-open" aria-label={`Open ${f.title}`} onClick={() => open(f)}><Thumb v={f.video} cover />{f.seconds ? <em>{mmss(f.seconds)}</em> : null}</button> : f.roll ? <button className="lib-open" aria-label={`Open your B-roll: ${f.title}`} onClick={() => go("broll")}><span className="cover-frame" data-empty="" aria-hidden="true"><Icon n="film" size={30} /></span>{f.seconds ? <em>{mmss(f.seconds)}</em> : null}</button> : <span className="lib-open"><span className="cover-frame" data-empty="" aria-hidden="true"><Icon n="film" size={30} /></span>{f.seconds ? <em>{mmss(f.seconds)}</em> : null}</span>}
        <b>{f.title}</b>
        {f.fixed ? <span className="st">{kindName(f.kind as Kind)}</span> : <select aria-label={`Folder for ${f.title}`} className={f.kind ? "st" : "st is-team"} value={f.kind} onChange={e => void file(f, e.target.value as Kind | "")}><option value="">No folder</option>{KINDS.filter(k => k[0] !== "finished").map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>}
        {f.guess ? <button className="lib-guess" onClick={() => void file(f, f.guess)}>{kindName(f.guess)}? Yes</button> : null}</li>)}</ul>}
    {kind !== "broll" && hit.length > most ? <button className="btn ghost" onClick={() => setMost(n => n + PAGE)}>Show more, {hit.length - most} left</button> : null}
    <details className="lib-more" onToggle={e => setMore(e.currentTarget.open)}><summary>Keywords, freebies and old videos on hold</summary>{more ? <Suspense fallback={<p role="status">Loading</p>}><Plan part="library" /></Suspense> : null}</details>
  </div>;
}
