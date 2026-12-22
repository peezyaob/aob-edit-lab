// The Studio serves "/" (owner, 2026-12-21). The classic Lab was taken off the site on 2026-12-22 (owner);
// its index.html stays in the repo only as a reference. The Studio uses the Lab's manifest and icons at "/".
import { cpSync, existsSync, mkdirSync } from "node:fs";
for (const f of ["manifest.webmanifest", "favicon.ico", "icon-180.png", "icon-192.png", "icon-512.png"]) {
  if (!existsSync(f)) throw new Error(`Lab file missing: ${f}`);
  cpSync(f, `dist/${f}`);
}
// The tool list is published so the AI Director reads the same statuses the app shows. The old /next/ address
// stays as a real file (Netlify serves files before redirects) so the Director keeps reading it.
mkdirSync("dist/next", { recursive: true });
cpSync("docs/director-4/tool-registry.json", "dist/tool-registry.json");
cpSync("docs/director-4/tool-registry.json", "dist/next/tool-registry.json");
console.log("Studio is at dist/");
