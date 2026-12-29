import { addDoc, changeDoc, deleteDoc, loadCollection, restoreDoc, type Doc } from "../lib/studioDocs";
import { isDay } from "./dates";
import { modeOf, type ModeId } from "./modes";

// The new Lab keeps its own records. One document per video in `room_posts`: an idea is a post with no date yet.
// It never reads or writes the current Lab's ideas, scripts, styles, lessons, videos or calendar (owner, 2026-12-29).
const HOME = "room_posts";
export const STAGES = ["idea", "script", "filmed", "cut", "approved", "posted"] as const;
export type Stage = typeof STAGES[number];
export type Ask = { mode: ModeId; part: string; text: string; at: string };
export type Post = { id: string; title: string; mode: ModeId; stage: Stage; postDate: string; asks: Ask[]; createdAt: string; updatedAt: string };
export type Change = Partial<Pick<Post, "title" | "mode" | "stage" | "postDate" | "asks">>;

export const STAGE_SAYS: Record<Stage, string> = { idea: "idea", script: "script ready", filmed: "filmed", cut: "cut ready", approved: "approved", posted: "posted" };
/** The one next step from each stage. */
export const NEXT: Record<Stage, { label: string; to: Stage } | null> = {
  idea: { label: "The script is ready", to: "script" }, script: { label: "It's filmed", to: "filmed" }, filmed: { label: "The cut is ready", to: "cut" },
  cut: { label: "Approve this cut", to: "approved" }, approved: { label: "I posted it", to: "posted" }, posted: null };

export function read(d: Doc): Post {
  const s = (x: unknown) => typeof x === "string" ? x : "";
  return { id: d.id, title: s(d.title) || "Untitled", mode: modeOf(d.mode).id, stage: STAGES.includes(d.stage as Stage) ? d.stage as Stage : "idea",
    postDate: isDay(d.postDate) ? d.postDate : "", createdAt: s(d.createdAt), updatedAt: s(d.updatedAt),
    asks: Array.isArray(d.asks) ? (d.asks as Ask[]).filter(a => a && typeof a.text === "string" && typeof a.part === "string") : [] };
}
export const loadPosts = async () => (await loadCollection(HOME)).map(read);

export async function addPost(title: string, mode: ModeId): Promise<Post> {
  const at = new Date().toISOString(), data = { title: title.trim(), mode, stage: "idea", postDate: "", asks: [], createdAt: at, updatedAt: at };
  return read({ ...data, id: await addDoc(HOME, data) });
}
/** Changes only the given fields of what is saved right now, so another device's change stays. */
export async function changePost(id: string, change: (now: Post) => Change): Promise<Post> {
  const data = await changeDoc(HOME, id, fresh => {
    if (!fresh) throw new Error("That video was deleted on another device.");
    return { ...change(read({ ...fresh, id })), updatedAt: new Date().toISOString() };
  });
  return read({ ...data, id });
}
export const removePost = (p: Post) => deleteDoc(HOME, p as unknown as Doc);
export const putBack = (id: string, data: Record<string, unknown>) => restoreDoc(HOME, id, data);

const byDate = (a: Post, b: Post) => a.postDate.localeCompare(b.postDate) || a.createdAt.localeCompare(b.createdAt);
/** Dated and not posted yet, soonest first. One whose day has passed stays until it is posted or moved. */
export const comingUp = (l: Post[]) => l.filter(p => p.postDate && p.stage !== "posted").sort(byDate);
export const waiting = (l: Post[]) => l.filter(p => !p.postDate && p.stage !== "posted").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
/** The video on the big screen: a cut to approve, then whatever posts next, then the newest idea. */
export const nowShowing = (l: Post[]): Post | undefined => [...comingUp(l), ...waiting(l)].find(p => p.stage === "cut") || comingUp(l)[0] || waiting(l)[0];
