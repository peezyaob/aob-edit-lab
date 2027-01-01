import { useRef, useState } from "react";
import { Icon } from "../screens/icons";
import { VIDEOS } from "../lib/upload";
import { sendTo } from "../room/Edit";
import { limitsOf } from "../room/clips";
import { modeOf, type ModeId, type Work } from "../room/modes";
import { ModeKeys, NAMELESS } from "../room/parts";
import { addPost } from "../room/posts";
import type { Lab } from "../room/Room";

const ABOUT: Record<ModeId, string> = {
  cinematic: "The Director watches your clips and cuts one finished video, shot like a film.",
  yap: "The Director takes out the mess-ups and pauses and cuts one finished video.",
  music: "Next you add the song. Then the Director cuts your clips to it: one music video, wide for YouTube and tall for Reels.",
};
/** The one way a new video starts (owner, 2027-01-01): say what it is, add the clips, get one finished video. */
export function NewVideo({ lab, kind, onBack, onOpen }: { lab: Lab; kind: ModeId; onBack: () => void; onOpen: (id: string) => void }) {
  const [mode, setMode] = useState<ModeId>(kind), [title, setTitle] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), going = useRef(false), { most, seconds } = limitsOf(mode);
  async function start(files: File[]) {
    if (going.current) return; setWrong("");
    if (files.length > most) return setWrong(`Pick up to ${most} clips. You picked ${files.length}.`);
    going.current = true; setBusy(true);
    // With clips there is nothing to plan, so it opens on the last step. A song comes first: the cut can't start without it.
    const last = modeOf(mode).steps.find(s => s.kind === "watch")!.id;
    const work: Partial<Work> = files.length ? { ...(mode === "yap" ? { way: "talk" as const } : {}), ...(mode === "music" ? {} : { at: last }) } : {};
    try { const p = await addPost(title.trim() || NAMELESS, mode, "", "", "", work); lab.add(p); if (files.length) sendTo(lab, p, files); onOpen(p.id); }
    catch { setWrong("That didn't save. Check your connection and try again."); going.current = false; setBusy(false); }
  }
  return <section className="new-video">
    <button className="back" disabled={busy} onClick={onBack}><Icon n="left" size={20} />Back</button>
    <h2>New video</h2>
    <h3>What is it?</h3>
    <ModeKeys value={mode} pick={m => { setMode(m); setWrong(""); }} notes />
    <p>{ABOUT[mode]}</p>
    <label className="nv-name">Name<input value={title} maxLength={200} placeholder="You can leave this empty" autoComplete="off" onChange={e => setTitle(e.target.value)} /></label>
    {wrong ? <p role="alert">{wrong}</p> : null}
    <label className="gold big r-file">{busy ? "Starting" : "Add my clips"}<input type="file" accept={VIDEOS} multiple disabled={busy} onChange={e => { const l = [...e.target.files || []]; e.target.value = ""; if (l.length) void start(l); }} /></label>
    <small>Up to {most} clips, {seconds / 60} minutes together.</small>
    <button className="r-text" disabled={busy} onClick={() => void start([])}>I haven't filmed it yet</button>
  </section>;
}
