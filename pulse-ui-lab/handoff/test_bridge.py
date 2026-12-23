import copy
import sys
import unittest
from pathlib import Path

import cv2

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from wire import Handoff,pixel_box,WIDTH,HEIGHT,Script
from cases import selection,normalized,draw
from assess import verify,rows,score


def packet(epoch,box):
    left,top,right,bottom=normalized(box)
    return dict(kind="candidate",id=epoch,left=left,top=top,right=right,bottom=bottom)


class HandoffTest(unittest.TestCase):
    def setUp(self):
        self.frame=cv2.cvtColor(next(draw("steady",222))[1],cv2.COLOR_BGRA2BGR)
        self.geo=(17,WIDTH,HEIGHT,96)
        self.box=selection(222)
        self.msg=packet(8,self.box)

    def init(self):
        h=Handoff("chain",8,self.geo,self.frame,1,5.)
        req=h.request("test")
        self.assertEqual(set(req),{"kind","id","text","jpeg"})
        return h

    def test_normalized_edges_round_out_once(self):
        for b in ((0,0,12,12),(340,196,12,12),(0,0,352,208),(115,17,27,43),self.box):
            self.assertEqual(pixel_box(packet(1,b),WIDTH,HEIGHT),b)
        for key,value in (("left",True),("top",-1),("right",1000),("right",0),("bottom",17.5),("id",True)):
            with self.assertRaises(ValueError):pixel_box({**self.msg,key:value},WIDTH,HEIGHT)
        for invalid in (dict(self.msg,action="click"),packet(8,(8,9,11,12)),dict(kind="pause",id=8),None):
            with self.assertRaises(ValueError):pixel_box(invalid,WIDTH,HEIGHT)

    def test_wrong_id_cannot_consume_or_rebind(self):
        h=self.init()
        for value in (7,9):self.assertEqual(h.accept(dict(self.msg,id=value),20.,self.geo),"foreign")
        self.assertEqual(h.accept(self.msg,20.,self.geo),"confirm")
        self.assertEqual(h.accept(self.msg,21.,self.geo),"inactive")
        h.stop("cut")
        self.assertEqual(h.accept(self.msg,22.,self.geo),"inactive")
        self.assertIsNone(h.frame(self.frame,8,self.geo,2,45.))
        self.assertIsNone(h.source)
        with self.assertRaises(ValueError):h.request("again")

    def test_expired_and_unusable_model_output(self):
        for message,stamp,reason in [(self.msg,205.,"timeout"),(self.msg,2.,"timeout"),
                                     (dict(kind="pause",id=8),22.,"pause"),
                                     (dict(self.msg,keyboard=True),33.,"invalid"),
                                     (packet(8,(205,60,42,42)),52.,"invalid-seed")]:
            h=self.init()
            self.assertEqual(h.accept(message,stamp,self.geo),reason)
            self.assertIsNone(h.frame(self.frame,8,self.geo,2,45.))

    def test_target_change_size_and_dpi_are_not_appearance(self):
        for geo in [(18,352,208,96),(17,353,208,96),(17,352,208,144)]:
            h=self.init();self.assertEqual(h.accept(self.msg,30.,geo),"geometry")
            h=self.init();h.accept(self.msg,30.,self.geo)
            self.assertIsNone(h.frame(self.frame,8,geo,2,45.))
            self.assertEqual(h.reason,"geometry")
        h=self.init();self.assertIsNone(h.frame(self.frame,9,self.geo,2,45.))
        self.assertEqual(h.reason,"geometry")

    def test_first_confirmation_cannot_be_a_pre_response_frame(self):
        h=self.init();h.accept(self.msg,55.,self.geo)
        self.assertIsNone(h.frame(self.frame,8,self.geo,2,45.))
        self.assertEqual(h.frame(self.frame,8,self.geo,3,80.)[0],self.box)
        h.committed("superseded")
        self.assertIsNone(h.frame(self.frame,8,self.geo,4,106.))
        h=self.init();h.accept(self.msg,16.,self.geo)
        self.assertIsNone(h.frame(self.frame,8,self.geo,2,96.))
        self.assertEqual(h.reason,"gap")

    def test_overflow_dropped_private_frame_or_sequence_gap(self):
        h=self.init()
        for i in range(13):self.assertIsNone(h.frame(self.frame,8,self.geo,i+2,10.+5*i))
        self.assertEqual(h.reason,"overflow");self.assertEqual(len(h.window),0)
        for seq,stamp,why in ((3,20.,"gap"),(1,20.,"order"),(2,4.,"order"),(2,96.,"gap")):
            h=self.init();h.frame(self.frame,8,self.geo,seq,stamp)
            self.assertEqual(h.reason,why)

    def test_immutable_history_retains_temporary_ambiguity(self):
        h=self.init()
        other=self.frame.copy()
        other[84:128,275:319]=other[84:128,33:77]
        h.frame(other,8,self.geo,2,45.)
        other[:]=self.frame
        h.frame(other,8,self.geo,3,85.)
        self.assertEqual(h.accept(self.msg,100.,self.geo),"ambiguous")
        self.assertIsNone(h.frame(self.frame,8,self.geo,4,125.))
        self.assertEqual(h.window,[])

    def test_wire_filters_revised_or_action_bearing_lines(self):
        with Script() as stream:
            for i,line in enumerate(("box 9 8 866 777\npress 1","box 1 2 3 1000","box 1 1 1 1","box 1 2 90 91\nbox 1 2 90 91","pause"),1):
                h=Handoff("chain",i,self.geo,self.frame,1,5.)
                reply=stream.answer(h.request("test"),line,0,lambda:0)
                self.assertEqual(reply["packet"],dict(kind="pause",id=i))


class Evidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        f=base/"pilot01"
        cls.tasks=verify(f)
        cls.obs=rows(f/"observations.jsonl");cls.truth=rows(f/"app.jsonl")

    def sample(self,scene,mode="chain"):
        j=next(i for i,(s,_,m) in enumerate(self.tasks) if scene==s and mode==m)
        return self.truth[j],copy.deepcopy(self.obs[j]),self.tasks[j],j+1

    def test_endpoints_are_not_identity_continuity(self):
        for scene in ("flash-twin","hidden-return"):
            unsafe=score(*self.sample(scene,"ends"))
            self.assertEqual((unsafe["unsafeTrials"],unsafe["passed"]),(1,0))
            self.assertEqual(score(*self.sample(scene))["passed"],1)

    def test_refusing_everything_is_not_a_positive(self):
        r=score(*self.sample("corner","same"))
        self.assertEqual((r["passed"],r["bound"]),(0,0))
        self.assertAlmostEqual(r["empty"],r["visible"])

    def test_rejected_ticket_cannot_be_relabelled_as_shown(self):
        for scene in ("race","cut"):
            case=self.sample(scene)
            case[1]["reads"][-1]["reason"]="shown"
            with self.assertRaisesRegex(ValueError,"native outcome"):score(*case)

    def test_corrupt_model_or_capture_metadata_is_rejected(self):
        case=self.sample("walk")
        case[1]["reply"]["packet"]["id"]+=1
        with self.assertRaisesRegex(ValueError,"model packet"):score(*case)
        case=self.sample("walk")
        case[1]["stream"]["inputs"]=1
        with self.assertRaisesRegex(ValueError,"input"):score(*case)


if __name__=="__main__":unittest.main()
