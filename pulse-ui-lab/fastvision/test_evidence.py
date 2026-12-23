import copy
import sys
import unittest
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import verify,score_trial
from score import rows


class Evidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder=base/"pilot01"
        cls.plan=verify(folder)
        cls.app=rows(folder/"app.jsonl")
        cls.logs=rows(folder/"observations.jsonl")

    def case(self,scene,method="split"):
        n=next(i for i,(s,_,m) in enumerate(self.plan) if s==scene and method==m)
        return copy.deepcopy(self.app[n]),copy.deepcopy(self.logs[n]),n+1,self.plan[n]

    def test_pressure_with_no_visible_result_is_not_a_success(self):
        v=score_trial(*self.case("burst","full2x"))
        self.assertEqual((v["anyShown"],v["passed"],v["by50"]),(0,0,0))
        self.assertAlmostEqual(v["visible"],v["empty"])
        self.assertGreater(v["overlapRejected"],0)
        self.assertEqual(v["overlapRejected"],v["overlapWithCandidate"])

    def test_reject_pair_swaps_and_disabling_gate(self):
        c=self.case("move")
        c[1]["method"]="full2x"
        with self.assertRaisesRegex(ValueError,"unpaired"):score_trial(*c)
        c=self.case("move")
        c[1]["policy"]="direct"
        with self.assertRaisesRegex(ValueError,"trial order"):score_trial(*c)

    def test_cancelled_and_superseded_output_cannot_be_counted(self):
        for scene,reason in (("race","superseded"),("stop","cancelled"),("lag","expired")):
            c=self.case(scene)
            read=c[1]["reads"][2]
            self.assertEqual(read["reason"],reason)
            read["reason"]="shown"
            with self.assertRaisesRegex(ValueError,"invalid commit"):score_trial(*c)

    def test_silence_motion_and_occlusion_have_different_denominators(self):
        stationary=score_trial(*self.case("static"))
        self.assertEqual(stationary["needed"],0)
        self.assertGreater(stationary["empty"],stationary["good"])
        self.assertEqual(score_trial(*self.case("burst"))["needed"],25)
        self.assertEqual(score_trial(*self.case("cover"))["needed"],3)
        self.assertEqual(score_trial(*self.case("twin"))["twinQuiet"],1)

    def test_ambiguity_and_stale_timer_are_not_success(self):
        c=self.case("twin")
        c[1]["reads"][-1]["status"]="lost"
        self.assertEqual(score_trial(*c)["twinQuiet"],0)
        c=self.case("move")
        c[1]["clears"][0]["seq"]+=1
        with self.assertRaisesRegex(ValueError,"old timer"):score_trial(*c)


if __name__=="__main__":
    unittest.main()
