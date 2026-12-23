import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"))
from freshness import CheckedTrack, unchanged


class Publication(unittest.TestCase):
    def setUp(self):
        self.t = 1000
        self.icon = np.random.default_rng(761).integers(20,245,(28,28,3),dtype=np.uint8)
        self.seed = (26,23,28,28)
        self.track = self.new("refresh")

    def new(self, mode):
        return CheckedTrack(mode,self.seed,lambda:self.t,1000)

    def frame(self,x):
        pixels = np.zeros((78,158,3),dtype=np.uint8)
        pixels[23:51,x:x+28] = self.icon
        return pixels

    def shot(self,*xs,hook=None):
        ticket = self.track.gate.begin()
        self.assertIsNotNone(ticket)
        frames = iter(xs)
        def read():
            x = next(frames)
            self.t += 12
            if hook:
                hook(x)
            return (self.frame(x) if isinstance(x,int) else x),self.t
        result = self.track.observe(ticket,read)
        self.assertIsNone(next(frames,None))
        return result

    def test_local_change_clears_without_publishing_old_position(self):
        self.track = self.new("verify")
        self.shot(26,26)
        result = self.shot(26,38)
        self.assertEqual(result["reason"],"changed")
        self.assertTrue(result["clears"])
        self.assertIsNone(self.track.gate.marker)
        self.assertEqual(self.shot(38,38)["marker"][0],38)

    def test_one_retry_uses_verification_frame_then_a_new_confirmation(self):
        self.shot(26,26)
        result = self.shot(26,38,38)
        self.assertEqual(result["marker"],(38,23,28,28))
        self.assertEqual([a["stable"] for a in result["attempts"]],[False,True])
        self.assertEqual(len(result["clears"]),1)

    def test_changed_twice_cannot_publish_or_retry_without_bound(self):
        self.shot(26,26)
        result = self.shot(26,34,42)
        self.assertIsNone(result["marker"])
        self.assertEqual(result["reason"],"changed")

    def test_clear_precedes_publication_after_primary_frame_changed(self):
        self.shot(26,26)
        state=[]
        result=self.shot(38,38,hook=lambda x:state.append(self.track.gate.marker))
        self.assertEqual(state,[self.seed,None])
        self.assertEqual(result["marker"][0],38)

    def test_ambiguous_relocation_ends_generation(self):
        self.shot(26,26)
        result=self.shot(26,self.frame(38)+self.frame(110))
        self.assertEqual(result["reason"],"ambiguous")
        self.assertIsNone(self.track.gate.begin())

    def test_stop_during_confirmation_prevents_old_or_relocated_box(self):
        self.shot(26,26)
        result=self.shot(26,38,hook=lambda x:self.track.gate.stop() if x==38 else None)
        self.assertEqual(result["reason"],"cancelled")
        self.assertIsNone(result["marker"])
        self.assertIsNone(self.track.gate.begin())

    def test_confirmation_that_returns_past_deadline_is_never_published(self):
        self.shot(26,26)
        ticket=self.track.gate.begin()
        def read():
            self.t+=40
            return self.frame(26),self.t
        result=self.track.observe(ticket,read)
        self.assertEqual(result["reason"],"expired")
        self.assertIsNone(result["marker"])

    def test_invalid_empty_edge_and_off_box_twin_limit(self):
        a=self.frame(26)
        self.assertFalse(unchanged(a,a,(-1,23,30,30)))
        self.assertFalse(unchanged(a,a,(20,20,0,14)))
        self.assertFalse(unchanged(a,a[1:],self.seed))
        # This negative control documents that ROI stability is not global uniqueness.
        self.assertTrue(unchanged(a,a+self.frame(91),self.seed))


if __name__=="__main__":
    unittest.main()
