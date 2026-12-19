// Copies the classic one-file Lab into dist/ so "/" keeps working exactly as before.
import { cpSync, existsSync } from "node:fs";
const classic = ["index.html", "manifest.webmanifest", "favicon.ico", "icon-180.png", "icon-192.png", "icon-512.png"];
for (const f of classic) {
  if (!existsSync(f)) throw new Error(`Classic file missing: ${f}`);
  cpSync(f, `dist/${f}`);
}
// The tool list is published so the AI Director reads the same statuses the app shows.
cpSync("docs/director-4/tool-registry.json", "dist/next/tool-registry.json");
console.log("Classic Lab copied to dist/; new Lab is at dist/next/");
