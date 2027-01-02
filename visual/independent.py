"""Separately initialized verifier and learned rejection of non-matching pairs."""
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import cv2
from appearance import Encoder


VERIFIER_HASH = "f08d283cadec8a91928ec64aa6a3808e31f50cb7ce8153e4cd8844cff1cde079"


class Verifier(Encoder):
    def __init__(self,raw):
        super().__init__(raw)
        model=json.loads(raw)
        self.head=[np.asarray(x,dtype=np.float32) for x in model["head"]]
        if ([a.shape for a in self.head]!=[(32,129),(32,),(1,32),(1,)] or
                not all(np.isfinite(a).all() for a in self.head)):
            raise ValueError("Bad verifier parameters")

    def score(self,a,b):
        # Symmetric comparison; a logit, not a calibrated identity probability.
        a,b=np.broadcast_arrays(a,b);product=a*b
        x=np.concatenate((product,np.abs(a-b),product.sum(axis=-1,keepdims=True)),axis=-1)
        w,u,v,bias=self.head
        return (np.maximum(x@w.T+u,0)@v.T+bias)[...,0]


@lru_cache(maxsize=1)
def verifier():
    path=Path(__file__).with_name("verifier-v1.json")
    with path.open("rb") as stream:raw=stream.read(900001)
    if len(raw)>900000 or sha256(raw.replace(b"\r\n",b"\n")).hexdigest()!=VERIFIER_HASH:
        raise ValueError("Verifier integrity check failed")
    return Verifier(raw)


class Evidence:
    """The retrieval score is not an input to this independent decision."""
    def __init__(self,patch):
        self.height,self.width=patch.shape[:2]
        self.net=verifier()
        self.reference=cv2.resize(patch,(24,18),interpolation=cv2.INTER_AREA)
        self.pin=self.net.encode([patch])[0]
        self.distractor=False;self.sizes=[];self.settle=0
        self.reset_run()
        self.until=None;self.renewals=0;self.rejected=0

    def reset_run(self):
        self.streak=0;self.last_crop=None;self.last_position=None
        self.started=None;self.fresh=False

    def primary(self,patch,box,pose=None):
        x,y,r,b=box;w,h=r-x,b-y
        if pose is not None:
            matrix,aw,ah=pose
            transform=matrix*np.float64([[w/aw],[h/ah]])
            patch=cv2.warpAffine(patch,transform,(self.width,self.height),
                                 flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
        # A polarity inversion or flat patch is an explicit visual contradiction,
        # even when the learned metric is invariant to illumination.
        probe=cv2.resize(patch,(24,18),interpolation=cv2.INTER_AREA)
        if probe.std()<4 or cv2.matchTemplate(probe,self.reference,cv2.TM_CCOEFF_NORMED)[0,0]<-.65:
            self.rejected+=1;return False
        z=self.net.encode([patch])[0]
        score=float(z@self.pin)
        if not self.sizes and score<.18 and self.net.score(self.pin,z)<-2:
            self.distractor=True
        if self.distractor and score>.42:self.distractor=False
        self.sizes=(self.sizes+[(w*h)**.5])[-8:]
        # A contracting part must not become the new reference for a whole object.
        shrinking=len(self.sizes)>=5 and self.sizes[-1]<.81*max(self.sizes[:-1])
        if shrinking:self.settle=3
        elif self.settle:self.settle-=1
        if self.distractor or self.settle:
            self.rejected+=1
            return False
        return True

    def check(self,patch,box,ref,stamp,extended):
        z=self.net.encode([patch])[0]
        similarity=float(ref@z);logit=float(self.net.score(ref,z))
        if similarity<.52 or logit<-1.6:
            self.rejected+=1;self.reset_run();return False
        # A short pass is not enough to extend a lease. Identical replays
        # or a withheld candidate cannot advance the independent renewal clock.
        if similarity<.71 or logit<.69:
            self.reset_run()
            # Once beyond the unassisted lifetime only a new, independently
            # verified run can be reported. Weak evidence never renews memory.
            return not extended
        if not self.streak:self.started=stamp
        if self.last_crop is not None and (box!=self.last_position or not np.array_equal(patch,self.last_crop)):
            self.fresh=True
        self.last_crop=patch.copy();self.last_position=box;self.streak+=1
        confirmed=not extended or self.streak>=3
        if self.streak>=5 and self.fresh and stamp-self.started>=120:
            if self.until is not None and self.until-stamp<4500:
                # Only sustained, stronger evidence earns another full horizon.
                horizon=15000 if similarity>=.80 and logit>=2 else 10000
                self.until=stamp+horizon;self.renewals+=1
            self.streak=3;self.started=stamp;self.fresh=False
        return confirmed
