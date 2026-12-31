"""Offline per-clip color profile regression through get_source, with synthetic SDR, flat and HDR media."""
import base64
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
os.environ.setdefault("DIRECTOR_RENDER_URL", "https://example.invalid/functions/v1/aob-director-render")
os.environ.setdefault("DIRECTOR_RENDER_TOKEN", "test")
import director_color as dc
from director_balance import stats, corrections, table, MAX_STOPS, MAX_WB
import render_director_jobs as rj

grid = np.linspace(0, 1, dc.SIZE)
b, g, r = np.meshgrid(grid, grid, grid, indexing="ij")
rgb = np.stack([r.ravel(), g.ravel(), b.ravel()], 1)
def pack(table):
    return base64.b64encode(np.round(np.clip(table,0,1)*65535).astype("<u2").tobytes()).decode()
camera, look = pack((rgb-0.14)/0.62), pack(rgb[:,[2,1,0]])

def clip(path, flat=False, tags=(), hdr=None):
    # Tiny bars: near-black, red, blue, midgray; no real footage or external provider.
    colors=np.array([[0,0,0],[200,40,30],[40,60,190],[128,128,128]],dtype=float)/255
    if flat: colors=colors*0.62+0.14
    frame=np.repeat(np.repeat((colors*255).round().astype(np.uint8)[None],128,0),40,1)
    matrix="bt2020nc" if hdr else "bt709"
    scale_matrix="bt2020" if hdr else "bt709"
    trc=hdr or "bt709"
    subprocess.run(["ffmpeg","-y","-v","error","-f","rawvideo","-pix_fmt","rgb24","-s","160x128","-r","10","-i","-",
                    "-vf",f"scale=out_color_matrix={scale_matrix}:out_range=tv,format="+("yuv420p10le" if hdr else "yuv420p")+f",setparams=range=limited:color_primaries={'bt2020' if hdr else 'bt709'}:color_trc={trc}:colorspace={matrix}",
                    "-c:v","libx264","-threads","2","-preset","ultrafast","-crf","8","-colorspace",matrix,
                    "-color_primaries","bt2020" if hdr else "bt709","-color_trc",trc,"-movflags","use_metadata_tags",*tags,path],
                   input=frame.tobytes()*10,check=True)
    return path

def pixels(path,at=.4):
    raw=subprocess.check_output(["ffmpeg","-v","error","-ss",str(at),"-i",path,"-frames:v","1","-vf","scale=160:128:in_color_matrix=bt709,format=rgb24","-f","rawvideo","-"])
    frame=np.frombuffer(raw,np.uint8).reshape(128,160,3)
    return np.array([frame[35:90,x*40+8:x*40+32].mean((0,1)) for x in range(4)])
def close(a,b,by=10):
    assert np.abs(a-b).max()<=by,(a,b)

with tempfile.TemporaryDirectory() as folder:
    p=lambda n: os.path.join(folder,n)
    plain=clip(p("plain.mp4"))
    flat=clip(p("flat.mp4"), True)
    dji=clip(p("dji.mp4"),True,tags=("-metadata","com.apple.quicktime.make=DJI"))
    explicit=clip(p("explicit.mp4"),True,tags=("-metadata","color_profile=D-Log M"))
    phone=clip(p("phone.mp4"),True,tags=("-metadata","com.apple.quicktime.make=Apple"))
    hlg=clip(p("hlg.mp4"),False,hdr="arib-std-b67")
    pq=clip(p("pq.mp4"),False,hdr="smpte2084")
    tables={}
    reports=[]
    def request(body,*_a,**_k):
        if body.get("action")=="color-report":
            reports.append(body.get("report"))
            return {"ok":True}
        return {"ok":True,**tables}
    rj.request=request
    rj.download=lambda a,b,*_:shutil.copy(a,b)
    rj.upload=lambda a,b,*_:shutil.copy(b,a)
    n=0
    def run(files,profiles,camera_table=camera,custom=None,log=False,cache=None,configured="dlogm",graded=False,balance=None,inspector=False):
        global n
        n+=1
        tables.update(camera=camera_table,look=custom,log=log)
        out=p(f"out{n}.mp4")
        source={"url":files[0],**({"graded":True} if graded else {})} if len(files)==1 else {"join":{"parts":files,"uploadUrl":p(f"joined{n}.mp4"),"grade":{"by":"room-color","parts":[{}]}}}
        snap={"camera":"cam" if camera_table else "","look":"creative" if custom else "","log":log,"version":2,"cameraProfile":configured,"profiles":profiles}
        if balance is not None: snap["balance"]=balance
        if inspector: snap["inspector"]=1
        rj.get_source({"id":"j1","content_video_id":"v1","workerToken":"t","source":source,"plan_snapshot":{"room":"p1","clipColor":snap}},out,{} if cache is None else cache,folder)
        return out
    normal=pixels(plain)
    close(pixels(run([flat],["auto"])),pixels(flat))
    close(pixels(run([dji],["auto"])),normal)
    close(pixels(run([explicit],["auto"])),normal)
    close(pixels(run([phone],["auto"])),pixels(phone))
    close(pixels(run([plain],["rec709"])),normal)
    close(pixels(run([flat],["dlogm"],configured="normal")),normal)
    close(pixels(run([flat],["dlogm"],custom=look)),normal[:,::-1])
    close(pixels(run([flat],["rec709"])),pixels(flat))
    cache={}
    mix=run([flat,flat],["dlogm","rec709"],cache=cache)
    close(pixels(mix,.4),normal);close(pixels(mix,1.4),pixels(flat))
    changed=run([flat,flat],["rec709","dlogm"],cache=cache)
    close(pixels(changed,.4),pixels(flat));close(pixels(changed,1.4),normal)
    close(pixels(run([mix],["dlogm","rec709"],graded=True)),normal)
    for src,profile in [(hlg,"hlg"),(pq,"pq")]:
        assert dc.classify(dc.metadata(src),"auto","dlogm",lambda:True)[0]==profile,(profile,dc.metadata(src))
        auto=run([src],["auto"],camera_table=None)
        assert dc.metadata(auto)["transfer"]=="bt709",dc.metadata(auto)
        manual=run([src],[profile],camera_table=None)
        close(pixels(auto),pixels(manual))
        assert pixels(auto).max()>0
        creative=run([src],[profile],camera_table=None,custom=look)
        close(pixels(creative),pixels(auto)[:,::-1],by=14)
    mixed_hdr=run([hlg,plain],["auto","rec709"],camera_table=None)
    assert dc.metadata(mixed_hdr)["transfer"]=="bt709"
    close(pixels(mixed_hdr,1.4),normal)
    try: run([flat],["dlogm"],camera_table=None)
    except ValueError as exc: assert "D-Log M conversion LUT" in str(exc)
    else: raise AssertionError("missing conversion didn't stop")
    try: run([flat,plain],["auto"])
    except ValueError as exc: assert "match the uploaded parts" in str(exc)
    else: raise AssertionError("mismatched profile count accepted")
    # A gray gradient with a modest warm cast, no protected media or AI provider.
    def gradient(path, brightness, cast, flatten=False):
        row=np.linspace(.19,.72,160)[:,None]*brightness*np.array(cast)[None,:]
        if flatten: row=row*.62+.14
        frame=np.repeat(np.round(np.clip(row,0,1)*255).astype(np.uint8)[None],128,0)
        subprocess.run(["ffmpeg","-y","-v","error","-f","rawvideo","-pix_fmt","rgb24","-s","160x128","-r","10","-i","-",
                        "-vf","scale=out_color_matrix=bt709:out_range=tv,format=yuv420p","-c:v","libx264","-threads","2",
                        "-preset","ultrafast","-crf","8","-colorspace","bt709","-color_trc","bt709","-color_primaries","bt709",path],
                       input=frame.tobytes()*10,check=True)
        return path
    warm=gradient(p("warm.mp4"),.90,[1.07,1.,.94])
    warm_log=gradient(p("warm-log.mp4"),.90,[1.07,1.,.94],True)
    bright=gradient(p("bright.mp4"),1.06,[1.,1.,1.])
    base=run([warm_log,bright],["dlogm","rec709"],balance=[False,False])
    matched=run([warm_log,bright],["dlogm","rec709"],balance=[True,True])
    before,after=pixels(base,.4)[1:3],pixels(matched,.4)[1:3]
    assert abs(after[:,0]-after[:,2]).mean() < abs(before[:,0]-before[:,2]).mean(),(before,after)
    assert abs(pixels(matched,.4).mean()-pixels(matched,1.4).mean()) < abs(pixels(base,.4).mean()-pixels(base,1.4).mean())
    flipped=run([warm_log,bright],["dlogm","rec709"],balance=[True,True],custom=look)
    close(pixels(flipped,.4),pixels(matched,.4)[:,::-1],by=15)
    close(pixels(run([warm],["rec709"],balance=[False])),pixels(warm))
    close(pixels(run([warm_log],["dlogm"],custom=camera,log=True,balance=[True])),pixels(warm),by=12)
    # Inspector captures the exact filter chain before edits, in original part order.
    inspector_cache={}
    inspected=run([warm_log,bright],["dlogm","rec709"],custom=look,balance=[True,False],inspector=True,cache=inspector_cache)
    evidence=reports[-1]
    assert evidence["version"]==1
    a,b=evidence["clips"]
    assert a["profile"]=="dlogm" and a["conversion"]=="camera" and a["look"]=="creative"
    assert a["balance"]=="applied" and b["balance"]=="off"
    assert a["before"]!=a["after"] and a["at"]==.5
    for entry in (a,b):
        for kind in ("before","after"):
            jpeg=base64.b64decode(entry[kind])
            assert jpeg.startswith(b"\xff\xd8\xff") and len(entry[kind])<=24000
    def jpgpixels(data):
        raw=subprocess.check_output(["ffmpeg","-v","error","-f","image2pipe","-i","-","-frames:v","1",
            "-vf","scale=160:128,format=rgb24","-f","rawvideo","-"],input=base64.b64decode(data))
        frame=np.frombuffer(raw,np.uint8).reshape(128,160,3)
        return np.array([frame[35:90,x*40+8:x*40+32].mean((0,1)) for x in range(4)])
    close(jpgpixels(a["before"]),pixels(warm_log),by=14)
    close(jpgpixels(a["after"]),pixels(inspected),by=14)
    run([warm_log,bright],["dlogm","rec709"],custom=look,balance=[True,False],inspector=True,cache=inspector_cache)
    assert reports[-1]==evidence  # cached siblings keep evidence without new sampling
    run([warm_log,bright],["dlogm","rec709"],custom=look,balance=[False,True],inspector=True,cache=inspector_cache)
    assert reports[-1]["clips"][0]["balance"]=="off" and reports[-1]!=evidence
    run([inspected],["dlogm","rec709"],graded=True,inspector=True,balance=[True,False])
    assert reports[-1] is None  # server may reuse sibling; no fabricated source evidence
    try: run([warm],["rec709"],balance=[True,False])
    except ValueError as exc: assert "shot balance choices" in str(exc)
    else: raise AssertionError("wrong balance count accepted")

# Bound the corrections, preserve endpoints and leave extreme/featureless material alone.
ramp=np.linspace(.19,.72,1000)[:,None]*np.array([[1.06,1.,.94]])
shot=stats(ramp)
assert shot is not None
ev,gain=corrections([shot])[0]
assert abs(ev)<=MAX_STOPS and np.max(abs(gain-1))<=MAX_WB+1e-9
assert gain[0]<1<gain[2]
assert stats(np.zeros((1000,3))) is None
assert stats(np.full((1000,3),.5)) is None
lut=table(33,ev,gain)
assert np.allclose(lut[0],0) and np.allclose(lut[-1],1)
assert np.all((lut>=0)&(lut<=1))
print("clip_profiles: all checks passed")
