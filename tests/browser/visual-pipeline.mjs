// Real Chromium compositor and export, but an entirely synthetic provider and footage.
// npm install --no-save --package-lock=false playwright; npx playwright install chromium
// ffmpeg + ffprobe must be available. No network, credentials or production APIs are used.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
const tmp=mkdtempSync(join(tmpdir(),"aob-visual-test-"));
const root=process.cwd();
const base=join(tmp,"base.webm"), alt=join(tmp,"alternate.webm"), excerpt=join(tmp,"excerpt.webm");
const ff=(args)=>execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-y",...args],{stdio:"pipe"});
const fixture=(filter,tone,len,file)=>ff(["-f","lavfi","-i",filter,"-f","lavfi","-i",`sine=frequency=${tone}:sample_rate=48000:duration=${len}`,"-c:v","libvpx-vp9","-deadline","realtime","-cpu-used","6","-threads","2","-pix_fmt","yuv420p","-c:a","libopus","-shortest",file]);
let server,browser;
try {
  fixture("color=c=0xC49A78:s=360x640:r=30:d=8,drawtext=text='BEFORE B-ROLL':fontcolor=white:fontsize=28:box=1:boxcolor=black:x=(w-tw)/2:y=h*.70:enable='between(t,0.3,1.3)',drawtext=text='DURING B-ROLL':fontcolor=white:fontsize=28:box=1:boxcolor=black:x=(w-tw)/2:y=h*.70:enable='between(t,3,4.6)'",440,8,base);
  fixture("color=c=0x307060:s=360x640:r=30:d=5",880,5,alt);
  ff(["-ss","2","-i",base,"-t","5","-c:v","libvpx-vp9","-deadline","realtime","-cpu-used","6","-c:a","libopus",excerpt]);
  server=await createServer({configFile:resolve(root,"vite.config.ts"),server:{host:"127.0.0.1",port:0,fs:{allow:[root]}}});
  await server.listen();
  const port=server.httpServer.address().port, origin=`http://127.0.0.1:${port}`;
  browser=await chromium.launch({args:["--autoplay-policy=no-user-gesture-required","--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1280,height:800}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{if(m.type()==="log")console.log(m.text())});
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/verification/"){
      const src="/@fs"+resolve(root,"tests/browser/visual-pipeline.ts");
      return route.fulfill({contentType:"text/html",body:`<!doctype html><html><body><button>Preview & Export</button><canvas></canvas><pre id="status">ready</pre><script type="module" src="${src}"></script></body></html>`});
    }
    const media={"/verification/base.webm":base,"/verification/alternate.webm":alt,"/verification/excerpt.webm":excerpt}[url.pathname];
    if(media){
      // Range requests are needed for seeking video. Serve real byte ranges.
      const data=readFileSync(media),range=route.request().headers().range;
      const m=range?.match(/^bytes=(\d+)-(\d*)$/);
      if(m){const from=Number(m[1]),to=m[2]?Math.min(Number(m[2]),data.length-1):data.length-1;
        if(from>=data.length||from>to)return route.fulfill({status:416,headers:{"content-range":`bytes */${data.length}`}});
        return route.fulfill({status:206,contentType:"video/webm",headers:{"accept-ranges":"bytes","content-range":`bytes ${from}-${to}/${data.length}`},body:data.subarray(from,to+1)});
      }
      return route.fulfill({contentType:"video/webm",headers:{"accept-ranges":"bytes"},body:data});
    }
    return route.continue();
  });
  await page.goto(origin+"/verification/",{waitUntil:"networkidle"});
  const pending=page.waitForEvent("download",{timeout:90000});
  // Prevent a detached unhandled rejection if the fixture fails early.
  pending.catch(()=>{});
  await page.getByRole("button",{name:"Preview & Export"}).click();
  await page.waitForFunction(()=>document.body.dataset.done,{},{timeout:90000});
  assert.equal(await page.locator("body").getAttribute("data-done"),"pass",await page.locator("#status").innerText());
  assert.deepEqual(errors,[]);
  const download=await pending, file=join(tmp,download.suggestedFilename());
  await download.saveAs(file);
  const probe=JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-show_format","-of","json",file],{encoding:"utf8"}));
  const v=probe.streams.find(x=>x.codec_type==="video"),a=probe.streams.find(x=>x.codec_type==="audio");
  assert.ok(a&&v&&v.width===1080&&v.height===1920,"actual exported audio and 9:16 video");
  // Verify audible original 440 Hz and no 880 Hz generated audio leaking into the cut.
  const raw=execFileSync("ffmpeg",["-v","error","-ss","3","-i",file,"-t","1","-map","0:a:0","-ac","1","-ar","8000","-f","f32le","pipe:1"]);
  let power=0;
  const samples=Array.from({length:raw.length/4},(_,i)=>raw.readFloatLE(i*4));
  assert.ok(samples.length>=4000);
  const magnitude=f=>{let re=0,im=0;for(let i=0;i<samples.length;i++){const theta=2*Math.PI*f*i/8000;re+=samples[i]*Math.cos(theta);im+=samples[i]*Math.sin(theta)}return Math.hypot(re,im)/samples.length};
  for(const x of samples)power+=x*x;
  assert.ok(Math.sqrt(power/samples.length)>.01&&magnitude(440)>magnitude(880)*8,"original test audio preserved, alternate audio absent");
  
  const frame=at=>execFileSync("ffmpeg",["-v","error","-ss",String(at),"-i",file,"-frames:v","1","-vf","scale=360:640","-pix_fmt","rgb24","-f","rawvideo","pipe:1"],{maxBuffer:1024*1024});
  const first=frame(1), middle=frame(3.5), last=frame(7.4);
  assert.ok(first.length===360*640*3&&middle.length===first.length&&last.length===first.length,"decoded frames");
  const pixel=b=>[b[(20*360+20)*3],b[(20*360+20)*3+1]];
  assert.ok(pixel(first)[0]>pixel(first)[1]+10&&pixel(middle)[1]>pixel(middle)[0]+10&&pixel(last)[0]>pixel(last)[1]+10,"exported picture switches to alternate and back");
  let white=0;for(let i=Math.floor(640*.55)*360*3;i<Math.floor(640*.90)*360*3;i+=3)if(middle[i]>225&&middle[i+1]>225&&middle[i+2]>225)white++;
  assert.ok(white>100,"restored caption survives actual export");
  console.log("PASS independent export decode, picture, captions and audio isolation");
} finally {
  await browser?.close();await server?.close();rmSync(tmp,{recursive:true,force:true});
}
