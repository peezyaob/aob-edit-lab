import { roomCaptionMap } from "../../../supabase/functions/_shared/roomCaptions.ts";
import { ticks, validate, type EditDoc, type Layer } from "./editModel.ts";
import { addLayer, type Result } from "./layers.ts";
import type { VisualPlacement } from "../../../supabase/functions/_shared/visualPlacement.ts";
export type LocalVisual = VisualPlacement & { media: string; mediaSeconds: number };
/** Keep the finished render untouched. Only place against a timeline that still matches that render's clock. */
export function canPlaceVisuals(d: EditDoc) {
  const c=d.clips[0];
  return d.clips.length===1 && !!c && !c.media && !c.locked && !c.ramp && (!c.speed || c.speed===1) && c.in===0 && c.out===d.base.duration;
}
const applied=(d:EditDoc):string[]=>Array.isArray(d.extra.visualApplied)?d.extra.visualApplied.filter((x):x is string=>typeof x==="string"):[];
export function insertVisuals(doc:EditDoc, visuals:LocalVisual[], captionReport:unknown): {result:Result; used:string[]} {
  if(!canPlaceVisuals(doc))return {result:{error:"The timeline has changed. Open the original cut or add the clip manually."},used:[]};
  const map=roomCaptionMap(captionReport);
  if(!map || Math.abs(ticks(map.duration)-doc.base.duration)>ticks(.12))return {result:{error:"Caption-safe placement needs a verified map for this cut. Add the reviewed clip manually."},used:[]};
  let d=doc;const used:string[]=[], keys=applied(doc);
  for(const v of visuals) {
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
