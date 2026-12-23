import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"))
from competition import PoseMotion, ReviewGate, reviewer


class Confirmation(unittest.TestCase):
    def setUp(self):
        self.t = 1000
        self.shape = (26,24,28,28)
        self.base = np.zeros((94,192,3), dtype=np.uint8)
        self.base[24:52,26:54] = np.random.default_rng(177).integers(0,255,(28,28,3),dtype=np.uint8)
        self.twin = self.base + np.roll(self.base,95,axis=1)

    def track(self, policy):
        return reviewer(policy,self.shape,lambda:self.t,1000,timers=False)

    def send(self, track, *frames):
        stream = iter(frames)
        def read():
            self.t+=5
            return next(stream),self.t
        return track.observe(track.gate.begin(),read)

    def test_confirm_only_twin_vetoes_before_commit_and_latches(self):
        for name in ("global","memory","lease"):
            t=self.track(name)
            self.send(t,self.base,self.base)
            event=self.send(t,self.base,self.twin)
            self.assertEqual(event["reason"],"ambiguous")
            self.assertIsNone(t.gate.marker)
            self.assertIsNone(t.gate.begin())

    def test_confirmation_of_a_relocation_also_requires_uniqueness(self):
        t=self.track("memory")
        self.send(t,self.base,self.base)
        moved=np.roll(self.base,14,axis=1)
        event=self.send(t,self.base,moved,moved+np.roll(moved,70,axis=1))
        self.assertEqual(len(event["attempts"]),2)
        self.assertEqual(event["reason"],"ambiguous")
        self.assertIsNone(event["marker"])

    def test_moving_background_does_not_change_velocity(self):
        t=PoseMotion(self.base,self.shape,1.)
        t.observe(self.base,1.)
        moved=np.roll(self.base,19,axis=1)
        self.assertEqual(t.observe(moved,1.012)[0],"match")
        state=t.previous,t.timestamp,t.center
        moved[1:5,5:10]=179
        self.assertEqual(t.observe(moved,1.033)[0],"match")
        self.assertEqual((t.previous,t.timestamp,t.center),state)
        self.assertEqual(t.observe(moved,1.033),("stale",None))

    def test_same_image_cannot_extend_mark_or_authorize_future_reuse(self):
        t=self.track("lease")
        self.send(t,self.base,self.base)
        deadline=t.gate.until
        self.send(t,self.base,self.base)
        self.assertEqual(t.gate.until,deadline)
        self.t=deadline
        t.gate.check(t.gate.version)
        self.assertIsNone(t.gate.marker)
        self.assertEqual(self.send(t,self.base,self.base)["reason"],"old-evidence")
        moved=np.roll(self.base,10,axis=1)
        self.assertEqual(self.send(t,moved,moved)["reason"],"match")

    def test_timer_can_clear_inflight_but_cannot_clear_a_successor(self):
        t=self.track("lease")
        self.send(t,self.base,self.base)
        g=t.gate
        version,deadline=g.version,g.until
        ticket=g.begin()
        self.t=deadline+1
        g.check(version)
        self.assertIsNone(g.marker)
        self.assertIs(g.pending,ticket)
        self.assertEqual(g.publish(ticket,self.shape,self.t)[1],"match")
        g.check(version)
        self.assertEqual(g.marker,self.shape)
        self.assertEqual(len(g.timeouts),1)

    def test_stop_during_confirmation_cannot_republish(self):
        t=self.track("lease")
        self.send(t,self.base,self.base)
        ticket=t.gate.begin()
        count=0
        def read():
            nonlocal count
            self.t+=6;count+=1
            if count==2:
                t.gate.stop()
            return self.base,self.t
        self.assertEqual(t.observe(ticket,read)["reason"],"cancelled")
        self.assertIsNone(t.gate.marker)
        self.assertIsNone(t.gate.begin())

    def test_changed_camera_buffer_cannot_rewrite_first_evidence(self):
        t=self.track("global")
        reused=self.base.copy()
        def read():
            self.t+=1
            if self.t==1002:
                reused[:]=self.twin
            return reused,self.t
        self.assertEqual(t.observe(t.gate.begin(),read)["reason"],"ambiguous")

    def test_stale_frame_and_request_deadline_still_fail_closed(self):
        t=self.track("global")
        r=t.observe(t.gate.begin(),lambda:(self.base,self.t))
        self.assertEqual(r["reason"],"invalid")
        g=ReviewGate(lambda:self.t,1000,True,False)
        ticket=g.begin()
        self.t+=75
        self.assertEqual(g.publish(ticket,self.shape,self.t)[1:],("expired",None))


if __name__=="__main__":
    unittest.main()
