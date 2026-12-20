// Reads the AI Director's catalog (hook effects, visuals, base styles) out of the classic
// index.html at build time, so the Studio app always sends the Director exactly what the
// classic upload sends. One source of truth: edit the lists in index.html only.
import { readFileSync } from "node:fs";

export function readCatalog(htmlPath) {
  const lines = readFileSync(htmlPath, "utf8").split("\n");
  const take = (re) => {
    const start = lines.findIndex((l) => re.test(l));
    if (start < 0) throw new Error("lab-catalog: could not find " + re);
    let src = lines[start];
    for (let j = start + 1; ; j++) {
      try { new Function(src + ";"); return src; } catch { if (j >= lines.length) throw new Error("lab-catalog: unreadable " + re); src += "\n" + lines[j]; }
    }
  };
  const src = [/^var HOOKFX=/, /^var VIS=/, /^var NOT_IN_RENDERS=/, /^var BASE_LAYOUTS=/, /^var BASE_WHAT=/].map(take).join(";\n");
  const c = new Function(src + ";return {HOOKFX,VIS,NOT_IN_RENDERS,BASE_LAYOUTS,BASE_WHAT}")();
  const effects = c.HOOKFX.filter((x) => x[0]).map((x) => ({ id: x[0], name: x[1], what: x[2] }));
  const visuals = [];
  c.VIS.forEach((g) => g[1].forEach((x) => { if (!c.NOT_IN_RENDERS[x[0]]) visuals.push({ id: x[0], name: x[1], what: x[2] }); }));
  const base = c.BASE_LAYOUTS.map((x) => ({ id: x[0], name: x[1], what: c.BASE_WHAT[x[0]] || "" }));
  if (!effects.length || !visuals.length || !base.length) throw new Error("lab-catalog: empty catalog");
  return { effects, visuals, base };
}

export function labCatalogPlugin(htmlPath) {
  const id = "virtual:lab-catalog";
  return {
    name: "lab-catalog",
    resolveId(source) { return source === id ? "\0" + id : null; },
    load(resolved) {
      if (resolved !== "\0" + id) return null;
      this.addWatchFile(htmlPath);
      return "export default " + JSON.stringify(readCatalog(htmlPath)) + ";";
    },
  };
}
