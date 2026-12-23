import copy
import io
import sys
import unittest
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from score import application, queue_check, observations, rows, verify_tape, MS, schedule


class EvidenceChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root=base/"pilot02"/"wgc"
        cls.app=rows(root/"app.jsonl")
        cls.traces=rows(root/"events.jsonl")
        cls.plan=schedule(2)

    def case(self,scene):
        index=next(i for i,r in enumerate(self.app) if r["scene"]==scene)
        return copy.deepcopy(self.traces[index]),copy.deepcopy(self.app[index])

    def check(self,t):
        return queue_check(t["stream"],[r for r in t["readers"]["wgc"] if not r.get("skipped")],t["cutoff"],t["epoch"])

    def test_queue_is_latest_and_fifo_comparison_is_not_an_observed_frame(self):
        t,_=self.case("block")
        fifo=self.check(t)
        reads=[r for r in t["readers"]["wgc"] if not r.get("skipped")]
        i=next(k for k,r in enumerate(reads) if r["tick"]>=264)
        self.assertGreater(reads[i]["event"]["seq"],fifo[i]["seq"])
        reads[i]["event"]={k:v for k,v in fifo[i].items() if k!="digest"}
        reads[i]["digest"]=fifo[i]["digest"]
        with self.assertRaisesRegex(ValueError,"old slot"):
            self.check(t)

    def test_cannot_admit_an_old_epoch_or_reverse_a_source_timestamp(self):
        t,_=self.case("move")
        t["stream"]["events"][0]["epoch"]-=1
        with self.assertRaisesRegex(ValueError,"generation"):
            self.check(t)
        t,_=self.case("move")
        events=t["stream"]["events"]
        events[1]["source"]=events[0]["source"]
        with self.assertRaisesRegex(ValueError,"timestamp"):
            self.check(t)

    def test_empty_slot_cannot_republish_last_pixels(self):
        t,_=self.case("static")
        samples=t["readers"]["wgc"]
        first=next(s for s in samples if s.get("event"))
        later=next(s for s in samples if s["tick"]>first["tick"] and not s.get("event") and not s.get("skipped"))
        later["event"],later["digest"]=first["event"],first["digest"]
        with self.assertRaisesRegex(ValueError,"repeated empty"):
            self.check(t)

    def test_no_frame_is_not_evidence_of_stillness(self):
        _,a=self.case("redraw")
        x=observations(a["draws"],[],"redraw",a["start"]+456*MS)
        self.assertEqual((x["complete"],x["first"],x["opportunities"]),(0,[],0))
        points=[(f["at"]+1,f["digest"]) for f in a["draws"]]
        self.assertEqual(observations(a["draws"],points,"redraw",points[-1][0])["hit"],0)

    def test_before_and_after_cover_use_different_truth(self):
        _,a=self.case("cover")
        f=a["draws"]
        old=f[3]["digest"]
        points=[(f[4]["at"]-1,old),(f[4]["at"]+1,old),(f[4]["at"]+5,f[4]["digest"])]
        x=observations(f,points,"cover",points[-1][0])
        self.assertEqual((x["unsafe"],x["stale"],x["hit"],x["opportunities"]),(1,1,2,10))

    def test_reject_foreign_input_false_replacement_and_broken_tape(self):
        t,a=self.case("burst")
        t["stream"]["inputs"]=1
        with self.assertRaisesRegex(ValueError,"input"):
            self.check(t)
        t["stream"]["inputs"]=0
        t["stream"]["replaced"]+=1
        with self.assertRaisesRegex(ValueError,"accounting"):
            self.check(t)
        with self.assertRaisesRegex(ValueError,"pixel digest"):
            verify_tape(io.BytesIO(b"bad"),"forged")
        a["draws"][2]["digest"]="forged"
        with self.assertRaisesRegex(ValueError,"fixture"):
            application(a,a["epoch"],self.plan[a["epoch"]-1])


if __name__=="__main__":
    unittest.main()
