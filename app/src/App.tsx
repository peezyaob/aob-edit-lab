import { LabSearch } from "./screens/LabSearch";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./lib/supabase";
import { SignIn } from "./screens/SignIn";
import { Projects, type LibraryFilter } from "./screens/Projects";
import { Project } from "./screens/Project";
import { Upload } from "./screens/Upload";
import { Inbox } from "./screens/Inbox";
import { TellTeam } from "./screens/TellTeam";
import { Scripts } from "./screens/Scripts";
import { YourStudio } from "./screens/YourStudio";
import { Ideas } from "./screens/Ideas";
import { Plan } from "./screens/Plan";
import { Today } from "./screens/Today";
import { loadInbox } from "./lib/inbox";
import { loadVideos, type Video } from "./lib/labDocs";
import { Results } from "./screens/Results";

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);


  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <main className="shell"><p className="meta">Opening your Lab…</p></main>;
  if (!session) return <SignIn />;
  return <AccountWorkspace key={session.user.id} />;
}

function Offline() {
  const [off, setOff] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
  useEffect(() => {
    const on = () => setOff(false), down = () => setOff(true);
    addEventListener("online", on); addEventListener("offline", down);
    return () => { removeEventListener("online", on); removeEventListener("offline", down); };
  }, []);
  return off ? <p className="banner" role="alert">You're offline. Your drafts are kept on this phone; anything that needs the Lab waits until you're back online.</p> : null;
}

function AccountWorkspace() {
  const [open, setOpenRaw] = useState<Video | null>(null);
  const [results, setResults] = useState<Video[] | null>(null);
  const scroll = useRef(0);
  // Remember the list position and the last project, and come back to the same place.
  const setOpen = (v: Video | null) => {
    if (v) { scroll.current = window.scrollY; try { localStorage.setItem("studio.lastOpen", v.id); } catch { /* private mode */ } window.scrollTo(0, 0); }
    setOpenRaw(v);
    if (!v) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, scroll.current)));
  };
  const [uploading, setUploading] = useState(() => location.hash === "#upload");
  async function openById(id: string) {
    const v = (await loadVideos().catch(() => [])).find(x => x.id === id);
    setUploading(false);
    if (v) { setTab("videos"); setOpen(v); }
  }
  const [filter, setFilter] = useState<LibraryFilter>({ query: "", status: "" });
  // Inbox moved from the classic page (owner, 2026-12-21).
  const [tab, setTab] = useState<"today" | "videos" | "scripts" | "plan" | "inbox" | "studio">(() => location.hash === "#today" ? "today" : location.hash === "#inbox" ? "inbox" : location.hash === "#scripts" ? "scripts" : location.hash === "#plan" ? "plan" : location.hash === "#studio" ? "studio" : "videos");
  const [unread, setUnread] = useState(0);
  const onUnread = useCallback((n: number) => setUnread(n), []);
  useEffect(() => { loadInbox().then(m => setUnread(m.filter(x => !x.read).length), () => {}); }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);
  const home = !uploading && !open && !results;
  const [focus, setFocus] = useState<{ id: string; filmed: boolean; n: number } | null>(null);
  return (
    <main className="shell">
      <header className="top">
        <h1>AOB Edit Lab</h1>
        {home ? <button className="btn ghost team-link" aria-pressed={tab === "studio"} onClick={() => setTab("studio")}>Team</button> : null}
      </header>
      <Offline />
      {home ? <LabSearch onVideo={v => { setTab("videos"); setOpen(v); }} onScript={(id, filmed) => { setTab("scripts"); setFocus(f => ({ id, filmed, n: (f?.n || 0) + 1 })); }}
        onCarousels={() => setTab("plan")} /> : null}
      {home ? <nav className="tabs dock" aria-label="Sections">
        <button className={"tab" + (tab === "today" ? " on" : "")} aria-current={tab === "today" ? "page" : undefined} onClick={() => setTab("today")}><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 10L12 3L21 10V21H15V14H9V21H3Z" /></svg>Today</button>
        <button className={"tab" + (tab === "videos" ? " on" : "")} aria-current={tab === "videos" ? "page" : undefined} onClick={() => setTab("videos")}><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 5H16V19H3ZM16 10L22 6V18L16 14" /></svg>Videos</button>
        <button className={"tab" + (tab === "scripts" ? " on" : "")} aria-current={tab === "scripts" ? "page" : undefined} onClick={() => setTab("scripts")}><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M5 2H19V22H5ZM9 8H15M9 12H15M9 16H13" /></svg>Scripts</button>
        <button className={"tab" + (tab === "plan" ? " on" : "")} aria-current={tab === "plan" ? "page" : undefined} onClick={() => setTab("plan")}><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 5H21V21H3ZM3 10H21M8 3V7M16 3V7" /></svg>Plan</button>
        <button className={"tab" + (tab === "inbox" ? " on" : "")} aria-current={tab === "inbox" ? "page" : undefined} onClick={() => setTab("inbox")}><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 14L6 4H18L21 14V20H3ZM3 14H9L10 16H14L15 14H21" /></svg>
          Inbox{unread ? <small aria-label={unread + " unread"}>{unread > 99 ? "99+" : unread}</small> : null}</button>
      </nav> : null}
      {home && tab === "today" ? <Today onUpload={() => { window.scrollTo(0, 0); setUploading(true); }} onFlag={id => { setTab("scripts"); setFocus(f => ({ id, filmed: false, n: (f?.n || 0) + 1 })); }} go={(t, v) => { setTab(t); if (v) setOpen(v); }} /> : home && tab === "scripts" ? <><Scripts focus={focus} /><Ideas /></> : home && tab === "studio" ? <YourStudio /> : home && tab === "plan" ? <Plan /> : home && tab === "inbox" ? <><Inbox onUnread={onUnread} /><TellTeam /></>
        : results && !open ? <Results videos={results} onOpen={setOpen} onBack={() => setResults(null)} />
        : uploading ? <Upload onBack={() => setUploading(false)} onDone={id => void openById(id)} />
        : open ? <Project video={open} onBack={() => setOpen(null)} />
        : <Projects onOpen={setOpen} onUpload={() => setUploading(true)} filter={filter} onFilter={setFilter}
            onResults={() => void loadVideos().then(setResults, () => setResults([]))} />}
      <footer className="foot"><a href="/classic/">Open the classic Lab</a></footer>
    </main>
  );
}
