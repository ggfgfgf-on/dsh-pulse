"""Targeted counterexamples, using only local fixture pixels and isolated state."""
import unittest,sys,math
from pathlib import Path
from unittest.mock import patch
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,fetch,SceneBank,decode,cv2,np,cfg
from scene_bank import Slot,contenders

class Boundaries(unittest.TestCase):
    def setUp(self):
        self.views=read("main-training")["views"]
        r=fetch("main",next(m for m in read("main-capture") if m["index"]==0 and m["size"]==0))
        self.first=decode(r["frames"][1]);self.g=np.zeros((288,480),np.uint8)
    def test_alternatives_veto_a_shared_box(self):
        hit=lambda a:(1,a);box=[10,30,70,90];far=[240,180,300,240]
        self.assertEqual(contenders([[hit(box),hit(far)],[hit([11,32,72,91])],[hit([102,31,162,91])]]),{0,1})
    def test_view_switch_needs_continuity(self):
        for moved,known_gap in [(False,False),(True,False),(False,True)]:
            slot=Slot(self.views[:2]);found=[]
            for m,(at,x,index) in enumerate([(0,24,0),(80,30,0),(160,280 if moved else 36,1),(240,288 if moved else 42,1)]):
                if known_gap and m==2:slot.reset()
                found.append(slot.observe(self.g,at,[(1,(x,60,x+72,132),index,0,1,None)],None,True,[]))
            self.assertEqual([v["state"] for v in found],["confirming","candidate","confirming","candidate"])
            self.assertEqual(found[-1].get("switchFrom"),None if moved or known_gap else 1)
    def test_overflow_is_local_without_fabricating_a_conflict(self):
        model=SceneBank(self.views[:2],[1,1]);other=(1.,(200,100,258,158),0,0,1,None)
        with patch("scene_bank.hits",side_effect=[None,[other],None,[other],None,[other]]),patch("scene_bank.crowd_conflicts",side_effect=[False,False,True]):
            model.step(self.first,0);value=model.step(self.first,80);protected=model.step(self.first,160)
        self.assertEqual(value["targets"][0]["state"],"crowded");self.assertTrue(value["targets"][1]["region"])
        self.assertEqual(protected["targets"][1]["state"],"unresolved");self.assertIsNone(protected["targets"][1]["region"])
    def test_no_control_or_out_of_time_frame(self):
        model=SceneBank(self.views[:2],[1,1]);model.step(self.first,0)
        self.assertEqual(model.step(self.first,241)["reason"],"gap");self.assertFalse(model.step(self.first,272)["targets"])
        self.assertEqual(SceneBank(self.views[:2],[1,1]).step(self.first,0,[1,2,3,4])["reason"],"protocol")
    def test_busy_gap_clears_pending_and_temporary_parts(self):
        model=SceneBank([self.views[0],self.views[2]],[1,1]);model.step(self.first,0);model.step(self.first,80)
        out=model.step(self.first,160,gap=True);self.assertTrue(all(not r["region"] for r in out["targets"]))
        self.assertTrue(all(t.history is None for t in model.slots))
    def test_missing_is_not_partial_and_other_slots_continue(self):
        model=SceneBank([self.views[0],self.views[2]],[1,1]);model.step(self.first,0);model.step(self.first,80)
        disappear=self.first.copy();disappear[45:155,20:150]=[46,32,20]
        result=model.step(disappear,160)["targets"];self.assertEqual(result[0]["state"],"missing");self.assertTrue(result[1]["region"])
    def test_wrong_group_lengths(self):
        for groups in ([1],[1,0],[1,4],[True,1],[1,1,1,1,1]):
            with self.assertRaises(ValueError):SceneBank(self.views[:2],groups)
if __name__=="__main__":unittest.main()
