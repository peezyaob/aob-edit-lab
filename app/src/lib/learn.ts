// "Learn from this": talking to lab-learn and saving, the same calls and writes as the classic page
// (index.html window.labLearn, lrWire, lrSave, lrUndo, lrDone).
import { sb } from "./supabase";
import { forget } from "./cache";
import { grabFrames, toDataUrl } from "./upload";
import { loadCollection, loadDoc, restoreDoc, updateDoc, updateOrSet } from "./studioDocs";
import { appendPatch, filterOut, framesFor, planSave, planUndo, type LearnItem, type LearnResult, type Learned } from "./learnModel";

async function callLearn(input: { url: string; text: string; want: string; files: Blob[]; prep?: unknown }): Promise<LearnResult> {
  const frames = await Promise.all(input.files.slice(0, 12).map(toDataUrl));
  const { data, error } = await sb.functions.invoke("lab-learn", { body: { url: input.url || "", text: input.text || "", want: input.want || "", frames, prep: input.prep || null } });
  if (error) {
    const j = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(j?.error || error.message || "Could not read it.");
  }
  if (!data?.ok) throw new Error(data?.error || "Could not read it.");
  return data as LearnResult;
}

/** Read a link, text, screenshots or a screen recording. Same steps as the classic form. */
export async function readIt(input: { url: string; text: string; want: string; files: File[] }, step: (s: string) => void): Promise<LearnResult> {
  const imgs = input.files.filter(f => /^image\//.test(f.type)).slice(0, 10);
  const vids = input.files.filter(f => /^video\//.test(f.type)).slice(0, 1);
  const stills: Blob[] = [];
  for (const v of vids) stills.push(...(await grabFrames(v, framesFor(imgs.length))).frames);
  const files = (imgs as Blob[]).concat(stills).slice(0, 12);
  const r = await callLearn({ url: input.url, text: input.text, want: input.want, files });
  // A video link: the server copied the video, so take stills here and send them back with what it already read.
  if (r?.needFrames && r.videoUrl) {
    step("Watching the video. Keep this screen open.");
    const res = await fetch(r.videoUrl);
    if (!res.ok) throw new Error("Couldn't open the copied video.");
    const g = await grabFrames(new File([await res.blob()], "reference.mp4", { type: "video/mp4" }), 10);
    return callLearn({ url: input.url, text: input.text, want: input.want, files: g.frames || [], prep: r.prep });
  }
  return r;
}

/** A reading waiting in the learnq tray is answered: remove it (classic lrDone). */
export async function clearTray(qid?: string) {
  if (!qid) return;
  await sb.from("lab_docs").delete().eq("collection", "learnq").eq("id", qid);
  forget();
}

/** Add the ticked lessons (classic lrSave): append to each profile document, set new styles, log to learned. */
export async function saveLessons(r: LearnResult, picked: LearnItem[]): Promise<number> {
  const lid = "lr" + Date.now().toString(36), at = new Date().toISOString();
  const plan = planSave(r, picked, lid, at);
  await Promise.all([
    ...plan.docs.map(async d => {
      const cur = await loadDoc(d.collection, d.id);
      await updateOrSet(d.collection, d.id, appendPatch(cur, d.collection, d.id, d.key, d.rows, at));
    }),
    ...plan.styles.map(([sid, body]) => restoreDoc("styles", sid, body)),
  ]);
  await restoreDoc("learned", lid, plan.learned);
  await clearTray(r.qid).catch(() => {});
  return plan.learned.items.length;
}

/** "Remove what this added" (classic lrUndo). */
export async function removeLearned(e: Learned) {
  const plan = planUndo(e);
  await Promise.all([
    ...plan.styleDocs.map(async path => {
      const [c, id] = path.split("/");
      const { error } = await sb.from("lab_docs").delete().eq("collection", c).eq("id", id);
      forget();
      if (error) throw error;
    }),
    ...plan.docs.map(async d => {
      const [c, id] = d.path.split("/");
      const cur = await loadDoc(c, id);
      if (!cur || !Array.isArray(cur[d.key])) return;
      await updateDoc(c, id, { [d.key]: filterOut(cur[d.key] as unknown[], e.id, d.texts) });
    }),
  ]);
  const { error } = await sb.from("lab_docs").delete().eq("collection", "learned").eq("id", e.id);
  forget();
  if (error) throw error;
}

export const loadLearned = () => loadCollection("learned") as Promise<Learned[]>;
export const loadTray = () => loadCollection("learnq") as unknown as Promise<(LearnResult & { id: string })[]>;
