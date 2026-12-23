import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"))
from distinct import DistinctMotion, MotionTracker


class ExactRepeats(unittest.TestCase):
    def setUp(self):
        icon=np.random.default_rng(486).integers(0,255,(28,28,3),dtype=np.uint8)
        self.a=np.zeros((80,190,3),dtype=np.uint8)
        self.a[24:52,30:58]=icon
        self.b=np.roll(self.a,19,axis=1)
        self.seed=(30,24,28,28)

    def test_repeat_does_not_extend_motion_or_lifetime(self):
        for cls in (MotionTracker,DistinctMotion):
            t=cls(self.a,self.seed,1.0)
            self.assertEqual(t.observe(self.a,1.0)[0],"match")
            self.assertEqual(t.observe(self.b,1.012)[0],"match")
            result=t.observe(self.b.copy(),1.033)
            if cls is MotionTracker:
                self.assertEqual(result,("motion",None))
            else:
                self.assertEqual(result,("match",(49,24,28,28)))
                self.assertEqual(t.timestamp,1.012)
                self.assertEqual(t.observe(self.b,1.088),("motion",None))

    def test_repeated_timestamp_never_restores_a_marker(self):
        t=DistinctMotion(self.a,self.seed,1.)
        t.observe(self.a,1.)
        t.observe(self.a,1.03)
        self.assertEqual(t.observe(self.a,1.03),("stale",None))
        self.assertEqual(t.observe(self.a,1.05),("needs_selection",None))

    def test_changed_pixels_outside_crop_invalidate_cache(self):
        t=DistinctMotion(self.a,self.seed,1.)
        t.observe(self.a,1.)
        twin=self.a+np.roll(self.a,94,axis=1)
        self.assertEqual(t.observe(twin,1.025),("ambiguous",None))
        self.assertEqual(t.observe(self.a,1.045),("needs_selection",None))


if __name__=="__main__":
    unittest.main()
