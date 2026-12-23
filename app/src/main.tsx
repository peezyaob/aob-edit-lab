import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./theme.css";
import "./access.css";
import "./motion.css";
import "./desktop.css";
import { swipeSheets } from "./lib/swipe";

swipeSheets();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
