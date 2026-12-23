"""Failure-mode checks using synthetic buffers only."""
import base64,sys,unittest
from pathlib import Path
import numpy as np
import cv2
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"dsh-pulse/visual"))
from story_track import trace

box=[100,200,300,600]
dims=(200,100)

def sample(at,x=20,duplicate=False,blank=False):
    image=np.zeros((100,200,3),np.uint8)
    if not blank:
        patch=np.random.default_rng(102).integers(0,256,size=(40,40,3),dtype=np.uint8)
        image[20:60,x:x+40]=patch
        if duplicate:image[20:60,130:170]=patch
    return {"atMs":at,"jpeg":base64.b64encode(cv2.imencode(".jpg",image)[1]).decode()}

class TestPath(unittest.TestCase):
    def test_intermediate_gap_is_terminal(self):
        rows=[sample(0),sample(22,22),sample(113,23),sample(132,24)]
        tracked=trace(rows,dims,box)
        self.assertEqual((tracked["reason"],len(tracked["boxes"])),("gap",2))
        self.assertEqual(trace([rows[0],rows[-1]],dims,box,False)["reason"],"end")
    def test_missing_and_bad_geometry(self):
        self.assertEqual(trace([sample(4,blank=True)],dims,box)["reason"],"flat")
        self.assertEqual(trace([sample(5)],dims,[0,0,1,1])["reason"],"small")
        self.assertEqual(trace([sample(2)],(180,100),box)["reason"],"geometry")
        self.assertEqual(trace([sample(9),sample(8)],dims,box)["reason"],"order")
        bad=sample(25);bad["jpeg"]=base64.b64encode(b"not an image").decode()
        self.assertEqual(trace([sample(2),bad],dims,box)["reason"],"geometry")
    def test_twin_between_displayed_cells(self):
        rows=[sample(0),sample(20,duplicate=True),sample(41)]
        observed=trace(rows,dims,box)
        self.assertEqual((observed["reason"],len(observed["boxes"])),("ambiguous",1))
        self.assertEqual(trace(rows[::2],dims,box)["reason"],"end")
        self.assertEqual(trace([sample(0),sample(20,blank=True),sample(33)],dims,box)["reason"],"blank")

if __name__=="__main__":unittest.main()
