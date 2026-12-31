import { roomCaptionMap } from "../../../supabase/functions/_shared/roomCaptions";
import { useEffect, useRef, useState } from "react";
import { forget } from "../lib/cache";
import { loadCollection, loadDoc, saveClipSnapshot, type Doc } from "../lib/studioDocs";
import { SourceCheck } from "../screens/SourceCheck";
import { WatchLink } from "../screens/WatchLink";
import { cutStatus, type Cut } from "../room/clips";
import { read, workOf, type Post } from "../room/posts";
import type { Lab } from "../room/Room";
import { beatKey, reviewable, recommendPlacements, type ReviewableVisual } from "../../../supabase/functions/_shared/visualPlacement";
import "./visualDirector.css";

/** Compare the outputs with the real source before authorizing placement. No clips are generated or uploaded here. */
function ReviewCard({r, result, refresh}: { r:Doc;result:ReviewableVisual;refresh:()=>void }) {
  const [sourceOk,setSourceOk]=useState(false),[played,setPlayed]=useState(false),[confirmed,setConfirmed]=useState(false),[bad,setBad]=useState(""),[busy,setBusy]=useState(false);
  const active=useRef(false);
  async function save() {
    if(active.current || result.angleScreen==="flat-transform" || !sourceOk || !played || !confirmed || result.reviewed) return;
    active.current=true;setBusy(true);setBad("");
    try {
      const post=await loadDoc("room_posts",String(r.roomPostId)), fresh=await loadDoc("higgsfield",r.id);
      if(!post || !fresh) throw new Error("The project or result is no longer available.");
      const current=read({...post,id:String(r.roomPostId)}), w=workOf(current), shot=w.shots[result.beatIndex];
      const now=reviewable({...fresh,id:r.id},current.id,w.clips?.id||"");
      if(current.mode!=="cinematic" || !shot || shot.locked || beatKey(shot)!==result.beatKey || now?.token!==result.token || now.angleScreen==="flat-transform") throw new Error("This source, beat, or result changed. Refresh and review again.");
      if(!await saveClipSnapshot({...fresh,id:r.id},{visualReview:{token:result.token,quality:result.quality,at:new Date().toISOString()}})) throw new Error("The result changed. Refresh and review again.");
      refresh();
    } catch(e) {setBad(e instanceof Error?e.message:"Review could not be saved.");}
    finally{active.current=false;setBusy(false);}
  }
  async function revoke() {
    if(active.current || !result.reviewed)return;
    active.current=true;setBusy(true);setBad("");
    try{
      const fresh=await loadDoc("higgsfield",r.id);
      if(!fresh || reviewable({...fresh,id:r.id},result.postId,result.uploadId)?.token!==result.token || !await saveClipSnapshot({...fresh,id:r.id},{visualReview:null}))throw new Error("The result changed. Refresh first.");
      refresh();
    }catch(e){setBad(e instanceof Error?e.message:"Could not remove approval.");}
    finally{active.current=false;setBusy(false);}
  }
  if(result.angleScreen==="flat-transform")return <li className="visual-result"><b>{result.title}</b><small>Beat {result.beatIndex+1} · Held for review</small><p>Looks like a flat reframe or rotation of the source. Kept out of automatic placement. This check is conservative and does not prove camera geometry.</p><WatchLink className="r-text" url={result.url}>Watch held result</WatchLink><small>No retry is started automatically.</small></li>;
  return <li className="visual-result"><b>{result.title}</b><small>Beat {result.beatIndex+1} · {result.reviewed?"Approved for editor":"Review required"}</small>
    {result.reviewed ? <><WatchLink className="r-text" url={result.url}>Open reviewed clip</WatchLink><button type="button" className="r-text" disabled={busy} onClick={()=>void revoke()}>Remove visual approval</button></> : <>
      <SourceCheck id={String(r.uploadId)} start={result.start} seconds={result.duration} checked={sourceOk} confirm={setSourceOk}/>
      {result.quality==="real-viewpoint"?<small>{result.angleScreen==="inconclusive"?"Geometry screen inconclusive.":"Geometry screen not run."} Compare the actual videos before approving.</small>:null}
      <label>Generated view</label><video src={result.url} controls playsInline muted preload="none" onEnded={()=>setPlayed(true)} onError={()=>{setPlayed(false);setConfirmed(false);setBad("This result could not play. Refresh or ask for a new clip.");}}/>
      <small>{result.quality==="real-viewpoint"?"A real alternate view changes perspective with upright walls and a level horizon. A simple roll, tilt, zoom or crop is not a second angle.":"Only the cleanliness and appearance of the existing room should change. No replacement furniture, altered layout or fabricated details."} Check your face, movement and timing against the source. Leave a poor result unapproved.</small>
      <label className="visual-check"><input type="checkbox" disabled={!played || !sourceOk} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{result.quality==="real-viewpoint"?"I confirmed a genuinely different viewpoint, not a rotated or cropped frame. The person and location still match.":"I confirmed the same room and person, with only cosmetic cleanup. The layout, furniture and timing still match."}</label>
      <button type="button" className="line-btn" disabled={busy || !played || !sourceOk || !confirmed} onClick={()=>void save()}>{busy?"Saving…":"Approve visual"}</button>
    </>}
    {bad?<small role="alert">{bad}</small>:null}
  </li>;
}
export function VisualResults({lab,post,cut}: {lab:Lab;post:Post;cut?:Cut}) {
  const w=workOf(post), uploadId=w.clips?.id||"";
  const [docs,setDocs]=useState<Doc[]>([]), [loading,setLoading]=useState(false), [bad,setBad]=useState(""),[opening,setOpening]=useState(false), alive=useRef(true), pending=useRef(false);
  async function reload() {
    setLoading(true);setBad("");forget();
    try {const rows=await loadCollection("higgsfield");if(alive.current)setDocs(rows.filter(r=>r.roomPostId===post.id && r.uploadId===uploadId));}
    catch{if(alive.current)setBad("Cannot load AI clips. Try again.");}
    finally{if(alive.current)setLoading(false);}
  }
  useEffect(()=>{alive.current=true;if(uploadId)void reload();return()=>{alive.current=false;};},[post.id,uploadId]); // eslint-disable-line react-hooks/exhaustive-deps
  const results=docs.flatMap(r=>{const v=reviewable(r,post.id,uploadId);return v?[{r,v}]:[];});
  const placements=recommendPlacements(results.map(x=>x.v),cut?.visualRows||[],w.shots);
  async function openEditor() {
    if (!cut || !lab.edit || pending.current) return;
    pending.current=true;setOpening(true);setBad("");
    try {
      const data=await loadDoc("room_posts",post.id);
      if(!data)throw new Error("The project was deleted.");
      const fresh=read({...data,id:post.id}), work=workOf(fresh);
      if(fresh.mode!=="cinematic" || work.clips?.id!==uploadId)throw new Error("The original upload changed. Reopen the project.");
      const latest=(await cutStatus(post.id,uploadId))[cut.index];
      if(!latest || latest.state!=="done" || latest.at!==cut.at || !latest.url)throw new Error("The cut changed. Refresh the project first.");
      if(!roomCaptionMap(latest.captionMap))throw new Error("This cut needs a verified timing and caption map. Add the reviewed clip manually.");
      const checked=await Promise.all(results.filter(x=>x.v.reviewed).map(async x=>{const d=await loadDoc("higgsfield",x.r.id);return d?reviewable({...d,id:x.r.id},post.id,uploadId):null;}));
      const picked=recommendPlacements(checked.filter((x):x is ReviewableVisual=>!!x),latest.visualRows||[],work.shots);
      if(!picked.length)throw new Error("No reviewed clip has a matching filmed moment in this cut.");
      if(alive.current)lab.edit({id:`cut-${post.id}-${latest.index}-${latest.at.replace(/\W/g,"")}`,name:post.title,url:latest.url,visuals:picked.map(v=>({...v,cutAt:latest.at,cutIndex:latest.index}))});
    } catch(e){if(alive.current)setBad(e instanceof Error?e.message:"The editor could not open.");}
    finally{pending.current=false;if(alive.current)setOpening(false);}
  }
  if(!uploadId || post.mode!=="cinematic")return null;
  const pendingCount=docs.filter(r=>["suggested","quoted","approved","making"].includes(String(r.status))).length;
  return <details className="visual-director"><summary>AI B-roll{results.length?" · "+results.length+" results":""}</summary>
    <div className="r-row"><a className="line-btn" href="#brain/spend">AI clips &amp; prices</a><button type="button" className="line-btn" disabled={loading || opening} onClick={()=>void reload()}>{loading?"Checking…":"Refresh"}</button></div>
    {pendingCount?<p className="meta">{pendingCount} waiting for price, approval or generation.</p>:null}
    {!loading&&!results.length?<p className="meta">No completed source-matched visuals to review yet.</p>:null}
    {results.length?<ul className="visual-options">{results.map(({r,v})=><ReviewCard key={v.token} r={r} result={v} refresh={()=>void reload()}/>)}</ul>:null}
    {placements.length && cut?.state==="done" && lab.edit && roomCaptionMap(cut.captionMap) ? <><p className="meta">Director matched {placements.length} reviewed {placements.length===1?"clip":"clips"} to the actual picture timing. Original audio stays, and captions are restored over full-frame B-roll. Review graphics before exporting.</p><button type="button" className="gold" disabled={opening||loading} onClick={()=>void openEditor()}>{opening?"Opening…":"Edit with reviewed B-roll"}</button></>:results.some(x=>x.v.reviewed)?<p className="meta">{placements.length && !roomCaptionMap(cut?.captionMap) ? "This cut has no verified timing and caption map. Open the reviewed clip to save and add manually." : "No matched moment in this cut yet. Open the reviewed clip to save it and add it manually; the Director won't guess a location."}</p>:null}
    {bad?<p role="alert">{bad}</p>:null}
  </details>;
}

