import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./lib/supabase";
import { SignIn } from "./screens/SignIn";
import { Projects, type LibraryFilter } from "./screens/Projects";
import { Project } from "./screens/Project";
import { Upload } from "./screens/Upload";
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
  return (
    <main className="shell">
      <header className="top">
        <h1>Studio</h1>
        <span className="pill">AOB Edit Lab</span>
      </header>
      {uploading ? <Upload onBack={() => setUploading(false)} onDone={id => void openById(id)} />
        : open ? <Project video={open} onBack={() => setOpen(null)} />
        : <Projects onOpen={setOpen} onUpload={() => setUploading(true)} filter={filter} onFilter={setFilter} />}
      <footer className="foot"><a href="/">Back to the current Lab</a></footer>
    </main>
  );
}
