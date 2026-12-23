"""Deterministic lifecycle and appearance-boundary tests over supplied synthetic images."""
from pathlib import Path
import sys,unittest,numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import ViewBank,read,decode,fetch
from view_bank import cv2

class Boundaries(unittest.TestCase):
    def setUp(self):
        self.refs=read("main-training")["views"]
        self.stream=fetch("main",next(x for x in read("main-capture") if x["index"]==0 and x["size"]==0))
        self.image=decode(self.stream["frames"][0]);self.bank=ViewBank(self.refs)
    def test_skip_drops_confirmation_and_calibration(self):
        t=self.bank;img=self.image
        self.assertIsNone(t.step(img,0)["region"]);self.assertIsNone(t.step(img,160,gap=True)["region"])
        self.assertIsNotNone(t.step(img,240)["region"])
        for at in (320,400,480):t.step(img,at)
        self.assertTrue(t.calibration);self.assertIsNone(t.step(img,640,gap=True)["region"]);self.assertFalse(t.calibration)
        self.assertIsNotNone(t.step(img,720)["region"])
    def test_shifted_twin_cannot_be_hidden_by_calibration(self):
        t=self.bank;img=self.image;t.step(img,0);t.step(img,80);h,w=img.shape[:2]
        hits=[];base=t.views[0][3]
        for offset in range(8,29):
            twin=img.copy();tile=img[110:178,62:130,:].astype(np.int16);tile[:,:,[0,2]]+=offset
            twin[110:178,310:378]=np.clip(tile,0,255).astype(np.uint8);gray=cv2.cvtColor(twin,cv2.COLOR_BGR2GRAY)
            for site in t.propose(gray) or []:
                if site[0][1]<260:continue
                for option in site:
                    result=t.refine(twin,gray,option)
                    if result and result[0]>=.77 and np.mean(abs(result[5]-base))>2.06:hits.append((twin,result))
            if hits:break
        self.assertTrue(hits);img,hit=hits[0];t.calibration[0]=base-np.sign(hit[5]-base)
        self.assertGreater(np.mean(abs(t.calibration[0]-hit[5])),3)
        result=t.step(img,160);self.assertEqual(result["reason"],"ambiguous");self.assertIsNone(result["region"])
    def test_weak_and_nonvisual_sources(self):
        with self.assertRaises(ValueError):ViewBank([{**self.refs[0],"shade":"5"*1024}])
        self.assertEqual(self.bank.step(self.image,0,[0,0,1,1])["reason"],"protocol")
    def test_time_and_geometry(self):
        t=self.bank;t.step(self.image,20);self.assertEqual(t.step(self.image,270)["reason"],"gap")
        t=ViewBank(self.refs);t.step(self.image,20);self.assertEqual(t.step(self.image[:200],60)["reason"],"geometry")
if __name__=="__main__":unittest.main()
