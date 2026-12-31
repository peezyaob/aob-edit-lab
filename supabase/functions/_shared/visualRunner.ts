// Contract for the existing external Higgsfield runner and the Lab. No provider calls.
// The live runner must use fresh reads + compare-and-set for every transition.
import { validPrompt } from "./performer.ts";
export type VisualDoc = Record<string,unknown>;
type Doc = VisualDoc;
const obj = (v:unknown):Doc => v && typeof v==="object" && !Array.isArray(v) ? v as Doc : {};
const text = (v:unknown):v is string => typeof v==="string" && !!v.trim();
const money = (v:unknown):v is number => typeof v==="number" && Number.isFinite(v) && v>=0;
const time = (v:unknown) => typeof v==="string" ? Date.parse(v) : NaN;
const hex = (v:unknown):v is string => typeof v==="string" && /^[a-f0-9]{64}$/.test(v);
const key = (v:unknown[]) => JSON.stringify(v);
/** Optional capability reported by the EXISTING runner, not a generic heartbeat.
 * Unknown/old/malformed reports leave new paid source edits unavailable. No UI writes this marker. */
export function sourceVisualReady(health:unknown, now=Date.now()):boolean {
  const h=obj(health), capability=obj(h.sourceVisual), checked=time(capability.checkedAt), age=now-checked;
  return h.ok===true && capability.protocol===1 && capability.ready===true &&
    Number.isFinite(age) && age>=0 && age<=24*3600_000;
}
export type VisualResolution = "720p" | "1080p";
export function visualModel(kind:unknown, resolution:unknown) {
  if (resolution!=="720p" && resolution!=="1080p") return null;
  if (kind==="angle") return {model:"videoshop_camera_move",params:{mode:"angles",render:"edit",resolution}};
  if (kind==="cleanup") return {model:"videoshop_edit",params:{resolution}};
  return null;
}
function exactParams(a:unknown,b:Doc) {
  const v=obj(a), keys=Object.keys(b);
  return Object.keys(v).length===keys.length && keys.every(k=>v[k]===b[k]);
}
/** The original source, exact interval, beat, editable prompt, selected model and retry identity. */
export function visualRequestKey(r:Doc):string|null {
  const params=obj(r.modelParamsHint), spec=visualModel(r.visualKind,params.resolution);
  if (r.visualProtocol!==1 || !text(r.id) || !text(r.roomPostId) || !text(r.uploadId) || !text(r.beatKey) ||
    r.kind!=="restyle" || r.aspect!=="9:16" || !text(r.visualAttempt) || !Number.isFinite(time(r.visualAttempt)) ||
    !Number.isInteger(r.beatIndex) || Number(r.beatIndex)<0 || !money(r.startSeconds) || ![5,8,10].includes(Number(r.duration)) ||
    typeof r.duration!=="number" || !validPrompt(r.ask) || !spec || r.modelHint!==spec.model || !exactParams(params,spec.params)) return null;
  return key([1,r.id,r.roomPostId,r.uploadId,r.beatIndex,r.beatKey,r.visualKind,r.startSeconds,r.duration,r.aspect,r.ask,spec.model,spec.params,r.visualAttempt]);
}
export type QuoteReceipt = {version:1;requestKey:string;sourceSha256:string;mediaId:string;quoteId:string;credits:number;at:string;expiresAt:string;model:string};
function receipt(r:Doc, input:unknown):QuoteReceipt|null {
  const q=obj(input), requestKey=visualRequestKey(r), at=time(q.at), exp=time(q.expiresAt);
  if (!requestKey || q.version!==1 || q.requestKey!==requestKey || q.model!==r.modelHint ||
    !hex(q.sourceSha256) || !text(q.mediaId) || !text(q.quoteId) || q.quoteId.length>200 ||
    !money(q.credits) || !Number.isFinite(at) || at<time(r.visualAttempt) || !Number.isFinite(exp) || exp<=at || exp-at>24*3600_000) return null;
  return q as QuoteReceipt;
}
const quoteKey = (q:QuoteReceipt) => key([q.requestKey,q.sourceSha256,q.mediaId,q.quoteId,q.credits,q.at,q.expiresAt,q.model]);
/** Runner only: quote receipt from a source-video quote, not a generic estimated model. */
export function visualQuotePatch(r:Doc,input:unknown,now:number):Doc|null {
  const q=receipt(r,input);
  if (r.status!=="suggested" || !q || !Number.isFinite(now) || time(q.at)>now || time(q.expiresAt)<=now) return null;
  return {status:"quoted",model:q.model,credits:q.credits,quoteAt:q.at,visualQuote:q,approvedCredits:null,approvedAt:null,visualApproval:null,visualClaim:null,visualSubmission:null,visualReceipt:null,visualFailure:null,visualReview:null};
}
export function verifiedVisualQuote(r:Doc, now?:number):{quote:QuoteReceipt;token:string}|null {
  const q=receipt(r,r.visualQuote);
  if (!q || r.model!==q.model || r.quoteAt!==q.at || r.credits!==q.credits ||
    (now!==undefined && (!Number.isFinite(now) || now<time(q.at) || now>=time(q.expiresAt)))) return null;
  return {quote:q,token:quoteKey(q)};
}
/** Owner only: a reviewed, unexpired quote. Caller must CAS the exact document and recheck project/beat. */
export function visualApprovalPatch(r:Doc, reviewedToken:string, at:string):Doc|null {
  const v=verifiedVisualQuote(r,time(at));
  if (r.status!=="quoted" || !v || v.token!==reviewedToken) return null;
  return {status:"approved",approvedCredits:v.quote.credits,approvedAt:at,visualApproval:{version:1,quoteKey:v.token,at}};
}
function approval(r:Doc) {
  const v=verifiedVisualQuote(r), a=obj(r.visualApproval);
  if(!v || a.version!==1 || a.quoteKey!==v.token || a.at!==r.approvedAt || r.approvedCredits!==v.quote.credits ||
    time(a.at)<time(v.quote.at) || time(a.at)>=time(v.quote.expiresAt) || !Number.isFinite(time(a.at)))return null;
  return v;
}
/** Runner only: re-quote the exact same excerpt and model. Only a fresh, no-more-expensive quote may be claimed.
 * CAS approved -> making BEFORE submitting. If submission is ambiguous, keep making; never auto-retry. */
export function visualClaimPatch(r:Doc,fresh:unknown,claimId:string,at:string):Doc|null {
  const a=approval(r), q=receipt(r,fresh), t=time(at);
  if(r.status!=="approved" || !a || !q || !text(claimId) || !Number.isFinite(t) || time(r.approvedAt)>t ||
    t>=time(a.quote.expiresAt) || time(q.at)>t || t>=time(q.expiresAt) || time(q.at)<time(a.quote.at) ||
    q.sourceSha256!==a.quote.sourceSha256 || q.mediaId!==a.quote.mediaId || q.credits>a.quote.credits) return null;
  return {status:"making",visualClaim:{version:1,id:claimId,approvalKey:a.token,quote:q,at}};
}
function claim(r:Doc) {
  const a=approval(r), c=obj(r.visualClaim), q=receipt(r,c.quote), t=time(c.at);
  if (!a || !q || c.version!==1 || !text(c.id) || c.approvalKey!==a.token || !Number.isFinite(t) ||
    t<time(r.approvedAt) || t>=time(a.quote.expiresAt) || t<time(q.at) || t>=time(q.expiresAt) || time(q.at)<time(a.quote.at) ||
    q.sourceSha256!==a.quote.sourceSha256 || q.mediaId!==a.quote.mediaId || q.credits>a.quote.credits) return null;
  return {id:c.id, token:key([c.id,a.token,quoteKey(q),c.at]),quote:q};
}
export type AngleScreen = {version:1;sourceSha256:string;resultSha256:string;verdict:"flat-transform"|"inconclusive";samples:number;matched:number};
/** A conservative local geometry finding, bound to the two exact files. Never a realism pass. */
function verifiedAngleScreen(input:unknown,sourceSha256:string,resultSha256:unknown):AngleScreen|null {
  const x=obj(input), samples=x.samples, matched=x.matched;
  if(x.version!==1 || x.sourceSha256!==sourceSha256 || x.resultSha256!==resultSha256 ||
     !hex(x.sourceSha256)||!hex(x.resultSha256)||typeof samples!=="number"||!Number.isInteger(samples)||samples<0||samples>5||
     typeof matched!=="number"||!Number.isInteger(matched)||matched<0||matched>samples||
     x.verdict!==(samples===5 && matched>=4?"flat-transform":"inconclusive"))return null;
  return {version:1,sourceSha256:x.sourceSha256,resultSha256:x.resultSha256,verdict:samples===5 && matched>=4?"flat-transform":"inconclusive",samples,matched};
}
/** Runner completion: only the matching claim, billed credits, and downloaded/verified video.
 * Duration and portrait dimensions come from a real media probe, not the prompt. */
export function visualResultPatch(r:Doc,input:unknown):Doc|null {
  const c=claim(r), p=obj(input), submission=obj(r.visualSubmission);
  if(r.status!=="making" || !c || submission.claimToken!==c.token || submission.jobId!==p.jobId || p.claimToken!==c.token || !text(p.jobId) || !text(p.url) || !hex(p.sha256) ||
    !money(p.chargedCredits) || p.chargedCredits>c.quote.credits || !money(p.seconds) || Math.abs(p.seconds-Number(r.duration))>.12 ||
    !Number.isInteger(p.width) || !Number.isInteger(p.height) || Number(p.width)<=0 || Number(p.height)<=0 ||
    Math.abs(Number(p.width)/Number(p.height)-9/16)>.02) return null;
  try {const u=new URL(p.url);if(u.protocol!=="https:" || u.username || u.password)return null;}catch{return null;}
  const angleScreen=p.angleScreen===undefined?undefined:verifiedAngleScreen(p.angleScreen,c.quote.sourceSha256,p.sha256);
  if(p.angleScreen!==undefined && (r.visualKind!=="angle" || !angleScreen))return null;
  return {status:"done",result:{url:p.url,jobId:p.jobId},visualReceipt:{version:1,claimToken:c.token,jobId:p.jobId,url:p.url,sha256:p.sha256,chargedCredits:p.chargedCredits,seconds:p.seconds,width:p.width,height:p.height,...(angleScreen?{angleScreen}:{})}};
}
export function verifiedVisualResult(r:Doc):string|null {
  const p=obj(r.visualReceipt), result=obj(r.result);
  if(r.status!=="done" || p.version!==1 || p.jobId!==result.jobId || p.url!==result.url || !visualResultPatch({...r,status:"making"},p))return null;
  const fields=[p.claimToken,p.jobId,p.url,p.sha256,p.chargedCredits,p.seconds,p.width,p.height];
  // Keep existing receipt keys stable. A new finding changes the token and invalidates old approval.
  if(p.angleScreen!==undefined){const q=obj(obj(r.visualClaim).quote),a=verifiedAngleScreen(p.angleScreen,String(q.sourceSha256),p.sha256);if(!a)return null;fields.push(a);}
  return key(fields);
}
/** Give the runner the exact token to attach to a result after its claim CAS succeeds. */
export function visualClaimToken(r:Doc):string|null {return r.status==="making" ? claim(r)?.token||null : null;}
export function visualReset(at:string):Doc {
  return {visualProtocol:1,visualAttempt:at,visualQuote:null,visualApproval:null,visualClaim:null,visualReceipt:null,visualReview:null,visualFailure:null,visualSubmission:null,
    quoteAt:null,approvedAt:null,approvedCredits:null,model:null,credits:null};
}
export function visualRetrySafe(r:Doc) {
  return r.status!=="making" && (!r.visualClaim || !!verifiedVisualResult(r) || (r.status==="failed" && !!visualFailurePatch({...r,status:"making"},r.visualFailure)));
}

export function visualApprovedQuote(r:Doc,now:number):QuoteReceipt|null {
  const a=approval(r);
  return r.status==="approved" && a && verifiedVisualQuote(r,now) ? a.quote : null;
}
/** Only a definitive provider failure or proof of no submission unlocks a new, separately approved request. */
export function visualFailurePatch(r:Doc,input:unknown):Doc|null {
  const c=claim(r),p=obj(input),submission=obj(r.visualSubmission);
  if(r.status!=="making" || !c || p.claimToken!==c.token || !["not_submitted","provider_failed"].includes(String(p.terminal)) ||
    !money(p.chargedCredits) || p.chargedCredits>c.quote.credits ||
    (p.terminal==="not_submitted" && (p.chargedCredits!==0 || !!r.visualSubmission)) || (p.terminal==="provider_failed" && (!text(p.jobId)||submission.claimToken!==c.token||submission.jobId!==p.jobId)) ||
    !Number.isFinite(time(p.checkedAt)) || time(p.checkedAt)<time(obj(r.visualClaim).at))return null;
  return {status:"failed",visualFailure:{version:1,claimToken:c.token,terminal:p.terminal,jobId:p.jobId||null,chargedCredits:p.chargedCredits,checkedAt:p.checkedAt}};
}
