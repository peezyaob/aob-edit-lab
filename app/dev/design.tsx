// Test page for the design studio and brand profiles (tests/browser/design.mjs). Vite only builds
// app/index.html, so this never ships. The test answers every Lab call; nothing live is reached.
import { createRoot } from "react-dom/client";
import { Brands } from "../src/screens/Brands";
import { Design } from "../src/screens/Design";
import type { Video } from "../src/lib/labDocs";
import * as model from "../src/lib/design";
import * as draw from "../src/lib/designDraw";
import * as store from "../src/lib/designStore";
import "../src/styles.css";
import "../src/theme.css";
Object.assign(window, { lab: { model, draw, store } });
const videos = [{ id: "v1", title: "Street rep", link: "https://media.test/a.mp4" }, { id: "v2", title: "Locked host", link: "https://media.test/locked.mp4" }, { id: "v3", title: "No file yet" }, { id: "v4", title: "No skipping", link: "https://media.test/flat.mp4" }] as Video[];
createRoot(document.getElementById("root")!).render(<main className="shell">{location.hash === "#brands" ? <Brands /> : <Design videos={videos} onBack={() => { document.title = "back"; }} />}</main>);
