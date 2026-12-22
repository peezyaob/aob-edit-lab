// The Studio serves "/" (owner, 2026-12-21). The classic one-file Lab is copied, unchanged, to /classic/
// as a backup, with its manifest and icons. The Studio uses the same manifest and icons at "/".
import { cpSync, existsSync, mkdirSync } from "node:fs";
const classic = ["index.html", "manifest.webmanifest", "favicon.ico", "icon-180.png", "icon-192.png", "icon-512.png"];
mkdirSync("dist/classic", { recursive: true });
for (const f of classic) {
  if (!existsSync(f)) throw new Error(`Classic file missing: ${f}`);
  cpSync(f, `dist/classic/${f}`);
  if (f !== "index.html") cpSync(f, `dist/${f}`);
}
// The tool list is published so the AI Director reads the same statuses the app shows. The old /next/ address
// stays as a real file (Netlify serves files before redirects) so the Director keeps reading it.
mkdirSync("dist/next", { recursive: true });
cpSync("docs/director-4/tool-registry.json", "dist/tool-registry.json");
cpSync("docs/director-4/tool-registry.json", "dist/next/tool-registry.json");
console.log("Studio is at dist/; classic Lab copied to dist/classic/");
