import { useEffect, useRef, useState } from "react";
import { allowed, cleanRoll, HOLDS, nameOf, SCENES, SHOTS, SORT_CENTS, type Roll } from "../../../supabase/functions/_shared/broll";
import { keepAwake } from "../lib/awake";
import { forget } from "../lib/cache";
import { ago } from "../lib/inbox";
import { changeDoc, loadCollection, loadDoc } from "../lib/studioDocs";
import { sb } from "../lib/supabase";
import { grabFrames, isClip, toDataUrl, VIDEOS } from "../lib/upload";
import { mmss } from "../lib/videoCard";
import { call } from "../room/director";
import { workOf } from "../room/posts";
import type { Lab } from "../room/Room";
import { linksFor, type Link } from "../room/Saved";
import { Icon } from "../screens/icons";
import { counts, fitsNow, sift, viewOf, type View } from "./broll";

const PAGE = 24, MOST_AT_ONCE = 20, MOST_LONG = 60;
type Mac = { at?: string; added?: number; left?: number; wrong?: string };
type Sent = { clip: Roll & { clip: string }; upload?: { path: string; token: string }; type?: string };

/** His B-roll, sorted by shot and scene (owner, 2027-01-02). Clips come from his Mac by themselves, or from a tap here. */
export function Broll({ lab, q }: { lab: Lab; q: string }) {
  const [all, setAll] = useState<Roll[] | null>(null), [bad, setBad] = useState(false), [mac, setMac] = useState<Mac | null>(null), [view, setView] = useState<View>("all"), [shot, setShot] = useState(""), [scene, setScene] = useState("");
  const [most, setMost] = useState(PAGE), [open, setOpen] = useState(""), [links, setLinks] = useState<Record<string, Link>>({}), [says, setSays] = useState(""), [wrong, setWrong] = useState(""), busy = useRef(false);
  const load = () => { setBad(false); forget(); loadCollection("broll").then(l => setAll(l.map(cleanRoll)), () => setBad(true)); loadDoc("broll_state", "mac").then(d => setMac(d as Mac | null), () => undefined); };
  useEffect(load, []);
  const inView = (all || []).filter(r => viewOf(r) === view), hit = sift(all || [], view, q, shot, scene), shown = hit.slice(0, most), need = shown.filter(r => r.still && !links[r.id]?.still).map(r => r.id).join();
  useEffect(() => { if (need) linksFor(need.split(",")).then(l => setLinks(o => ({ ...l, ...o })), () => undefined); }, [need]);
  useEffect(() => { setMost(PAGE); }, [view, shot, scene, q]);

  async function save(r: Roll, patch: Partial<Roll>, done: string) {
    const was = Object.fromEntries(Object.keys(patch).map(k => [k, r[k as keyof Roll]])) as Partial<Roll>, show = (p: Partial<Roll>) => setAll(l => l && l.map(x => x.id === r.id ? { ...x, ...p } : x));
    try { await changeDoc("broll", r.id, now => { if (!now) throw new Error("gone"); return patch; }); show(patch); lab.tell(done, () => void changeDoc("broll", r.id, () => was).then(() => show(was), () => lab.tell("That didn't save. Try again."))); }
    catch { lab.tell("That didn't save. Try again."); }
  }
  async function drop(r: Roll) {
    try { await call("lab-broll", { action: "drop", id: r.id }); forget(); setAll(l => l && l.filter(x => x.id !== r.id)); setOpen(""); lab.tell("Deleted from the Lab. It's still in your camera roll."); } catch (e) { lab.tell((e as Error).message); }
  }
  async function add(files: File[]) {
    if (!files.length || busy.current) return; setWrong("");
    if (files.length > MOST_AT_ONCE) return setWrong(`Pick up to ${MOST_AT_ONCE} clips at a time.`);
    busy.current = true; const rest = keepAwake(), missed: string[] = []; let n = 0, why = "";
    for (const [i, f] of files.entries()) {
      const at = `Clip ${i + 1} of ${files.length}`;
      try {
        if (!isClip(f)) throw new Error("It isn't a video."); setSays(`${at}: looking at it`);
        const { frames, len } = await grabFrames(f, 3, 768); if (len > MOST_LONG) throw new Error("Clips can be up to a minute long.");
        const images = await Promise.all(frames.map(toDataUrl)), ext = (/\.(mov|mp4|m4v)$/i.exec(f.name)?.[1] || (/quicktime/.test(f.type) ? "mov" : "mp4")).toLowerCase();
        // The same file picked twice keeps one record, so it's never paid for twice.
        const id = "f-" + Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${f.name}|${f.size}|${f.lastModified}`))), b => b.toString(16).padStart(2, "0")).join("").slice(0, 30);
        setSays(`${at}: sorting it`); const r = await call<Sent>("lab-broll", { action: "sort", id, ext, seconds: len, filmedAt: new Date(f.lastModified).toISOString(), stills: images.map((u, k) => ({ at: len * (k + 1) / (images.length + 1), image: u.slice(u.indexOf(",") + 1) })) });
        if (r.upload) { setSays(`${at}: saving it`); const up = await sb.storage.from("broll").uploadToSignedUrl(r.upload.path, r.upload.token, f, { contentType: r.type }); if (up.error) throw new Error("The upload stopped."); await call("lab-broll", { action: "done", id, path: r.upload.path }); }
        n++;
      } catch (e) { missed.push(f.name); why = (e as Error).message; }
    }
    rest(); busy.current = false; setSays(""); load(); if (n) lab.tell(n === 1 ? "1 clip is in and sorted." : `${n} clips are in and sorted.`);
    if (missed.length) setWrong(`${missed.length === 1 ? missed[0] + " didn't go in." : `${missed.length} clips didn't go in.`} ${why} Pick ${missed.length === 1 ? "it" : "them"} again.`);
  }
  if (bad) return <div className="empty" role="alert"><p>Your B-roll didn't load. Check your connection.</p><button className="btn" onClick={load}>Try again</button></div>;
  if (!all) return <div className="skel" role="status"><span className="sr-only">Loading your B-roll</span><i /><i /></div>;
  const ask = all.filter(r => viewOf(r) === "ask").length, off = all.filter(r => viewOf(r) === "off").length, old = mac?.at && Date.now() - Date.parse(mac.at) > 72 * 36e5;
  // Scripts he wrote before he had the clip: they open on their shot list, where one tap adds it.
  const plans = lab.posts.filter(p => ["idea", "script"].includes(p.stage) && !workOf(p).clips).map(p => ({ p, fits: fitsNow(workOf(p).shots, all, workOf(p).roll?.off) })).filter(x => x.fits.length).slice(0, 5);
  const filter = (name: string, by: "shot" | "scene", at: string, set: (v: string) => void) => <label>{name} <select value={at} onChange={e => set(e.target.value)}><option value="">Any {name.toLowerCase()}</option>{counts(inView, by).map(([id, label, n]) => <option key={id} value={id}>{label} ({n})</option>)}</select></label>;
  return <section className="rolls" aria-label="B-roll">
    <div className="rolls-add"><p>{mac?.at ? mac.wrong ? `Your Mac couldn't check your camera roll: ${mac.wrong}` : `Your Mac ${old ? "last " : ""}checked your camera roll ${ago(mac.at)}.${mac.left ? ` ${mac.left} more clips to go.` : ""}${old ? " Open it so it can check again." : ""}` : "Clips you add are sorted by shot and scene."}</p>
      <label className="btn ghost r-file">Add from camera roll<input type="file" accept={VIDEOS} multiple disabled={!!says} onChange={e => { const l = [...e.target.files || []]; e.target.value = ""; void add(l); }} /></label><small>About {SORT_CENTS} cents a clip to sort. It's an estimate.</small></div>
    {says ? <p role="status">{says}. Keep the Lab open.</p> : null}{wrong ? <p role="alert">{wrong}</p> : null}
    {plans.length ? <section aria-label="Clips for your scripts"><h3>Clips for your scripts</h3><ul className="reel">{plans.map(({ p, fits }) => <li key={p.id}><a href={"#edit/" + p.id}><span><b>{p.title}</b><small>{fits.length === 1 ? "1 clip fits" : `${fits.length} clips fit`}: {fits.map(f => f.roll.desc).join(", ")}</small></span></a></li>)}</ul></section> : null}
    {ask || off || view !== "all" ? <div className="lib-tabs" role="group" aria-label="Show">{([["all", "Ready to use", all.filter(allowed).length], ["ask", "Needs your OK", ask], ["off", "Not used", off]] as const).map(([id, name, n]) => <button key={id} aria-pressed={view === id} onClick={() => { setView(id); setShot(""); setScene(""); setOpen(""); }}>{name} <small>{n}</small></button>)}</div> : null}
    {view === "ask" && ask ? <p>These stay out of every video until you say yes.</p> : null}
    {inView.length ? <div className="rolls-by">{filter("Shot", "shot", shot, setShot)}{filter("Scene", "scene", scene, setScene)}</div> : null}
    {!hit.length ? <p role="status">{!all.length ? "No B-roll yet. Add a few clips to start." : q.trim() || shot || scene ? "Nothing matches that." : "Nothing here."}</p>
      : <ul className="lib-grid rolls-grid">{shown.map(r => <li key={r.id} data-open={open === r.id || undefined}>
        <button className="lib-open" aria-expanded={open === r.id} aria-label={`Open ${r.desc}`} onClick={() => setOpen(open === r.id ? "" : r.id)}>{links[r.id]?.still ? <img src={links[r.id].still} alt="" loading="lazy" /> : <span className="cover-frame" aria-hidden="true"><Icon n="film" size={30} /></span>}{r.lengthSec ? <em>{mmss(r.lengthSec)}</em> : null}</button>
        <b>{r.desc}</b><small>{nameOf(SHOTS, r.shot)}, {nameOf(SCENES, r.scene).toLowerCase()}</small>{view === "ask" ? <><small className="rolls-why">{HOLDS[r.hold]}</small><button className="line-btn" onClick={() => void save(r, { use: "yes" }, r.clip ? "It can go in your videos now." : "Yes saved. Your Mac sends the clip on its next check.")}>OK to use</button></> : null}
        {open === r.id ? <One r={r} save={save} drop={drop} /> : null}</li>)}</ul>}
    {hit.length > most ? <button className="btn ghost" onClick={() => setMost(n => n + PAGE)}>Show more, {hit.length - most} left</button> : null}
  </section>;
}

/** One clip: watch it, fix how it was sorted, or keep it out of videos. */
function One({ r, save, drop }: { r: Roll; save: (r: Roll, patch: Partial<Roll>, done: string) => Promise<void>; drop: (r: Roll) => Promise<void> }) {
  const [url, setUrl] = useState(""), [tags, setTags] = useState(r.tags.join(", ")), [sure, setSure] = useState(false), [missing, setMissing] = useState(false);
  useEffect(() => { if (r.clip) linksFor([r.id], true).then(l => l[r.id]?.clip ? setUrl(l[r.id].clip!) : setMissing(true), () => setMissing(true)); }, [r.id, r.clip]);
  const list = (name: string, by: "shot" | "scene", from: typeof SHOTS) => <label>{name}<select value={r[by]} onChange={e => void save(r, { [by]: e.target.value }, "Saved.")}>{from.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>;
  const words = [...new Set(tags.split(",").map(t => t.trim().toLowerCase().slice(0, 24)).filter(Boolean))].slice(0, 12);
  return <div className="rolls-one">{url ? <video src={url} controls playsInline muted preload="metadata" aria-label={r.desc} /> : <p>{missing ? "The clip didn't load." : r.clip ? "Loading the clip" : allowed(r) ? "Your Mac sends the clip on its next check." : "The clip itself is still only in your camera roll."}</p>}
    {list("Shot", "shot", SHOTS)}{list("Scene", "scene", SCENES)}
    <label>Words to find it by<input value={tags} onChange={e => setTags(e.target.value)} onBlur={() => { if (words.join() !== r.tags.join()) void save(r, { tags: words }, "Saved."); }} /></label>
    {r.use === "no" ? <button className="line-btn" onClick={() => void save(r, { use: r.hold ? "" : "yes" }, "It's back.")}>Use it again</button> : <button className="line-btn" onClick={() => void save(r, { use: "no" }, "It stays out of your videos.")}>Don't use this clip</button>}
    <button className="r-text r-danger" onClick={() => sure ? void drop(r) : setSure(true)}>{sure ? "Tap again to delete it from the Lab" : "Delete"}</button></div>;
}
