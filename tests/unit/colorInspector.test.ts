import test from "node:test";
import assert from "node:assert/strict";
import { cleanColorReport, matchingReport } from "../../supabase/functions/_shared/colorReport.ts";
import { jobColor } from "../../supabase/functions/_shared/clipProfiles.ts";
import { scopePoints } from "../../app/src/room/colorScopes.ts";

const color=jobColor({lut:"cam"}, {log:false},"look",["dlogm","rec709"],[true,false]);
const clip={index:0,profile:"dlogm",reason:"manual override",conversion:"camera",look:"creative",balance:"applied",ev:.2,gains:[.98,1,1.02],at:.4,before:"/9j/AAAA",after:"/9j/BBBB"};
const second={...clip,index:1,profile:"rec709",conversion:"none",balance:"off",ev:0,gains:[1,1,1]};
const report={version:1,clips:[clip,second]};
test("report is bounded, ordered and compatible with frozen source choices",()=>{
  assert.deepEqual(cleanColorReport(report,color),report);
  const invalid=[{...report,clips:[second,clip]},{...report,clips:[clip]},{...report,clips:[{...clip,before:"https://example.test"},second]},{...report,clips:[{...clip,ev:200},second]},{...report,clips:[{...clip,profile:"rec709"},second]},{...report,clips:[{...clip,after:"/9j/"+"A".repeat(24000)},second]}];
  for(const bad of invalid) assert.equal(cleanColorReport(bad,color),null);
  assert.equal(cleanColorReport(report,{...color,inspector:undefined}),null);
});
test("cached evidence is only for same room and exact frozen color choices",()=>{
  const own={room:"p",clipColor:color}, sibling={plan_snapshot:{...own,colorReport:report}};
  assert.deepEqual(matchingReport(own,[sibling]),report);
  assert.equal(matchingReport({...own,room:"other"},[sibling]),null);
  assert.equal(matchingReport({...own,clipColor:{...color,balance:[false,true]}},[sibling]),null);
  assert.equal(matchingReport({...own,clipColor:{...color,look:"different"}},[sibling]),null);
  assert.deepEqual(matchingReport({...own,colorReport:report},[]),report);
});
test("real sample pixels generate waveform, parade and vectorscope traces",()=>{
  const px=new Uint8ClampedArray([0,0,0,255,255,255,255,255,255,0,0,255]);
  const wave=scopePoints(px,3,1,"waveform");
  assert.deepEqual(wave.slice(0,2),[{x:0,y:1,channel:3},{x:.5,y:0,channel:3}]);
  assert.ok(Math.abs(wave[2].y-.7874)<1e-8);
  const parade=scopePoints(px,3,1,"parade");
  assert.equal(parade.length,9); assert.equal(parade[6].y,0);assert.equal(parade[7].y,1);
  const vector=scopePoints(px,3,1,"vectorscope"); assert.deepEqual(vector.slice(0,2),[{x:.5,y:.5,channel:3},{x:.5,y:.5,channel:3}]);
  assert.ok(vector[2].y<.01); assert.ok(vector[2].x<.5);
  assert.deepEqual(scopePoints(px,2,1,"waveform"),[]);
});
