// Test page for the editing workspace (tests/browser). Vite only builds app/index.html, so this
// never ships. It needs no sign-in and talks to nothing. ?v= opens another file; ?up= gives it an upload id,
// and then the test must answer the Lab's calls itself. ?at=, ?from= and ?to= open it at a moment or a marked stretch, ?clip= offers an AI clip.
import { createRoot } from "react-dom/client";
import { Editor } from "../src/screens/Editor";
import * as model from "../src/lib/editModel";
import * as layers from "../src/lib/layers";
import { saveVideo } from "../src/lib/player";
import { keepCube, keepFile } from "../src/lib/media";
import * as song from "../src/lib/song";
import * as color from "../src/lib/color";
import * as auto from "../src/lib/autoPlace";
import "../src/styles.css";
import "../src/theme.css";
const ask = new URLSearchParams(location.search), url = new URL(ask.get("v") || "/dev/clip.webm", location.href).href;
Object.assign(window, { lab: { model, layers, saveVideo, keepFile, keepCube, song, color, auto, url } });
const root = createRoot(document.getElementById("root")!);
root.render(<Editor videoId="v1" versionIndex={0} versionName="Signature" renderId="r1" url={url} uploadId={ask.get("up") || undefined}
  local={ask.has("local")} at={ask.has("at") ? Number(ask.get("at")) : undefined} range={ask.has("from") ? { start: Number(ask.get("from")), end: Number(ask.get("to")) } : undefined} clip={ask.has("clip") ? { name: "Skyline", url: ask.get("clip")! } : undefined}
  edits={ask.has("local") ? [] : [{ at: 2, until: 3, type: "punch-in", why: "Money line" }]} animations={ask.has("local") ? [] : [{ at: 6, until: 6.2, type: "flash" }]}
  captions={[{ start: 0.5, end: 2.5, text: "Your credit score is not a mystery" }, { start: 3, end: 5.4, text: "Here is what they never told you" }, { start: 6, end: 8, text: "Pay it down before the statement" }]} onBack={() => { document.title = "back"; root.unmount(); }} />);
