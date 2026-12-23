import copy
import sys
import unittest
from pathlib import Path

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from assess import check_manifest,measure_trial,rows


class Evidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder=root/"pilot01"
        cls.tasks=check_manifest(folder)
        cls.truth=rows(folder/"app.jsonl")
        cls.obs=rows(folder/"observations.jsonl")

    def case(self,scene,policy="adaptive"):
        i=next(i for i,(s,_,p) in enumerate(self.tasks) if s==scene and p==policy)
        return self.truth[i],copy.deepcopy(self.obs[i]),i+1,self.tasks[i]

    def test_renewal_and_horizon_leak(self):
        t=self.case("move");t[1]["reads"][1]["ttl"]+=1
        with self.assertRaisesRegex(ValueError,"wrong lifetime"):measure_trial(*t)
        t=self.case("burst");t[1]["reads"][0]["until"]+=10000
        with self.assertRaisesRegex(ValueError,"marker deadline"):measure_trial(*t)
        t=self.case("static");t[1]["rule"]="long"
        with self.assertRaisesRegex(ValueError,"swapped"):measure_trial(*t)

    def test_stale_ticket_and_unsafe_veto(self):
        for scene in ("lag","race","stop"):
            t=self.case(scene)
            t[1]["reads"][2]["reason"]="shown"
            with self.assertRaisesRegex(ValueError,"late publication"):measure_trial(*t)
        t=self.case("twin");t[1]["staleTicket"]["reason"]="shown"
        with self.assertRaisesRegex(ValueError,"old epoch"):measure_trial(*t)

    def test_wrong_epoch_and_false_input(self):
        t=self.case("turn");t[1]["stream"]["events"][0]["epoch"]+=1
        with self.assertRaisesRegex(ValueError,"generation"):measure_trial(*t)
        t=self.case("stop");t[1]["stream"]["inputs"]+=1
        with self.assertRaisesRegex(ValueError,"input"):measure_trial(*t)

    def test_time_conservation_and_movement_denominators(self):
        for t in self.tasks:
            r=measure_trial(*self.case(t[0],t[2]))
            self.assertAlmostEqual(r["good"]+r["empty"]+r["bad"],r["visible"])
            self.assertAlmostEqual(r["movedLater"]+r["alreadyOff"],r["bad"])
        self.assertEqual(measure_trial(*self.case("turn"))["needed"],20)
        self.assertEqual(measure_trial(*self.case("tempo"))["needed"],16)
        self.assertEqual(measure_trial(*self.case("corner"))["needed"],0)
        self.assertGreater(measure_trial(*self.case("static"))["empty"],375.)


if __name__=="__main__":unittest.main()
