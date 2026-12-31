import test from "node:test";
import assert from "node:assert/strict";
import { clipSources, uploadedSources, jobColor, needsConversion, gradeForJob } from "../../supabase/functions/_shared/clipProfiles.ts";
import { cleanWork, modeOf } from "../../supabase/functions/_shared/room.ts";

test("profiles remain aligned by source order; invalid or mismatched lists reset safely", () => {
  const s = clipSources(3, [{name:"DJI_2.mp4", profile:"dlogm"},{name:"iPhone.mov",profile:"hlg"},{name:"broll.mp4",profile:"rec709"}]);
  assert.deepEqual(s.map(x=>x.profile),["dlogm","hlg","rec709"]);
  assert.deepEqual(clipSources(2, s).map(x=>x.profile), ["auto","auto"]);
  assert.equal(clipSources(1,[{name:"clip",profile:"unknown"}])[0].profile,"auto");
});
test("resume keeps only the same upload and position; replacement Never inherits its profile", () => {
  const old = {id:"old",n:2,sources:clipSources(2,[{name:"a",profile:"dlogm"},{name:"b",profile:"pq"}])};
  assert.deepEqual(uploadedSources(["a","b"],old,"old"),old.sources);
  assert.deepEqual(uploadedSources(["a","b"],old,"new").map(x=>x.profile),["auto","auto"]);
  assert.deepEqual(uploadedSources(["b","a"],old,"old").map(x=>x.profile),["auto","auto"]);
});
test("shared project cleaner preserves optional sources and older records", () => {
  const mode=modeOf("cinematic");
  assert.deepEqual(cleanWork({clips:{id:"legacy",n:2}},mode).clips,{id:"legacy",n:2});
  const sources=clipSources(2,[{name:"camera",profile:"dlogm"},{name:"generated",profile:"rec709"}]);
  assert.deepEqual(cleanWork({clips:{id:"v",n:2,sources}},mode).clips,{id:"v",n:2,sources});
});
test("manual log requires a matching camera conversion or a log-specific look, even if default camera is normal",()=>{
  assert.ok(needsConversion(jobColor({profile:"normal"},null,"",["dlogm","rec709"])));
  assert.ok(!needsConversion(jobColor({profile:"normal",lut:"camera"},{log:false},"look",["dlogm"])));
  assert.ok(!needsConversion(jobColor({profile:"dlogm"},{log:true},"look",["dlogm"])));
  assert.ok(!needsConversion(jobColor({},null,"",["auto","hlg","pq"])));
});
test("room jobs use their own frozen grade rather than the mutable video grade",()=>{
  const one=jobColor({lut:"cam"},null,"",["dlogm","rec709"]), two=jobColor({lut:"cam"},null,"",["rec709","dlogm"]);
  const latest={by:"room-color",parts:[two]}, legacy={by:"other",parts:[{}]};
  assert.deepEqual(gradeForJob({room:"p",clipColor:one},latest),{by:"room-color",parts:[one]});
  assert.notDeepEqual(gradeForJob({room:"p",clipColor:one},latest),latest);
  assert.equal(gradeForJob({room:"p"},latest),null);
  assert.equal(gradeForJob({},legacy),legacy);
});
test("balance opt-out is saved for the same clip only and frozen in new job snapshots", () => {
  const sources=clipSources(2,[{name:"graded",profile:"rec709",balance:false},{name:"camera",profile:"dlogm",balance:true}]);
  assert.equal(sources[0].balance,false);
  assert.equal(sources[1].balance,undefined);
  const prior={id:"v",n:2,sources};
  assert.equal(uploadedSources(["graded","camera"],prior,"v")[0].balance,false);
  assert.equal(uploadedSources(["graded","camera"],prior,"new")[0].balance,undefined);
  assert.equal(cleanWork({clips:prior},modeOf("cinematic")).clips?.sources?.[0].balance,false);
  const on=jobColor({},null,"",["rec709","dlogm"],[true,true]);
  const off=jobColor({},null,"",["rec709","dlogm"],[false,true]);
  assert.deepEqual(off.balance,[false,true]);
  assert.notDeepEqual(gradeForJob({room:"p",clipColor:on},null),gradeForJob({room:"p",clipColor:off},null));
  assert.equal(jobColor({},null,"",["rec709"]).balance,undefined);
});

test("30-clip upload, retry, and replacement preserve exact part identity and previous balance", async () => {
  const { appendedSources, MAX_SOURCE_CLIPS } = await import("../../supabase/functions/_shared/clipProfiles.ts");
  const { MOST_CLIPS } = await import("../../supabase/functions/_shared/cut.ts");
  const { gradeSourcePaths } = await import("../../supabase/functions/_shared/gradeSources.ts");
  const { cleanColorReport } = await import("../../supabase/functions/_shared/colorReport.ts");
  assert.equal(MOST_CLIPS, MAX_SOURCE_CLIPS);
  const id = "v", paths = Array.from({length:MOST_CLIPS},(_,i)=>`incoming/v/part-${String(i).padStart(16,"0")}.mp4`);
  const first = appendedSources(paths.slice(0,2),paths.slice(0,2),["same","same"],undefined,id).sources;
  first[0].profile="dlogm";first[0].balance=false;first[1].profile="rec709";
  const prior={id,n:2,sources:first};
  const joined=appendedSources(paths,paths.slice(2),paths.slice(2).map((_,i)=>`new ${i}`),prior,id);
  assert.equal(joined.sources.length,30); assert.deepEqual(joined.sources.slice(0,2),first);
  assert.equal(joined.previous[0],0);assert.equal(joined.previous[2],-1);
  assert.ok(joined.sources.slice(2).every(s=>s.profile==="auto"));
  const saved=cleanWork({clips:{id,n:30,secs:300,sources:joined.sources}},modeOf("cinematic")).clips!;
  assert.deepEqual(saved.sources,joined.sources);assert.equal(saved.secs,300);
  assert.deepEqual(appendedSources(paths,paths.slice(2),paths.slice(2).map((_,i)=>`new ${i}`),saved,id).sources,joined.sources);
  assert.ok(appendedSources(paths,paths,paths.map(()=>""),prior,"other").sources.every(s=>s.profile==="auto"&&s.balance!==false));
  const logs=paths.map(()=> "dlogm" as const);
  assert.equal(gradeSourcePaths(id,paths,logs,paths.map((_,i)=>i))?.length,30);
  const snap=jobColor({lut:"cam"},null,"",logs,paths.map(()=>true));
  const report={version:1,clips:paths.map((_,index)=>({index,profile:"dlogm",reason:"manual override",conversion:"camera",look:"none",balance:"off",ev:0,gains:[1,1,1],at:1,before:"",after:""}))};
  assert.equal(cleanColorReport(report,snap)?.clips.length,30);
  assert.equal(gradeSourcePaths(id,[...paths,paths[0]],logs, [0]),null);
});
