"""Pixel-only observation. A break ends an appearance, never infers an identity."""
import math
import cv2
import numpy as np
from fluid_patch import FluidPatch

def crop_at(img,region):
    h,w=img.shape[:2]
    x,y,r,b=[round(v*extent/1000) for v,extent in zip(region,(w,h,w,h))]
    if not (0<=x<r<=w and 0<=y<b<=h and min(r-x,b-y)>=20 and max(r-x,b-y)<=250):raise ValueError("size")
    return (x,y,r-x,b-y)

def midpoint(box):
    x,y,w,h=box;return np.array([x+w*.5,y+h*.5])

class PixelFollow:
    def __init__(self,region,policy="adaptive"):
        self.region=region;self.policy=policy;self.segment=1;self.last=None;self.good=None
        self.shape=None;self.failed=None;self.motion=None;self.hold=None;self.pending=None
        self.factor=1.;self.slow=0;self.swaps=0;self.velocity=np.zeros(2);self.score=1.

    def result(self,status,reason,box=None):
        if status=="stopped":self.failed=reason
        region=None
        if box is not None:
            h,w=self.shape[:2];x,y,bw,bh=box
            region=[round(v*1000/n) for v,n in zip((x,y,x+bw,y+bh),(w,h,w,h))]
        return dict(status=status,reason=reason,region=region,segment=self.segment,
            scale="full" if self.factor==1 else "small",switches=self.swaps)

    def choose(self):
        if self.policy=="full" or self.hold is not None:return 1.
        if self.policy=="small":return .75 if min(self.anchor.shape[:2])>=30 else 1.
        if min(self.anchor.shape[:2])<48 or min(self.box[2:])<44 or self.score<.86 or self.speed>.055:
            self.slow=0;return 1.
        self.slow+=1
        return .75 if self.slow>=4 else self.factor

    def resize(self,img):
        return img if self.factor==1 else cv2.resize(img,None,fx=.75,fy=.75,interpolation=cv2.INTER_AREA)

    def transition(self,factor):
        if factor==self.factor:return
        # Map both the immutable anchor and last observed pose; do not re-seed on
        # the last crop. Otherwise a scale switch can silently adopt an impostor.
        old=self.motion;prev=self.factor;self.factor=factor;self.swaps+=1
        if old is None:return
        initial=self.resize(self.initial);selection=crop_at(initial,self.region)
        new=FluidPatch(initial,selection,old.last,max_gap=.240001)
        new.gray=cv2.cvtColor(self.resize(self.previous),cv2.COLOR_BGR2GRAY)
        transform=old.affine.copy();transform[:,2]*=factor/prev
        new.affine=transform;new.last=old.last;new.scale=old.scale;new.angle=old.angle
        self.motion=new

    def locate(self,image,stamp):
        delay=stamp-self.good
        if delay>1300:return self.result("stopped","timeout")
        self.transition(1.)
        gray=cv2.cvtColor(image,cv2.COLOR_BGR2GRAY);h,w=gray.shape
        source=cv2.cvtColor(self.anchor,cv2.COLOR_BGR2GRAY);hits=[];bw,bh=self.box[2:]
        for tw,th in {(source.shape[1],source.shape[0]),(bw,bh)}:
            if tw>w or th>h:continue
            needle=cv2.resize(source,(tw,th));scores=cv2.matchTemplate(gray,needle,cv2.TM_CCOEFF_NORMED)
            for _ in range(2):
                _,value,_,(x,y)=cv2.minMaxLoc(scores)
                if value<.80:break
                hits.append((value,(x,y,tw,th)))
                scores[max(0,y-th//2):y+th//2+1,max(0,x-tw//2):x+tw//2+1]=-1
        if not hits:self.pending=None;return self.result("searching","obscured")
        best,box=max(hits,key=lambda pair:pair[0]);center=midpoint(box)
        if any(np.linalg.norm(center-midpoint(b))>min(b[2:])*.55 and score>=best-.11 for score,b in hits):
            return self.result("stopped","ambiguous")
        forecast=midpoint(self.box)+self.velocity*min(delay,650)
        if np.linalg.norm(center-forecast)>max(32.,min(bw,bh)*.95):return self.result("stopped","jump")
        x,y,tw,th=box;candidate=image[y:y+th,x:x+tw]
        reference=cv2.resize(self.anchor,(tw,th))
        if best<.89 or np.mean(cv2.absdiff(reference,candidate))>24:
            self.pending=None;return self.result("searching","uncertain")
        if self.pending is None or np.linalg.norm(center-self.pending)>.40*min(tw,th):
            self.pending=center;return self.result("searching","confirming")
        self.motion=FluidPatch(image,box,stamp/1000,max_gap=.240001)
        reason,matched=self.motion.observe(image,stamp/1000)
        if matched is None:return self.result("stopped",reason)
        self.segment+=1;self.hold=None;self.pending=None;self.velocity[:]=0;self.speed=0.;self.slow=0
        self.good=stamp;self.previous=image;self.box=box;self.score=best
        return self.result("candidate","reappeared",box)

    def step(self,img,stamp,control=None):
        if self.failed:return self.result("stopped",self.failed)
        if control is not None:return self.result("stopped","protocol")
        if not math.isfinite(stamp) or stamp<0 or self.last is not None and not 0<stamp-self.last<=240:return self.result("stopped","gap")
        if self.shape is not None and self.shape!=img.shape:return self.result("stopped","geometry")
        self.last=stamp
        if self.shape is None:
            self.initial=img;self.shape=img.shape;self.box=crop_at(img,self.region);self.speed=0.
            x,y,bw,bh=self.box;self.anchor=img[y:y+bh,x:x+bw].copy()
            self.factor=self.choose();self.motion=FluidPatch(self.resize(img),crop_at(self.resize(img),self.region),stamp/1000,max_gap=.240001)
        if self.hold is not None:return self.locate(img,stamp)
        self.transition(self.choose())
        reason,current=self.motion.observe(self.resize(img),stamp/1000)
        if current is None:
            if self.good is None or reason not in ("lost","motion","appearance"):return self.result("stopped",reason)
            self.motion=None;self.hold=stamp;self.pending=None;self.slow=0
            return self.result("searching","obscured")
        x,y,bw,bh=[round(v/self.factor) for v in current];h,w=img.shape[:2]
        box=(x,y,min(w-x,bw),min(h-y,bh))
        if self.good is not None:
            speed=(midpoint(box)-midpoint(self.box))/(stamp-self.good)
            self.speed=float(np.linalg.norm(speed));self.velocity=.35*self.velocity+.65*speed
        self.good=stamp;self.previous=img;self.box=box;self.score=self.motion.quality
        return self.result("following","match",box)
