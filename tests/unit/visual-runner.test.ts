import test from "node:test";
import assert from "node:assert/strict";
import { customPrompt } from "../../supabase/functions/_shared/performer.ts";
import { sourceVisualReady, visualRequestKey, visualQuotePatch, verifiedVisualQuote, visualApprovalPatch, visualClaimPatch, visualClaimToken, visualResultPatch, verifiedVisualResult, visualRetrySafe, visualReset, visualFailurePatch, type VisualDoc } from "../../supabase/functions/_shared/visualRunner.ts";
import { beatKey, reviewable, recommendPlacements } from "../../supabase/functions/_shared/visualPlacement.ts";
import { runVisualRequest,type VisualRunnerPorts } from "../../supabase/functions/_shared/visualRunnerAdapter.ts";
const t=Date.parse("2026-12-30T12:00:00Z"), stamp=(n=0)=>new Date(t+n).toISOString();
const make=():VisualDoc=>({id:"sample",roomPostId:"post",uploadId:"upload",beatIndex:0,beatKey:"beat",kind:"restyle",visualKind:"angle",status:"suggested",visualProtocol:1,visualAttempt:stamp(),ask:customPrompt("45 degree side view"),aspect:"9:16",startSeconds:2,duration:5,modelHint:"videoshop_camera_move",modelParamsHint:{mode:"angles",render:"edit",resolution:"720p"}});
const price=(r:VisualDoc)=>({version:1,requestKey:visualRequestKey(r),model:r.modelHint,sourceSha256:"a".repeat(64),mediaId:"media",quoteId:"quote",credits:35,at:stamp(1000),expiresAt:stamp(3600000)});
const quote=(r:VisualDoc)=>({...r,...visualQuotePatch(r,price(r),t+1000)});
const approve=(r:VisualDoc)=>({...r,...visualApprovalPatch(r,verifiedVisualQuote(r)!.token,stamp(2000))});
test("only a fresh explicit source-edit capability unlocks requests, not a heartbeat",()=>{
 const ready={ok:true,at:stamp(),sourceVisual:{protocol:1,ready:true,checkedAt:stamp()}};
 assert.equal(sourceVisualReady(ready,t),true);
 for(const h of [null,{ok:true,at:stamp()},{...ready,ok:false},{...ready,sourceVisual:{...ready.sourceVisual,protocol:2}},{...ready,sourceVisual:{...ready.sourceVisual,ready:false}},{...ready,sourceVisual:{...ready.sourceVisual,checkedAt:"unreadable"}}])assert.equal(sourceVisualReady(h,t),false);
 assert.equal(sourceVisualReady(ready,t-1),false);
 assert.equal(sourceVisualReady(ready,t+24*3600_000+1),false);
});
test("reject generic model, reference mode, changed upload, prompt or quality",()=>{
 const r=make(),q=price(r),quoted=quote(r);
 assert.ok(verifiedVisualQuote(quoted,t+1000));
 for(const patch of [{model:"seedance"},{modelHint:"seedance"},{modelParamsHint:{mode:"angles",render:"reference",resolution:"720p"}},{modelParamsHint:{mode:"angles",render:"edit",resolution:"1080p"}},{uploadId:"other"},{startSeconds:3},{ask:customPrompt("different")},{beatKey:"new"},{duration:8},{visualAttempt:stamp(3000)},{credits:1},{quoteAt:stamp(3000)}]) assert.equal(verifiedVisualQuote({...quoted,...patch},t+1000),null);
 assert.equal(visualQuotePatch(r,{...q,model:"auto"},t+1000),null);
 assert.equal(visualApprovalPatch(quoted,"wrong-token",stamp(2000)),null);
 assert.equal(visualApprovalPatch(quoted,verifiedVisualQuote(quoted)!.token,stamp(3600000)),null);
});
test("claim needs exact source and price no more than approved",()=>{
 const r=make(),a=approve(quote(r));
 const q=price(r);
 for(const patch of [{credits:36},{mediaId:"different"},{sourceSha256:"b".repeat(64)},{requestKey:"changed"},{expiresAt:stamp(2000)}])assert.equal(visualClaimPatch(a,{...q,...patch},"claim",stamp(3000)),null);
 assert.ok(visualClaimPatch(a,{...q,credits:30},"claim",stamp(3000)));
 assert.equal(visualClaimPatch(quote(r),q,"claim",stamp(3000)),null);
});
test("only exact matching probed source result unlocks editor; retry clears all receipts",()=>{
 const r=make(),a=approve(quote(r)),m={...a,...visualClaimPatch(a,price(r),"claim",stamp(3000))};
 const submitted={...m,visualSubmission:{claimToken:visualClaimToken(m),jobId:"job"}};
 const result={claimToken:visualClaimToken(m),jobId:"job",url:"https://example.test/clip.mp4",sha256:"b".repeat(64),chargedCredits:35,seconds:5,width:720,height:1280};
 for(const patch of [{claimToken:"other"},{chargedCredits:36},{seconds:6},{width:1280,height:720},{url:"http://example.test/video"}]) assert.equal(visualResultPatch(submitted,{...result,...patch}),null);
 const done={...submitted,...visualResultPatch(submitted,result)};assert.ok(verifiedVisualResult(done));assert.ok(visualRetrySafe(done));
 assert.equal(verifiedVisualResult({...done,result:{jobId:"other",url:result.url}}),null);
 assert.equal(verifiedVisualResult({...done,...visualReset(stamp(5000)),status:"suggested"}),null);
 assert.equal(visualRetrySafe({...m,status:"failed"}),false);
 const failed={...submitted,...visualFailurePatch(submitted,{claimToken:visualClaimToken(m),terminal:"provider_failed",jobId:"job",chargedCredits:0,checkedAt:stamp(4000)})};
 assert.ok(visualRetrySafe(failed));
});
function fake(initial=make()){
 let r:VisualDoc=initial, time=t+1000, submissions=0,quotes=0,uploads=0, lost=false, changed=false, mismatch=false;
 const p:VisualRunnerPorts={
  read:async()=>structuredClone(r),
  cas:async(before,patch)=>{if(JSON.stringify(before)!==JSON.stringify(r)||changed)return false;r={...r,...patch};return true;},
  sourceMatches:async()=>!mismatch,
  prepare:async()=>{uploads++;return{sha256:"a".repeat(64),mediaId:"media",seconds:5,uploadId:"upload",startSeconds:2}},
  sourceVerified:async()=>!mismatch,
  quote:async(r,mediaId)=>{quotes++;return{quoteId:"q"+quotes,credits:35,at:new Date(time).toISOString(),expiresAt:stamp(3600000),model:String(r.modelHint),params:r.modelParamsHint as VisualDoc,mediaId,prompt:String(r.ask),sourceSeconds:Number(r.duration)}},
  submit:async(_r,q,max)=>{assert.equal(q.mediaId,"media");assert.equal(max,35);submissions++;if(lost)throw new Error("response lost");return{jobId:"job"};},
  poll:async()=>({state:"done",url:"https://example.test/video",chargedCredits:35}),
  inspect:async()=>({url:"https://example.test/download",sha256:"b".repeat(64),seconds:5,width:720,height:1280}),
  now:()=>time,claimId:()=>"claim"
 };
 return {p,get r(){return r},set r(v){r=v},get submissions(){return submissions},get quotes(){return quotes},get uploads(){return uploads},lose:()=>{lost=true},change:()=>{changed=true},mismatch:()=>{mismatch=true},tick:()=>time+=1000};
}
test("offline end-to-end: quotes, owner tap, exactly one submission, poll, verified video",async()=>{
 const f=fake();assert.equal(await runVisualRequest("sample",f.p),"quoted");assert.equal(f.submissions,0);
 assert.equal(await runVisualRequest("sample",f.p),"blocked");assert.equal(f.quotes,1);
 f.tick();f.r=approve(f.r);f.tick();
 const outcomes=await Promise.all([runVisualRequest("sample",f.p),runVisualRequest("sample",f.p)]);
 assert.ok(outcomes.includes("claimed"));assert.equal(f.submissions,1);assert.equal(f.uploads,1);
 assert.equal(await runVisualRequest("sample",f.p),"done");assert.ok(verifiedVisualResult(f.r));assert.equal(f.submissions,1);
});
test("lost response stays in reconciliation; changed source or failed CAS never submits",async()=>{
 const f=fake();await runVisualRequest("sample",f.p);f.tick();f.r=approve(f.r);f.tick();f.lose();
 assert.equal(await runVisualRequest("sample",f.p),"reconcile");assert.equal(f.submissions,1);
 assert.equal(await runVisualRequest("sample",f.p),"reconcile");assert.equal(f.submissions,1);
 for(const mode of ["change","mismatch"] as const){const g=fake();await runVisualRequest("sample",g.p);g.tick();g.r=approve(g.r);g.tick();g[mode]();await runVisualRequest("sample",g.p);assert.equal(g.submissions,0);}
});

test("runner refuses mismatched provider quote and mismatched prepared interval",async()=>{
 const f=fake(),good=f.p.quote;f.p.quote=async(r,id)=>({...await good(r,id),model:"auto"});
 assert.equal(await runVisualRequest("sample",f.p),"changed");assert.equal(f.r.status,"suggested");assert.equal(f.submissions,0);
 const g=fake(),prep=g.p.prepare;g.p.prepare=async(r)=>({...await prep(r),startSeconds:99});
 assert.equal(await runVisualRequest("sample",g.p),"blocked");assert.equal(g.quotes,0);
});

test("geometry finding is bound to both files and blocks even an otherwise approved result",()=>{
 const shot={text:"Sample room",line:"Sample statement",spot:"Room",on:"camera"};
 const r={...make(),beatKey:beatKey(shot)},a=approve(quote(r)),m={...a,...visualClaimPatch(a,price(r),"claim",stamp(3000))};
 const submitted={...m,visualSubmission:{claimToken:visualClaimToken(m),jobId:"job"}};
 const finding={version:1,sourceSha256:"a".repeat(64),resultSha256:"b".repeat(64),verdict:"flat-transform",samples:5,matched:5};
 const result={claimToken:visualClaimToken(m),jobId:"job",url:"https://example.test/clip.mp4",sha256:"b".repeat(64),chargedCredits:35,seconds:5,width:720,height:1280};
 for(const patch of [{sourceSha256:"c".repeat(64)},{resultSha256:"d".repeat(64)},{matched:6},{samples:4},{verdict:"inconclusive"},{version:2}])
  assert.equal(visualResultPatch(submitted,{...result,angleScreen:{...finding,...patch}}),null);
 const held={...submitted,...visualResultPatch(submitted,{...result,angleScreen:finding})};
 const v=reviewable(held,"post","upload");assert.ok(v);assert.equal(v.angleScreen,"flat-transform");
 const checked={...held,visualReview:{token:v.token,quality:v.quality,at:stamp(4000)}};
 assert.equal(reviewable(checked,"post","upload")?.reviewed,false);
 const rows=[{beatIndex:0,beatKey:beatKey(shot),at:0,sourceStart:2,seconds:5}];
 assert.deepEqual(recommendPlacements([{...v,reviewed:true}],rows,[shot]),[]);
 const uncertain={...submitted,...visualResultPatch(submitted,{...result,angleScreen:{...finding,verdict:"inconclusive",matched:2}})};
 const u=reviewable(uncertain,"post","upload");assert.ok(u);assert.notEqual(u.token,v.token);assert.equal(u.reviewed,false);
 assert.equal(reviewable({...uncertain,visualReview:{token:u.token,quality:u.quality,at:stamp(4000)}},"post","upload")?.reviewed,true);
 assert.notEqual(verifiedVisualResult(held),verifiedVisualResult(uncertain));
 assert.equal(verifiedVisualResult({...held,visualReceipt:{...(held.visualReceipt as object),angleScreen:{...finding,resultSha256:"d".repeat(64)}}}),null);
});
test("existing runner adapter forwards exact excerpt identity to inspection, records hold without another paid submission",async()=>{
 const f=fake();
 await runVisualRequest("sample",f.p);f.tick();f.r=approve(f.r);f.tick();await runVisualRequest("sample",f.p);
 const inspect=f.p.inspect;
 f.p.inspect=async(job,url,source)=>{
  assert.deepEqual(source,{kind:"angle",sourceSha256:"a".repeat(64),mediaId:"media",uploadId:"upload",startSeconds:2,duration:5});
  return {...await inspect(job,url,source),angleScreen:{version:1,sourceSha256:source.sourceSha256,resultSha256:"b".repeat(64),verdict:"flat-transform",samples:5,matched:4}};
 };
 assert.equal(await runVisualRequest("sample",f.p),"done");
 assert.equal(reviewable(f.r,"post","upload")?.angleScreen,"flat-transform");
 assert.equal(await runVisualRequest("sample",f.p),"blocked");
 assert.equal(f.submissions,1);
});
