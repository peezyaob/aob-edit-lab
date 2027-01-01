import { roomCaptionMap } from "../../../supabase/functions/_shared/roomCaptions";
import {useEffect,useRef,useState} from "react";
import type {EditDoc} from "../lib/editModel";
import type {Result} from "../lib/layers";
import {keepFile,dropAsset} from "../lib/media";
import {insertVisuals,canPlaceVisuals,currentVisual,verifiedVisualBytes,VISUAL_MAX_BYTES,type LocalVisual} from "../lib/visualInsert";
import type {VisualPlacement} from "../../../supabase/functions/_shared/visualPlacement";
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
      if(!anchor || anchor.cutIndex===undefined || !anchor.cutAt)throw new Error("The current project or cut could not be confirmed.");
      const index=anchor.cutIndex;
      async function context() {
        const sourcePost=await loadDoc("room_posts",anchor.postId);
        if(!sourcePost)throw new Error("The project is no longer available.");
        const post=read({...sourcePost,id:anchor.postId}), work=workOf(post);
        if(post.mode!=="cinematic" || work.clips?.id!==anchor.uploadId)throw new Error("The project upload has changed.");
        const cut=(await cutStatus(anchor.postId,anchor.uploadId))[index];
        if(!cut || cut.state!=="done" || cut.at!==anchor.cutAt)throw new Error("The cut changed. Reopen the latest cut.");
        if(!roomCaptionMap(cut.captionMap))throw new Error("This cut does not have a verified caption and timing map. Add the reviewed clip manually.");
        return {cut,work};
      }
      async function confirmed(v:VisualPlacement,ctx:Awaited<ReturnType<typeof context>>) {
        if(v.postId!==anchor.postId || v.uploadId!==anchor.uploadId || v.cutAt!==anchor.cutAt || v.cutIndex!==index)return null;
        const fresh=await loadDoc("higgsfield",v.requestId);
        return fresh&&currentVisual(v,fresh,ctx.cut.visualRows||[],ctx.work.shots);
      }
      const initial=await context();
      for(const v of visuals.slice(0,3)){
        if(c.signal.aborted)break;
        try{
          const valid=await confirmed(v,initial);
          if(!valid)throw new Error("Review changed");
          const r=await fetch(valid.url,{signal:c.signal,credentials:"omit",cache:"no-store"});if(!r.ok)throw new Error("Clip unavailable");
          if(Number(r.headers.get("content-length"))>VISUAL_MAX_BYTES)throw new Error("Clip too large");
          const b=await r.blob();if(c.signal.aborted)break;
          if(!await verifiedVisualBytes(b,valid.sha256))throw new Error("Downloaded clip does not match the approved result");
          if(c.signal.aborted)break;
          const a=await keepFile(new File([b],v.name+".mp4",{type:b.type.startsWith("video/")?b.type:"video/mp4"}),"picture");
          local.push({...v,media:a.id,mediaSeconds:a.seconds});
        }catch{failures++;}
      }
      if(c.signal.aborted)return;
      // A slow download may outlive the approval, cut, source or beat. Re-read
      // everything before the synchronous local placement; unused files are removed.
      const final=await context(),ready:LocalVisual[]=[];
      for(const v of local){
        if(c.signal.aborted)return;
        const valid=await confirmed(v,final);
        if(valid && Math.abs(v.mediaSeconds-valid.duration)<=.12)ready.push(v);else failures++;
      }
      if(c.signal.aborted)return;
      const current=latest();if(!current||current!==first){setStatus("Your draft changed while loading. Nothing was placed. Try again.");return;}
      const result=insertVisuals(current,ready,final.cut.captionMap);
      if("error" in result.result){setStatus(result.result.error+(failures?" Some clips changed or could not be verified.":""));return;}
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
