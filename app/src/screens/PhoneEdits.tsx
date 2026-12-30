import { useEffect, useRef, useState } from "react";
import { CUBE, accepts, dropAsset, getAsset, keepFile, listAssets, type Asset } from "../lib/media";
import { Fav, FavFull, useFavorites } from "./Fav";
import type { VisualPlacement } from "../../../supabase/functions/_shared/visualPlacement";
import { Icon } from "./icons";

// Files kept in this browser for the editor. Nothing here is uploaded or saved to the Lab.
export type PhoneClip = { id: string; name: string; url: string; fx?: FxStart; /** One of the 50 sound effects, by id. */ sound?: string; visuals?: VisualPlacement[] };
/** An effect picked in the Library, added when the editor opens. */
export type FxStart = { id: string; amount?: number; text?: string; color?: string };
export const plainName = (s: string) => s.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 60) || "Video";
export async function openClip(id: string): Promise<PhoneClip> {
  const a = await getAsset(id); if (!a) throw new Error("That file is no longer on this device.");
  return { id, name: plainName(a.name), url: URL.createObjectURL(a.blob) };
}
/** Pick a video and open it in the editor. */
export function usePickClip(open: (c: PhoneClip) => void) {
  const here = useRef(true), box = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  // A big copy can finish after the person has moved on. Then it stays in This device and nothing jumps open.
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const input = <input ref={box} type="file" hidden accept="video/*,.mov,.mp4,.m4v" onChange={async e => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setBusy(true); setErr("");
    try { if (f.type.startsWith("image/")) throw new Error("Pick a video."); const kept = await keepFile(f, "picture"); if (!here.current) return; const c = await openClip(kept.id); if (here.current) open(c); else URL.revokeObjectURL(c.url); } catch (x) { setErr(x instanceof Error ? x.message : "That file couldn't be opened."); }
    setBusy(false);
  }} />;
  return { input, busy, err, pick: () => box.current?.click() };
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function PhoneFiles({ onEdit }: { onEdit: (c: PhoneClip) => void }) {
  const [list, setList] = useState<Asset[] | null>(null), [arm, setArm] = useState(""), [say, setSay] = useState("");
  const favs = useFavorites(), clip = usePickClip(onEdit), add = useRef<HTMLInputElement>(null);
  const load = () => listAssets().then(setList, () => { setList([]); setSay("This browser doesn't allow saved files, so there's nothing to show."); });
  useEffect(() => { void load(); }, []);
  async function drop(a: Asset) {
    if (arm !== a.id) { setArm(a.id); return; }
    setArm(""); await dropAsset(a.id); setSay("Removed from this device. Edits that used it will say it's missing."); void load();
  }
  return <section className="phone-files">
    <p className="meta">Kept in this browser only and not backed up.</p>
    {clip.input}
    <div className="duo"><button className="btn" disabled={clip.busy} onClick={clip.pick}>{clip.busy ? "Opening…" : "Edit a video"}</button>
      <button className="btn ghost" onClick={() => add.current?.click()}>Add music</button></div>
    <input ref={add} type="file" hidden accept={accepts("sound")} onChange={async e => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { await keepFile(f, "sound"); setSay("Added. Pick it under Audio in the editor."); void load(); } catch (x) { setSay(x instanceof Error ? x.message : "That file couldn't be added."); } }} />
    <FavFull favs={favs} />{clip.err || say ? <p className="say" role="status">{clip.err || say}</p> : null}
    {!list ? <p className="meta">Loading…</p> : !list.length ? <p className="empty">Nothing added yet.</p> : <ul className="list files">{list.map(a => <li key={a.id} className={"file" + (a.type.startsWith("video/") ? " can-edit" : "")}>
      <Icon n={a.type.startsWith("audio/") ? "music" : a.type.startsWith("image/") ? "image" : a.type === CUBE ? "color" : "video"} />
      <span><b>{plainName(a.name)}</b><small>{a.seconds ? mmss(a.seconds) + ", " : ""}{(a.blob.size / 1e6).toFixed(1)} MB</small></span>
      {a.type.startsWith("video/") ? <button className="btn ghost" onClick={() => void openClip(a.id).then(onEdit, x => setSay(x.message))}>Edit</button> : null}
      <Fav favs={favs} kind="file" id={a.id} name={plainName(a.name)} />
      <button className={"icon-btn" + (arm === a.id ? " armed" : "")} aria-label={arm === a.id ? `Tap again to remove ${a.name}` : `Remove ${a.name}`} onClick={() => void drop(a)}><Icon n={arm === a.id ? "check" : "trash"} size={20} /></button>
    </li>)}</ul>}
  </section>;
}
