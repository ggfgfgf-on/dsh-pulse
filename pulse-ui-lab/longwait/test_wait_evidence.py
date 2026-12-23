"""Long-wait evidence regression checks, using the materialized pilot only."""
import copy
import sys
import unittest
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import verify,rows,measure,MS


class Evidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder=base/"pilot01"
        cls.tasks=verify(folder)
        cls.truth=rows(folder/"app.jsonl")
        cls.traces=rows(folder/"observations.jsonl")

    def case(self,scene):
        i=next(i for i,t in enumerate(self.tasks) if t[0]==scene)
        return self.truth[i],copy.deepcopy(self.traces[i]),self.tasks[i],i+1

    def test_unchanged_source_but_temporary_hazard(self):
        for scene in ("twin","vanish"):
            args=self.case(scene)
            self.assertEqual(args[0]["draws"][0]["digest"],args[0]["draws"][-1]["digest"])
            self.assertEqual(measure(*args)["bound"],0)

    def test_forged_reply_or_stale_ticket_fails(self):
        args=self.case("travel")
        args[1]["reply"]["packet"]["id"]-=1
        with self.assertRaisesRegex(ValueError,"foreign"):measure(*args)
        args=self.case("race")
        args[1]["reads"][-1]["reason"]="shown"
        with self.assertRaisesRegex(ValueError,"invalid commit"):measure(*args)
        args=self.case("steady")
        next(s for s in args[1]["reads"] if s["role"]==2)["until"]+=MS
        with self.assertRaisesRegex(ValueError,"cutoff"):measure(*args)

    def test_dead_lane_never_revives(self):
        args=self.case("twin")
        s=next(r for r in args[1]["reads"] if r["event"]["seq"]==6)
        lane=next(t for t in s["tracks"] if t["reason"]=="ambiguous")
        lane["reason"]=None
        with self.assertRaisesRegex(ValueError,"revived"):measure(*args)

    def test_field_order_and_memory(self):
        args=self.case("steady");args[1]["released"]=False
        with self.assertRaisesRegex(ValueError,"retained"):measure(*args)
        args=self.case("slide");args[1]["stream"]["inputs"]=1
        with self.assertRaisesRegex(ValueError,"input"):measure(*args)


if __name__=="__main__":unittest.main()
