import { roomCaptionMap } from "../../../supabase/functions/_shared/roomCaptions.ts";
import { ticks, totalLen, validate, type EditDoc, type Layer } from "./editModel.ts";
import { addLayer, type Result } from "./layers.ts";
import { reviewable, recommendPlacements, type VisualPlacement, type VisualRow } from "../../../supabase/functions/_shared/visualPlacement.ts";
export type LocalVisual = VisualPlacement & { media: string; mediaSeconds: number };
/** Keep the finished render untouched. Only place against a timeline that still matches that render's clock. */
export function canPlaceVisuals(d: EditDoc) {
  const c=d.clips[0];
  return d.clips.length===1 && !!c && !c.media && !c.locked && !c.ramp && (!c.speed || c.speed===1) && c.in===0 && c.out===d.base.duration && totalLen(d)===d.base.duration;
}
const applied=(d:EditDoc):string[]=>Array.isArray(d.extra.visualApplied)?d.extra.visualApplied.filter((x):x is string=>typeof x==="string"):[];
export function insertVisuals(doc:EditDoc, visuals:LocalVisual[], captionReport:unknown): {result:Result; used:string[]} {
  if(!canPlaceVisuals(doc))return {result:{error:"The timeline has changed. Open the original cut or add the clip manually."},used:[]};
  const map=roomCaptionMap(captionReport);
  if(!map || Math.abs(ticks(map.duration)-doc.base.duration)>ticks(.12))return {result:{error:"Caption-safe placement needs a verified map for this cut. Add the reviewed clip manually."},used:[]};
  let d=doc;const used:string[]=[], keys=applied(doc);
  for(const v of visuals) {
    if(used.length>=3)break;
    const start=ticks(v.at), end=ticks(v.at+v.seconds), mediaIn=ticks(v.offset), mediaLen=ticks(v.mediaSeconds);
    if(keys.includes(v.id) || !v.media || ![start,end,mediaIn,mediaLen].every(Number.isFinite) || start<0 || end-start<ticks(1) || end>doc.base.duration || mediaIn<0 || mediaIn+(end-start)>mediaLen || (d.layers||[]).some(l=>l.kind==="broll" && start<l.end && l.start<end))continue;
    const layer:Omit<Layer,"id">={kind:"broll",media:v.media,name:v.name,mediaIn,mediaLen,start,end,still:false,x:.5,y:.5,s:1};
    const r=addLayer(d,layer);if("error" in r)continue;
    d=r.doc;used.push(v.media);keys.push(v.id);
  }
  if(!used.length)return {result:{error:"No reviewed shot fits this draft, or it was already added."},used};
  const next={...d,extra:{...d.extra,visualApplied:keys,roomCaptionMap:map}};
  const errors=validate(next);
  return errors.length?{result:{error:errors[0]},used:[]}:{result:{doc:next},used};
}

/** Recompute a placement using the latest source, beat, cut and approval. A previously
 * displayed recommendation is not authority to fetch different footage or use stale timing. */
export function currentVisual(v:VisualPlacement, fresh:Record<string,unknown>, rows:VisualRow[], shots:Parameters<typeof recommendPlacements>[2]) {
  const approved=reviewable({...fresh,id:v.requestId},v.postId,v.uploadId);
  if(!approved?.reviewed)return null;
  // Global selection can choose a shorter fallback when the strongest row
  // overlaps another beat. Validate the exact selected row, not a new ranking.
  const match=rows.some(row=>{
    const pick=recommendPlacements([approved],[row],shots)[0];
    return !!pick && (["id","requestId","postId","uploadId","jobId","url","at","offset","seconds","beatIndex","token"] as const).every(k=>pick[k]===v[k]);
  });
  if(!match)return null;
  // reviewable() already validated the result receipt, including its exact SHA-256.
  const sha256=(fresh.visualReceipt as {sha256:string}).sha256;
  return {sha256,url:approved.url,duration:approved.duration};
}
export const VISUAL_MAX_BYTES=150e6;
/** The stored approved result can change behind the same URL. Fail closed before
 * keeping a local copy; never treat a matching file extension or URL as proof. */
export async function verifiedVisualBytes(blob:Blob, sha256:string) {
  if(!/^[a-f0-9]{64}$/.test(sha256)||!blob.size||blob.size>VISUAL_MAX_BYTES||
    (!blob.type.startsWith("video/") && blob.type!=="application/octet-stream" && blob.type!==""))return false;
  try{
    const digest=await crypto.subtle.digest("SHA-256",await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")===sha256;
  }catch{return false;}
}
