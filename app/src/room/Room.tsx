import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "../lib/supabase";
import { forget } from "../lib/cache";
import { SignIn } from "../screens/SignIn";
import { changePost, loadPosts, putBack, removePost, type Change, type Post } from "./posts";
import { ymd } from "./dates";
import { loadBrain, pillarsIn } from "./brain";
import type { Pillar } from "./pillars";
import { Home } from "./Home";
import { Calendar } from "./Calendar";
import { Film } from "./Film";
import { Edit } from "./Edit";
import { Talk } from "./Talk";
import { Brain } from "./Brain";
import { Icon } from "./parts";

export function Room() {
  const [session, setSession] = useState<Session | null | undefined>(undefined), was = useRef(false);
  if (session) was.current = true;
  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session), () => setSession(null));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <p className="opening" role="status">Opening your Lab</p>;
  return session ? <Lab key={session.user.id} /> : <SignIn ended={was.current} />;
}

export type Lab = {
  posts: Post[]; today: string;
  /** Empty until they load, and when there are none. Nothing waits on them. */
  pillars: Pillar[]; setPillars: (l: Pillar[]) => void;
  add: (p: Post) => void;
  /** Saves and answers whether it worked. A save that fails says so and changes nothing on screen. */
  change: (id: string, how: (now: Post) => Change, done?: string) => Promise<boolean>;
  remove: (p: Post) => Promise<void>;
  tell: (text: string, undo?: () => void) => void;
};
const PLACES = [["home", "Home"], ["calendar", "Calendar"], ["edit", "Edit"], ["talk", "Talk"], ["brain", "Brain"]] as const;
const where = () => { const [place, id = ""] = location.hash.slice(1).split("/"); return { place: PLACES.find(p => p[0] === place)?.[0] || "home", id }; };

function Lab() {
  const [at, setAt] = useState(where), [posts, setPosts] = useState<Post[] | null>(null), [bad, setBad] = useState(false), [pillars, setPillars] = useState<Pillar[]>([]);
  const [note, setNote] = useState<{ text: string; undo?: () => void } | null>(null), [today, setToday] = useState(() => ymd(new Date()));
  const load = useCallback(() => { setBad(false); forget(); loadPosts().then(setPosts, () => setBad(true)); loadBrain().then(l => setPillars(pillarsIn(l)), () => undefined); }, []);
  useEffect(() => {
    load();
    const back = () => { if (document.visibilityState === "visible") { setToday(ymd(new Date())); load(); } }, moved = () => { setAt(where()); scrollTo(0, 0); };
    document.addEventListener("visibilitychange", back); addEventListener("hashchange", moved);
    return () => { document.removeEventListener("visibilitychange", back); removeEventListener("hashchange", moved); };
  }, [load]);
  useEffect(() => { document.title = PLACES.find(p => p[0] === at.place)![1] + " | Edit Lab"; }, [at.place]);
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
  return <div className={"room" + (at.place === "home" ? " cv-home" : "")}>
    <header className="top"><a className="name" href="#home">{at.place === "home" ? <><span className="cv-monogram" aria-hidden="true">AOB</span><span className="cv-brand">Creator Vault<small>Edit Lab</small></span></> : "Edit Lab"}</a>
      <nav aria-label="Lab">{PLACES.map(([id, name]) => <a key={id} href={"#" + id} aria-current={at.place === id ? "page" : undefined}><Icon name={id} /><span>{name}</span></a>)}</nav></header>
    <main>{bad && !posts ? <div className="empty" role="alert"><h1>Your videos didn't load</h1><p>Check your connection.</p><button className="gold" onClick={load}>Try again</button></div>
      : !posts ? <p className="empty" role="status">Loading your videos</p>
      : at.place === "calendar" ? at.id === "film" ? <Film lab={lab} /> : <Calendar lab={lab} /> : at.place === "edit" ? <Edit key={at.id} lab={lab} id={at.id} /> : at.place === "talk" ? <Talk key={at.id} lab={lab} id={at.id} /> : at.place === "brain" ? <Brain lab={lab} id={at.id} /> : <Home lab={lab} />}</main>
    <div className="toast" role="status">{note ? <p>{note.text}{note.undo ? <button onClick={note.undo}>Undo</button> : null}</p> : null}</div>
  </div>;
}
