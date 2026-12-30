import { addPost, loadPosts, type Post } from "../room/posts";
import type { ModeId } from "../room/modes";
import type { Lab } from "../room/Room";

const busy = new Set<string>();
/** Makes one video from a hook or a studied video. If its video is still there, answers that one, so a second tap never makes a copy. */
export async function makeOnce(lab: Lab, key: string, now: string, title: string, brief: string, note: (id: string) => Promise<unknown>, mode: ModeId = "cinematic"): Promise<string> {
  const old = lab.posts.find(p => p.id === now); if (old) return old.id;
  if (busy.has(key)) return ""; busy.add(key);
  try {
    const twin = (await loadPosts()).find(p => p.stage === "idea" && p.title === title.slice(0, 200)), p: Post = twin || await addPost(title.slice(0, 200), mode, brief);
    lab.add(p); await note(p.id).catch(() => undefined); return p.id;
  } finally { busy.delete(key); }
}
