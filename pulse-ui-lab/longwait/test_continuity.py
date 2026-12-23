import sys
import unittest
from pathlib import Path

import cv2

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from setup_lab import Continuity,selection,normalized
from stimuli import image
from watch import array_bytes


class Delayed(unittest.TestCase):
    geo=(99,352,208,96)
    text="find target"

    def px(self,scene="steady",i=0):
        return cv2.cvtColor(image(scene,803,i),cv2.COLOR_BGRA2BGR)

    def start(self,epoch=1,frame=None):
        b=Continuity(epoch,self.text,self.geo,self.px() if frame is None else frame,1,0.)
        p=b.request();b.prepare()
        self.assertEqual(set(p),{"kind","id","jpeg","text"})
        return b

    def packet(self,epoch=1):
        l,t,r,b=normalized(selection(803))
        return dict(kind="candidate",id=epoch,left=l,top=t,right=r,bottom=b)

    def test_fresh_frame_required_and_reply_cannot_be_reused(self):
        b=self.start()
        self.assertEqual(b.accept(self.packet(2),20.,self.geo,self.text),"foreign")
        self.assertEqual(b.accept(self.packet(),60.,self.geo,self.text),"confirm")
        self.assertEqual(b.accept(self.packet(),60.,self.geo,self.text),"inactive")
        self.assertIsNone(b.frame(self.px(),1,self.geo,2,50.))
        self.assertIsNotNone(b.frame(self.px(),1,self.geo,3,100.))
        b.committed("superseded")
        self.assertIsNone(b.frame(self.px(),1,self.geo,4,150.))
        self.assertEqual(array_bytes(b),0)

    def test_jpeg_source_and_task_are_immutable(self):
        original=self.px();b=self.start(frame=original);original[:]=0
        self.assertGreater(b.source.max(),100)
        self.assertEqual(b.accept(self.packet(),5.,self.geo,"other"),"task-changed")
        self.assertIsNone(b.source)
        with self.assertRaises(ValueError):b.request()

    def test_continuity_failure_survives_later_identical_pixels(self):
        for scene in ("vanish","twin"):
            b=self.start()
            for i in range(1,21):
                self.assertIsNone(b.frame(self.px(scene,i),1,self.geo,i+1,i*50.))
            self.assertNotEqual(b.accept(self.packet(),1010.,self.geo,self.text),"confirm")
            self.assertIsNone(b.frame(self.px(),1,self.geo,22,1050.))
            self.assertFalse(b.window)
            self.assertEqual(array_bytes(b),0)

    def test_boundaries_are_fail_closed(self):
        for seq,time,why in ((3,50.,"gap"),(2,91.,"gap"),(2,float("nan"),"gap")):
            b=self.start();b.frame(self.px(),1,self.geo,seq,time)
            self.assertEqual(b.reason,why)
        self.assertEqual(self.start().accept(self.packet(),4000.,self.geo,self.text),"timeout")
        self.assertEqual(self.start().accept(self.packet(),20.,(99,352,208,144),self.text),"geometry")
        self.assertEqual(self.start().accept(dict(self.packet(),key="extra"),40.,self.geo,self.text),"invalid")
        self.assertEqual(self.start().accept(dict(kind="pause",id=1),55.,self.geo,self.text),"pause")

    def test_candidate_limit_is_not_top_k_truncation(self):
        px=self.px()
        for i in range(5):cv2.circle(px,(28+i*63,51),9,(33,211,85),-1)
        h=self.start(frame=px)
        self.assertEqual(h.reason,"over-capacity")
        self.assertEqual(array_bytes(h),0)

    def test_same_pose_memory_does_not_grow(self):
        b=self.start();size=array_bytes(b)
        for seq in range(2,78):
            b.frame(self.px(),1,self.geo,seq,(seq-1)*50.)
            self.assertEqual(array_bytes(b),size)
            self.assertFalse(b.window)
        self.assertEqual(b.accept(self.packet(),3860.,self.geo,self.text),"confirm")
        self.assertTrue(b.frame(self.px(),1,self.geo,78,3890.))


if __name__=="__main__":unittest.main()
