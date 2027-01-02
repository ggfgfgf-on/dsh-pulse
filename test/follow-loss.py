"""Independent synthetic observations only. Requires the optional OpenCV and NumPy stack."""
import sys
from pathlib import Path
import unittest
import cv2
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"visual"))
from pixel_follow import PixelFollow
from recovery import Recovery
from appearance import encoder
from reidentify import Reidentify

REGION=[100,200,300,500]

def scene(mode, x=32):
    img=np.full((200,320,3),44,np.uint8)
    patch=np.random.default_rng(46291).integers(0,256,(60,64,3),dtype=np.uint8)
    if mode=="hidden":return img
    if mode=="replacement":patch=255-patch
    img[40:100,x:x+64]=patch
    if mode=="twin":img[40:100,200:264]=patch
    return img

class FollowRecovery(unittest.TestCase):
    def test_return_after_long_absence(self):
        for kind in (Recovery,PixelFollow):
            tracker=kind(REGION)
            outputs=[tracker.step(scene("present"),n*80) for n in range(5)]
            first=outputs[-1];self.assertIsNotNone(first["region"])
            for i in range(5,32):
                missing=tracker.step(scene("hidden"),i*80)
                self.assertIsNone(missing["region"]);self.assertEqual(missing["status"],"searching")
            for i in range(32,36):
                self.assertIsNone(tracker.step(scene("twin"),i*80)["region"])
            for i in range(36,41):
                self.assertIsNone(tracker.step(scene("replacement"),i*80)["region"])
            for i in range(41,43):
                self.assertIsNone(tracker.step(scene("present",170),i*80)["region"])
            restored=tracker.step(scene("present",170),43*80)
            self.assertEqual(restored["status"],"candidate");self.assertIsNotNone(restored["region"])
            self.assertGreater(restored["segment"],first["segment"])
            self.assertEqual(restored["reason"],"reappeared")
            next_frame=tracker.step(scene("present",170),44*80)
            self.assertEqual(next_frame["segment"],restored["segment"])
            self.assertEqual(next_frame["reason"],"candidateOnly")
            self.assertIsNone(tracker.step(scene("hidden"),45*80)["region"])

    def test_twin_during_motion_and_revocation(self):
        for kind in (Recovery,PixelFollow):
            tracker=kind(REGION)
            for i in range(5):last=tracker.step(scene("present",32+i),i*80)
            self.assertIsNotNone(last["region"])
            duplicate=tracker.step(scene("twin",37),400)
            self.assertIsNone(duplicate["region"]);self.assertEqual(duplicate["reason"],"ambiguous")
            self.assertEqual(tracker.step(scene("present"),760)["reason"],"gap")
            self.assertEqual(tracker.step(scene("present"),840)["status"],"stopped")

    def test_weak_initial_image_and_geometry(self):
        for kind in (Recovery,PixelFollow):
            with self.assertRaises(ValueError):kind(REGION).step(scene("hidden"),0)
            tracker=kind(REGION);tracker.step(scene("present"),0)
            self.assertEqual(tracker.step(scene("present")[:190],80)["reason"],"geometry")
            self.assertEqual(tracker.step(scene("present"),160)["status"],"stopped")

    def test_brief_motion_pair_needs_two_measurements(self):
        for mode in ("present","twin","replacement","hidden"):
            tracker=PixelFollow(REGION)
            for i in range(7):
                self.assertIsNotNone(tracker.step(scene("present",32+10*i),80*i)["region"])
            for i in range(7,14):
                self.assertIsNone(tracker.step(scene("hidden"),80*i)["region"])
            first=tracker.step(scene(mode,172),1120)
            second=tracker.step(scene(mode,182),1200)
            self.assertIsNone(first["region"])
            if mode=="present":
                self.assertEqual(second["reason"],"reappeared")
                self.assertLess(abs(second["region"][0]-569),5)
            else:self.assertIsNone(second["region"])

    def test_stretched_shape_must_reconfirm_after_two_equal_sites(self):
        texture=np.random.default_rng(1652).integers(103,253,(12,16,3),dtype=np.uint8)
        def frame(mode,x=72):
            im=np.full((200,320,3),24,np.uint8)
            if mode=="seed":im[40:80,32:96]=cv2.resize(texture,(64,40))
            if mode in ("wide","twin"):
                im[60:88,x:x+80]=cv2.resize(texture,(80,28))
                if mode=="twin":im[135:163,210:290]=im[60:88,x:x+80]
            return im
        tracker=Recovery([100,200,300,400])
        for i in range(4):tracker.step(frame("seed"),80*i)
        for i,mode in enumerate(["gap","wide","wide","twin","twin","twin","wide","wide"],4):
            out=tracker.step(frame(mode),80*i)
            self.assertIsNone(out["region"])
        for j in range(8):
            out=tracker.step(frame("wide",72+j),80*(12+j))
            self.assertEqual(out["reason"],"reappeared" if not j else "candidateOnly")
            x,y,r,b=out["region"]
            self.assertLess(abs((r-x)*.32-80),4)
            self.assertLess(abs((b-y)*.2-28),4)

    def test_interrupted_motion_cannot_confirm_across_a_frame_gap(self):
        for kind in (PixelFollow,Recovery):
            tr=kind(REGION)
            for i in range(5):tr.step(scene("present",32+4*i),i*80)
            tr.step(scene("hidden"),400)
            self.assertIsNone(tr.step(scene("present",60),480)["region"])
            self.assertEqual(tr.step(scene("present",64),740)["status"],"stopped")
            self.assertIsNone(tr.step(scene("present",68),820)["region"])

    @unittest.skipUnless(hasattr(cv2,"SIFT_create"),"optional SIFT features")
    def test_rotated_recheck_hands_off_and_refuses_a_second_site(self):
        cv2.setRNGSeed(1234)
        def sample(angle,kind,index=0):
            im=np.full((200,320,3),42,np.uint8)
            p=np.random.default_rng(971).integers(0,255,(40,48,3),dtype=np.uint8)
            p=cv2.resize(p,(96,80),interpolation=cv2.INTER_CUBIC)
            tile=cv2.warpAffine(p,cv2.getRotationMatrix2D((48,40),angle,.94 if angle else 1.),(96,80),borderValue=(42,42,42))
            if kind=="blank":return im
            if kind=="swap":tile=255-tile
            x=32 if kind=="pin" else 124+index
            im[40:120,x:x+96]=tile
            if kind=="pair":im[115:195,8:104]=tile
            return im
        for mode in ("return","swap","pair"):
            tracker=Recovery([100,200,400,600])
            for i in range(4):tracker.step(sample(0,"pin"),80*i)
            for i in (4,5):tracker.step(sample(0,"blank"),80*i)
            frames=[tracker.step(sample(23,mode,j),(6+j)*80) for j in range(12)]
            if mode=="return":
                self.assertFalse(any(row["region"] for row in frames[:2]))
                self.assertTrue(all(row["region"] for row in frames[-6:]))
                self.assertEqual(sum(row["reason"]=="reappeared" for row in frames),1)
                self.assertIsNone(tracker.step(sample(23,"pair",12),18*80)["region"])
            else:self.assertFalse(any(row["region"] for row in frames))

class AppearanceRecovery(unittest.TestCase):
    @staticmethod
    def card(kind="original",x=20):
        rng=np.random.default_rng(98107)
        img=np.full((190,320,3),52,np.uint8)
        if kind=="empty":return img
        z=cv2.resize(rng.integers(40,201,(9,13,3),dtype=np.uint8),(66,48))
        if kind=="palette":z=z[:,:,::-1]
        if kind=="insert":z[12:40,18:55]=cv2.resize(rng.integers(28,211,(4,6,3),dtype=np.uint8),(37,28))
        if kind!="original":z=cv2.convertScaleAbs(z,alpha=.93,beta=17)
        img[50:98,x:x+66]=z
        if kind=="twin":img[120:168,215:281]=z
        return img

    def test_replacement_after_gap_cannot_bypass_checks_via_another_search(self):
        for kind in ("palette","insert","twin","same"):
            tracker=Recovery([62,263,269,516])
            for n in range(9):out=tracker.step(self.card(),n*80)
            self.assertIsNotNone(out["region"])
            for n in range(9,37):self.assertIsNone(tracker.step(self.card("empty"),n*80)["region"])
            seen=[tracker.step(self.card(kind,90+j),j*80)["region"] for j in range(37,55)]
            self.assertEqual(any(seen),kind=="same")

    def test_neural_hypothesis_cannot_renew_its_own_clock_or_train_its_gallery(self):
        bank=Reidentify(self.card(),(20,50,86,98))
        for i in range(12):bank.step(self.card(),(20,50,86,98),"candidate",i*80)
        memory=tuple(bank.gallery)
        for i in range(12,40):self.assertIsNone(bank.step(self.card("empty"),None,"lost",i*80))
        observed=[bank.step(self.card("same",100+i),None,"lost",i*80) for i in range(40,58)]
        self.assertFalse(any(observed[:6]));self.assertTrue(all(observed[-5:]))
        self.assertEqual(tuple(bank.gallery),memory)
        self.assertIsNone(bank.step(self.card("twin",158),None,"lost",58*80))
        self.assertFalse(bank.active)
        for i in range(59,202):last=bank.step(self.card("same",158),None,"lost",i*80)
        self.assertIsNone(last);self.assertFalse(bank.gallery);self.assertIsNone(bank.pending)

    def test_feature_batch_is_per_candidate_and_stable_across_order(self):
        net=encoder();a=self.card()[50:98,20:86];b=self.card("palette")[50:98,20:86]
        x,y=net.encode([a,b]);v,w=net.encode([b,a])
        np.testing.assert_allclose(x,w,atol=2e-5);np.testing.assert_allclose(y,v,atol=2e-5)
        self.assertAlmostEqual(float(x@x),1.,places=4)
        self.assertLess(float(x@y),.95)


    def test_renewal_requires_changing_verified_frames_and_never_writes_the_gallery(self):
        bank=Reidentify(self.card(),(20,50,86,98))
        for i in range(12):bank.step(self.card(),(20,50,86,98),"candidate",i*80)
        before=tuple(bank.gallery);primary=bank.seen
        # Simulate timestamps, not a real-time endurance run.
        for i in range(12,220):
            result=bank.step(self.card("same",120+i%8),None,"lost",i*80)
        self.assertIsNotNone(result);self.assertGreater(bank.evidence.renewals,0)
        self.assertEqual(bank.seen,primary);self.assertEqual(tuple(bank.gallery),before)
        self.assertIsNone(bank.step(self.card("same",124),None,"absent",220*80))
        self.assertIsNone(bank.pending);self.assertFalse(bank.active)
        for i in range(221,410):result=bank.step(self.card("empty"),None,"lost",i*80)
        self.assertIsNone(result);self.assertFalse(bank.gallery);self.assertIsNone(bank.evidence.until)

    def test_independent_absence_check_prevents_self_confirming_identity(self):
        from independent import Evidence
        patch=self.card()[50:98,20:86];ev=Evidence(patch);ev.until=15000
        candidate=self.card("insert")[50:98,20:86]
        for n in range(12):
            self.assertFalse(ev.check(candidate,(10,10,76,58),ev.pin,14000+n*80,True))
        self.assertEqual(ev.renewals,0);self.assertEqual(ev.until,15000)
        self.assertFalse(ev.primary(255-patch,(10,10,76,58)))


if __name__=="__main__":
    cv2.setNumThreads(1);unittest.main()
