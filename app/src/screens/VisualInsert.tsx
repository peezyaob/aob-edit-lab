import { roomCaptionMap } from "../../../supabase/functions/_shared/roomCaptions";
import {useEffect,useRef,useState} from "react";
import type {EditDoc} from "../lib/editModel";
import type {Result} from "../lib/layers";
import {keepFile,dropAsset} from "../lib/media";
import {insertVisuals,canPlaceVisuals,type LocalVisual} from "../lib/visualInsert";
import {beatKey,reviewable,type VisualPlacement} from "../../../supabase/functions/_shared/visualPlacement";
import {loadDoc} from "../lib/studioDocs";
import {read,workOf} from "../room/posts";
import {cutStatus} from "../room/clips";
export function VisualInsert({visuals,latest,apply}: {visuals:VisualPlacement[];latest:()=>EditDoc|undefined;apply:(r:Result,s?:string)=>void}) {
  const [status,setStatus]=useState(""),[busy,setBusy]=useState(false),[done,setDone]=useState(false),off=useRef<AbortController|null>(null);
  useEffect(()=>()=>off.current?.abort(),[]);
  async function put() {
    if(off.current&&!off.current.signal.aborted)return;
    const first=latest();if(!first||!canPlaceVisuals(first)){setStatus("The timeline no longer matches the cut. Add the reviewed clip manually instead.");return;}
    const c=off.current=new AbortController();setBusy(true);setStatus("");
    const local:LocalVisual[]=[];
    let failures=0, used:string[]=[];
    try{
      const anchor=visuals[0];
      const sourcePost=anchor&&await loadDoc("room_posts",anchor.postId);
      if(!sourcePost || !anchor || anchor.cutIndex===undefined || !anchor.cutAt){setStatus("The current project or cut could not be confirmed.");return;}
      const post=read({...sourcePost,id:anchor.postId}), work=workOf(post);
      if(post.mode!=="cinematic" || work.clips?.id!==anchor.uploadId){setStatus("The project upload has changed.");return;}
      const latestCut=(await cutStatus(anchor.postId,anchor.uploadId))[anchor.cutIndex];
      if(!latestCut || latestCut.state!=="done" || latestCut.at!==anchor.cutAt){setStatus("The cut changed. Reopen the latest cut.");return;}
      if(!roomCaptionMap(latestCut.captionMap)){setStatus("This cut does not have a verified caption and timing map. Add the reviewed clip manually.");return;}
      for(const v of visuals){
        if(c.signal.aborted)break;
        try{
          const shot=work.shots[v.beatIndex], fresh=await loadDoc("higgsfield",v.requestId);
          const valid=fresh&&reviewable({...fresh,id:v.requestId},anchor.postId,anchor.uploadId);
          if(v.postId!==anchor.postId || v.uploadId!==anchor.uploadId || v.cutAt!==anchor.cutAt || v.cutIndex!==anchor.cutIndex || !valid || !valid.reviewed || valid.token!==v.token || !shot || shot.locked || beatKey(shot)!==valid.beatKey)throw new Error("Review changed");
          const r=await fetch(v.url,{signal:c.signal,credentials:"omit"});if(!r.ok)throw new Error("Clip unavailable");
          if(Number(r.headers.get("content-length"))>150e6)throw new Error("Clip too large");
          const b=await r.blob();if(c.signal.aborted)break;
          if(!b.size||b.size>150e6||(!b.type.startsWith("video/")&&b.type!=="application/octet-stream"&&b.type!==""))throw new Error("Not a video");
          const a=await keepFile(new File([b],v.name+".mp4",{type:b.type.startsWith("video/")?b.type:"video/mp4"}),"picture");
          local.push({...v,media:a.id,mediaSeconds:a.seconds});
        }catch{failures++;}
      }
      if(c.signal.aborted)return;
      const current=latest();if(!current||current!==first){setStatus("Your draft changed while loading. Nothing was placed. Try again.");return;}
      const result=insertVisuals(current,local,latestCut.captionMap);
      if("error" in result.result){setStatus(result.result.error+(failures?" Some clips could not be loaded.":""));return;}
      used=result.used;apply(result.result,used.length+" reviewed B-roll "+(used.length===1?"shot":"shots")+" placed. Original audio kept.");
      setDone(true);setStatus(used.length+" placed"+(visuals.length-used.length?", "+(visuals.length-used.length)+" skipped":"")+". Captions protected over full-frame B-roll. Review before export.");
    }catch(e){if(!c.signal.aborted)setStatus(e instanceof Error?e.message:"Could not confirm the approved footage.");}
    finally{
      await Promise.all(local.filter(x=>!used.includes(x.media)).map(x=>dropAsset(x.media).catch(()=>undefined)));
      if(!c.signal.aborted){setBusy(false);off.current=null;}
    }
  }
  return <div className="ws-stretch"><span>{done?status:"Director · "+visuals.length+" reviewed B-roll "+(visuals.length===1?"shot":"shots")}</span>{!done?<button className="chip" disabled={busy} onClick={()=>void put()}>{busy?"Loading clips…":"Place at recommended moments"}</button>:null}{!done&&status?<small role="status">{status}</small>:null}</div>;
}
