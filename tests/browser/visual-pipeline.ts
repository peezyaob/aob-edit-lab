// Offline browser regression. All request/job records and media are fixtures, never real account data.
import { createDoc, ticks, history, commit, undo, totalLen, validate } from '../../app/src/lib/editModel.ts';
import { keepFile } from '../../app/src/lib/media.ts';
import { Player, saveVideo } from '../../app/src/lib/player.ts';
import { insertVisuals, currentVisual, verifiedVisualBytes } from '../../app/src/lib/visualInsert.ts';
import { customPrompt } from '../../supabase/functions/_shared/performer.ts';
import { beatKey, reviewable, recommendPlacements, visualRows } from '../../supabase/functions/_shared/visualPlacement.ts';
import { visualApprovalPatch, verifiedVisualQuote, type VisualDoc } from '../../supabase/functions/_shared/visualRunner.ts';
import { runVisualRequest, type VisualRunnerPorts } from '../../supabase/functions/_shared/visualRunnerAdapter.ts';
const status=document.querySelector('#status')!;
const log=(s:string)=>{status.textContent+='\n'+s;console.log(s)};
const assert=(v:unknown,s:string)=>{if(!v)throw Error(s);log('PASS '+s)};
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const current=[{text:'Sample location',line:'Sample spoken line',spot:'Sample room',on:'camera'}];
const origin=location.origin;
const stamp=()=>new Date().toISOString();
let doc:VisualDoc={id:'sample-request',roomPostId:'sample-post',uploadId:'sample-upload',beatIndex:0,beatKey:beatKey(current[0]),kind:'restyle',visualKind:'angle',title:'Alternate angle',status:'suggested',visualProtocol:1,visualAttempt:stamp(),ask:customPrompt('15 degree view'),aspect:'9:16',startSeconds:2,duration:5,modelHint:'videoshop_camera_move',modelParamsHint:{mode:'angles',render:'edit',resolution:'720p'}};
let calls=0,uploads=0;
const sha=async(b:Blob)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');
const alternate=await fetch('/verification/alternate.webm').then(r=>r.blob());
const excerpt=await fetch('/verification/excerpt.webm').then(r=>r.blob());
const sourceHash=await sha(excerpt),altHash=await sha(alternate);
const ports:VisualRunnerPorts={
 read:async()=>structuredClone(doc),
 cas:async (before,patch)=>{if(JSON.stringify(before)!==JSON.stringify(doc))return false;doc={...doc,...patch};return true},
 sourceMatches:async r=>r.uploadId==='sample-upload'&&r.beatKey===beatKey(current[0]),
 prepare:async()=>{uploads++;return {sha256:sourceHash,mediaId:'fixture-media',seconds:5,uploadId:'sample-upload',startSeconds:2}},
 sourceVerified:async(_r,q)=>q.sourceSha256===sourceHash,
 quote:async(r,mediaId)=>({quoteId:'fixture-quote',credits:38,at:stamp(),expiresAt:new Date(Date.now()+60000).toISOString(),model:String(r.modelHint),params:r.modelParamsHint as VisualDoc,mediaId,prompt:String(r.ask),sourceSeconds:5}),
 submit:async()=>{calls++;return {jobId:'fixture-job'}},
 poll:async()=>({state:'done',url:'https://example.test/alternate.mp4',chargedCredits:38}),
 inspect:async(_job,url)=>({url,sha256:altHash,seconds:5,width:360,height:640}),
 now:()=>Date.now(),claimId:()=> 'fixture-claim'
};
async function run(){
 assert(await runVisualRequest('sample-request',ports)==='quoted','Quote only');
 assert(calls===0&&uploads===1,'No submission before approval');
 const approval=visualApprovalPatch(doc,verifiedVisualQuote(doc)!.token,stamp());if(!approval)throw Error('approval');
 doc={...doc,...approval};
 assert(await runVisualRequest('sample-request',ports)==='claimed','Exact approved quote and single claim');
 assert(await runVisualRequest('sample-request',ports)==='done','Provider result receipt');
 assert(calls===1&&uploads===1,'One simulated submit, one upload');
 const rows=visualRows([{start:0,end:2,picture:0},{start:2,end:7,picture:2,shot:1},{start:7,end:8,picture:7}],current);
 const rv=reviewable(doc,'sample-post','sample-upload')!;
 assert(!!rv&&recommendPlacements([rv],rows,current).length===0,'No automatic placement before visual review');
 doc={...doc,visualReview:{token:rv.token,quality:rv.quality,at:stamp()}};
 const p=recommendPlacements([reviewable(doc,'sample-post','sample-upload')!],rows,current)[0];
 assert(p.at===2&&p.seconds===5,'Exact source-clock placement at 2–7 seconds');
 const approved = currentVisual(p,doc,rows,current);
 assert(!!approved&&await verifiedVisualBytes(alternate,approved.sha256),'Exact downloaded video bytes match approved result');
 assert(!await verifiedVisualBytes(excerpt,approved!.sha256),'Wrong bytes refused before local import');
 assert(!currentVisual(p,{...doc,visualReview:null},rows,current),'Revoked review refused before placement');
 const a=await keepFile(new File([alternate],'synthetic-alt.webm',{type:'video/webm'}),'picture');
 assert(Math.abs(a.seconds-5)<.12,'Browser decodes and stores alternate clip');
 const orig=createDoc({videoId:'sample',versionIndex:0,renderId:'sample-render',base:{kind:'render',url:origin+'/verification/base.webm',duration:ticks(8),fps:30,label:'Sample data'}});
 const map={version:1,duration:8,cues:[{start:.3,end:1.3,text:'BEFORE B-ROLL'},{start:3,end:4.6,text:'DURING B-ROLL'}]};
 const r=insertVisuals(orig,[{...p,media:a.id,mediaSeconds:a.seconds}],map);
 if('error'in r.result)throw Error(r.result.error);
 const d=r.result.doc;
 assert(!validate(d).length&&totalLen(d)===ticks(8)&&d.clips===orig.clips,'Original audio/clock unchanged');
 assert(undo(commit(history(orig),r.result).h).present===orig,'Undo restores original');
 const canvas=document.querySelector('canvas')!, pl=new Player(canvas,360);
 const loaded=new Promise<void>((yes,no)=>{pl.onReady=()=>yes();pl.onFail=()=>no(Error('source decode'));setTimeout(()=>no(Error('source decode timeout')),15000);});
 pl.load(orig.base.url);pl.unlock();await loaded;
 pl.setDoc(d);await pl.gather();assert(!pl.missing.length,'All preview media loaded');
 const pixel=()=>Array.from(canvas.getContext('2d')!.getImageData(20,20,1,1).data);
 const seek=async(t:number,match:(p:number[])=>boolean)=>{pl.seek(ticks(t));for(let i=0;i<40;i++){await sleep(150);pl.draw();const p=pixel();if(match(p))return p;}throw Error('Preview did not settle at '+t);};
 const before=await seek(1,p=>p[0]>p[1]+15);
 const during=await seek(3.5,p=>p[1]>p[0]+15);
 const zone=canvas.getContext('2d')!.getImageData(0,Math.floor(canvas.height*.55),canvas.width,Math.floor(canvas.height*.35)).data;
 let white=0;for(let i=0;i<zone.length;i+=4)if(zone[i]>235&&zone[i+1]>235&&zone[i+2]>235)white++;
 const after=await seek(7.5,p=>p[0]>p[1]+15);
 assert(before[0]>before[1]&&during[1]>during[0]&&after[0]>after[1],'Browser preview shows original → alternate → original');
 assert(white>100,'Caption pixels restored on full-frame B-roll');
 pl.close();
 log('Exporting via actual saveVideo()');
 const saved=await saveVideo(d,()=>{}, {stop:false});
 assert(saved.width===1080&&saved.height===1920&&Math.abs(saved.seconds-8)<.7&&saved.blob.size>1000,'Actual browser export passes reopen/duration/shape checks');
 const link=document.createElement('a');link.href=URL.createObjectURL(saved.blob);link.download='verified.'+(saved.mime.startsWith('video/mp4')?'mp4':'webm');link.click();
 log(JSON.stringify({before,during,after,white,seconds:saved.seconds,width:saved.width,height:saved.height,size:saved.blob.size,mime:saved.mime,notes:saved.notes}));
 document.body.dataset.done='pass';
}
document.querySelector('button')!.onclick=()=>{run().catch(e=>{log('FAIL '+e.stack);document.body.dataset.done='fail'});};
