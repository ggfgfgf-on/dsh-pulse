import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"))
from pacing import Pacer, PreviewGate


class Pacing(unittest.TestCase):
    def setUp(self):
        self.tick=1000
        self.gate=PreviewGate(lambda:self.tick,1)
        self.box=(11,12,40,40)

    def test_quiet_backoff_and_fast_wake(self):
        p=Pacer("adaptive")
        self.assertEqual([p.accept(i*.033,self.box) for i in range(6)], [32,32,32,40,48,48])
        self.assertEqual(p.accept(.198,(31,12,40,40)),32)
        with self.assertRaises(ValueError):
            p.accept(.10,self.box)

    def test_zoom_is_motion_without_translation(self):
        p=Pacer("adaptive")
        for i in range(6):
            p.accept(i*.04,self.box)
        self.assertEqual(p.accept(.24,(7,8,48,48)),32)

    def test_no_queue_and_no_catchup_at_deadline(self):
        ticket=self.gate.begin()
        self.assertIsNone(self.gate.begin())
        p=Pacer("fast")
        self.assertEqual(p.next_due(1000,1031,1),(1032,0))
        self.assertEqual(p.next_due(1000,1032,1),(1064,1))
        self.assertEqual(p.next_due(1000,1102,1),(1128,3))
        self.gate.finish(ticket,"match",self.box)
        with self.assertRaises(RuntimeError):
            self.gate.finish(ticket,"match",self.box)

    def test_issue_timestamp_is_the_cutoff_decision(self):
        # A separate pre-check would miss a clock tick at the boundary.
        ticks = iter([999,1000,1001])
        gate = PreviewGate(lambda:next(ticks),1)
        self.assertEqual(gate.begin(1000),(1,999))
        self.assertIsNone(self.gate.begin(1000))
        self.assertIsNone(PreviewGate(lambda:1000,1).begin(1000))
        self.assertIsNone(PreviewGate(lambda:1001,1).begin(1000))
        self.assertIsNone(self.gate.begin(self.tick))
        self.assertIsNone(self.gate.pending)
        self.assertEqual(self.gate.begin(self.tick+1),(1,self.tick))

    def test_late_timer_cannot_clear_a_new_ticket(self):
        a=self.gate.begin()
        self.gate.finish(a,"match",self.box)
        self.tick+=60
        b=self.gate.begin()
        self.tick+=20
        self.assertFalse(self.gate.expire(a))
        self.assertFalse(self.gate.expire(b))
        self.assertEqual(self.gate.finish(b,"match",self.box)[2],self.box)

    def test_stop_in_flight_invalidates_prior_marker_and_blocks_reentry(self):
        self.gate.finish(self.gate.begin(),"match",self.box)
        ticket=self.gate.begin()
        cut=self.gate.stop()
        self.assertTrue(cut["busy"] and cut["had_marker"])
        self.assertIsNone(self.gate.marker)
        self.assertEqual(self.gate.finish(ticket,"match",self.box)[1:],("cancelled",None))
        self.assertIsNone(self.gate.begin())
        self.assertIs(self.gate.stop(),cut)

    def test_expired_without_timer_and_watchdog_first(self):
        for timer in [False,True]:
            gate=PreviewGate(lambda:self.tick,1)
            gate.finish(gate.begin(),"match",self.box)
            ticket=gate.begin()
            self.tick+=75
            if timer:
                self.assertTrue(gate.expire(ticket))
                self.assertIsNone(gate.marker)
            self.assertEqual(gate.finish(ticket,"match",self.box)[1:],("expired",None))
            self.assertIsNone(gate.begin())

    def test_loss_cannot_rebind_and_pause_wins(self):
        self.gate.finish(self.gate.begin(),"match",self.box)
        self.assertIsNone(self.gate.finish(self.gate.begin(),"ambiguous",self.box)[2])
        self.assertIsNone(self.gate.begin())


if __name__=="__main__":
    unittest.main()
