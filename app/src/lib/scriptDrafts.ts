import { formPatch, type Base, type Edits } from "./scriptForm.ts";
import type { Script } from "./scriptModel.ts";

// Text typed into a script but not saved yet. Kept in this browser on every keystroke, so a failed save,
// a tab switch or a closed page never loses it. Nothing here is sent anywhere.
export type Draft = { edits: Edits; base: Base; answers?: string[]; ask?: string };
const KEY = "studio.script.v1.", mem = new Map<string, Draft | null>();

export function getDraft(id: string): Draft {
  if (!mem.has(id)) { let d: Draft | null = null; try { const v = JSON.parse(localStorage.getItem(KEY + id) || "null"); if (v && typeof v === "object" && v.edits) d = { ...v, base: v.base || {} }; } catch { /* unreadable: start clean */ } mem.set(id, d); }
  return mem.get(id) || { edits: {}, base: {} };
}
/** False when this browser would not keep it (storage full or blocked); it is then held only while the page is open. */
export function putDraft(id: string, d: Draft): boolean {
  const empty = !Object.keys(d.edits).length && !d.answers && !d.ask;
  mem.set(id, empty ? null : d);
  try { if (empty) localStorage.removeItem(KEY + id); else localStorage.setItem(KEY + id, JSON.stringify(d)); return true; } catch { return empty; }
}
/** True only when something typed really differs from what is saved. */
export function hasDraft(s: Script) {
  const d = getDraft(s.id), had = (s.answers && typeof s.answers === "object" ? s.answers : {}) as Record<string, unknown>;
  if (d.answers?.some((a, i) => a.trim() !== String(had[i] || ""))) return true;
  if (!Object.keys(d.edits).length) return false;
  const { patch, error } = formPatch(s, d.edits); return !!error || Object.keys(patch).length > 0;
}
