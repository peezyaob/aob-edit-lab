import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./theme.css";
import "./room/room.css";
import "./access.css";
import "./motion.css";
import "./desktop.css";
import "./vault/vault.css";
import "./vault/make.css";
import { swipeSheets } from "./lib/swipe";

swipeSheets();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

// A phone that had the old Lab can still hold its page and show it when it comes back to the app (2026-12-23). Asking for
// each of its addresses again replaces that copy. Once per device; drafts and sign-in are not touched.
const SWEPT = "studio.oldpage.swept";
try {
  if (location.protocol === "https:" && !localStorage.getItem(SWEPT)) setTimeout(() => {
    void Promise.all(["/", "/index.html", "/classic", "/classic/", "/next", "/next/"].map(u => fetch(u, { cache: "reload" }))).then(all => { if (all.every(r => r.ok)) localStorage.setItem(SWEPT, "1"); }).catch(() => undefined);
  }, 4000);
} catch { /* private mode */ }
