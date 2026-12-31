// External scheduled runner adapter. Inject the existing private media reader, provider and
// atomic document store. No credentials or live requests belong in this module.
import { visualRequestKey, visualQuotePatch, visualApprovedQuote, visualClaimPatch, visualClaimToken,
  visualResultPatch, visualFailurePatch, type VisualDoc, type QuoteReceipt, type AngleScreen } from "./visualRunner.ts";

type Prepared = {sha256:string;mediaId:string;seconds:number;uploadId:string;startSeconds:number};
type Quoted = {quoteId:string;credits:number;at:string;expiresAt:string;model:string;params:VisualDoc;mediaId:string;prompt:string;sourceSeconds:number};
type Job = {state:"working"} | {state:"done";url:string;chargedCredits:number} | {state:"failed";chargedCredits:number};
export type VisualRunnerPorts = {
  read(id:string):Promise<VisualDoc|null>;
  /** Atomic compare-and-set of the complete document; false if it changed, never upsert. */
  cas(before:VisualDoc,patch:VisualDoc):Promise<boolean>;
  /** Check current cinematic project, exact unlocked beat, authorized source path and bounds. */
  sourceMatches(r:VisualDoc):Promise<boolean>;
  /** Quote consent already given; trim/probe original interval, upload only that video excerpt, never audio separately. */
  prepare(r:VisualDoc):Promise<Prepared>;
  /** Confirm this is still the same stored original and exact prepared excerpt (no new provider upload). */
  sourceVerified(r:VisualDoc,q:QuoteReceipt):Promise<boolean>;
  quote(r:VisualDoc,mediaId:string):Promise<Quoted>;
  /** Use the exact freshly quoted provider reference and one source. Enforce the max-credit ceiling;
   * never use free/trial/unlimited allocations implicitly. A thrown/unknown response is NOT retryable. */
  submit(r:VisualDoc,q:QuoteReceipt,maxCredits:number):Promise<{jobId:string}>;
  poll(jobId:string):Promise<Job>;
  /** Download and verify the returned job's video, not an arbitrary URL from a request. */
  inspect(jobId:string,url:string,source:{kind:"angle"|"cleanup";sourceSha256:string;mediaId:string;uploadId:string;startSeconds:number;duration:number}):Promise<{url:string;sha256:string;seconds:number;width:number;height:number;angleScreen?:AngleScreen}>;
  now():number;
  claimId():string;
};
type Outcome="missing"|"blocked"|"quoted"|"claimed"|"working"|"done"|"failed"|"changed"|"reconcile";
const object=(x:unknown):VisualDoc=>x&&typeof x==="object"&&!Array.isArray(x)?x as VisualDoc:{};
const iso=(p:VisualRunnerPorts)=>new Date(p.now()).toISOString();
const receipt=(r:VisualDoc, q:Quoted, source:Prepared):QuoteReceipt|null=>{
  const params=object(r.modelParamsHint), actual=object(q.params), fields=Object.keys(params);
  if(q.model!==r.modelHint || q.prompt!==r.ask || q.mediaId!==source.mediaId || q.sourceSeconds!==r.duration ||
    Object.keys(actual).length!==fields.length || !fields.every(k=>actual[k]===params[k]))return null;
  return {version:1,requestKey:visualRequestKey(r)||"",model:q.model,sourceSha256:source.sha256,mediaId:source.mediaId,quoteId:q.quoteId,credits:q.credits,at:q.at,expiresAt:q.expiresAt};
};
/** Process ONE request, never auto-approve and never auto-submit more than once per claimed request.
 * A scheduler should serialize its own account work and honor the existing account/credit budget. */
export async function runVisualRequest(id:string,p:VisualRunnerPorts):Promise<Outcome>{
  const r=await p.read(id);
  if(!r)return "missing";
  if(!visualRequestKey(r)||r.id!==id)return "blocked";
  if(r.status==="suggested"){
    if(!await p.sourceMatches(r))return "blocked";
    const media=await p.prepare(r);
    if(!Number.isFinite(media.seconds)||Math.abs(media.seconds-Number(r.duration))>.12||media.uploadId!==r.uploadId||media.startSeconds!==r.startSeconds||!/^[a-f0-9]{64}$/.test(media.sha256)||!media.mediaId)return "blocked";
    const q=receipt(r,await p.quote(r,media.mediaId),media);
    const patch=q&&visualQuotePatch(r,q,p.now());
    return patch && await p.sourceMatches(r) && await p.cas(r,patch) ? "quoted":"changed";
  }
  if(r.status==="approved"){
    const a=visualApprovedQuote(r,p.now());
    if(!a || !await p.sourceMatches(r) || !await p.sourceVerified(r,a))return "blocked";
    const q=receipt(r,await p.quote(r,a.mediaId),{sha256:a.sourceSha256,mediaId:a.mediaId,seconds:Number(r.duration),uploadId:String(r.uploadId),startSeconds:Number(r.startSeconds)});
    if(!q)return "blocked";
    const patch=visualClaimPatch(r,q,p.claimId(),iso(p));
    // Recheck the original and exact document just before the irreversible provider call.
    if(!patch || !await p.sourceMatches(r) || !await p.sourceVerified(r,a))return "blocked";
    if(!await p.cas(r,patch))return "changed";
    const expected=visualClaimToken({...r,...patch}),claimed=await p.read(id),token=claimed&&visualClaimToken(claimed);
    if(!claimed || !token || token!==expected)return "reconcile";
    if(!await p.sourceMatches(claimed) || !await p.sourceVerified(claimed,a)){
      const no=visualFailurePatch(claimed,{claimToken:token,terminal:"not_submitted",chargedCredits:0,checkedAt:iso(p)});
      return no && await p.cas(claimed,no) ? "failed":"reconcile";
    }
    // Any error here can mean the provider accepted the request. Leave making and do not retry.
    try{
      const j=await p.submit(claimed,q,q.credits);
      if(typeof j.jobId!=="string" || !j.jobId.trim())return "reconcile";
      return await p.cas(claimed,{visualSubmission:{claimToken:token,jobId:j.jobId}}) ? "claimed":"reconcile";
    }catch{return "reconcile";}
  }
  if(r.status==="making"){
    const token=visualClaimToken(r),s=object(r.visualSubmission);
    if(!token || s.claimToken!==token || typeof s.jobId!=="string" || !s.jobId.trim())return "reconcile";
    const job=await p.poll(s.jobId);
    if(job.state==="working")return "working";
    if(job.state==="failed"){
      const patch=visualFailurePatch(r,{claimToken:token,jobId:s.jobId,terminal:"provider_failed",chargedCredits:job.chargedCredits,checkedAt:iso(p)});
      return patch && await p.cas(r,patch) ? "failed":"reconcile";
    }
    const q=object(object(r.visualClaim).quote);
    const media=await p.inspect(s.jobId,job.url,{kind:r.visualKind as "angle"|"cleanup",sourceSha256:String(q.sourceSha256),mediaId:String(q.mediaId),uploadId:String(r.uploadId),startSeconds:Number(r.startSeconds),duration:Number(r.duration)}),patch=visualResultPatch(r,{claimToken:token,jobId:s.jobId,chargedCredits:job.chargedCredits,...media});
    return patch && await p.cas(r,patch) ? "done":"reconcile";
  }
  return "blocked";
}
