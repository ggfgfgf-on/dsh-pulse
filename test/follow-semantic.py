"""Synthetic read-only scenes exercising delayed decisions, re-localization and abstention."""
from pathlib import Path
import sys
import unittest
import numpy as np
import cv2
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"visual"))
from semantic_review import SemanticReview
from recovery import Recovery
from auto_follow import AutoFollow
from view_bank import bands

PIN=[100,200,300,500]
EVENT="63bde231-8a36-4828-8189-477318de8033"
def scene(x=32,kind="same",seed=7193):
    image=np.full((200,320,3),32,np.uint8)
    if kind=="gone":return image
    crop=cv2.resize(np.random.default_rng(seed).integers(18,234,(18,22,3),dtype=np.uint8),(64,60))
    if kind=="other":crop=255-crop
    image[40:100,x:x+64]=crop
    if kind=="twin":image[123:183,240:304]=crop
    return image


def local(status="lost",region=None):
    return dict(status="candidate" if region else "searching",region=region,segment=1,reason=status,scale="full")


def choice(skill="track",**fields):
    return {"answer":dict(event=EVENT,skill=skill,**fields)}


class TestSemantic(unittest.TestCase):
    def setUp(self):
        self.review=SemanticReview(PIN,"model")
        self.initial=self.review.step(scene(),0,local(),dict(event=EVENT,images=True))

    def test_auto_rejects_competing_groups_and_never_adopts_a_template_on_an_old_location(self):
        image=scene();patch=cv2.resize(image[40:100,32:96],(32,32),interpolation=cv2.INTER_AREA)
        shade=cv2.cvtColor(patch,cv2.COLOR_BGR2GRAY)
        view=dict(box=PIN,aspect=16000,chroma=np.rint(bands(patch)).astype(int).tolist(),
                  shade="".join(format(round(float(x)/17),"x") for x in shade.flat))
        self.assertEqual(AutoFollow(PIN,[[view]]).step(image,0)["family"],1)
        for groups in ([],[[view],[dict(view)]]):
            out=AutoFollow(PIN,groups).step(image,0)
            self.assertEqual((out["family"],out["route"]),(0,"pixel"))
        other=AutoFollow(PIN,[[view]]).step(scene(kind="other"),0)
        self.assertEqual(other["family"],0)

    def test_delayed_pick_uses_new_measurements_and_expires(self):
        self.assertIsNone(self.initial["region"])
        self.assertEqual(set(self.initial["review"]["images"]),{"current","reference"})
        plan=dict(frames=4,ms=600,onLoss="wait")
        for j in range(1,12):
            out=self.review.step(scene(128+j),j*80,local(),choice(box=PIN,plan=plan) if j==1 else None)
            if 4<=j<=8:
                self.assertEqual(out["reason"],"reviewed")
                self.assertLess(abs(out["region"][0]*.32-128-j),1)
            else:self.assertIsNone(out["region"])

    def test_moved_twins_replacements_and_wrong_generations_never_yield_a_position(self):
        for kind in ("twin","other","gone","expired","wrong","dimensions","timeout"):
            tr=SemanticReview(PIN,"model")
            tr.step(scene(),0,local(),dict(event=EVENT))
            cmd=choice(box=PIN)
            if kind=="wrong":cmd["answer"]["event"]="different"
            if kind=="expired":
                for j in range(1,321):tr.step(scene(),j*80,local())
            for j in range(1,7):
                frame=scene(96,kind)
                if kind=="dimensions":frame=frame[:192]
                at=(j+(320 if kind=="expired" else 5 if kind=="timeout" else 0))*80
                out=tr.step(frame,at,local(),cmd if j==1 else None)
                self.assertIsNone(out["region"],kind)
                if kind in ("dimensions","timeout"):self.assertEqual(out["status"],"stopped");break

    def test_cut_cancels_a_verified_choice_even_when_the_same_patch_remains(self):
        for j in range(1,4):
            out=self.review.step(scene(),j*80,local(),choice(box=PIN) if j==1 else None)
        self.assertIsNotNone(out["region"])
        cut=scene();cut[100:,:,:]=226
        for j in range(4,8):
            out=self.review.step(cut,j*80,local())
            self.assertIsNone(out["region"])
        self.assertEqual(out["review"]["state"],"expired")

    def test_coarse_shortlist_is_not_pixels_and_must_still_match(self):
        tr=SemanticReview(PIN,"hybrid")
        prompted=tr.step(scene(),0,local(),dict(event=EVENT,images=False))
        self.assertFalse(prompted["review"]["images"])
        item=prompted["review"]["candidates"][0]
        self.assertEqual(set(item),{"slot","column","row","size","match"})
        for j in range(1,5):
            out=tr.step(scene(134+j),80*j,local(),choice("pick",slot=1) if j==1 else None)
        self.assertIsNotNone(out["region"])
        self.assertGreater(out["region"][0],360)
        self.assertIsNone(tr.step(scene(139),400,local("ambiguous"))["region"])

    def test_unrelated_region_is_rejected_and_absence_expires(self):
        out=self.review.step(scene(),80,local(),choice(box=[650,300,870,600]))
        self.assertEqual(out["review"]["state"],"rejected")
        tr=SemanticReview(PIN,"hybrid")
        tr.step(scene(),0,local(),dict(event=EVENT,images=True))
        out=tr.step(scene(),80,local("match",PIN),choice("absent"))
        self.assertIsNone(out["region"])
        for i in range(2,13):out=tr.step(scene(),i*80,local("match",PIN))
        self.assertEqual(out["region"],PIN)

    def test_absent_reopens_on_consecutive_fresh_measurements_not_an_elapsed_timer(self):
        tr=SemanticReview(PIN,"hybrid")
        tr.step(scene(),0,local(),dict(event=EVENT))
        tr.step(scene(),80,local(),choice("absent",resumeFrames=2))
        self.assertIsNone(tr.step(scene(),160,local("match",PIN))["region"])
        self.assertIsNone(tr.step(scene(),240,local("ambiguous"))["region"])
        self.assertIsNone(tr.step(scene(),320,local("match",PIN))["region"])
        self.assertEqual(tr.step(scene(),400,local("match",PIN))["region"],PIN)

    def test_local_recovery_before_capture_suppresses_images_and_old_answer(self):
        tr=SemanticReview(PIN,"hybrid")
        result=tr.step(scene(),0,local("match",PIN),dict(event=EVENT,images=True,unlessRecovered=True))
        self.assertTrue(result["review"]["superseded"])
        self.assertNotIn("images",result["review"])
        self.assertIsNone(tr.event)
        self.assertEqual(result["region"],PIN)

    def test_reference_recovery_plan_is_bounded_by_original_deadline(self):
        # Missing on the first check: the plan may switch once to the pinned view.
        cmd=choice(box=PIN,plan=dict(frames=3,ms=600,onLoss="reference"))
        first=self.review.step(scene(kind="gone"),80,local(),cmd)
        self.assertIsNone(first["region"])
        for j in range(2,10):
            out=self.review.step(scene(122),j*80,local())
            self.assertEqual(out["region"] is not None,4<=j<=8)


if __name__=="__main__":
    cv2.setNumThreads(1);unittest.main()
