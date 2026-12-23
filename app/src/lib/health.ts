// What a render's record really says, in plain words. Pure rules, tested in tests/unit/health.test.ts.
// The time limits are the server's own (supabase/functions/aob-director-render/index.ts, scripts/render_director_jobs.py):
// a worker's permission to hand a render in ends 2 hours after it picks it up; a render with no news for 3 hours is
// taken back, up to 3 tries; the encoder is stopped after at most 60 minutes and the file check after 15.
const MIN = 60000, LEASE = 120 * MIN, SILENT = 180 * MIN, ENCODE = 75 * MIN, PLAN = 3 * MIN;
export const TRIES = 3;

export type Row = { id: string; version_index: number; version_name?: string; status: string; error?: string | null; output_url?: string | null; stage?: string | null; stage_at?: string | null; attempts?: number | null };
/** What the optional owner-check adds for one render. Absent when the server doesn't have it. */
export type Check = { id: string; retry?: boolean; why?: string; created_at?: string; updated_at?: string };
export type State = "rendering" | "waiting" | "stuck" | "failed" | "unsure" | "removed" | "done";
export type Reading = { state: State; head: string; detail?: string; next?: string; raw?: string };
type Card = { stage?: string; link?: string; variants?: unknown[]; directorPlan?: unknown; upload?: { id?: string; done?: boolean }; directorStatus?: string; directorError?: string; updatedAt?: string };

export const age = (t: unknown, now: number) => { const d = typeof t === "string" ? Date.parse(t) : NaN; return isFinite(d) ? Math.max(0, now - d) : null; };
export function span(ms: number): string {
  const m = Math.floor(ms / MIN), h = Math.floor(m / 60);
  if (m < 1) return "less than a minute";
  if (m < 60) return m + " min";
  if (h < 48) return h + " hr" + (m % 60 ? " " + m % 60 + " min" : "");
  return Math.floor(h / 24) + " days";
}

/** Only uploaded videos that aren't posted can have a render worth looking at. Newest first, as given. */
export const candidates = <T extends Card>(videos: T[]): T[] => videos.filter(v => !!v.upload?.id && !!v.upload.done && v.stage !== "posted");

/** The worker's own error, in plain words. Anything not recognised is said to be so; the exact text is always shown too. */
export function plainWhy(error?: string | null): string {
  const e = String(error || "").trim(), secs = /timed out after (\d+)s/.exec(e);
  if (!e) return "No reason was recorded.";
  if (/out of memory|SIGKILL/i.test(e)) return "The render machine ran out of memory.";
  if (secs) return `One step took longer than its ${Math.round(+secs[1] / 60)} minute limit and was stopped.`;
  if (/lease expired/i.test(e)) return "The render worker stopped answering partway through.";
  if (/worker was restarted/i.test(e)) return "The render worker was restarted partway through.";
  if (/no audio track|audio track is unreadable/i.test(e)) return "The finished file lost its sound, so it was not accepted.";
  if (/the render is .* long but/i.test(e)) return "The finished file was cut short, so it was not accepted.";
  if (/^Output QC failed/i.test(e)) return "The finished file didn't pass its check, so it was not accepted.";
  if (/single source video file is required/i.test(e)) return "The server has no single original file for this video.";
  if (/download stopped early/i.test(e)) return "The original clip didn't download completely.";
  if (/open the saved clip/i.test(e)) return "The server couldn't open the saved clip.";
  if (/^curl /i.test(e)) return "The finished video couldn't be saved to storage.";
  if (/no space left/i.test(e)) return "The render machine ran out of disk space.";
  if (/^ff(mpeg|probe) /i.test(e)) return "The video tool couldn't process this clip.";
  if (/HTTP Error|urlopen|connection/i.test(e)) return "The render worker lost its connection to the server.";
  return "The worker gave a reason the Lab doesn't recognise.";
}

/** One render. `label` is the app's existing name for the current step. */
export function readRender(r: Row, now: number, label = "Rendering", check?: Check): Reading {
  const raw = r.error || undefined, n = typeof r.attempts === "number" && r.attempts > 0 ? r.attempts : 0, tries = n ? `Try ${Math.min(n, TRIES)} of ${TRIES}.` : "";
  const say = (...x: string[]) => x.filter(Boolean).join(" ");
  if (r.status === "completed") return r.output_url ? { state: "done", head: "Finished" }
    : { state: "unsure", head: "Marked finished, but there is no file to play", next: "Open the video and check this version before using it." };
  if (r.status === "failed") return /^removed by owner/i.test(raw || "") ? { state: "removed", head: "Removed on purpose", raw }
    : { state: "failed", head: "Didn't render", detail: say(plainWhy(raw), n >= TRIES ? `All ${TRIES} tries were used.` : ""), raw };
  if (r.status === "queued") {
    const wait = age(check?.updated_at, now);
    return { state: "waiting", head: n ? "In line to try again" : "In line for the render worker", raw,
      detail: say(n && raw ? plainWhy(raw) + ` ${n} of ${TRIES} tries used.` : "", wait === null ? "The Lab isn't told how long it has been in line." : `In line for ${span(wait)}.`) };
  }
  if (r.status !== "rendering") return { state: "unsure", head: `The server calls this "${r.status}"`, detail: "The Lab doesn't know that word, so it can't say if anything is wrong.", raw };
  const t = age(r.stage_at, now);
  if (t === null) return { state: "unsure", head: "Marked rendering, but with no time on it", detail: say("The Lab can't tell if it's moving.", tries), raw };
  const back = n >= TRIES ? "the queue marks it failed, because all 3 tries are used." : "the queue puts it back in line by itself. The upload is not needed again.";
  if (t >= LEASE) return { state: "stuck", head: "No word from the render worker", raw,
    detail: say(`Nothing for ${span(t)}. After 2 hours a worker can no longer hand this render in.`, tries),
    next: t >= SILENT ? `It is past the 3 hour limit. The next time the worker picks up work, ${back}` : `After 3 hours with no word, ${back}` };
  if (raw) return { state: "stuck", head: "Picked up, but it didn't start", detail: say(plainWhy(raw), tries), next: `After 3 hours with no word, ${back}`, raw };
  if (r.stage === "waiting") return { state: "waiting", head: label, detail: say(`Picked up ${span(t)} ago.`, tries) };
  if (r.stage === "rendering" && t >= ENCODE) return { state: "stuck", head: "Rendering is taking too long",
    detail: say(`On this step for ${span(t)}. The worker stops the encoder after 60 minutes at most and the file check after 15, so this one may be lost.`, tries), next: `After 3 hours with no word, ${back}` };
  return { state: "rendering", head: label, detail: say(`On this step for ${span(t)}.`, tries) };
}

/** The plan comes before any render. Read from the video's own card, with the app's existing 3 minute rule. */
export function readPlan(v: Card, now: number): Reading | null {
  if (v.directorStatus === "needs_retry") return { state: "failed", head: "The AI Director didn't finish the plan", detail: v.directorError ? undefined : "No reason was recorded.", raw: v.directorError || undefined,
    next: "Open the video. If the plan was saved on the server it is picked up; if not, tap Try the AI Director again. It uses the saved clip." };
  // Uploaded but never planned: the video page's own test for its Try the AI Director again button.
  if (!v.directorStatus || (v.directorStatus === "ready" && !v.directorPlan)) {
    const t = age(v.updatedAt, now);
    if (v.link || v.variants?.length || (t !== null && t < PLAN)) return null;
    return { state: "unsure", head: "The AI Director hasn't planned this video", detail: "No versions can render until it does. The record doesn't say why.", next: "Open the video and tap Try the AI Director again. It uses the saved clip." };
  }
  if (v.directorStatus !== "analyzing") return null;
  const t = age(v.updatedAt, now);
  if (t !== null && t < PLAN) return { state: "rendering", head: "The AI Director is planning", detail: `Started ${span(t)} ago.` };
  return { state: "stuck", head: "The AI Director's plan is taking too long", detail: t === null ? "No start time was recorded." : `Planning started ${span(t)} ago. It normally takes about a minute.`,
    next: "Open the video. If the plan was saved on the server it is picked up; if not, tap Try the AI Director again. It uses the saved clip." };
}

// Same people and limits as Plan.tsx and YourStudio.tsx (hours a check-in may be old before it counts as missed).
const TEAM: [string, string, number][] = [["don", "Don, scripts", 30], ["editor", "Editor, videos", 16], ["stan", "Stan, carousels", 192], ["joan", "Joan, weekly report", 192], ["coach", "Coach, learning", 30]];
export type CheckIn = { id: string; name: string; tone: "bad" | "ok" | "idle"; word: string; note?: string };
export function checkIns(docs: Record<string, unknown>[], now: number): CheckIn[] {
  return TEAM.map(([id, name, limit]) => {
    const d = docs.find(x => x.id === id), t = age(d?.at, now), note = typeof d?.note === "string" && d.note ? d.note.slice(0, 180) : undefined;
    if (!d) return { id, name, tone: "idle", word: "No check-in recorded" };
    if (d.ok === false) return { id, name, tone: "bad", word: "Problem" + (t === null ? "" : `, ${span(t)} ago`), note };
    if (t === null) return { id, name, tone: "idle", word: "No time recorded", note };
    if (t > limit * 60 * MIN) return { id, name, tone: "bad", word: `Late, last ${span(t)} ago`, note };
    return d.ok === true ? { id, name, tone: "ok", word: `Ran ${span(t)} ago`, note } : { id, name, tone: "idle", word: `${span(t)} ago, no result recorded`, note };
  });
}

const CLIP: Record<string, string> = { suggested: "Waiting for a price", quoted: "Needs your OK", approved: "Approved, not started", making: "Being made", done: "Ready", failed: "Didn't work", skipped: "Skipped" };
export type ClipLine = { id: string; title: string; tone: "bad" | "ok" | "busy" | "idle"; word: string; cost: string; detail?: string };
/** Read only. Credits are the numbers on the record; a missing number is said to be missing. */
export function readClip(d: Record<string, unknown>, now: number): ClipLine {
  const st = String(d.status || "suggested"), num = (x: unknown) => typeof x === "number" && isFinite(x) ? x : null, cr = num(d.credits), ok = ["approved", "making", "done", "failed"].includes(st) ? num(d.approvedCredits) : null;
  const url = (d.result as { url?: unknown } | null | undefined)?.url, linked = typeof url === "string" && url.startsWith("https://"), t = age(d.updatedAt, now) ?? age(d.approvedAt, now);
  const credits = (n: number) => `${n} credit${n === 1 ? "" : "s"}`, note = typeof d.note === "string" && d.note ? d.note.slice(0, 180) : "";
  return {
    id: String(d.id), title: String(d.title || d.ask || "AI clip").slice(0, 90), word: st === "done" && !linked ? "Marked ready, no clip link" : CLIP[st] || st,
    tone: st === "failed" || (st === "done" && !linked) ? "bad" : st === "done" ? "ok" : st === "approved" || st === "making" ? "busy" : "idle",
    cost: [cr !== null ? `Price on record: ${credits(cr)}` : "", ok !== null ? `you approved ${credits(ok)}` : ""].filter(Boolean).join(", ") || "No price recorded",
    detail: [st === "failed" ? note || "No reason was recorded." : note, st === "approved" || st === "making" ? (t === null ? "No time recorded." : `Last change ${span(t)} ago.`) + " This step has no time limit on record, so the Lab can't tell if it's stuck." : ""].filter(Boolean).join(" ") || undefined,
  };
}
