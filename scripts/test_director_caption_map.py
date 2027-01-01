"""Offline report tests: actual edited ASS events, not guessed script timings."""
import pathlib
import tempfile
import unittest
from director_caption_map import final_map

class CaptionMapTest(unittest.TestCase):
    def test_final_caption_events(self):
        with tempfile.TemporaryDirectory() as td:
            p = pathlib.Path(td) / "captions.ass"
            p.write_text("[Events]\n" +
                         r"Dialogue: 0,0:00:00.20,0:00:01.10,Cap,,0,0,0,,{\fad(140,100)}Real words, too." + "\n" +
                         "Dialogue: 1,0:00:00.00,0:00:02.00,Pop,,0,0,0,,GRAPHIC\n" +
                         "Dialogue: 0,0:00:01.10,0:00:03.10,Cap,,0,0,0,,NEXT\n")
            self.assertEqual(final_map(p, 3, 3, 1, False), {"version":1, "duration":3, "cues":[
                {"start":.2,"end":1.1,"text":"Real words, too."},
                {"start":1.1,"end":3,"text":"NEXT"}]})
            self.assertIsNone(final_map(p,3,3,1.07,False))
            self.assertIsNone(final_map(p,3,3,1,True))
            self.assertIsNone(final_map(p,3,3.2,1,False))
            p.write_text(p.read_text() + "Dialogue: 0,0:00:01.80,0:00:02.40,Cap,,0,0,0,,OVERLAP\n")
            self.assertIsNone(final_map(p,3,3,1,False))
            p.write_text("broken")
            self.assertIsNone(final_map(p,3,3,1,False))
            p.unlink()
            self.assertIsNone(final_map(p,3,3,1,False))
    def test_verified_empty(self):
        self.assertEqual(final_map(None,3,3,1,False), {"version":1,"duration":3,"cues":[]})
        self.assertIsNone(final_map(None,3,3,1,True))

if __name__ == "__main__":
    unittest.main()
