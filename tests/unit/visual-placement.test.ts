import test from "node:test";
import assert from "node:assert/strict";
import {beatKey, visualRows, reviewable,recommendPlacements,type VisualPlacement} from "../../supabase/functions/_shared/visualPlacement.ts";
import {createDoc,history,commit,undo,ticks,split,validate,totalLen,type EditDoc} from "../../app/src/lib/editModel.ts";
import {insertVisuals,type LocalVisual} from "../../app/src/lib/visualInsert.ts";
const shot={text:"Room from window",line:"Make a plan",spot:"Room",on:"camera"};
const quote={id:"req",roomPostId:"sample-post",uploadId:"sample-upload",kind:"restyle",visualKind:"cleanup",status:"done",beatIndex:0,beatKey:beatKey(shot),startSeconds:5,duration:5,ask:"Cosmetic edit",model:"videoshop_edit",quoteAt:"2026-12-30T00:00:00Z",approvedAt:"2026-12-30T00:01:00Z",credits:5,approvedCredits:5,result:{jobId:"job",url:"https://example.test/result.mp4"}};
const review=(d:Record<string,unknown>)=>{const v=reviewable(d,"sample-post","sample-upload");assert.ok(v);return {...d,visualReview:{token:v.token,at:"2026-12-30T00:02:00Z"}};};
const reviewed=review(quote), rows=visualRows([{start:0,end:2,picture:-1},{start:10,end:15,picture:6,shot:1}],[shot]);
test("completed quote is not itself a visual approval",()=>{
 const v=reviewable(quote,"sample-post","sample-upload");assert.ok(v);assert.equal(v.reviewed,false);
 assert.deepEqual(recommendPlacements([v],rows,[shot]),[]);
 assert.equal(reviewable(reviewed,"sample-post","sample-upload")?.reviewed,true);
});
test("stale or foreign jobs and invalid ranges fail closed",()=>{
 for(const patch of [{status:"making"},{uploadId:"new"},{roomPostId:"other"},{beatKey:""},{startSeconds:-1},{duration:Infinity},{approvedCredits:4},{model:""},{result:{jobId:"job",url:"http://example.test/x"}}])assert.equal(reviewable({...reviewed,...patch},"sample-post","sample-upload"),null);
 for(const patch of [{ask:"changed"},{beatIndex:1},{result:{jobId:"next",url:"https://example.test/result.mp4"}},{result:{jobId:"job",url:"https://example.test/other.mp4"}}])assert.equal(reviewable({...reviewed,...patch},"sample-post","sample-upload")?.reviewed,false);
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
const asset=():LocalVisual=>({...recommendPlacements([reviewable(reviewed,"sample-post","sample-upload")!],rows,[shot])[0],media:"sample-local",mediaSeconds:5});
test("B-roll insertion retains original audio, clock, and supports undo",()=>{
 const d=draft(),v=asset(),r=insertVisuals(d,[v]);assert.ok("doc" in r.result);
 const next=r.result.doc;assert.equal(next.clips,d.clips);assert.equal(next.base,d.base);assert.equal(totalLen(next),totalLen(d));assert.deepEqual(validate(next),[]);
 const l=next.layers?.[0];assert.equal(l?.kind,"broll");assert.equal(l?.start,ticks(2));assert.equal(l?.end,ticks(6));assert.equal(l?.mediaIn,ticks(1));assert.equal(l?.gain,undefined);
 assert.deepEqual(undo(commit(history(d),r.result).h).present,d);
 assert.ok("error" in insertVisuals(next,[v]).result);
});
test("no placement on shortened, locked, overlapping or too-short media",()=>{
 const d=draft(), v=asset(), splitResult=split(d,ticks(4));assert.ok("doc" in splitResult);
 assert.ok("error" in insertVisuals(splitResult.doc,[v]).result);
 assert.ok("error" in insertVisuals({...d,clips:[{...d.clips[0],locked:true}]},[v]).result);
 assert.ok("error" in insertVisuals(d,[{...v,mediaSeconds:3}]).result);
 const first=insertVisuals(d,[v]);assert.ok("doc" in first.result);
 assert.ok("error" in insertVisuals(first.result.doc,[{...v,id:"other"}]).result);
});
