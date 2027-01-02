import { addDoc, changeDoc, deleteDoc, loadCollection, restoreDoc, type Doc } from "../lib/studioDocs";
import { dropCuts } from "../lib/stills";
import { isDay } from "./dates";
import { allSet, prepped } from "./ready";
import { cleanWork, modeOf, type ModeId, type Work } from "./modes";

// The new Lab keeps its own records. One document per video in `room_posts`: an idea is a post with no date yet.
// It never reads or writes the current Lab's ideas, scripts, styles, lessons, videos or calendar (owner, 2026-12-29).
const HOME = "room_posts";
export const STAGES = ["idea", "script", "filmed", "cut", "approved", "posted"] as const;
export type Stage = typeof STAGES[number];
export type Ask = { mode: ModeId; part: string; text: string; at: string; /** Which of the three cuts it is for. Missing: whichever is cut next. */ cut?: number };
export type Post = { id: string; title: string; mode: ModeId; stage: Stage; postDate: string; asks: Ask[]; /** The pillar it belongs to: the id of a room_brain record, or "". */ pillar: string; work: Partial<Record<ModeId, unknown>>; createdAt: string; updatedAt: string };
export type Change = Partial<Pick<Post, "title" | "mode" | "stage" | "postDate" | "asks" | "pillar" | "work">>;

export const STAGE_SAYS: Record<Stage, string> = { idea: "idea", script: "script ready", filmed: "filmed", cut: "cut ready", approved: "approved", posted: "posted" };
/** What a video is waiting on, in a few words. An approved one is ready only when nothing is left to do. */
export const stageSays = (p: Post) => p.stage === "approved" && prepped(p) && allSet(workOf(p).kit, p.postDate) ? "ready to post" : STAGE_SAYS[p.stage];
/** A video only moves forward by itself: going back over a step never undoes a stage. */
export const reach = (now: Stage, to: Stage): Stage => STAGES.indexOf(to) > STAGES.indexOf(now) ? to : now;

export function read(d: Doc): Post {
  const s = (x: unknown) => typeof x === "string" ? x : "";
  return { id: d.id, title: s(d.title) || "Untitled", mode: modeOf(d.mode).id, stage: STAGES.includes(d.stage as Stage) ? d.stage as Stage : "idea",
    postDate: isDay(d.postDate) ? d.postDate : "", pillar: s(d.pillar), createdAt: s(d.createdAt), updatedAt: s(d.updatedAt),
    asks: Array.isArray(d.asks) ? (d.asks as Ask[]).filter(a => a && typeof a.text === "string" && typeof a.part === "string") : [],
    work: d.work && typeof d.work === "object" && !Array.isArray(d.work) ? d.work as Post["work"] : {} };
}
export const workOf = (p: Post): Work => cleanWork(p.work[p.mode], modeOf(p.mode));
/** Changes what was chosen in the video's mode. The other modes' choices, and fields this page doesn't know, stay. */
export const rework = (now: Post, how: (w: Work) => Partial<Work>): Change => { const w = workOf(now); return { work: { ...now.work, [now.mode]: { ...(now.work[now.mode] as object), ...w, ...how(w) } } }; };
export const loadPosts = async () => (await loadCollection(HOME)).map(read);

export async function addPost(title: string, mode: ModeId, brief = "", pillar = "", postDate = "", work: Partial<Work> = {}): Promise<Post> {
  const at = new Date().toISOString(), data = { title: title.trim(), mode, stage: "idea", postDate, asks: [], ...(pillar ? { pillar } : {}), ...(brief || Object.keys(work).length ? { work: { [mode]: { ...(brief ? { brief } : {}), ...work } } } : {}), createdAt: at, updatedAt: at };
  return read({ ...data, id: await addDoc(HOME, data) });
}
/** One Reel out of a yap becomes a video of its own, with its own day, caption and changes. It uses the yap's clips and answers. */
export async function reelPost(yap: Post, reel: { index: number; name: string }): Promise<Post> {
  const at = new Date().toISOString(), { clips, cuss, lut, made, picks } = workOf(yap);
  const data = { title: reel.name, mode: "yap", stage: "filmed", postDate: "", asks: [], ...(yap.pillar ? { pillar: yap.pillar } : {}), work: { yap: { at: "watch", from: { post: yap.id, cut: reel.index }, cut: reel.index, clips, cuss, ...(lut ? { lut } : {}), ...(made.look ? { made: { look: made.look }, picks: { look: picks.look ?? 0 } } : {}) } }, createdAt: at, updatedAt: at };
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
export const removePost = (p: Post) => { const id = workOf(p).clips?.id; if (id && !workOf(p).from) void dropCuts(id); return deleteDoc(HOME, p as unknown as Doc); };
export const putBack = (id: string, data: Record<string, unknown>) => restoreDoc(HOME, id, data);

const byDate = (a: Post, b: Post) => a.postDate.localeCompare(b.postDate) || a.createdAt.localeCompare(b.createdAt);
/** Dated and not posted yet, soonest first. One whose day has passed stays until it is posted or moved. */
export const comingUp = (l: Post[]) => l.filter(p => p.postDate && p.stage !== "posted").sort(byDate);
export const waiting = (l: Post[]) => l.filter(p => !p.postDate && p.stage !== "posted").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
/** The video on the big screen: a cut to approve, then whatever posts next, then the newest idea. */
export const nowShowing = (l: Post[]): Post | undefined => [...comingUp(l), ...waiting(l)].find(p => p.stage === "cut") || comingUp(l)[0] || waiting(l)[0];
