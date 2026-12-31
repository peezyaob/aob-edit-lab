import { useEffect, useRef, useState } from "react";
import { clipSources } from "../../../supabase/functions/_shared/clipProfiles";
import type { Clips } from "./modes";
import { footageLinks } from "./clips";
import { cachedFrames, localFootage, normalized, readFootage } from "./footageSamples";
import { footageFit, type SampleFrame } from "./footageAdvisor";
import { allConfirmedLog, usableCombined, logReference, measureCombinedGrade, gradeStyle, isAutoCandidate, measureGrade, recommendGrades, styleLabel, type Candidate, type Ranked } from "./gradeAdvisor";
import { loadLooks, tableOf } from "./looks";
import { paint } from "./color";

const BATCH=12;
type Looks=Awaited<ReturnType<typeof loadLooks>>;
type Samples={frames:SampleFrame[];raw:SampleFrame[];reference:ReturnType<typeof logReference>;read:number;eligible:number;total:number;failed:number};
type Result=Ranked & {tableId:string};

function Preview({ frame, id }: { frame:SampleFrame; id:string }) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [bad,setBad]=useState(false);
  useEffect(()=>{
    let alive=true;setBad(false);
    tableOf(id).then(table=>{
      if(!alive||!canvas.current)return;
      const data=new Uint8ClampedArray(frame.data);
      paint(data,[table]);const c=canvas.current;c.width=frame.width;c.height=frame.height;
      c.getContext("2d")?.putImageData(new ImageData(data,frame.width,frame.height),0,0);
    }).catch(()=>{if(alive)setBad(true);});
    return()=>{alive=false;};
  },[frame,id]);
  return bad?<small>Preview unavailable</small>:<canvas ref={canvas} role="img" aria-label="Grade on sampled source frame"/>;
}

/** Free local ranking before any paid cut. Confirmed profiles only; no browser guess at D-Log M/HDR. */
export function FootageGrades({postId,clips,lut,look,mood,disabled,pick,onSaving}:{postId:string;clips:Clips;lut:string;look:string;mood:string;disabled?:boolean;pick:(id:string)=>Promise<boolean>;onSaving:(s:boolean)=>void}){
  const [all,setAll]=useState<Looks|null>(null),[error,setError]=useState(""),[load,setLoad]=useState(0),[readRemote,setReadRemote]=useState(0),[reading,setReading]=useState(false),[samples,setSamples]=useState<Samples|null>(null);
  const [limit,setLimit]=useState(BATCH),[checked,setChecked]=useState<Candidate[]>([]),[checking,setChecking]=useState(false),[saving,setSaving]=useState(false);
  const sources=clipSources(clips.n,clips.sources), profileKey=sources.map(s=>s.profile).join(",");
  const style=gradeStyle(look,mood);
  const eligible=sources.flatMap((s,index)=>s.profile==="rec709"||s.profile==="dlogm"&&!!all?.camera.lut?[index]:[]);
  const local=localFootage(clips.id), hasLocal=eligible.every(i=>!!local?.[i]||!!cachedFrames(clips.id,i));
  const allLog=allConfirmedLog(sources,!!all?.camera.lut);
  const totalCandidates=all?.looks.filter(l=>isAutoCandidate(l)||(allLog&&l.log)).length||0;
  const completeLog=!!samples?.reference&&usableCombined(sources,!!all?.camera.lut,samples.read);
  const reviewable=all?.looks.filter(l=>isAutoCandidate(l)||(completeLog&&l.log)).length||0;
  useEffect(()=>{
    let alive=true;setAll(null);setError("");
    loadLooks().then(a=>{if(alive)setAll(a);},()=>{if(alive)setError("Saved grades couldn't be loaded.");});
    return()=>{alive=false;};
  },[load]);
  useEffect(()=>{
    setSamples(null);setChecked([]);setLimit(BATCH);setReading(false);
    if(!all||!eligible.length||!totalCandidates||(!hasLocal&&!readRemote))return;
    const controller=new AbortController(),signal=controller.signal;
    setReading(true);
    void (async()=>{
      const result:Samples={frames:[],raw:[],reference:null,read:0,eligible:eligible.length,total:clips.n,failed:0};
      const remoteNeeded=eligible.filter(i=>!local?.[i]&&!cachedFrames(clips.id,i));
      const links=remoteNeeded.length&&readRemote?await footageLinks(postId,clips.id,remoteNeeded).then(r=>r.sources,()=>[]):[];
      let conversion:Awaited<ReturnType<typeof tableOf>>|undefined;
      if(eligible.some(i=>sources[i].profile==="dlogm"))conversion=await tableOf(all.camera.lut).catch(()=>undefined);
      if(allLog&&conversion)result.reference=logReference(conversion);
      for(const index of eligible){
        if(signal.aborted)return;
        try{
          const camera=sources[index].profile==="dlogm"?conversion:undefined;
          if(sources[index].profile==="dlogm"&&!camera)throw new Error("Missing camera LUT");
          const file=local?.[index]||links.find(x=>x.index===index)?.url;
          const raw=cachedFrames(clips.id,index)||(file?await readFootage(clips.id,index,file,signal):[]);
          if(!raw.length)throw new Error("No readable samples");
          result.raw.push(...raw);result.frames.push(...normalized(raw,camera));result.read++;
        }catch{result.failed++;}
      }
      if(!signal.aborted){setSamples(result);setReading(false);}
    })().catch(()=>{if(!signal.aborted){setError("Footage couldn't be sampled.");setReading(false);}});
    return()=>controller.abort();
  // Profile changes, conversion/library refresh, explicit repeat read or upload replacement are the only reasons to resample.
  },[clips.id,profileKey,all,readRemote]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    setChecked([]);if(!all||!samples?.frames.length){setChecking(false);return;}
    let alive=true;setChecking(true);
    void(async()=>{
      const grades=all.looks.filter(l=>isAutoCandidate(l)||(completeLog&&l.log)).slice(0,limit), next:Candidate[]=[];
      for(let i=0;i<grades.length;i+=3){
        if(!alive)return;
        const batch=await Promise.all(grades.slice(i,i+3).map(async l=>{
          try{
            const table=await tableOf(l.id),fit=footageFit(table,samples.frames,style==="mono",l.log?samples.raw:undefined);
            const safeFit=l.log&&fit?.tested!==samples.total?null:fit;
            return {...l,traits:safeFit?(l.log?measureCombinedGrade(table,samples.reference):measureGrade(table)):null,footage:safeFit};
          }
          catch{return {...l,traits:null,footage:null};}
        }));next.push(...batch);
      }
      if(alive){setChecked(next);setChecking(false);}
    })();
    return()=>{alive=false;};
  },[all,samples,limit,style,completeLog]);
  const ranked:Result[]=recommendGrades(checked,style,completeLog).map(r=>({...r,tableId:r.id}));
  async function choose(id:string){
    if(disabled||saving||(all?.looks.find(l=>l.id===id)?.log&&!completeLog))return;
    setSaving(true);onSaving(true);setError("");
    try{if(id)await tableOf(id);if(!await pick(id))throw new Error("not saved");}
    catch{setError("Grade wasn't saved. Try again.");}
    finally{setSaving(false);onSaving(false);}
  }
  const selected=all?.looks.find(l=>l.id===lut);
  const unconfirmed=sources.filter(s=>s.profile==="auto").length,hdr=sources.filter(s=>s.profile==="hlg"||s.profile==="pq").length,missing=sources.filter(s=>s.profile==="dlogm").length&&!all?.camera.lut;
  return <details className="r-footage-grades" open={!lut||undefined}>
    <summary>Best grades for your footage <small>{ranked.length&&!checking?`${ranked.length} matches`:""}</small></summary>
    <div className="r-grade-advice" aria-busy={reading||checking}>
      <small>{selected?`Selected: ${selected.name}`:lut?"Selected saved grade":"Director's pick"} · Your choice is kept until you change it.</small>
      {selected?.log&&!allLog?<p>The selected combined look applies only to D-Log M clips. Other source profiles keep their normalized color. Choose a Rec.709 creative look to grade every clip.</p>:null}
      {!all&&!error?<p role="status">Loading saved grades…</p>:null}
      {all&&!totalCandidates?<p>No compatible saved look for these profiles. Combined D-Log M looks can be scored when all clips are confirmed D-Log M and a camera conversion is available. <a href="#brain/color">Create or import a Rec.709 look</a> for mixed footage.</p>:null}
      {all&&totalCandidates>0?<>
        {(unconfirmed||hdr||missing)?<p>{unconfirmed?`${unconfirmed} Auto clip(s): confirm their source profiles under Clip color & balance to compare reliably. `:""}{hdr?`${hdr} HDR clip(s) are not scored by this SDR preview. `:""}{missing?"Add DJI's conversion LUT in Brain → Color.":""}</p>:null}
        {eligible.length&&!hasLocal&&!readRemote?<><button className="line-btn" disabled={disabled} onClick={()=>setReadRemote(n=>n+1)}>Read uploaded clips</button><small>Streams samples from your private upload. No new render or AI charge.</small></>:null}
        {reading?<p role="status">Reading your source footage… You can cut without waiting.</p>:null}
        {samples?<><small>{samples.read} of {samples.total} clips sampled. {samples.failed? `${samples.failed} couldn't be decoded. `:""}Preview before automatic shot balance; may differ from final render.</small>
          {allLog&&!completeLog&&all.looks.some(l=>l.log)?<p>Combined D-Log M looks need a readable sample from every clip and a usable camera conversion reference. Manual choices remain available.</p>:null}
          {checking?<p role="status">Testing saved LUTs on your clips…</p>:ranked.length?<><h3>Matches for {styleLabel(style)}</h3><ul>{ranked.map((r,i)=><li key={r.id}><button aria-label={`Use footage grade ${r.name}`} aria-pressed={r.id===lut} disabled={disabled||saving} onClick={()=>void choose(r.id)}><Preview frame={r.log?samples.raw[0]:samples.frames[0]} id={r.tableId}/><b>{r.name}{i===0?" · Best match":""}</b>{r.log?<small>Combined D-Log M · replaces conversion; shot balance skipped</small>:null}<small>{r.reason}</small></button></li>)}</ul><small>Scored on sampled exposure, clipping, neutral cast and warm midtones; not skin or face recognition. Previews use the same first sampled clip. Combined looks read the raw log sample directly.</small></>:<p>{samples.read?"No suitable LUT from the reviewed set. Your manual choices remain available in Look.":"No readable confirmed clips. The render can still use your saved profile."}</p>}
          {samples.read>0?<><small>{checked.length} of {reviewable} compatible saved LUTs tested.</small>{limit<reviewable?<button className="line-btn" disabled={checking||disabled||saving} onClick={()=>setLimit(n=>n+BATCH)}>Test more LUTs</button>:null}</>:null}
          {samples.failed?<button className="line-btn" disabled={reading||disabled} onClick={()=>setReadRemote(n=>n+1)}>Retry unread clips</button>:null}
        </>:null}
      </>:null}
      {lut?<button className="line-btn" disabled={disabled||saving} onClick={()=>void choose("")}>Keep Director's pick instead</button>:null}
      {error?<p role="alert">{error} <button className="line-btn" disabled={disabled} onClick={()=>setLoad(n=>n+1)}>Try again</button></p>:null}
    </div>
  </details>;
}
