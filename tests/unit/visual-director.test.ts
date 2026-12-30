import test from "node:test";
import assert from "node:assert/strict";
import { chooseVisual, visualChoices, visualDirection, visualRequest, validRange } from "../../app/src/vault/visualDirector.ts";
import { validPrompt } from "../../supabase/functions/_shared/performer.ts";
import { cleanWork, modeOf, type Shot } from "../../supabase/functions/_shared/room.ts";
const shot: Shot = {text:"Living room couch",line:"Keep the space tidy",on:"broll",spot:"Living room",how:"",screen:""};
const source = {postId:"sample-project",uploadId:"sample-upload",title:"Sample",beat:0,beatKey:"sample-beat",kind:"cleanup" as const,prompt:visualDirection("cleanup"),start:1,duration:5,total:10,at:"2026-12-29T00:00:00Z"};
test("always three different recommendations and no invented asset",()=>{
  for (const beat of [shot,{...shot,text:"Write a checklist at the desk"},{...shot,text:"Walk through the door"},{...shot,text:"Speak to camera",on:"camera" as const}]) {
    for (const has of [false,true]) { const choices=visualChoices(beat,[],has);assert.equal(choices.length,3);assert.equal(new Set(choices.map(x=>x.id)).size,3);assert.ok(choices.every(x=>!x.clip));assert.equal(choices[0].kind,has?"reframe":"film"); }
  }
});
test("real library tag match takes first place, no fabricated preview",()=>{
  const choices=visualChoices(shot,[{id:"sample",name:"Couch in living room",words:"room couch",seconds:8}],true);
  assert.equal(choices[0].kind,"library");assert.match(choices[0].why,/Not inspected/);assert.equal(choices.length,3);
  assert.equal(chooseVisual(shot,choices[0]).clip?.id,"sample");
});
test("angle plan persists in the proper shot field, preserves words and locks",()=>{
  const option=visualChoices(shot,[],true)[0], chosen=chooseVisual(shot,option);
  assert.equal(chosen.line,shot.line);assert.equal(chosen.shoot,option.angle);assert.equal(chosen.done,undefined);
  assert.equal(cleanWork({shots:[chosen]},modeOf("cinematic")).shots[0].shoot,option.angle);
  const locked={...shot,locked:true};assert.equal(chooseVisual(locked,option),locked);
  assert.equal(chooseVisual(shot,visualChoices(shot,[],true)[2]),shot);
});
test("source-based edits create only a quote, never credits or fake video card",()=>{
  for (const kind of ["angle","cleanup"] as const) {
    const req=visualRequest({...source,kind,prompt:visualDirection(kind)});
    assert.ok(req);assert.equal(req.status,"suggested");assert.equal(req.kind,"restyle");assert.equal(req.uploadId,source.uploadId);assert.equal(req.roomPostId,source.postId);assert.equal(req.visualProtocol,1);assert.equal(req.modelParamsHint.resolution,"720p");assert.ok(validPrompt(req.ask));
    assert.equal("approvedCredits" in req,false);assert.equal("videoId" in req,false);
    assert.match(req.ask,/original performer/);
  }
  assert.match(visualDirection("cleanup"),/same architecture/);
 assert.match(visualDirection("angle"),/moving the camera horizontally/);
 assert.match(visualDirection("angle"),/horizon level/);
 assert.match(visualDirection("angle","Use a wide corner shot"),/Never simply rotate, roll, tilt, crop, zoom or mirror/);
});
test("no source, invalid interval or prompt cannot queue",()=>{
  for(const patch of [{uploadId:""},{postId:""},{start:-1},{start:6},{start:NaN},{total:Infinity},{duration:3},{beat:-1},{prompt:""}]) assert.equal(visualRequest({...source,...patch}),null);
  assert.equal(validRange(5,5,10),true);
});

