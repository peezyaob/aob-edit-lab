import { useEffect, useRef, useState } from "react";
import type { ColorReport, ColorEvidence } from "../../../supabase/functions/_shared/colorReport";
import { inspectColor } from "./clips";
import { scopePoints, type Scope } from "./colorScopes";

const PROFILE = { rec709:"Rec.709", dlogm:"DJI D-Log M", hlg:"HDR HLG", pq:"HDR PQ" };
const CONVERSION = { none:"No camera LUT", camera:"Camera conversion LUT", hdr:"HDR → SDR", combined:"Combined log conversion + look" };
const BALANCE = { off:"Off · original balance", combined:"Skipped · combined log look", unchanged:"No correction needed", uncertain:"Kept · low confidence", applied:"Auto corrected" };
const LOOK = { none:"No creative LUT", creative:"Creative LUT applied", combined:"Combined log look applied" };
const jpeg = (s: string) => "data:image/jpeg;base64,"+s;
function ScopeView({ image, mode }: { image: string; mode: Scope }) {
  const ref = useRef<HTMLCanvasElement>(null), [bad,setBad] = useState(false);
  useEffect(() => {
    let alive=true;
    setBad(false);
    const c=ref.current, ctx=c?.getContext("2d");
    if (!c || !ctx || !image) { setBad(true); return; }
    const img=new Image();
    ctx.clearRect(0,0,c.width,c.height);
    img.onload=()=>{
      if (!alive) return;
      const sample=document.createElement("canvas");
      sample.width=128; sample.height=Math.max(1,Math.min(128,Math.round(128*img.height/img.width)));
      const pixels=sample.getContext("2d");
      if (!pixels) { setBad(true); return; }
      pixels.drawImage(img,0,0,sample.width,sample.height);
      const {width:w,height:h}=c, margin=16, ph=h-2*margin, pw=mode==="vectorscope"?ph:w-2*margin, ox=(w-pw)/2;
      ctx.fillStyle="#111418"; ctx.fillRect(0,0,w,h); ctx.strokeStyle="#38414A"; ctx.lineWidth=1;
      ctx.beginPath();
      if(mode==="vectorscope"){
        ctx.ellipse(w/2,h/2,pw*.45,ph*.45,0,0,Math.PI*2);
        ctx.moveTo(ox,h/2);ctx.lineTo(ox+pw,h/2);ctx.moveTo(w/2,margin);ctx.lineTo(w/2,h-margin);
      }else{
        for(let k=0;k<=4;k++){const y=margin+k*ph/4;ctx.moveTo(margin,y);ctx.lineTo(w-margin,y);}
        if(mode==="parade")for(let k=1;k<3;k++){const x=margin+k*pw/3;ctx.moveTo(x,margin);ctx.lineTo(x,h-margin);}
      }
      ctx.stroke();
      ctx.fillStyle="#a8b1bc";ctx.font="10px sans-serif";
      if(mode==="vectorscope"){ctx.fillText("Cr",w/2+4,12);ctx.fillText("Cb",ox+pw+4,h/2-4);}
      else {ctx.fillText("100",0,12);ctx.fillText("0",3,h-5);if(mode==="parade") ["R","G","B"].forEach((v,i)=>ctx.fillText(v,ox+(i+.5)*pw/3,12));}
      ctx.globalAlpha=.25;
      const colors=["#ff6579","#6dff9d","#67aaff","#d9e8ee"];
      for(const p of scopePoints(pixels.getImageData(0,0,sample.width,sample.height).data,sample.width,sample.height,mode)){
        ctx.fillStyle=colors[p.channel];ctx.fillRect(Math.round(ox+p.x*pw),Math.round(margin+p.y*ph),1.4,1.4);
      }
      ctx.globalAlpha=1;
    };
    img.onerror=()=>{if(alive)setBad(true);}; img.src=jpeg(image);
    return ()=>{alive=false;};
  },[image,mode]);
  return <>{bad ? <p role="status">Scope unavailable for this still.</p> : null}<canvas key="scope" ref={ref} width={344} height={172} aria-label={mode==="parade"?"RGB parade from selected still":mode==="waveform"?"Luma waveform from selected still":"Vectorscope from selected still"} hidden={bad}/></>;
}
function ClipEvidence({ clip }: { clip: ColorEvidence }) {
  const [source,setSource]=useState<"before"|"after">("after"),[scope,setScope]=useState<Scope>("waveform");
  return <>
    <div className="ci-pair">{(["before","after"] as const).map(k=><figure key={k}><figcaption>{k==="before"?"Original":"After color"}</figcaption>{clip[k]?<img src={jpeg(clip[k])} alt={k==="before"?"Original source still":"Still after color pipeline"} />:<div className="ci-no-frame">Still unavailable</div>}</figure>)}</div>
    <small>Same sampled moment · {clip.at.toFixed(1)}s into source. Before editing, effects and captions.{clip.profile==="hlg"||clip.profile==="pq"?" HDR original is a signal preview, not accurate HDR display.":""}</small>
    <dl className="ci-data"><div><dt>Source profile</dt><dd>{PROFILE[clip.profile]}</dd><small>{clip.reason}</small></div><div><dt>Conversion</dt><dd>{CONVERSION[clip.conversion]}</dd></div><div><dt>Balance</dt><dd>{BALANCE[clip.balance]}</dd></div><div><dt>Creative look</dt><dd>{LOOK[clip.look]}</dd></div></dl>
    {clip.balance==="applied"?<div className="ci-correction"><b>{clip.ev>=0?"+":""}{clip.ev.toFixed(2)} EV</b><span>WB gain · {clip.gains.map((g,i)=><span key={i} className={"ci-rgb ci-rgb-"+i}>{["R","G","B"][i]} {Math.round(g*100)}%</span>)}</span></div>:null}
    <div className="ci-scope"><div className="r-row ci-tabs" role="group" aria-label="Color scope">{(["waveform","parade","vectorscope"] as const).map((k,i)=><button className="line-btn" key={k} aria-pressed={scope===k} onClick={()=>setScope(k)}>{["Waveform","RGB parade","Vectorscope"][i]}</button>)}</div>
      <div className="r-row ci-tabs" role="group" aria-label="Scope source">{(["before","after"] as const).map(k=><button className="line-btn" key={k} disabled={!clip[k]} aria-pressed={source===k} onClick={()=>setSource(k)}>{k==="before"?"Original":"After color"}</button>)}</div>
      <ScopeView image={clip[source]} mode={scope}/><small>Approximate scopes from the selected 8-bit still, not a calibrated full-video measurement.</small></div>
  </>;
}
export function ColorInspector({postId,videoId,cut,at}: {postId:string;videoId:string;cut:number;at:string}) {
  const [open,setOpen]=useState(false),[report,setReport]=useState<ColorReport|null>(null),[state,setState]=useState<"idle"|"loading"|"done"|"error">("idle"),[attempt,retry]=useState(0),[index,setIndex]=useState(0);
  useEffect(()=>{
    if(!open)return;
    let alive=true;setState("loading");setReport(null);setIndex(0);
    inspectColor(postId,videoId,cut,at).then(r=>{if(alive){setReport(r.report);setState("done");}},()=>{if(alive)setState("error");});
    return ()=>{alive=false;};
  },[open,postId,videoId,cut,at,attempt]);
  return <details className="r-color-inspector" onToggle={e=>setOpen(e.currentTarget.open)}><summary>Color Inspector <small>Before &amp; after</small></summary>
    {open?<>{state==="loading"?<p role="status">Reading the color report…</p>:state==="error"?<p role="alert">Couldn't open the color report. <button className="line-btn" onClick={()=>retry(a=>a+1)}>Try again</button></p>:state==="done"&&!report?<p>No color report for this cut. Older or cached renders may not have sampled evidence. <button className="line-btn" onClick={()=>retry(a=>a+1)}>Check again</button></p>:report?<><label className="ci-select">Source clip<select value={index} onChange={e=>setIndex(Number(e.target.value))}>{report.clips.map(c=><option key={c.index} value={c.index}>Clip {c.index+1} · {PROFILE[c.profile]}</option>)}</select></label><ClipEvidence key={index} clip={report.clips[index]}/></>:null}</>:null}
  </details>;
}
