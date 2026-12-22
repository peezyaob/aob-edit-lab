import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./lib/supabase";
import { SignIn } from "./screens/SignIn";
import { Projects, type LibraryFilter } from "./screens/Projects";
import { Project } from "./screens/Project";
import { Upload } from "./screens/Upload";
import { Inbox } from "./screens/Inbox";
import { Scripts } from "./screens/Scripts";
import { loadInbox } from "./lib/inbox";
import { loadVideos, type Video } from "./lib/labDocs";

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

function AccountWorkspace() {
  const [open, setOpen] = useState<Video | null>(null);
  const [uploading, setUploading] = useState(() => location.hash === "#upload");
  async function openById(id: string) {
    const v = (await loadVideos().catch(() => [])).find(x => x.id === id);
    setUploading(false);
    if (v) setOpen(v);
  }
  const [filter, setFilter] = useState<LibraryFilter>({ query: "", status: "" });
  // Inbox moved from the classic page (owner, 2026-12-21).
  const [tab, setTab] = useState<"videos" | "scripts" | "inbox">(() => location.hash === "#inbox" ? "inbox" : location.hash === "#scripts" ? "scripts" : "videos");
  const [unread, setUnread] = useState(0);
  const onUnread = useCallback((n: number) => setUnread(n), []);
  useEffect(() => { loadInbox().then(m => setUnread(m.filter(x => !x.read).length), () => {}); }, []);
  const home = !uploading && !open;
  return (
    <main className="shell">
      <header className="top">
        <h1>Studio</h1>
        <span className="pill">AOB Edit Lab</span>
      </header>
      {home ? <nav className="tabs" aria-label="Sections">
        <button className={"tab" + (tab === "videos" ? " on" : "")} aria-current={tab === "videos" ? "page" : undefined} onClick={() => setTab("videos")}>Videos</button>
        <button className={"tab" + (tab === "scripts" ? " on" : "")} aria-current={tab === "scripts" ? "page" : undefined} onClick={() => setTab("scripts")}>Scripts</button>
        <button className={"tab" + (tab === "inbox" ? " on" : "")} aria-current={tab === "inbox" ? "page" : undefined} onClick={() => setTab("inbox")}>
          Inbox{unread ? ` (${unread} new)` : ""}</button>
      </nav> : null}
      {home && tab === "scripts" ? <Scripts /> : home && tab === "inbox" ? <Inbox onUnread={onUnread} /> : uploading ? <Upload onBack={() => setUploading(false)} onDone={id => void openById(id)} />
        : open ? <Project video={open} onBack={() => setOpen(null)} />
        : <Projects onOpen={setOpen} onUpload={() => setUploading(true)} filter={filter} onFilter={setFilter} />}
      <footer className="foot"><a href="/">Back to the current Lab</a></footer>
    </main>
  );
}
