import { addDoc, changeDoc, deleteDoc, loadCollection, restoreDoc, type Doc } from "../lib/studioDocs";
import { cleanKnown, type Known } from "./modes";
import type { Pillar } from "./pillars";

// What the Lab knows: one document per story, voice note or editing rule in `room_brain`, and one talk per video in `room_talk`.
// These hold private stories. They live only in the database: never put them in this repo, a test or a pull request.
const HOME = "room_brain";
export type Kept = Known & { id: string; createdAt: string; updatedAt: string };
const read = (d: Doc): Kept[] => cleanKnown([d]).map(k => ({ ...k, id: d.id, createdAt: typeof d.createdAt === "string" ? d.createdAt : "", updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : "" }));
export const loadBrain = async () => (await loadCollection(HOME)).flatMap(read).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
/** The pillars in use, in the order of the week. */
export const pillarsIn = (l: Kept[]): Pillar[] => l.filter(k => k.kind === "pillar" && k.use !== "no").map(k => ({ id: k.id, title: k.title, text: k.text, days: k.days || [] })).sort((a, b) => (a.days[0] ?? 9) - (b.days[0] ?? 9) || a.id.localeCompare(b.id));

const same = (a: Known, b: Known) => a.kind === b.kind && a.mode === b.mode && a.title.trim().toLowerCase() === b.title.trim().toLowerCase();
/** Saves what was learned. One with the same name replaces the older one. Returns how to undo exactly that. */
export async function keep(items: Known[]): Promise<() => Promise<void>> {
  const now = await loadCollection(HOME), at = new Date().toISOString(), back: (() => Promise<unknown>)[] = [];
  for (const k of items) {
    const old = now.find(d => read(d).some(x => same(x, k)));
    if (old) { const { id, ...data } = old; await changeDoc(HOME, id, () => ({ title: k.title, text: k.text, updatedAt: at })); back.push(() => restoreDoc(HOME, id, data)); }
    else { const data = { ...k, createdAt: at, updatedAt: at }, id = await addDoc(HOME, data); back.push(() => deleteDoc(HOME, { ...data, id })); }
  }
  return async () => { for (const f of back) await f(); };
}
export async function changeKept(id: string, change: Partial<Pick<Known, "title" | "text" | "use" | "days">>) {
  await changeDoc(HOME, id, d => { if (!d) throw new Error("gone"); return { ...change, updatedAt: new Date().toISOString() }; });
}
export async function removeKept(k: Kept) { const data = await deleteDoc(HOME, k as unknown as Doc); return () => restoreDoc(HOME, k.id, data); }

const TALKS = "room_talk";
export type TalkRow = { who: "you" | "lab"; text: string; at: string; script?: string; title?: string; learned?: Known[]; kept?: boolean };
export async function loadTalk(id: string): Promise<TalkRow[]> {
  const d = (await loadCollection(TALKS)).find(x => x.id === id);
  return (Array.isArray(d?.list) ? d!.list as TalkRow[] : []).filter(r => r && typeof r.text === "string" && (r.who === "you" || r.who === "lab"));
}
/** Adds to, or changes, the talk as it is saved right now. Keeps the last 200 messages. */
export async function changeTalk(id: string, how: (now: TalkRow[]) => TalkRow[]): Promise<TalkRow[]> {
  const d = await changeDoc(TALKS, id, now => ({ list: how(Array.isArray(now?.list) ? now!.list as TalkRow[] : []).slice(-200), updatedAt: new Date().toISOString() }));
  return d.list as TalkRow[];
}
