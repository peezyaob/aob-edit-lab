// The Editor's finished video on a project page, when the AI Director's versions failed or were never made.
// Run: LAB_PORT=5199 node tests/browser/finished-edit.mjs [folder for screenshots]
import { out, open, vid, plan, LINK, ok, failed, b, dock, part } from "./lab.mjs";
const all=["a","b","c"].map((x,i)=>({id:"r"+i,version_index:i,version_name:plan.versions[i].name,status:"failed",error:"Canceled."}));
const docs=[vid("video-one1","Birthday vlog",{source:"personal",stage:"review",turn:"you",directorStatus:"ready",directorPlan:plan,link:LINK+"a.mp4"}),
 vid("video-two2","Ju rain",{source:"personal",stage:"review",turn:"editor",engineId:"e1",upload:undefined,link:LINK+"b.mp4"})];
for (const [w,h] of [[390,844],[1440,900]]) for (const t of ["Birthday vlog","Ju rain"]) {
  const x=await open(w,h,{docs,answer:a=>a.action==="render-status"?{ok:true,renders:all}:undefined}),p=x.p; await dock(p,"Projects"); await part(p,"Videos");
  if(t==="Ju rain"){ const d=p.getByText(/Completed/).first(); await d.click().catch(()=>{}); }
  await p.getByText(t).first().click(); await p.waitForSelector(".finished-edit video"); await p.waitForTimeout(900);
  const head=await p.locator(".review-head").textContent(), body=await p.locator(".review").innerText();
  ok(w+" "+t+" header",/Edit finished|Edit ready/.test(head)&&!/Didn't render|Waiting for footage/.test(head),head); ok(w+" plays",await p.locator(".finished-edit video").evaluate(v=>v.readyState>=1&&v.videoWidth>0));
  ok(w+" no overflow",await p.evaluate(()=>document.documentElement.scrollWidth<=screen.width));
  await p.locator(".finished-edit").scrollIntoViewIfNeeded(); if(out) await p.screenshot({path:`${out}/fe-${w}-${t[0]}.png`}); await x.c.close(); }
await b.close(); process.exit(failed()?1:0);
