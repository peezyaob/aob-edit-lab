// Which failed renders the owner may put back in line (Studio 3, Health screen). Pure rules, so they are
// tested in tests/unit/health.test.ts. A retry uses the saved plan and the saved footage: it never uploads
// again, never starts a second copy of a render, and never runs the AI Director.
export type RetryJob = { status?: string | null; error?: string | null; plan_snapshot?: unknown };
export type RetryFacts = {
  /** The original clip (or every uploaded part, and the song when there is one) is still in storage. */
  footage: boolean;
  /** content_videos.director_plan, whose `audio` says whether the worker's second look already ran. */
  plan: unknown;
};

// The worker asks the AI Director for a second look until one is saved. A retry before that would pay for one.
// Footage with no sound is saved with this note instead, and asking again costs nothing.
function secondLookDone(plan: unknown): boolean {
  const audio = plan && typeof plan === "object" ? (plan as { audio?: { analyzedAt?: unknown; note?: unknown } }).audio : null;
  return !!audio && (!!audio.analyzedAt || audio.note === "No source audio detected.");
}

export function retryVerdict(job: RetryJob, facts: RetryFacts): { retry: boolean; why?: string } {
  if (job.status === "queued" || job.status === "rendering") return { retry: false, why: "This version is already in line or rendering." };
  if (job.status === "completed") return { retry: false, why: "This version already finished." };
  if (job.status !== "failed") return { retry: false, why: "This version isn't marked failed." };
  if (/^removed by owner/i.test(String(job.error || "").trim())) return { retry: false, why: "This version was removed on purpose." };
  if (!job.plan_snapshot || typeof job.plan_snapshot !== "object") return { retry: false, why: "No saved plan to render from." };
  if (!facts.footage) return { retry: false, why: "The original footage is no longer in storage." };
  if (!secondLookDone(facts.plan)) return { retry: false, why: "The AI Director hasn't finished with this video, so rendering it again would use paid AI." };
  return { retry: true };
}

// A worker that reports in every minute and then goes quiet was killed (out of memory, a crash). Waiting out the
// three-hour lease would leave the version at "rendering" all that time. A check-in moves updated_at but not
// stage_at, so a later updated_at means this worker does report in; an older worker keeps the three-hour rule.
// Five missed check-ins (owner, 2027-01-01: no waiting between videos; it was 15 minutes).
export const QUIET_MS = 5 * 60 * 1000;
export function wentQuiet(row: { status?: string | null; stage_at?: string | null; updated_at?: string | null }, now: number): boolean {
  const heard = Date.parse(String(row.updated_at || "")), step = Date.parse(String(row.stage_at || ""));
  return row.status === "rendering" && isFinite(heard) && isFinite(step) && heard > step && now - heard > QUIET_MS;
}
// A machine that dies on a video once may have been restarted. Twice means this video does it: a third try would only
// take as long and end the same way, while every other video waits (owner, 2027-01-01).
export const quietAgain = (attempts: unknown) => Number(attempts || 0) < 2;
export const STOPPED_TWICE = "Out of memory, most likely: the render worker stopped twice on this video.";
