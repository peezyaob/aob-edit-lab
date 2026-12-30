import { addDoc, changeDoc, deleteDoc, loadCollection, restoreDoc, type Doc } from "../lib/studioDocs";
import { cleanHook, cleanRef, type Hook, type Ref } from "./hookKinds";

// Two small lists of his own, one document per entry: `room_hooks` (openings he kept) and `room_refs` (videos he studied, with
// the numbers he typed in). Nothing is fetched from anywhere and nothing here is sent to an AI.
const HOOKS = "room_hooks", REFS = "room_refs";
export const loadHooks = async () => (await loadCollection(HOOKS)).map(d => cleanHook(d)).filter((x): x is Hook => !!x).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const loadRefs = async () => (await loadCollection(REFS)).map(d => cleanRef(d)).filter((x): x is Ref => !!x).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Keeps an opening once: the same words tapped twice stay one entry. */
export async function keepHook(h: Pick<Hook, "text" | "type" | "from">): Promise<boolean> {
  if ((await loadHooks()).some(x => same(x.text, h.text))) return false;
  const at = new Date().toISOString(); await addDoc(HOOKS, { ...h, post: "", createdAt: at, updatedAt: at }); return true;
}
export async function keepRef(r: Omit<Ref, "id" | "createdAt" | "post">): Promise<boolean> {
  if ((await loadRefs()).some(x => same(x.url, r.url))) return false;
  const at = new Date().toISOString(); await addDoc(REFS, { ...r, post: "", createdAt: at, updatedAt: at }); return true;
}
const change = (home: string) => (id: string, patch: Record<string, unknown>) => changeDoc(home, id, d => { if (!d) throw new Error("gone"); return { ...patch, updatedAt: new Date().toISOString() }; });
export const changeHook = change(HOOKS), changeRef = change(REFS);
const drop = (home: string) => async (x: { id: string }) => { const data = await deleteDoc(home, x as Doc); return () => restoreDoc(home, x.id, data); };
export const dropHook = drop(HOOKS), dropRef = drop(REFS);
