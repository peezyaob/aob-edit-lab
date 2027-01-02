import type { Video } from "../lib/labDocs";
import { isArchived, isCompleted } from "../lib/library.ts";
import type { Post } from "../room/posts.ts";

// The Library's files, worked out from the records that already exist. A folder is only a label he gave a file (`room_shelf`);
// no file is ever moved, renamed or changed by it. Pure, tested in tests/unit/vault.test.ts.
export const KINDS = [["talking", "Talking head"], ["broll", "B-roll"], ["green", "Green screen"], ["finished", "Finished"]] as const;
export type Kind = typeof KINDS[number][0];
export const kindName = (k: Kind) => KINDS.find(x => x[0] === k)![1];
export type File = {
  key: string; title: string; /** The folder it is in, or "" until he says. */ kind: Kind | ""; /** What it looks like from its words. Only ever offered. */ guess: Kind | "";
  /** He can put it in another folder. B-roll and finished videos are what they are. */ fixed: boolean; at: string; seconds: number; words: string; video?: Video; post?: Post; /** A clip of his B-roll library, by its id. */ roll?: string;
};
type Any = { id: string; [k: string]: unknown };
const s = (x: unknown) => typeof x === "string" ? x : "";
export function guessKind(words: string): Kind | "" {
  const t = words.toLowerCase();
  if (/green ?-?screen|chroma/.test(t)) return "green";
  if (/b-?roll|cutaway|drone|time ?-?lapse|close-?ups? of/.test(t)) return "broll";
  return /\byap|talking ?-?head|story ?-?time|face ?-?cam|to camera/.test(t) ? "talking" : "";
}
/** One entry per real file: an upload and the finished video made from it are two. Archived projects stay in Create. */
export function filesOf(videos: Video[], broll: Any[], posts: Post[], shelf: Map<string, string>): File[] {
  const out: File[] = [], put = (key: string) => { const k = shelf.get(key); return KINDS.some(x => x[0] === k && k !== "finished") ? k as Kind : ""; };
  for (const v of videos) {
    if (isArchived(v as never) || v.stage === "dropped") continue; const any = v as unknown as Any, words = [v.title, any.kind, any.projectType, any.note].map(s).join(" "), at = s(any.updatedAt) || s(any.createdAt);
    if (v.upload?.done) { const key = "v-" + v.id, kind = put(key); out.push({ key, title: v.title || s(v.upload.name) || "Untitled video", kind, guess: kind ? "" : guessKind(words), fixed: false, at: s(any.createdAt) || at, seconds: 0, words, video: { ...v, link: undefined } }); }
    if (isCompleted(any)) out.push({ key: "f-" + v.id, title: v.title || "Untitled video", kind: "finished", guess: "", fixed: true, at, seconds: 0, words, video: v });
  }
  for (const p of posts) {
    const clips = (p.work[p.mode] as { clips?: { id?: unknown; n?: unknown } } | undefined)?.clips, up = s(clips?.id); if (!up || (p.work[p.mode] as { from?: unknown }).from) continue; // a Reel from a yap uses that yap's file
    const key = "p-" + p.id, kind = put(key), n = Number(clips?.n) || 1;
    out.push({ key, title: p.title + (n > 1 ? `, ${n} clips` : ""), kind, guess: kind ? "" : p.mode === "yap" ? "talking" : "", fixed: false, at: p.updatedAt || p.createdAt, seconds: 0, words: p.title + " " + p.mode, post: p, video: { id: key, title: p.title, upload: { id: up, done: true } } });
  }
  for (const b of broll) out.push({ key: "b-" + b.id, title: s(b.desc) || "Clip", kind: "broll", guess: "", fixed: true, at: s(b.createdAt) || s(b.at), seconds: Number(b.lengthSec) || 0, words: [b.desc, b.shot, b.scene].map(s).join(" ") + " " + [b.tags, b.fits].map(l => Array.isArray(l) ? l.join(" ") : "").join(" "), roll: b.id });
  return out;
}
export type Sort = "new" | "old" | "name";
export function find(files: File[], q: string, kind: Kind | "none" | "", sort: Sort): File[] {
  const t = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return files.filter(f => (!kind || (kind === "none" ? !f.kind : f.kind === kind)) && t.every(w => (f.title + " " + f.words + " " + (f.kind ? kindName(f.kind) : "")).toLowerCase().includes(w)))
    .sort((a, b) => sort === "name" ? a.title.localeCompare(b.title) : sort === "old" ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at));
}
