// One finished video per upload; the other styles are made only when he asks (owner, 2027-01-01). The plan still holds
// three treatments from the same paid answer. Pure rules, tested in tests/unit/oneVideo.test.ts.
type Job = { version_index?: unknown; plan_snapshot?: unknown; status?: unknown };
type Plan = { seen?: unknown; recommended?: unknown; versions?: any[] } | null | undefined;

/** The render job for one saved treatment. */
export const jobFor = (contentVideoId: string, plan: Plan, index: number) => {
  const version = plan!.versions![index];
  return { content_video_id: contentVideoId, version_index: index, version_name: String(version.name || `Version ${index + 1}`),
    plan_snapshot: { ...version, directorSeen: plan!.seen, recommended: index === 0 }, status: "queued" };
};
/** What is rendered without asking: the recommended treatment only. */
export const firstJobs = <T extends { version_index: number }>(jobs: T[]): T[] => jobs.filter(j => j.version_index === 0);

/** Whether a style can be made now. One that is already there is never queued twice, and never reset. */
export function mayMake(plan: Plan, jobs: Job[], index: number): { make: boolean; why?: string; there?: boolean } {
  if (!plan || !Array.isArray(plan.versions) || !plan.versions[index]) return { make: false, why: "This video has no Director plan yet." };
  const job = jobs.find(j => Number(j.version_index) === index);
  if (!job) return { make: true };
  if (job.status === "failed") return { make: false, why: "This style was tried and didn't render. Health says why." };
  return { make: false, there: true };
}

/** The saved versions, with the ones that have a render job as that job holds them: that is what renders. */
export function versionsNow(saved: any[], jobs: Job[]): any[] {
  return saved.map((v, i) => {
    const snap = jobs.find(j => Number(j.version_index) === i)?.plan_snapshot;
    return snap && typeof snap === "object" && !Array.isArray(snap) ? snap : v;
  });
}
