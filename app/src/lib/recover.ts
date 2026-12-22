import { sb } from "./supabase";
import { updateDoc } from "./studioDocs";
import { cardPatch, needsPlan } from "./recoverModel";
import type { Video } from "./labDocs";

/** If the server already finished a plan the phone never received, save it on the card like the upload
 *  flow does and return the updated card. Returns null when there is nothing to pick up. */
export async function recoverPlan(v: Video): Promise<Video | null> {
  if (!needsPlan(v)) return null;
  const { data, error } = await sb.functions.invoke("aob-ai-director", { body: { action: "saved-plan", contentVideoId: v.upload!.id } });
  if (error || !data?.ok || !data.directorPlan?.versions?.length) return null;
  const patch = cardPatch(data.directorPlan, data.suggest, new Date().toISOString());
  await updateDoc("videos", v.id, patch);
  return { ...v, ...patch } as Video;
}
