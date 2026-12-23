// Test page for Start a project (tests/browser/production.mjs). Vite only builds app/index.html, so this never ships.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { StartProject } from "../src/screens/StartProject";
import { Project } from "../src/screens/Project";
import { loadVideos, type Video } from "../src/lib/labDocs";
import "../src/styles.css";
import "../src/theme.css";
function Page() {
  const [on, setOn] = useState(false), [open, setOpen] = useState<Video | null>(null);
  return <main className="shell"><div className="screen">{open ? <Project video={open} onBack={() => setOpen(null)} onUpload={() => { document.title = "upload clip"; }} /> : null}</div>
    <nav className="dockbar"><button onClick={() => setOn(true)}>Start</button></nav>
    {on ? <StartProject onClose={() => setOn(false)} onScript={() => { document.title = "writer"; }} onUpload={k => { document.title = "upload " + k; }}
      onOpen={async id => { const v = (await loadVideos()).find(x => x.id === id); if (!v) return false; setOpen(v); return true; }} /> : null}</main>;
}
createRoot(document.getElementById("root")!).render(<Page />);
