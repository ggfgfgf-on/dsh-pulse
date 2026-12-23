import unittest
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"))
from competition import reviewer, PoseMotion, competitor


class Continuity(unittest.TestCase):
    def setUp(self):
        self.box=(25,26,24,24)
        self.a=np.zeros((90,180,3),np.uint8)
        self.a[26:50,25:49]=np.random.default_rng(7307).integers(0,255,(24,24,3),dtype=np.uint8)
        self.t=2000

    def test_detached_global_recheck_never_mutates_velocity_or_gate_state(self):
        tracker=PoseMotion(self.a,self.box,1.)
        tracker.observe(self.a,1.)
        snapshot=tracker.center,tracker.timestamp,tracker.previous,tracker.failure,tracker.seen
        far=self.a+np.roll(self.a,80,axis=1)
        self.assertEqual(competitor(tracker,far,1.02,self.box),"ambiguous")
        self.assertEqual((tracker.center,tracker.timestamp,tracker.previous,tracker.failure,tracker.seen),snapshot)
        self.assertEqual(tracker.observe(self.a,1.03),("match",self.box))

    def test_identical_local_box_does_not_hide_secondary_scale(self):
        t=reviewer("global",self.box,lambda:self.t,1000,timers=False)
        big=self.a.copy()
        big[46:76,113:143]=cv2.resize(self.a[26:50,25:49],(30,30))
        seq=iter((self.a,big))
        def take():
            self.t+=4
            return next(seq),self.t
        result=t.observe(t.gate.begin(),take)
        self.assertTrue(result["attempts"][0]["stable"])
        self.assertEqual(result["reason"],"ambiguous")
        self.assertIsNone(result["marker"])

    def test_long_pause_and_motion_jump_remain_terminal(self):
        t=PoseMotion(self.a,self.box,1.)
        t.observe(self.a,1.)
        self.assertEqual(t.observe(self.a,1.751),("stale",None))
        t=PoseMotion(self.a,self.box,1.)
        for stamp in (1.,1.2,1.4,1.6):
            self.assertEqual(t.observe(self.a,stamp)[0],"match")
        self.assertEqual(t.observe(np.roll(self.a,85,axis=1),1.65),("jump",None))
        self.assertEqual(t.observe(self.a,1.67),("needs_selection",None))

    def test_timeout_during_lease_cannot_restore_a_stopped_ticket(self):
        t=reviewer("lease",self.box,lambda:self.t,1000,timers=False)
        g=t.gate
        g.publish(g.begin(),self.box,self.t)
        version=g.version
        next_ticket=g.begin()
        self.t+=51
        g.check(version)
        self.assertIsNone(g.marker)
        self.assertFalse(g.stopped.is_set())
        cut=g.stop()
        self.assertTrue(cut["busy"])
        self.assertFalse(cut["had_marker"])
        self.assertEqual(g.publish(next_ticket,self.box,self.t)[1:],("cancelled",None))
        self.assertIsNone(g.begin())


if __name__=="__main__":
    unittest.main()
