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
