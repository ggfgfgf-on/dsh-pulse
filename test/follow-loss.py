"""Independent synthetic observations only. Requires the optional OpenCV and NumPy stack."""
import sys
from pathlib import Path
import unittest
import cv2
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"visual"))
from pixel_follow import PixelFollow
from recovery import Recovery

REGION=[100,200,300,500]

def scene(mode, x=32):
    img=np.full((200,320,3),44,np.uint8)
    patch=np.random.default_rng(46291).integers(0,256,(60,64,3),dtype=np.uint8)
    if mode=="hidden":return img
    if mode=="replacement":patch=255-patch
    img[40:100,x:x+64]=patch
    if mode=="twin":img[40:100,200:264]=patch
    return img

class FollowRecovery(unittest.TestCase):
    def test_return_after_long_absence(self):
        for kind in (Recovery,PixelFollow):
            tracker=kind(REGION)
            outputs=[tracker.step(scene("present"),n*80) for n in range(5)]
            first=outputs[-1];self.assertIsNotNone(first["region"])
            for i in range(5,32):
                missing=tracker.step(scene("hidden"),i*80)
                self.assertIsNone(missing["region"]);self.assertEqual(missing["status"],"searching")
            for i in range(32,36):
                self.assertIsNone(tracker.step(scene("twin"),i*80)["region"])
            for i in range(36,41):
                self.assertIsNone(tracker.step(scene("replacement"),i*80)["region"])
            for i in range(41,43):
                self.assertIsNone(tracker.step(scene("present",170),i*80)["region"])
            restored=tracker.step(scene("present",170),43*80)
            self.assertEqual(restored["status"],"candidate");self.assertIsNotNone(restored["region"])
            self.assertGreater(restored["segment"],first["segment"])
            self.assertEqual(restored["reason"],"reappeared")
            next_frame=tracker.step(scene("present",170),44*80)
            self.assertEqual(next_frame["segment"],restored["segment"])
            self.assertEqual(next_frame["reason"],"candidateOnly")
            self.assertIsNone(tracker.step(scene("hidden"),45*80)["region"])

    def test_twin_during_motion_and_revocation(self):
        for kind in (Recovery,PixelFollow):
            tracker=kind(REGION)
            for i in range(5):last=tracker.step(scene("present",32+i),i*80)
            self.assertIsNotNone(last["region"])
            duplicate=tracker.step(scene("twin",37),400)
            self.assertIsNone(duplicate["region"]);self.assertEqual(duplicate["reason"],"ambiguous")
            self.assertEqual(tracker.step(scene("present"),760)["reason"],"gap")
            self.assertEqual(tracker.step(scene("present"),840)["status"],"stopped")

    def test_weak_initial_image_and_geometry(self):
        for kind in (Recovery,PixelFollow):
            with self.assertRaises(ValueError):kind(REGION).step(scene("hidden"),0)
            tracker=kind(REGION);tracker.step(scene("present"),0)
            self.assertEqual(tracker.step(scene("present")[:190],80)["reason"],"geometry")
            self.assertEqual(tracker.step(scene("present"),160)["status"],"stopped")

if __name__=="__main__":
    cv2.setNumThreads(1);unittest.main()
