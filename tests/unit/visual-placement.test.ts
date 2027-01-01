import {customPrompt} from "../../supabase/functions/_shared/performer.ts";
import {visualRequestKey, visualQuotePatch, visualApprovalPatch, verifiedVisualQuote, visualClaimPatch, visualClaimToken, visualResultPatch} from "../../supabase/functions/_shared/visualRunner.ts";
import {captionAt} from "../../app/src/lib/captionProtection.ts";
import {roomCaptionMap} from "../../supabase/functions/_shared/roomCaptions.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {beatKey, visualRows, reviewable,recommendPlacements,type VisualPlacement} from "../../supabase/functions/_shared/visualPlacement.ts";
import {createDoc,history,commit,undo,redo,ticks,split,validate,totalLen,type EditDoc} from "../../app/src/lib/editModel.ts";
import {insertVisuals,canPlaceVisuals,currentVisual,verifiedVisualBytes,type LocalVisual} from "../../app/src/lib/visualInsert.ts";
const shot={text:"Room from window",line:"Make a plan",spot:"Room",on:"camera"};
const base={id:"req",roomPostId:"sample-post",uploadId:"sample-upload",kind:"restyle",visualKind:"cleanup",status:"suggested",beatIndex:0,beatKey:beatKey(shot),startSeconds:5,duration:5,ask:customPrompt("Cosmetic edit"),aspect:"9:16",visualProtocol:1,visualAttempt:"2026-12-30T00:00:00Z",modelHint:"videoshop_edit",modelParamsHint:{resolution:"720p"}};
const price={version:1,requestKey:visualRequestKey(base)!,model:"videoshop_edit",sourceSha256:"a".repeat(64),mediaId:"sample-media",quoteId:"sample-price",credits:5,at:"2026-12-30T00:00:00Z",expiresAt:"2026-12-30T01:00:00Z"};
const quoted={...base,...visualQuotePatch(base,price,Date.parse(price.at))};
const approved={...quoted,...visualApprovalPatch(quoted,verifiedVisualQuote(quoted)!.token,"2026-12-30T00:01:00Z")};
const claimed={...approved,...visualClaimPatch(approved,price,"claim","2026-12-30T00:01:01Z")};
const submitted={...claimed,visualSubmission:{claimToken:visualClaimToken(claimed),jobId:"job"}};
const quote={...submitted,...visualResultPatch(submitted,{claimToken:visualClaimToken(submitted),jobId:"job",url:"https://example.test/result.mp4",sha256:"b".repeat(64),chargedCredits:5,seconds:5,width:720,height:1280})};
const review=(d:Record<string,unknown>)=>{const v=reviewable(d,"sample-post","sample-upload");assert.ok(v);return {...d,visualReview:{token:v.token,quality:v.quality,at:"2026-12-30T00:02:00Z"}};};
const reviewed=review(quote), rows=visualRows([{start:0,end:2,picture:-1},{start:10,end:15,picture:6,shot:1}],[shot]);
test("completed quote is not itself a visual approval",()=>{
 const v=reviewable(quote,"sample-post","sample-upload");assert.ok(v);assert.equal(v.reviewed,false);
 assert.deepEqual(recommendPlacements([v],rows,[shot]),[]);
 assert.equal(reviewable(reviewed,"sample-post","sample-upload")?.reviewed,true);
 assert.equal(reviewable({...reviewed,visualReview:{...reviewed.visualReview,quality:"real-viewpoint"}},"sample-post","sample-upload")?.reviewed,false);
 assert.equal(reviewable({...reviewed,visualReview:{token:v.token,at:"2026-12-30T00:02:00Z"}},"sample-post","sample-upload")?.reviewed,false);
});
test("stale or foreign jobs and invalid ranges fail closed",()=>{
 for(const patch of [{status:"making"},{uploadId:"new"},{roomPostId:"other"},{beatKey:""},{startSeconds:-1},{duration:Infinity},{approvedCredits:4},{model:""},{result:{jobId:"job",url:"http://example.test/x"}}])assert.equal(reviewable({...reviewed,...patch},"sample-post","sample-upload"),null);
 for(const patch of [{ask:"changed"},{beatIndex:1},{result:{jobId:"next",url:"https://example.test/result.mp4"}},{result:{jobId:"job",url:"https://example.test/other.mp4"}}])assert.equal(reviewable({...reviewed,...patch},"sample-post","sample-upload"),null);
});
test("picture offset, not script estimate, gives exact placement",()=>{
 const p=recommendPlacements([reviewable(reviewed,"sample-post","sample-upload")!],rows,[shot]);
 assert.equal(p.length,1);assert.equal(p[0].at,2);assert.equal(p[0].offset,1);assert.equal(p[0].seconds,4);
 assert.deepEqual(recommendPlacements([reviewable(reviewed,"sample-post","sample-upload")!],rows,[{...shot,locked:true}]),[]);
 assert.deepEqual(recommendPlacements([reviewable(reviewed,"sample-post","sample-upload")!],rows,[{...shot,line:"different"}]),[]);
 assert.deepEqual(recommendPlacements([reviewable(reviewed,"sample-post","sample-upload")!],visualRows([{start:20,end:24,picture:-1,shot:1}],[shot]),[shot]),[]);
});
test("one strongest nonoverlapping shot per beat",()=>{
 const v=reviewable(reviewed,"sample-post","sample-upload")!;
 const p=recommendPlacements([v,{...v,id:"another"}],[...rows,{...rows[0],at:7,sourceStart:5,seconds:2}],[shot]);
 assert.equal(p.length,1);assert.equal(p[0].seconds,4);
});
const draft=()=>createDoc({videoId:"sample",versionIndex:0,renderId:"cut",base:{kind:"source",url:"https://example.test/cut.mp4",duration:ticks(10),fps:30,label:"sample"}});
const map={version:1,duration:10,cues:[{start:2,end:4,text:"Real words"},{start:5,end:6,text:"Next words"}]};
const asset=():LocalVisual=>({...recommendPlacements([reviewable(reviewed,"sample-post","sample-upload")!],rows,[shot])[0],media:"sample-local",mediaSeconds:5});
test("B-roll insertion retains original audio, clock, and supports undo",()=>{
 const d=draft(),v=asset(),r=insertVisuals(d,[v],map);assert.ok("doc" in r.result);
 const next=r.result.doc;assert.equal(next.clips,d.clips);assert.equal(next.base,d.base);assert.equal(totalLen(next),totalLen(d));assert.deepEqual(validate(next),[]);
 const l=next.layers?.[0];assert.equal(l?.kind,"broll");assert.equal(l?.start,ticks(2));assert.equal(l?.end,ticks(6));assert.equal(l?.mediaIn,ticks(1));assert.equal(l?.gain,undefined);
 assert.deepEqual(undo(commit(history(d),r.result).h).present,d);
 assert.ok("error" in insertVisuals(next,[v],map).result);
});
test("no placement on shortened, locked, overlapping or too-short media",()=>{
 const d=draft(), v=asset(), splitResult=split(d,ticks(4));assert.ok("doc" in splitResult);
 assert.ok("error" in insertVisuals(splitResult.doc,[v],map).result);
 assert.ok("error" in insertVisuals({...d,clips:[{...d.clips[0],locked:true}]},[v],map).result);
 assert.ok("error" in insertVisuals(d,[{...v,mediaSeconds:3}],map).result);
 const first=insertVisuals(d,[v],map);assert.ok("doc" in first.result);
 assert.ok("error" in insertVisuals(first.result.doc,[{...v,id:"other"}],map).result);
});


test("restores captions only where actual B-roll covers the base",()=>{
 const r=insertVisuals(draft(),[asset()],map);assert.ok("doc" in r.result);
 const d=r.result.doc;assert.equal(captionAt(d,ticks(3),false),null);
 assert.equal(captionAt(d,ticks(3),true)?.text,"Real words");
 assert.equal(captionAt(d,ticks(4.5),true),null);
 assert.equal(captionAt(d,ticks(5.5),true)?.text,"Next words");
 const authored={...d,capStyle:{size:1,anchor:.72,bg:true,emphasis:"#fff",lines:2 as const},captions:[{id:"manual",start:ticks(2),end:ticks(4),text:"My wording"}]};
 assert.equal(captionAt(authored,ticks(3),true)?.text,"My wording");
 assert.equal(captionAt(authored,ticks(3),false)?.text,"My wording");
 assert.equal(captionAt({...d,extra:{}},ticks(3),true),null);
});
test("missing, mismatched, overlapping and stale caption reports fail closed",()=>{
 for(const report of [undefined,null,{...map,duration:7},{...map,cues:[...map.cues,{start:5,end:7,text:"overlap"}]},{...map,version:2}])assert.ok("error" in insertVisuals(draft(),[asset()],report).result);
 assert.ok(roomCaptionMap({...map,cues:[]}));
 assert.equal(roomCaptionMap({...map,cues:[{start:1,end:11,text:"Outside"}]}),null);
 assert.ok("doc" in insertVisuals(draft(),[asset()],{...map,cues:[]}).result);
});

test("confirmed placement is bound to latest review, URL, source and frozen cut timing",()=>{
 const v=asset();
 assert.equal(currentVisual(v,reviewed,rows,[shot])?.sha256,"b".repeat(64));
 const fallback={...rows[0],at:7,sourceStart:5,seconds:2};
 const p=recommendPlacements([reviewable(reviewed,"sample-post","sample-upload")!],[fallback],[shot])[0];
 assert.ok(currentVisual(p,reviewed,[...rows,fallback],[shot]));
 assert.equal(currentVisual(v,{...reviewed,visualReview:null},rows,[shot]),null);
 assert.equal(currentVisual(v,reviewed,[{...rows[0],at:3}],[shot]),null);
 assert.equal(currentVisual(v,reviewed,rows,[{...shot,locked:true}]),null);
 for(const patch of [{url:"https://example.test/replaced.mp4"},{at:1},{seconds:3},{offset:0},{jobId:"another"},{token:"old"}])
  assert.equal(currentVisual({...v,...patch},reviewed,rows,[shot]),null);
});
test("downloaded bytes must match exact approved receipt even at the same URL",async()=>{
 const bytes=new TextEncoder().encode("sample video bytes");
 const hex=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
 assert.equal(await verifiedVisualBytes(new Blob([bytes],{type:"video/mp4"}),hex),true);
 assert.equal(await verifiedVisualBytes(new Blob([bytes],{type:"application/octet-stream"}),hex),true);
 assert.equal(await verifiedVisualBytes(new Blob(["different bytes"],{type:"video/mp4"}),hex),false);
 assert.equal(await verifiedVisualBytes(new Blob([bytes],{type:"text/html"}),hex),false);
 assert.equal(await verifiedVisualBytes(new Blob([]),hex),false);
 assert.equal(await verifiedVisualBytes(new Blob([bytes],{type:"video/mp4"}),"invalid"),false);
});
test("placement is capped at three and one Undo/Redo restores the whole batch",()=>{
 const d=draft(),v=asset();
 const picks=Array.from({length:4},(_,i)=>({...v,id:"candidate-"+i,media:"local-"+i,beatIndex:i,at:i*2,offset:0,seconds:2,mediaSeconds:5}));
 const r=insertVisuals(d,picks,map);assert.ok("doc" in r.result);
 assert.equal(r.used.length,3);assert.equal(r.result.doc.layers?.length,3);
 const h=commit(history(d),r.result).h, previous=undo(h);
 assert.deepEqual(previous.present,d);assert.deepEqual(redo(previous).present,r.result.doc);
});
test("a music-length master cannot change the original cut clock for automatic B-roll",()=>{
 const d=draft();
 const altered={...d,layers:[{id:"song",kind:"music" as const,media:"song-local",start:0,end:ticks(8),master:true}]};
 assert.equal(totalLen(altered),ticks(8));
 assert.equal(canPlaceVisuals(altered),false);
 assert.ok("error" in insertVisuals(altered,[asset()],map).result);
});
