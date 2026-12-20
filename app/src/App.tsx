import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./lib/supabase";
import { SignIn } from "./screens/SignIn";
import { Projects, type LibraryFilter } from "./screens/Projects";
import { Project } from "./screens/Project";
import type { Video } from "./lib/labDocs";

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
  const [filter, setFilter] = useState<LibraryFilter>({ query: "", status: "" });
  return (
    <main className="shell">
      <header className="top">
        <h1>Edit Lab</h1>
        <span className="pill">Preview · read-only</span>
      </header>
      {open ? <Project video={open} onBack={() => setOpen(null)} /> : <Projects onOpen={setOpen} filter={filter} onFilter={setFilter} />}
      <footer className="foot"><a href="/">Back to the current Lab</a></footer>
    </main>
  );
}
