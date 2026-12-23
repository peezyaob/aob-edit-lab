// Test page for the editing workspace (tests/browser). Vite only builds app/index.html, so this
// never ships. It needs no sign-in and talks to nothing.
import { createRoot } from "react-dom/client";
import { Editor } from "../src/screens/Editor";
import * as model from "../src/lib/editModel";
import * as layers from "../src/lib/layers";
import { saveVideo } from "../src/lib/player";
import { keepFile } from "../src/lib/media";
import "../src/styles.css";
import "../src/theme.css";
const url = new URL(new URLSearchParams(location.search).get("v") || "/dev/clip.webm", location.href).href;
Object.assign(window, { lab: { model, layers, saveVideo, keepFile, url } });
createRoot(document.getElementById("root")!).render(<Editor videoId="v1" versionIndex={0} versionName="Signature" renderId="r1" url={url}
  edits={[{ at: 2, until: 3, type: "punch-in", why: "Money line" }]} animations={[{ at: 6, until: 6.2, type: "flash" }]}
  captions={[{ start: 0.5, end: 2.5, text: "Your credit score is not a mystery" }, { start: 3, end: 5.4, text: "Here is what they never told you" }, { start: 6, end: 8, text: "Pay it down before the statement" }]} onBack={() => { document.title = "back"; }} />);
