import { LabSearch } from "./screens/LabSearch";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./lib/supabase";
import { SignIn } from "./screens/SignIn";
import { Projects, type LibraryFilter } from "./screens/Projects";
import { Today } from "./screens/Today";
import { loadInbox } from "./lib/inbox";
import { decisionsOf } from "./lib/decide";
import { loadCollection } from "./lib/studioDocs";
import { forget } from "./lib/cache";
import { loadVideos, type Video } from "./lib/labDocs";

function ScreenUnavailable() {
  return <div role="alert"><p>Couldn’t load this screen. Check your connection and reload.</p>
    <button className="btn wide" onClick={() => location.reload()}>Reload Lab</button></div>;
}

const Project = lazy(() => import("./screens/Project").then(m => ({ default: m.Project })).catch(() => ({ default: ScreenUnavailable })));
const Upload = lazy(() => import("./screens/Upload").then(m => ({ default: m.Upload })).catch(() => ({ default: ScreenUnavailable })));
const Scripts = lazy(() => import("./screens/Scripts").then(m => ({ default: m.Scripts })).catch(() => ({ default: ScreenUnavailable })));
const YourStudio = lazy(() => import("./screens/YourStudio").then(m => ({ default: m.YourStudio })).catch(() => ({ default: ScreenUnavailable })));
const Ideas = lazy(() => import("./screens/Ideas").then(m => ({ default: m.Ideas })).catch(() => ({ default: ScreenUnavailable })));
const Plan = lazy(() => import("./screens/Plan").then(m => ({ default: m.Plan })).catch(() => ({ default: ScreenUnavailable })));
const Results = lazy(() => import("./screens/Results").then(m => ({ default: m.Results })).catch(() => ({ default: ScreenUnavailable })));
const Inbox = lazy(() => import("./screens/Inbox").then(m => ({ default: m.Inbox })).catch(() => ({ default: ScreenUnavailable })));
const TellTeam = lazy(() => import("./screens/TellTeam").then(m => ({ default: m.TellTeam })).catch(() => ({ default: ScreenUnavailable })));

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
    forget();
    const v = (await loadVideos().catch(() => [])).find(x => x.id === id);
    if (!v) return false;
    setUploading(false);
    setTab("videos"); setOpen(v);
    return true;
  }
  const [filter, setFilter] = useState<LibraryFilter>({ query: "", status: "" });
  // Inbox moved from the classic page (owner, 2026-12-21).
  const [tab, setTab] = useState<"today" | "videos" | "scripts" | "plan" | "inbox" | "studio">(() => location.hash === "#today" ? "today" : location.hash === "#inbox" ? "inbox" : location.hash === "#scripts" ? "scripts" : location.hash === "#plan" ? "plan" : location.hash === "#studio" ? "studio" : "videos");
  const [unread, setUnread] = useState(0);
  const onUnread = useCallback((n: number) => setUnread(n), []);
  // Decide badge (12 features #5): unread messages plus decisions waiting on you. Later-hidden cards count once the tab opens.
  useEffect(() => {
    Promise.all([loadInbox(), loadVideos(), loadCollection("carousels"), loadCollection("scripts")])
      .then(([m, v, c, s]) => setUnread(m.filter(x => !x.read).length + decisionsOf(v as never, c, s).length), () => {});
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);
  const home = !uploading && !open && !results;
  const [focus, setFocus] = useState<{ id: string; filmed: boolean; n: number } | null>(null);
  const [carFocus, setCarFocus] = useState<{ id: string; n: number } | null>(null);
  const toCarousel = (id?: string) => { setTab("plan"); if (id) setCarFocus(f => ({ id, n: (f?.n || 0) + 1 })); };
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
          Decide{unread ? <small aria-label={unread + " waiting"}>{unread > 99 ? "99+" : unread}</small> : null}</button>
      </nav> : null}
      <Suspense fallback={<p role="status" className="screen-loading">Opening workspace…</p>}>
      {home && tab === "today" ? <Today onUpload={() => { window.scrollTo(0, 0); setUploading(true); }} onFlag={id => { setTab("scripts"); setFocus(f => ({ id, filmed: false, n: (f?.n || 0) + 1 })); }} go={(t, v, c) => { if (t === "plan") toCarousel(c); else setTab(t); if (v) setOpen(v); }} /> : home && tab === "scripts" ? <><Scripts focus={focus} /><Ideas /></> : home && tab === "studio" ? <YourStudio /> : home && tab === "plan" ? <Plan focus={carFocus} /> : home && tab === "inbox" ? <><Inbox onUnread={onUnread} onOpen={d => { if (d.videoId) void openById(d.videoId); else if (d.kind === "scripts") setTab("scripts"); else toCarousel(d.carouselId); }} /><TellTeam /></>
        : results && !open ? <Results videos={results} onOpen={setOpen} onBack={() => setResults(null)} />
        : uploading ? <Upload onBack={() => setUploading(false)} onDone={openById} />
        : open ? <Project video={open} onBack={() => setOpen(null)} />
        : <Projects onOpen={setOpen} onUpload={() => setUploading(true)} filter={filter} onFilter={setFilter}
            onResults={() => void loadVideos().then(setResults, () => setResults([]))} />}
      </Suspense>
      <footer className="foot"><a href="/classic/">Open the classic Lab</a></footer>
    </main>
  );
}
