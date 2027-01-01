"""Offline real-file source prep regression; no live media, services or charges."""
import copy
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

import numpy as np
from director_visual_source import prepare, verify, sha256

def ff(*args):
    return subprocess.run(["ffmpeg","-nostdin","-v","error","-y",*map(str,args)],
                          check=True,timeout=90,capture_output=True).stdout

def fixture(path, size="180x320", with_audio=True):
    # Three easily distinguishable intervals with their own audio. Long GOP
    # distinguishes accurate seek from cutting at the preceding keyframe.
    args=[]
    for color in ("red","green","blue"):
        args += ["-f","lavfi","-i",f"color=c={color}:s={size}:r=10:d=4"]
    for n in (300,600,900):
        args += ["-f","lavfi","-i",f"sine=frequency={n}:sample_rate=48000:duration=4"]
    graph="[0:v][3:a][1:v][4:a][2:v][5:a]concat=n=3:v=1:a=1[v][a]"
    args += ["-filter_complex",graph,"-map","[v]","-map","[a]",
             "-c:v","libx264","-g","100","-threads","2","-preset","ultrafast",
             "-pix_fmt","yuv420p","-x264-params","colorprim=bt709:transfer=bt709:colormatrix=bt709",
             "-colorspace","bt709","-color_primaries","bt709","-color_trc","bt709",
             "-color_range","tv","-c:a","aac","-metadata","title=Synthetic fixture",
             "-movflags","+faststart",path]
    ff(*args)
    if not with_audio:
        silent=path.with_name("silent.mp4")
        ff("-i",path,"-map","0:v","-c:v","copy",silent)
        silent.replace(path)

def color(path,at):
    raw=ff("-ss",at,"-i",path,"-frames:v","1","-vf","scale=1:1","-pix_fmt","rgb24","-f","rawvideo","-")
    return int(np.argmax(np.frombuffer(raw,dtype="uint8")))

def tone(path,at):
    raw=ff("-ss",at,"-i",path,"-t","0.4","-map","0:a:0","-ar","8000","-ac","1","-f","f32le","-")
    a=np.frombuffer(raw,dtype="<f4")
    assert len(a)>2500
    t=np.arange(len(a))/8000
    power=[abs(np.mean(a*np.exp(-2j*np.pi*f*t))) for f in (300,600,900)]
    idx=int(np.argmax(power))
    assert power[idx]>4*max(x for i,x in enumerate(power) if i!=idx)
    return idx


class SourceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory(prefix="source-visual-test-")
        cls.root=Path(cls.tmp.name)
        cls.original=cls.root/"original.mp4"
        fixture(cls.original)
        cls.sha=sha256(cls.original)
        cls.excerpt=cls.root/"excerpt.mp4"
        cls.receipt=prepare(cls.original,cls.excerpt,3.2,5)
    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_exact_source_picture_and_sound(self):
        r=self.receipt
        self.assertEqual(r["originalSha256"],self.sha)
        self.assertEqual(r["sha256"],hashlib.sha256(self.excerpt.read_bytes()).hexdigest())
        self.assertEqual((r["startSeconds"],r["duration"],r["width"],r["height"],r["audio"]),(3.2,5.,180,320,True))
        self.assertAlmostEqual(r["seconds"],5,delta=.12)
        self.assertEqual([color(self.excerpt,t) for t in (.4,1.2,4.6)],[0,1,1])
        self.assertEqual([tone(self.excerpt,t) for t in (.15,1.2,4.4)],[0,1,1])
        self.assertEqual(r["sourceColor"],r["excerptColor"])
        self.assertEqual(sha256(self.original),self.sha)
        self.assertEqual(self.excerpt.stat().st_mode&0o077,0) # private local output

    def test_verify_no_retrim_and_exact_identity(self):
        self.assertEqual(verify(self.original,self.excerpt,self.receipt,3.2,5),self.receipt)
        for start,length in ((3.3,5),(3.2,8)):
            with self.assertRaises(ValueError):
                verify(self.original,self.excerpt,self.receipt,start,length)
        changed=self.root/"changed.mp4"
        shutil.copyfile(self.original,changed)
        with changed.open("ab") as out: out.write(b"changed original")
        with self.assertRaises(ValueError):
            verify(changed,self.excerpt,self.receipt,3.2,5)
        changed_clip=self.root/"changed-excerpt.mp4"
        shutil.copyfile(self.excerpt,changed_clip)
        with changed_clip.open("ab") as out: out.write(b"changed excerpt")
        with self.assertRaises(ValueError):
            verify(self.original,changed_clip,self.receipt,3.2,5)
        wrong=copy.deepcopy(self.receipt);wrong["width"]=720
        with self.assertRaises(ValueError):
            verify(self.original,self.excerpt,wrong,3.2,5)

    def test_invalid_ranges_and_overwrites_fail_closed(self):
        dest=self.root/"no-output.mp4"
        for start,length in ((-1,5),(float("nan"),5),(0,4),(8,5),(0,True)):
            with self.assertRaises(ValueError):prepare(self.original,dest,start,length)
            self.assertFalse(dest.exists())
        with self.assertRaises(ValueError):prepare(self.original,self.original,3.2,5)
        with self.assertRaises(ValueError):prepare(self.original,self.excerpt,3.2,5)
        self.assertEqual(sha256(self.original),self.sha)
        self.assertEqual(sha256(self.excerpt),self.receipt["sha256"])

    def test_landscape_is_not_silently_cropped_and_silent_remains_silent(self):
        landscape=self.root/"wide.mp4";fixture(landscape,"320x180")
        dest=self.root/"no-crop.mp4"
        with self.assertRaises(ValueError):prepare(landscape,dest,0,5)
        self.assertFalse(dest.exists())
        silent=self.root/"silent-input.mp4";fixture(silent,with_audio=False)
        clip=self.root/"silent-clip.mp4";r=prepare(silent,clip,3.2,5)
        self.assertFalse(r["audio"])
        self.assertEqual(verify(silent,clip,r,3.2,5),r)

    def test_supported_durations_and_phone_rotation(self):
        landscape=self.root/"phone-storage.mp4";fixture(landscape,"320x180")
        rotated=self.root/"phone-portrait.mov"
        if b"-display_rotation" in ff("-h","full"):
            ff("-display_rotation:v:0","90","-i",landscape,"-map","0","-c","copy",rotated)
        else:
            ff("-i",landscape,"-map","0","-c","copy","-metadata:s:v:0","rotate=90",rotated)
        for start,length in ((1.2,8),(1.2,10)):
            out=self.root/f"phone-{length}.mp4"
            r=prepare(rotated,out,start,length)
            self.assertEqual((r["width"],r["height"]),(180,320))
            self.assertAlmostEqual(r["seconds"],length,delta=.12)
            self.assertEqual(verify(rotated,out,r,start,length),r)
            self.assertEqual(color(out,.4),0)
            self.assertEqual(color(out,7.4),2)

    def test_hdr_cannot_be_silently_flattened(self):
        hdr=self.root/"hdr.mp4"
        ff("-f","lavfi","-i","color=s=180x320:r=10:d=6","-vf","format=yuv420p10le",
           "-c:v","libx265","-x265-params","log-level=error:pools=1:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc",
           "-color_primaries","bt2020","-color_trc","arib-std-b67","-colorspace","bt2020nc",hdr)
        dest=self.root/"no-hdr.mp4"
        with self.assertRaises(ValueError):prepare(hdr,dest,0,5)
        self.assertFalse(dest.exists())

if __name__=="__main__":
    unittest.main()
