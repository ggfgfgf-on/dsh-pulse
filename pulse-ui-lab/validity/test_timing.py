import sys
import unittest
from pathlib import Path

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from shared import Validity,plan,render


class Timing(unittest.TestCase):
    def setUp(self):
        self.box=(50,44,44,44)
        self.rule=Validity("adaptive")

    def test_first_has_no_velocity_and_silence_never_renews(self):
        self.assertEqual(self.rule.limit(200.,self.box),(75,"initial"))
        self.assertEqual(self.rule.limit(335.,self.box),(12,"gap"))
        self.assertEqual(self.rule.limit(355.,self.box),(12,"quiet"))
        self.assertEqual(self.rule.limit(375.,self.box),(75,"quiet"))

    def test_higher_speed_and_turn_shorten_but_cannot_move_box(self):
        box=[10,20,44,44]
        self.rule.limit(0.,box)
        slow=self.rule.limit(40.,[16,20,44,44])[0]
        fast=self.rule.limit(56.,[25,20,44,44])[0]
        self.assertLess(fast,slow)
        # Compare equal-speed histories before the 8 ms floor clips both cases.
        turns=[]
        for final_x in (10,30):
            clock=Validity("adaptive")
            clock.limit(0.,(10,20,44,44))
            clock.limit(24.,(20,20,44,44))
            turns.append(clock.limit(48.,(final_x,20,44,44)))
        self.assertEqual(turns[0][1],"turn")
        self.assertLess(turns[0][0],turns[1][0])
        self.assertGreaterEqual(self.rule.limit(72.,[16,20,44,44])[0],8)
        self.assertEqual(box,[10,20,44,44])

    def test_scale_only_and_clock_regression(self):
        self.rule.limit(0,self.box)
        self.assertEqual(self.rule.limit(30,(45,39,54,54))[1],"scale")
        for value in (30.,29.,float("inf"),float("nan")):
            with self.assertRaises(ValueError):self.rule.limit(value,self.box)
        with self.assertRaises(ValueError):self.rule.limit(31.,(10,12,0,12))

    def test_constant_arms_ignore_motion_and_never_cross_ceiling(self):
        for name,target in [("long",75),("short",12)]:
            rule=Validity(name)
            for i in range(50):
                self.assertEqual(rule.limit(i*10,(20+i,14,40,40))[0],target)

    def test_acceleration_and_reversal_stimuli_are_distinct(self):
        offsets=[i for i,_ in render("tempo",23)]
        self.assertEqual(set(b-a for a,b in zip(offsets,offsets[1:])),{16,40})
        turn=[f for _,f in render("turn",24)]
        self.assertEqual(len(set(f.tobytes() for f in turn)),len(turn))
        self.assertTrue((turn[0][30:140]==turn[-1][30:140]).all())
        self.assertEqual(len(set(seed for _,seed,_ in plan(30))),390)


if __name__=="__main__":unittest.main()
