import test from "node:test";
import assert from "node:assert/strict";
import { directorMarks } from "../../app/src/lib/directorMarks.ts";
import { ticks } from "../../app/src/lib/editModel.ts";
const clip = (id:string,a:number,b:number) => ({id,in:ticks(a),out:ticks(b)});
const plan = [{type:"mono",at:1},{type:"punch-in",at:2},{type:"mono",at:4}];
test("split boundaries appear once, trimmed markers disappear",()=>{
  const points=directorMarks([clip("a",1,2),clip("b",2,4)],plan);
  assert.deepEqual(points.map(m=>m.at),[0,ticks(1)]);
});
test("planned edits follow reordered clips and simultaneous effects",()=>{
  const points=directorMarks([clip("b",2,4),clip("a",0,2)],plan,[{type:"flash",at:2,why:"beat"}]);
  assert.deepEqual(points.map(m=>[m.at,m.lane]),[[0,"Motion"],[0,"FX"],[ticks(3),"Motion"]]);
  assert.equal(points[1].reason,"beat");
});
test("missing and malformed markers are ignored",()=>{
  assert.deepEqual(directorMarks([clip("a",0,3)],[{type:"flash",at:-1},{type:"bad",at:2},{}]),[]);
});