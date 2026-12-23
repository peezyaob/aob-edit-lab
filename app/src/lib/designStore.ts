import { open, type Design } from "./design";
// Designs live in this browser only (localStorage); their pictures are in studio-media. Nothing here talks to the Lab.
const KEY = "studio.design.v1.";
export function savedDesigns(): { list: Design[]; bad: number } {
  const list: Design[] = []; let bad = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (!k.startsWith(KEY)) continue; const d = open(localStorage.getItem(k)); if (d) list.push(d); else bad++; } } catch { /* storage is off: the first save says so */ }
  return { list: list.sort((a, b) => b.at - a.at), bad };
}
export function keepDesign(d: Design): boolean { try { localStorage.setItem(KEY + d.id, JSON.stringify(d)); return true; } catch { return false; } }
export const dropDesign = (id: string) => { try { localStorage.removeItem(KEY + id); } catch { /* storage is off */ } };
