// Test page for the Health screen (tests/browser/health.mjs). Vite only builds app/index.html, so this never ships.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Health } from "../src/screens/Health";
import "../src/styles.css";
import "../src/theme.css";
function Page() {
  const [on, setOn] = useState(true);
  return <main className="shell"><div className="screen">{on ? <Health onOpen={id => { document.title = "open " + id; }} /> : null}</div>
    <nav className="dockbar"><button onClick={() => setOn(!on)}>Leave</button></nav></main>;
}
createRoot(document.getElementById("root")!).render(<Page />);
