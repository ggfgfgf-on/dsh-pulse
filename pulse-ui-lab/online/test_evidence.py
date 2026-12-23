import copy
import sys
import unittest
from pathlib import Path

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from evaluate import detail, marker_intervals, validate, plan, rows, MS


class LiveEvidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.apps=rows(root/"pilot02"/"app.jsonl")
        cls.traces=rows(root/"pilot02"/"observations.jsonl")
        cls.tasks=plan(1)

    def pair(self,scene,policy):
        i=next(i for i,(a,b,c) in enumerate(self.tasks) if a==scene and c==policy)
        return copy.deepcopy(self.apps[i]),copy.deepcopy(self.traces[i])

    def check(self,a,r):
        validate(a,r,r["epoch"],self.tasks[r["epoch"]-1])
        return detail(a,r)

    def test_actual_race_cannot_be_published_under_a_fence(self):
        a,t=self.pair("race","fence")
        r=t["reads"][2]
        self.assertGreater(r["latest"],r["event"]["seq"])
        self.assertEqual(r["reason"],"superseded")
        r["reason"]="shown"
        r["until"]=r["event"]["arrived"]+75*MS
        with self.assertRaisesRegex(ValueError,"commit"):
            self.check(a,t)

    def test_queue_proof_cannot_hide_an_already_arrived_frame(self):
        a,t=self.pair("race","clear")
        r=t["reads"][2]
        r["latest"]=r["event"]["seq"]
        with self.assertRaisesRegex(ValueError,"ignored committed"):
            self.check(a,t)

    def test_a_silent_source_has_no_renewals(self):
        a,t=self.pair("static","clear")
        values=self.check(a,t)
        self.assertEqual(values["staticUnverified"],1)
        self.assertLessEqual(values["good"],75)
        t["reads"][0]["until"]+=1
        with self.assertRaisesRegex(ValueError,"incorrect evidence expiry"):
            self.check(a,t)

    def test_stop_and_late_ticket_rejection(self):
        a,t=self.pair("stop","fence")
        self.assertEqual(self.check(a,t)["stopBusy"],1)
        t["reads"][-1]["reason"]="shown"
        with self.assertRaisesRegex(ValueError,"commit"):
            self.check(a,t)
        a,t=self.pair("stop","clear")
        t["staleTicket"]["reason"]="shown"
        with self.assertRaisesRegex(ValueError,"old epoch"):
            self.check(a,t)
        a,t=self.pair("stop","direct")
        t["reads"][0]["duplicate"]["reason"]="shown"
        with self.assertRaisesRegex(ValueError,"replayed ticket"):
            self.check(a,t)

    def test_prior_marker_cannot_clear_its_successor(self):
        a,t=self.pair("move","clear")
        t["clears"][0]["seq"]+=1
        with self.assertRaisesRegex(ValueError,"old timer"):
            marker_intervals(t)

    def test_input_injection_and_unrelated_pixels_are_rejected(self):
        a,t=self.pair("move","clear")
        t["stream"]["inputs"]=1
        with self.assertRaisesRegex(ValueError,"input"):
            self.check(a,t)
        a,t=self.pair("move","clear")
        a["draws"][2]["digest"]="other"
        with self.assertRaisesRegex(ValueError,"fixture pixels"):
            self.check(a,t)

    def test_motion_gap_does_not_become_automatic_reselection(self):
        a,t=self.pair("block","clear")
        result=self.check(a,t)
        self.assertEqual((result["blockLatest"],result["blockJump"]),(1,1))
        self.assertGreater(result["missing"],0)
        self.assertEqual(result["passed"],0)

    def test_coverage_does_not_replace_time_integral(self):
        for a,t in zip(self.apps,self.traces):
            r=self.check(a,t)
            self.assertAlmostEqual(r["good"]+r["empty"]+r["bad"],r["visible"])
            self.assertGreaterEqual(min(r["good"],r["empty"],r["bad"]),-.001)
            self.assertEqual(r["wrong"],0)


if __name__=="__main__":
    unittest.main()
