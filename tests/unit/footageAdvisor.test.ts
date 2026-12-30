import test from "node:test";
import assert from "node:assert/strict";
import { build, manualGrade, blankGrade, paint } from "../../app/src/room/color.ts";
import { footageFit,type SampleFrame } from "../../app/src/room/footageAdvisor.ts";
import { measureGrade,recommendGrades } from "../../app/src/room/gradeAdvisor.ts";
const identity=build((r,g,b)=>[r,g,b]);
const make=(index:number,rgb:number[][]):SampleFrame=>{
  const data=new Uint8ClampedArray(16*16*4);
  for(let i=0;i<256;i++)data.set([...rgb[i%rgb.length],255],i*4);
  return {index,width:16,height:16,data};
};
const warm=make(0,[[188,114,78],[162,100,61],[125,75,43],[93,92,91]]);
const normal=make(1,[[105,106,107],[145,145,145],[173,173,173]]);
test("identity preserves actual samples and ignores preexisting black bars",()=>{
  const f=footageFit(identity,[warm,normal,make(2,[[0,0,0]])])!;
  assert.equal(f.tested,2);assert.equal(f.clipping,0);assert.ok(f.penalty<1e-5);assert.equal(f.unsafe,false);
});
test("source-specific clipping disqualifies a look even if patches passed",()=>{
  const clipBright=build((r,g,b)=>[r>.69&&g>.39&&g<.49&&b<.37?1:r,g,b]);
  const fit=footageFit(clipBright,[warm,normal])!;
  assert.ok(fit.clipping>.12);assert.equal(fit.unsafe,true);
  const traits=measureGrade(clipBright);assert.ok(traits);
  const candidates=[{id:"bad",name:"Bright",log:false,traits,footage:fit},{id:"safe",name:"Safe",log:false,traits:measureGrade(identity),footage:footageFit(identity,[warm,normal])}];
  assert.deepEqual(recommendGrades(candidates,"natural").map(x=>x.id),["safe"]);
});
test("warm midtone hue shifts are measured, not face recognition; monochrome intentionally bypasses hue penalty",()=>{
  const swap=build((r,g,b)=>[b,g,r]);
  assert.ok(footageFit(swap,[warm])!.warmShift>.33);
  assert.equal(footageFit(swap,[warm])!.unsafe,true);
  const mono=manualGrade({...blankGrade(),saturation:-1}).table;
  assert.equal(footageFit(mono,[warm],true)!.warmShift,0);
});
test("no fabricated score for empty/all-black or damaged data",()=>{
  assert.equal(footageFit(identity,[]),null);
  assert.equal(footageFit(identity,[make(0,[[0,0,0]])]),null);
  assert.equal(footageFit(new Float32Array(3),[warm]),null);
});

import { gradeSourcePaths } from "../../supabase/functions/_shared/gradeSources.ts";
test("signed source preview selection is ordered and rejects unknown profiles, other uploads and graded copies",()=>{
  const v="v",paths=["incoming/v/part-01.mp4","incoming/v/part-02.mov","incoming/v/part-03.mp4"];
  assert.deepEqual(gradeSourcePaths(v,paths,["dlogm","rec709","auto"],[1,0,1]),[{index:1,path:paths[1]},{index:0,path:paths[0]}]);
  assert.equal(gradeSourcePaths(v,paths,["rec709","rec709","auto"],[2]),null);
  assert.equal(gradeSourcePaths(v,paths,["rec709","rec709","hlg"],[2]),null);
  assert.equal(gradeSourcePaths(v,["incoming/other/source.mp4"],["rec709"],[0]),null);
  assert.equal(gradeSourcePaths(v,["incoming/v/graded-xx.mp4"],["rec709"],[0]),null);
  assert.equal(gradeSourcePaths(v,["incoming/v/../other/source.mp4"],["rec709"],[0]),null);
  assert.equal(gradeSourcePaths(v,paths,["rec709","rec709","rec709"],[-1]),null);
});

test("combined look applies to raw log once, measured against already normalized reference",()=>{
  const camera=build((r,g,b)=>[r,g,b].map(v=>(v-.14)/.62));
  const raw=make(0,[[135,101,83],[126,96,72],[113,84,63],[98,98,98]]);
  const display={...raw,data:new Uint8ClampedArray(raw.data)};
  paint(display.data,[camera]);
  const once=footageFit(camera,[display],false,[raw])!;
  assert.ok(once.penalty<.006);
  assert.equal(once.unsafe,false);
  assert.ok(footageFit(camera,[display])!.penalty>once.penalty);
  assert.equal(footageFit(camera,[display],false,[]),null);
  assert.equal(footageFit(camera,[display],false,[{...raw,index:1}]),null);
  const bad=build((r,g,b)=>[1,g,b]);
  assert.equal(footageFit(bad,[display],false,[raw])!.unsafe,true);
});
