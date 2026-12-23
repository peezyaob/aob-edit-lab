import { useEffect, useMemo, useRef, useState } from "react";
import { fileOf, masterOf, sec, setFx, speedOf, ticks, type EditDoc, type Layer, type Ticks } from "../lib/editModel";
import { SPACING, addClips, allMuted, beatCuts, clearMaster, cutOnBeats, fitToSong, nudge, offBy, reline, setMaster, setSync, songGap, sources, trimSong } from "../lib/song";
import { addLayer, type Result } from "../lib/layers";
import { accepts, getAsset, keepFile } from "../lib/media";
import { TOO_BIG, findInSong, soundOf } from "../lib/align";
import { Seg, type Edit } from "./Controls";
import { Sheet } from "./LayerSheets";
import { Icon } from "./icons";
import "./colorLab.css";

// Cutting a music video: the song sets the clock, takes line up with it, and cuts land on its beats.
// `latest` gives the draft as it is now: files and sound take a while, and other edits may land first.
const MS = [-500, -33, -10, 10, 33, 500], EVERY: Record<number, string> = { 1: "Every beat", 2: "Every 2", 4: "Every 4", 8: "Every 8" };
const s1 = (t: Ticks) => sec(t).toFixed(1) + " s", msg = (x: unknown, or: string) => x instanceof Error ? x.message : or;
const missed = (n?: number) => n ? ` ${n} piece${n === 1 ? "" : "s"} couldn't move: locked, at another speed, or no footage there.` : "";

/** The main file. A link from the Lab stops working after a while, so a refused one is asked for again. */
async function mainFile(url: string, fresh?: () => Promise<string>): Promise<Blob> {
  const get = (u: string) => fetch(u).then(r => r.ok ? r : null, () => null), r = await get(url) || (fresh ? await fresh().then(get, () => null) : null);
  if (!r) throw new Error("The main video couldn't be loaded to listen to it. Check your connection and try again.");
  if (Number(r.headers.get("content-length")) > TOO_BIG) { void r.body?.cancel(); throw new Error("That clip is too big to listen to on a phone. Line it up by hand."); }
  return r.blob();
}
/** Pick several videos and add each as its own clip after the last one. */
export function useAddClips(latest: () => EditDoc | undefined, e: Edit) {
  const ref = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const input = <input ref={ref} type="file" hidden multiple accept="video/*,.mov,.mp4,.m4v" onChange={async ev => {
    const files = [...(ev.target.files || [])]; ev.target.value = ""; if (!files.length) return; setErr("");
    const got: { id: string; name: string; seconds: number }[] = [], bad: string[] = [];
    for (const [i, f] of files.entries()) { setBusy(`Copying ${i + 1} of ${files.length}`); try { if (!f.type.startsWith("video/") && !/\.(mov|mp4|m4v|webm)$/i.test(f.name)) throw new Error("this isn't a video."); got.push(await keepFile(f, "picture")); } catch (x) { bad.push(`${f.name}: ${msg(x, "couldn't be added.")}`); } }
    setBusy(""); setErr(bad.length ? (got.length ? `${got.length} added. ` : "") + bad.join(" ") : ""); const d = latest(); if (got.length && d) e.apply(addClips(d, got), `${got.length} clip${got.length === 1 ? "" : "s"} added at the end.`);
  }} />;
  return { input, busy, err, pick: () => ref.current?.click() };
}

export function MusicSheet({ doc, e, latest, findBeats, sel, fresh, onClose }: { doc: EditDoc; e: Edit; latest: () => EditDoc | undefined; findBeats: () => void; sel: string; fresh?: () => Promise<string>; onClose: () => void }) {
  const song = masterOf(doc), files = useMemo(() => sources(doc), [doc]), gap = songGap(doc), beats = (doc.markers || []).filter(m => m.beat).length;
  const add = useAddClips(latest, e), pick = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const [off, setOff] = useState<string[]>([]), [every, setEvery] = useState<string>("4"), [first, setFirst] = useState("0"), [open, setOpen] = useState<string | null>(null);
  const use = files.filter(f => !off.includes(f.key)).map(f => f.key), cuts = song && beats ? beatCuts(doc, Number(every), Number(first)).length - 1 : 0;
  async function addSong(f: File) {
    setBusy("song"); setErr("");
    try {
      const a = await keepFile(f, "sound"), d = latest(); if (!d) return;
      const r = addLayer(d, { kind: "music", media: a.id, name: a.name, mediaLen: ticks(a.seconds), gain: 1, start: 0, end: ticks(a.seconds) }); if ("error" in r) throw new Error(r.error);
      e.apply(setMaster(r.doc, r.id!), "The song is the master track. The edit is now as long as it is.");
    } catch (x) { setErr(msg(x, "That song couldn't be added.")); }
    setBusy("");
  }
  async function listen(key: string, clip: { media?: string }) {
    setBusy("hear:" + key); setErr("");
    try {
      const l = masterOf(latest()!)!, [a, b] = await Promise.all([getAsset(l.media!).then(x => x?.blob), clip.media ? getAsset(clip.media).then(x => x?.blob) : mainFile(doc.base.url, fresh)]);
      if (!a || !b) throw new Error("One of the files isn't on this phone any more. Add it again.");
      const sa = await soundOf(a), sb = await soundOf(b); await new Promise(r => setTimeout(r, 30)); const f = findInSong(sa, sb), d = latest(), now = d && masterOf(d); if (!d || !now || now.media !== l.media) return;
      if (!f.sure) { setErr("Not sure where this one goes: its sound doesn't match one place in the song clearly. Nothing was changed. Line it up by hand, or leave it as B-roll."); return; }
      const r = setSync(d, key, (now.mediaIn || 0) - ticks(f.at)); e.apply(r, `Lined up by sound: this take starts ${f.at < 0 ? `${(-f.at).toFixed(1)} s before the song` : `${f.at.toFixed(1)} s into the song`}. Play it to check.${missed(r.missed)}`);
    } catch (x) { setErr(msg(x, "The sound couldn't be compared. Line it up by hand.")); } finally { setBusy(""); }
  }
  const songs = (doc.layers || []).filter(l => l.kind === "music");
  return <Sheet title="Music video" onClose={onClose}><div className="mv">
    <input ref={pick} type="file" hidden accept={accepts("sound")} onChange={ev => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) void addSong(f); }} />{add.input}
    {!song ? <>
      <p className="meta">Set a song as the master track and it never moves. The edit runs exactly as long as the song.</p>
      {songs.map(l => <button key={l.id} className="rowbtn" onClick={() => e.apply(setMaster(doc, l.id), "The song is the master track. The edit is now as long as it is.")}><Icon n="music" /><span><b>Use {(l.name || "this song").slice(0, 40)}</b><small>Makes it the master track</small></span></button>)}
      <button className="btn" disabled={!!busy} onClick={() => pick.current?.click()}><Icon n="plus" size={18} /> {busy === "song" ? "Copying the song…" : "Add the song"}</button>
    </> : <>
      <Song key={song.id + song.mediaIn + song.end} l={song} e={e} doc={doc} />
      {gap > ticks(0.05) ? <p className="warn" role="status">The clips stop {s1(gap)} before the song does. That part saves as black unless you add footage.</p>
        : gap < -ticks(0.05) ? <><p className="meta">The clips run {s1(-gap)} past the song. That part isn't saved.</p><button className="chip" onClick={() => e.apply(fitToSong(doc), "Footage cut at the end of the song.")}>Cut the footage at the song's end</button></> : null}
    </>}

    <h4>Clips</h4>
    <ul className="mv-files">{files.map(f => {
      const mine = doc.clips.filter(c => fileOf(c) === f.key), here = mine.find(c => c.id === sel) || f.clip, synced = doc.sync?.[f.key] !== undefined, away = synced ? mine.filter(c => { const o = offBy(doc, c); return o === null || Math.abs(o) > ticks(0.005); }).length : 0;
      return <li key={f.key}>
        <label className={song ? "" : "bare"}>{song ? <input type="checkbox" checked={!off.includes(f.key)} onChange={ev => setOff(o => ev.target.checked ? o.filter(k => k !== f.key) : [...o, f.key])} /> : null}<span><b>{f.name}</b><small>{s1(f.len)}, {mine.length} on the timeline{!song ? "" : !synced ? ", B-roll" : away ? `, ${away} out of line` : ", lined up"}</small></span></label>
        {song ? <div className="mv-row"><button className="chip" aria-expanded={open === f.key} onClick={() => setOpen(open === f.key ? null : f.key)}>Line up with the song</button>
          {away ? <button className="chip" onClick={() => { const r = reline(doc, f.key); e.apply(r, `Back in line.${missed(r.missed)}`); }}>Put back in line</button> : null}</div> : null}
        {song && open === f.key ? <>
          <button className="btn ghost" disabled={!!busy} onClick={() => void listen(f.key, f.clip)}>{busy === "hear:" + f.key ? "Listening to both…" : "Line it up by its sound"}</button>
          <div className="mv-nudge" role="group" aria-label="Move the picture against the song, in milliseconds">{MS.map(m => <button key={m} className="chip" aria-label={`Show the picture ${Math.abs(m)} milliseconds ${m < 0 ? "earlier" : "later"}`} onClick={() => { const r = nudge(doc, here.id, ticks(m / 1000)); e.apply(r, `Picture ${Math.abs(m)} ms ${m < 0 ? "earlier" : "later"}.${missed(r.missed)}`); }}>{m > 0 ? "+" : "−"}{Math.abs(m)}</button>)}</div>
          <p className="meta">Milliseconds. Minus shows the picture earlier, plus later. The song never moves. {speedOf(here) !== 1 ? "This clip isn't at normal speed, so it can't stay in time." : ""}</p>
          {synced ? <button className="chip" onClick={() => e.apply(setSync(doc, f.key, null), "Treated as B-roll now. Its pieces stay where they are.")}>Treat as B-roll</button> : null}</> : null}
      </li>; })}</ul>
    <button className="btn ghost" disabled={!!add.busy} onClick={add.pick}><Icon n="plus" size={18} /> {add.busy || "Add clips from this phone"}</button>
    {[err, add.err].map((x, i) => x ? <p key={i} className="warn" role="alert">{x}</p> : null)}
    <Seg label="The clips' own sound" value={allMuted(doc) ? "off" : "on"} onPick={v => { const locked = doc.clips.filter(c => c.locked).length; e.apply(setFx(doc, "all", { mute: v === "off" }), (v === "off" ? "The clips are silent. The song plays on." : "The clips' own sound is back on.") + (locked ? ` ${locked} locked clip${locked === 1 ? " was" : "s were"} left alone.` : "")); }}
      options={[{ v: "on", label: "Clip sound on" }, { v: "off", label: "Clip sound off" }]} />

    {song ? <><h4>Cut on the beat</h4>
      <button className="chip" onClick={findBeats}>{beats ? `${beats} beats marked. Find them again` : "Find the beats"}</button>
      {beats ? <>
        <Seg label="How often to cut" value={every} onPick={v => { setEvery(v); if (Number(first) >= Number(v)) setFirst("0"); }} options={SPACING.map(n => ({ v: String(n), label: EVERY[n] }))} />
        {every !== "1" ? <Seg label="Start counting from" value={first} onPick={setFirst} options={Array.from({ length: Math.min(4, Number(every)) }, (_, i) => ({ v: String(i), label: `From beat ${i + 1}` }))} /> : null}
        <button className="btn" disabled={cuts < 2 || !use.length} onClick={() => { const r = cutOnBeats(doc, use, Number(every), Number(first)); e.apply(r, `${r.pieces} pieces placed.${r.loose ? ` ${r.loose} had no lined-up footage there, so they won't match the words.` : ""} Undo brings the old cut back.`); }}>Cut into {cuts} on the beat</button>
        <p className="meta">Replaces the footage on the timeline with pieces of the ticked clips. 4 beats is one bar in most songs. It counts the marks, so check them against the song first.</p></> : null}</> : null}
  </div></Sheet>;
}

/** Using part of the song is a choice of its own: nothing else ever trims it. */
function Song({ l, doc, e }: { l: Layer; doc: EditDoc; e: Edit }) {
  const len = l.mediaLen || l.end, [on, setOn] = useState(false), [a, setA] = useState(sec(l.mediaIn || 0)), [b, setB] = useState(sec((l.mediaIn || 0) + l.end)), whole = (l.mediaIn || 0) === 0 && l.end >= len - 1;
  const row = (label: string, v: number, put: (n: number) => void) => <label className="ctl-row"><span>{label}</span><input type="range" aria-label={label} min={0} max={sec(len)} step={0.05} value={v} onChange={ev => put(Number(ev.target.value))} /><output>{v.toFixed(2)} s</output></label>;
  const cut = (x: Ticks, y: Ticks): Result => trimSong(doc, x, y);
  return <><div className="rowbtn"><Icon n="music" /><span><b>{(l.name || "Song").slice(0, 60)}</b><small>Master track, {s1(l.end)}{whole ? ", the whole song" : ` of ${s1(len)}`}</small></span></div>
    <div className="mv-row"><button className="chip" aria-expanded={on} onClick={() => setOn(!on)}>Use part of the song</button><button className="chip" onClick={() => e.apply(clearMaster(doc), "The song is a normal music layer again. The edit is as long as its footage.")}>Stop using as master</button></div>
    {on ? <>{row("Song starts at", a, v => setA(Math.min(v, b - 1)))}{row("Song ends at", b, v => setB(Math.max(v, a + 1)))}
      <div className="mv-row"><button className="chip" onClick={() => e.apply(cut(ticks(a), ticks(b)), "Using that part of the song. Lined-up clips moved with it.")}>Use this part</button>{!whole ? <button className="chip" onClick={() => e.apply(cut(0, len), "The whole song is back. Find the beats again.")}>Whole song</button> : null}</div></> : null}</>;
}
