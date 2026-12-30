import { CAP_DEFAULT, locate, mapCues, sec, srcAt, type EditDoc, type Ticks, type SeqCue, type CapStyle } from "./editModel.ts";
import { roomCaptionMap, type RoomCaptionMap } from "../../../supabase/functions/_shared/roomCaptions.ts";
const memo = new WeakMap<object, RoomCaptionMap | null>();
function verified(value:unknown) {
  if(!value || typeof value!=="object")return null;
  if(!memo.has(value))memo.set(value,roomCaptionMap(value));
  return memo.get(value)||null;
}
/** The rendered captions are already in the base pixels. Only restore them when actual
 * opaque B-roll covers those pixels. Never replace a creator-authored live caption. */
export function captionAt(d:EditDoc,t:Ticks,covered:boolean):{text:string;style:CapStyle;cue?:SeqCue}|null {
  const authored=d.capStyle && mapCues(d).find(c=>t>=c.start && t<c.end);
  if(authored)return {text:authored.text,style:{...CAP_DEFAULT,...d.capStyle},cue:authored};
  if(!covered)return null;
  const map=verified(d.extra.roomCaptionMap), at=locate(d,t);
  if(!map || !at || at.clip.media || Math.abs(map.duration-sec(d.base.duration))>.12)return null;
  const source=sec(srcAt(at.clip,at.offset));
  // The report is sorted and nonoverlapping; seek on the base clock after any trim or speed change.
  let lo=0,hi=map.cues.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(map.cues[mid].end<=source)lo=mid+1;else hi=mid;}
  const cue=map.cues[lo];
  return cue && source>=cue.start ? {text:cue.text,style:{...CAP_DEFAULT,...d.capStyle,words:false}} : null;
}
