// Test page for Results and Campaign (tests/browser/growth.mjs). Vite only builds app/index.html, so this never ships.
// ?video=<id> shows that video's campaign, ?bare leaves out the callbacks, nothing shows Results.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Campaign } from "../src/screens/Campaign";
import { Results } from "../src/screens/Results";
import { loadVideos, type Video } from "../src/lib/labDocs";
import "../src/styles.css";
import "../src/theme.css";
const q = new URLSearchParams(location.search), id = q.get("video"), told = (name: string) => (x?: unknown) => { document.title = name + " " + JSON.stringify(x ?? null); };
function Page() {
  const [list, setList] = useState<Video[] | null>(null);
  useEffect(() => { void loadVideos().then(setList); }, []);
  const v = list?.find(x => x.id === id), acts = q.has("bare") ? {} : { onEdit: told("edit"), onEditPart: told("edit"), onDesign: told("design"), onScript: told("script"), onCarousel: told("carousel") };
  return <main className="shell"><div className="screen">{!list ? null : id ? v ? <Campaign video={v} onBack={told("back")} {...acts} /> : "No such video" : <Results videos={list} onOpen={x => told("open")(x.id)} />}</div><nav className="dockbar" /></main>;
}
createRoot(document.getElementById("root")!).render(<Page />);
