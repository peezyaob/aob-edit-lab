import { useCallback, useEffect, useState } from "react";
import { forget } from "../lib/cache";
import { changePost, loadPosts, putBack, removePost, type Change, type Post } from "./posts";
import { ymd } from "./dates";
import { loadBrain, pillarsIn } from "./brain";
import type { VisualPlacement } from "../../../supabase/functions/_shared/visualPlacement";
import type { Pillar } from "./pillars";

export type Lab = {
  posts: Post[]; today: string;
  /** Empty until they load, and when there are none. Nothing waits on them. */
  pillars: Pillar[]; setPillars: (l: Pillar[]) => void;
  add: (p: Post) => void;
  /** Saves and answers whether it worked. A save that fails says so and changes nothing on screen. */
  change: (id: string, how: (now: Post) => Change, done?: string) => Promise<boolean>;
  remove: (p: Post) => Promise<void>;
  tell: (text: string, undo?: () => void) => void;
  /** Opens a finished cut in the editor. The edited copy saves to this device; the cut itself never changes. */
  edit?: (c: { id: string; name: string; url: string; visuals?: VisualPlacement[] }) => void;
};
/** The Cinematic, Yap and Music video records, shared by every place in the app. */
export function useRoom() {
  const [posts, setPosts] = useState<Post[] | null>(null), [bad, setBad] = useState(false), [pillars, setPillars] = useState<Pillar[]>([]);
  const [note, setNote] = useState<{ text: string; undo?: () => void } | null>(null), [today, setToday] = useState(() => ymd(new Date()));
  const load = useCallback(() => { setBad(false); loadPosts().then(setPosts, () => setBad(true)); loadBrain().then(l => setPillars(pillarsIn(l)), () => undefined); }, []);
  useEffect(() => {
    load();
    const back = () => { if (document.visibilityState === "visible") { setToday(ymd(new Date())); forget(); load(); } };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), note.undo ? 30000 : 6000); return () => clearTimeout(t); }, [note]);

  const put = (p: Post) => setPosts(l => l && (l.some(x => x.id === p.id) ? l.map(x => x.id === p.id ? p : x) : [p, ...l]));
  const lab: Lab = {
    posts: posts || [], today, pillars, setPillars, add: put, tell: (text, undo) => setNote({ text, undo }),
    async change(id, how, done) {
      try { put(await changePost(id, how)); if (done) setNote({ text: done }); return true; }
      catch { setNote({ text: "That didn't save. Check your connection and try again." }); return false; }
    },
    async remove(p) {
      try {
        const data = await removePost(p); setPosts(l => l && l.filter(x => x.id !== p.id)); location.hash = "edit";
        setNote({ text: `Deleted ${p.title}.`, undo: () => void putBack(p.id, data).then(() => { put(p); setNote({ text: `${p.title} is back.` }); }, () => setNote({ text: "That didn't come back. Try again." , undo: () => void putBack(p.id, data).then(() => put(p)) })) });
      } catch { setNote({ text: "That didn't delete. Try again." }); }
    },
  };
  return { lab, load, state: posts ? "ready" as const : bad ? "bad" as const : "loading" as const,
    toast: <div className="toast" role="status">{note ? <p>{note.text}{note.undo ? <button onClick={note.undo}>Undo</button> : null}</p> : null}</div> };
}
