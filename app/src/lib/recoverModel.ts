// Pure rules for picking up a plan the phone missed (owner, 2026-12-22). No network here, so it is tested.

type Card = { directorPlan?: { versions?: unknown[] } | null; directorStatus?: string; upload?: { id?: string; done?: boolean } };
type Treatment = { styleId?: string; color?: string; hookFx?: string; visuals?: string[] };

/** The card has a finished upload but no usable plan: ask the server before anything else. */
export function needsPlan(v: Card): boolean {
  if (!v.upload?.id || !v.upload.done) return false;
  const n = Array.isArray(v.directorPlan?.versions) ? v.directorPlan!.versions!.length : 0;
  return n === 0;
}

/** Exactly what the upload flow saves after the AI Director answers (upload.ts `direct`). */
export function cardPatch(plan: { versions: Treatment[] }, suggest: unknown, now: string) {
  const first = plan.versions[0] || {};
  return { directorPlan: plan, suggest, directorStatus: "ready", directorError: "",
    layout: first.styleId, color: first.color, hookFx: first.hookFx || "", visuals: first.visuals || [], updatedAt: now };
}
