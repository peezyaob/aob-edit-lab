"""Offline checks: no provider, no private footage, no charges."""
import hashlib
import tempfile
import unittest
from pathlib import Path
from subprocess import run

from PIL import Image, ImageDraw
import numpy as np
from director_angle_screen import W, H, flat_match, screen, warp

def room():
    im=Image.new("RGB",(W,H),(192,171,142))
    d=ImageDraw.Draw(im)
    d.rectangle((0,104,W,H),fill=(90,70,58))
    d.rectangle((10,23,64,68), fill=(225,213,189))
    d.rectangle((13,26,61,65), fill=(110,150,159))
    d.rectangle((67,16,89,90),fill=(103,78,54))
    d.rectangle((9,99,85,133),fill=(127,128,121))
    d.rectangle((14,102,80,121),fill=(185,181,166))
    d.rectangle((34,140,66,149),fill=(48,39,33))
    d.line((65,35,89,35),fill=(245,228,204),width=2)
    return im

def video(image,path):
    png=path.with_suffix(".png");image.save(png)
    run(["ffmpeg","-v","error","-y","-loop","1","-i",str(png),"-t","3",
         "-r","15","-c:v","libx264","-pix_fmt","yuv420p",str(path)],
        check=True,timeout=25)

class AngleScreenTests(unittest.TestCase):
    def test_no_change_and_rotation(self):
        a=room()
        self.assertTrue(flat_match(np.asarray(a),np.asarray(a)))
        self.assertTrue(flat_match(np.asarray(a),warp(a,(15.,1.,0.,0.))))

    def test_low_texture_and_independent_scene_changes_are_not_proof(self):
        a=room()
        blank=np.zeros((H,W,3),dtype=np.uint8)
        self.assertFalse(flat_match(blank,blank))
        # Distinct parallax-like shifts: not one global transform.
        b=a.copy();d=ImageDraw.Draw(b)
        d.rectangle((10,20,90,91),fill=(192,171,142))
        d.polygon([(22,21),(80,36),(80,72),(22,54)], fill=(125,155,164))
        d.rectangle((0,95,95,142),fill=(90,70,58))
        d.polygon([(2,100),(70,112),(82,146),(6,130)],fill=(185,181,166))
        self.assertFalse(flat_match(np.asarray(a),np.asarray(b)))

    def test_actual_local_video_report_and_hashes(self):
        with tempfile.TemporaryDirectory() as tmp:
            a=Path(tmp)/"source.mp4";b=Path(tmp)/"flat.mp4"
            original=room();video(original,a)
            video(Image.fromarray(warp(original,(12.,1.,0.,0.))),b)
            report=screen(a,b)
            self.assertEqual(report["verdict"],"flat-transform")
            self.assertEqual(report["samples"],5)
            self.assertGreaterEqual(report["matched"],4)
            self.assertEqual(report["sourceSha256"], hashlib.sha256(a.read_bytes()).hexdigest())
            self.assertEqual(report["resultSha256"], hashlib.sha256(b.read_bytes()).hexdigest())

if __name__=="__main__":
    unittest.main()
