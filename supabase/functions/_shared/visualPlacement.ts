import { verifiedVisualResult } from "./visualRunner.ts";
// Only exact, reviewed source-based results are eligible. Pure, no requests or credit spending.
export type VisualRow = { beatIndex: number; beatKey: string; at: number; sourceStart: number; seconds: number };
export type VisualQuality = "real-viewpoint" | "same-room-cleanup";
export type ReviewableVisual = { quality: VisualQuality; angleScreen:"flat-transform"|"inconclusive"|"not-run"; id: string; postId: string; uploadId: string; jobId: string; url: string; title: string; beatIndex: number; beatKey: string; start: number; duration: number; reviewed: boolean; token: string; approvedAt: string };
export type VisualPlacement = { id: string; requestId: string; postId: string; uploadId: string; cutIndex?: number; cutAt?: string; jobId: string; name: string; url: string; at: number; offset: number; seconds: number; beatIndex: number; token: string };
export const beatKey = (s: { text: string; line: string; spot: string; on: string }) => JSON.stringify([s.text,s.line,s.spot,s.on]);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const obj = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const str = (v: unknown) => typeof v === "string" ? v : "";
export const visualQuality = (kind: unknown): VisualQuality | null => kind === "angle" ? "real-viewpoint" : kind === "cleanup" ? "same-room-cleanup" : null;
const secureUrl = (v: unknown) => { try { const u = new URL(str(v)); return u.protocol === "https:" && !u.username && !u.password ? u.href : ""; } catch { return ""; } };
/** The cut's own frozen picture map, never inferred from script word count. */
export function visualRows(rows: { start: number; end: number; picture: number; shot?: number }[], shots: {text:string; line:string; spot:string; on:string}[]): VisualRow[] {
  let at = 0;
  const out: VisualRow[] = [];
  for (const r of rows) {
    const seconds = r.end-r.start, n = typeof r.shot === "number" ? r.shot-1 : -1;
    if (!finite(seconds) || seconds <= 0 || !finite(r.start) || r.start < 0 || !finite(r.picture)) return [];
    if (Number.isInteger(n) && shots[n]) out.push({beatIndex:n,beatKey:beatKey(shots[n]),at,sourceStart:r.picture>=0?r.picture:r.start,seconds});
    at += seconds;
  }
  return out;
}
/** Exact completed job/quote/result identity. Stale review or an old result retained on retry is never accepted. */
export function reviewable(r: Record<string, unknown>, postId: string, uploadId: string): ReviewableVisual | null {
  const receipt=verifiedVisualResult(r);if(!receipt)return null;
  const result = obj(r.result), checked = obj(r.visualReview), url = secureUrl(result.url), jobId = str(result.jobId);
  const start = r.startSeconds, duration = r.duration, index = r.beatIndex, key = str(r.beatKey), approvedAt = str(r.approvedAt), quality = visualQuality(r.visualKind);
  if (r.roomPostId !== postId || r.uploadId !== uploadId || !uploadId || r.kind !== "restyle" || !quality || r.status !== "done" || !str(r.id) || !jobId || !url || !key || !finite(index) || index<0 || !Number.isInteger(index) || !finite(start) || start<0 || !finite(duration) || ![5,8,10].includes(duration) || !str(r.ask) || !str(r.model) || !str(r.quoteAt) || !approvedAt || !finite(r.approvedCredits) || r.approvedCredits<0 || !finite(r.credits) || r.credits<0 || r.credits>r.approvedCredits) return null;
  const quoted = Date.parse(str(r.quoteAt)), approved = Date.parse(approvedAt);
  if (!Number.isFinite(quoted) || !Number.isFinite(approved) || approved < quoted) return null;
  const token = JSON.stringify([r.id,postId,uploadId,index,key,r.visualKind,start,duration,r.ask,r.model,r.quoteAt,approvedAt,r.approvedCredits,r.credits,jobId,url,receipt]);
  const finding=obj(obj(r.visualReceipt).angleScreen).verdict;
  const angleScreen=finding==="flat-transform" || finding==="inconclusive"?finding:"not-run";
  return {quality,angleScreen,id:str(r.id),postId,uploadId,jobId,url,title:str(r.title)||"AI visual",beatIndex:index,beatKey:key,start,duration,approvedAt,token,reviewed:angleScreen!=="flat-transform" && checked.token===token && checked.quality===quality && !!str(checked.at)};
}
/** Match exactly to the recorded picture time, choose the strongest overlap, use at most one result per beat.
 * No matching source range? Leave it out. Up to three insertions at a time to keep mobile memory bounded. */
export function recommendPlacements(requests: ReviewableVisual[], rows: VisualRow[], current: {text:string;line:string;spot:string;on:string;locked?:boolean}[]): VisualPlacement[] {
  const possible: VisualPlacement[] = [];
  for (const r of requests) {
    if (r.angleScreen==="flat-transform" || !r.reviewed || !current[r.beatIndex] || current[r.beatIndex].locked || beatKey(current[r.beatIndex])!==r.beatKey) continue;
    for (const row of rows) {
      if (row.beatIndex!==r.beatIndex || row.beatKey!==r.beatKey || !finite(row.at) || row.at<0 || !finite(row.sourceStart) || row.sourceStart<0 || !finite(row.seconds) || row.seconds<=0) continue;
      const from=Math.max(r.start,row.sourceStart), end=Math.min(r.start+r.duration,row.sourceStart+row.seconds);
      if (end-from<1) continue;
      possible.push({id:r.id+":"+r.jobId,requestId:r.id,postId:r.postId,uploadId:r.uploadId,jobId:r.jobId,name:r.title,url:r.url,at:row.at+from-row.sourceStart,offset:from-r.start,seconds:end-from,beatIndex:r.beatIndex,token:r.token});
    }
  }
  const chosen: VisualPlacement[] = [];
  for (const p of possible.sort((a,b)=>b.seconds-a.seconds || a.at-b.at || a.id.localeCompare(b.id))) {
    if (chosen.length>=3) break;
    if (chosen.some(x=>x.beatIndex===p.beatIndex || x.id===p.id || (p.at<x.at+x.seconds && x.at<p.at+p.seconds))) continue;
    chosen.push(p);
  }
  return chosen.sort((a,b)=>a.at-b.at);
}

