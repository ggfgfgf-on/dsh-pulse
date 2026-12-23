import sys
import unittest
from pathlib import Path

import cv2
import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from methods import SplitSearch
from fixture import picture
from scenarios import stimulus, selection


class SplitControls(unittest.TestCase):
    def setUp(self):
        self.image=cv2.cvtColor(picture(402,"move",0),cv2.COLOR_BGRA2BGR)
        self.selection=selection(402)
        self.detector=SplitSearch(self.image,self.selection,1.0)
        self.assertEqual(self.detector.observe(self.image,1.),("match",self.selection))

    def test_translation_uses_native_coordinates_under_local_clipping(self):
        for seed in (402,403,404,405,406,407):
            model=None
            for i,(ms,bgra) in enumerate(stimulus("burst",seed)):
                image=cv2.cvtColor(bgra,cv2.COLOR_BGRA2BGR)
                if model is None:model=SplitSearch(image,selection(seed),1.)
                result,box=model.observe(image,1.+ms/1000)
                self.assertEqual(result,"match")
                cx=55+i*9
                self.assertLessEqual(abs(box[0]+box[2]/2-(352-cx if seed%2 else cx)),1)
                self.assertLessEqual(abs(box[1]+box[3]/2-(106+round(15*np.sin(i*.7)))),1)

    def test_veto_before_updating_pose_and_no_automatic_relock(self):
        before=self.detector.local.model
        moved=np.roll(self.image,9,axis=1)
        both=moved.copy()
        both[51:95,271:315]=self.image[84:128,33:77]
        self.assertEqual(self.detector.observe(both,1.02),("ambiguous",None))
        self.assertIs(self.detector.local.model,before)
        self.assertEqual(self.detector.observe(moved,1.04),("needs_selection",None))

    def test_veto_far_copy_on_edge_and_across_alignment_phases(self):
        for seed in (402,403,404):
            img=cv2.cvtColor(picture(seed,"move",0),cv2.COLOR_BGRA2BGR)
            x,y,w,h=selection(seed)
            for left in ((0,1,43) if x>100 else (251,307,308)):
                for top in (0,1,163,164):
                    for scale in (0.80,1.0):
                        side=round(w*scale)
                        extra=img.copy()
                        extra[top:top+side,left:left+side]=cv2.resize(img[y:y+h,x:x+w],(side,side))
                        tracker=SplitSearch(img,selection(seed),0.)
                        self.assertEqual(tracker.observe(extra,.01),("ambiguous",None), (seed,left,top,scale))

    def test_silent_and_wrong_geometry_or_nonmonotonic_image(self):
        self.assertEqual(self.detector.observe(self.image,1.01),("match",self.selection))
        self.assertEqual(self.detector.observe(self.image,1.01),("stale",None))
        resize=SplitSearch(self.image,self.selection,1.)
        self.assertEqual(resize.observe(self.image[:-1],1.02),("geometry",None))
        with self.assertRaises(ValueError):
            SplitSearch(np.zeros_like(self.image),self.selection,1.)

    def test_distant_unique_replacement_is_not_a_location_hint(self):
        far=np.roll(self.image,190,axis=1)
        self.assertIsNone(self.detector.observe(far,1.04)[1])
        self.assertEqual(self.detector.observe(self.image,1.08),("needs_selection",None))

    def test_local_candidate_requires_independent_positive_global_support(self):
        self.assertNotEqual(self.detector.veto.check(self.image,(170,80,44,44)),"unique")
        self.assertNotEqual(self.detector.veto.check(np.zeros_like(self.image),self.selection),"unique")


if __name__=="__main__":
    unittest.main()
