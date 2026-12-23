import sys
import unittest
from pathlib import Path

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from challenge import pattern
from phase_guard import PhaseGuard
from fixture import picture
from scenarios import selection
import cv2


class Admission(unittest.TestCase):
    def test_different_alignment_never_admits_a_second_grid(self):
        for i in range(8):
            a,b,box,_=pattern("grid",i)
            detector=PhaseGuard(a,box,1.)
            self.assertEqual(detector.route,"native")
            self.assertEqual(detector.observe(a,1.),("match",box))
            self.assertEqual(detector.observe(b,1.03),("ambiguous",None))
            self.assertEqual(detector.observe(a,1.06),("needs_selection",None))

    def test_fast_route_cannot_retry_with_another_backend_after_loss(self):
        seed=504
        px=cv2.cvtColor(picture(seed,"move",0),cv2.COLOR_BGRA2BGR)
        detector=PhaseGuard(px,selection(seed),1.)
        self.assertEqual(detector.route,"split")
        self.assertEqual(detector.observe(px,1.)[0],"match")
        self.assertEqual(detector.observe(px[:-1],1.02),("geometry",None))
        self.assertEqual(detector.observe(px,1.04),("needs_selection",None))
        self.assertEqual(detector.route,"split")

    def test_nonintegral_grid_uses_native_map(self):
        seed=507
        px=cv2.cvtColor(picture(seed,"move",0),cv2.COLOR_BGRA2BGR)[:,:-1]
        detector=PhaseGuard(px,selection(seed),1.)
        self.assertEqual(detector.route,"native")
        self.assertEqual(detector.observe(px,1.)[0],"match")


if __name__=="__main__":
    unittest.main()
