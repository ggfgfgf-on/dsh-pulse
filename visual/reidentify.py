"""Appearance-assisted re-acquisition. All results are current measurements, never actions."""
from collections import deque
import cv2
import numpy as np
from appearance import encoder
from independent import Evidence, verifier


def gray(image):
    return cv2.cvtColor(image,cv2.COLOR_BGR2GRAY)


def centre(box):
    x,y,r,b=box
    return (x+r)*.5,(y+b)*.5


def distance(a,b):
    x,y=centre(a);u,v=centre(b)
    return ((x-u)**2+(y-v)**2)**.5 / min(a[2]-a[0],a[3]-a[1],b[2]-b[0],b[3]-b[1])


def sample(frame,box):
    x,y,r,b=box
    return frame[y:b,x:r]


def refine(image,box,ref):
    # For small rescaled objects, a peak can be a texture fragment. Use the
    # foreground mass around it to correct centring, not to invent a new size.
    x,y,r,b=box;w=r-x;h=b-y
    if w>.90*ref.luma.shape[1]:return box
    l=max(0,x-w//2);t=max(0,y-h//2)
    tile=image[t:b+h//2,l:r+w//2]
    inside=sample(image,box)
    bias=cv2.mean(inside)[0]-cv2.mean(tile)[0]
    if abs(bias)<12:return box
    flag=cv2.THRESH_BINARY_INV if bias<0 else cv2.THRESH_BINARY
    _,mask=cv2.threshold(tile,0,255,flag|cv2.THRESH_OTSU)
    mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8))
    _,labels,stats,centres=cv2.connectedComponentsWithStats(mask)
    label=int(labels[(y+b)//2-t,(x+r)//2-l])
    if not label or not .35*w*h<=stats[label,cv2.CC_STAT_AREA]<=1.9*w*h:return None
    cx,cy=centres[label];a,d=centre(box)
    if abs(cx+l-a)>.4*w or abs(cy+t-d)>.4*h:return None
    xo=round((cx+l+.5-a)*.6);yo=round((cy+t+.5-d)*.6)
    if x+xo<0 or y+yo<0 or r+xo>image.shape[1] or b+yo>image.shape[0]:return None
    return x+xo,y+yo,r+xo,b+yo


class Palette:
    """Reject palette swaps and local substitutions under a shared brightness change."""
    def __init__(self,crop):
        self.rgb=self.reduce(crop)
        self.chroma=self.rgb-self.rgb.mean(axis=2,keepdims=True)
        self.spread=self.chroma.std()

    @staticmethod
    def reduce(patch):
        return cv2.resize(patch,(16,12),interpolation=cv2.INTER_AREA).astype(np.float32)

    def accepts(self,patch,coverage=None):
        image=self.reduce(patch)
        reference=self.rgb;chroma=self.chroma
        if coverage is not None:
            # Rotated corners may lie outside the verified crop. Black padding
            # is not an observed change to the object.
            valid=cv2.resize(coverage,(16,12),interpolation=cv2.INTER_AREA)>.99
            if valid.sum()<valid.size*.55:return False
            image=image[valid];reference=reference[valid];chroma=chroma[valid]
        if self.spread>=12:
            other=image-image.mean(axis=-1,keepdims=True)
            if other.std()>=8 and np.sum(chroma*other)<.38*np.linalg.norm(chroma)*np.linalg.norm(other):
                return False
        # A uniform exposure shift can align most of a replaced object. Check
        # the residual for a substantial changed area within an aligned border.
        difference=(image-reference).reshape(-1,3)
        residual=np.linalg.norm(difference-np.median(difference,axis=0),axis=1)
        return not (np.median(residual)<12 and np.count_nonzero(residual>52)>.12*residual.size)


class View:
    def __init__(self,crop,feature):
        self.feature=feature
        self.palette=Palette(crop)
        self.independent=verifier().encode([crop])[0]
        self.luma=gray(crop).copy()
        self.swatch=cv2.resize(crop,(6,5),interpolation=cv2.INTER_AREA)
        self.templates=[]
        h,w=self.luma.shape
        for factor in (.68,.84,1.,1.20):
            a,b=round(w*factor),round(h*factor)
            if min(a,b)>=11:
                self.templates.append(cv2.resize(self.luma,(a,b),interpolation=cv2.INTER_AREA))


class Reidentify:
    """Only primary observations teach the gallery; independent checks can extend its life."""
    def __init__(self,frame,seed):
        initial=sample(frame,seed)
        self.net=encoder()
        self.pin=View(initial,self.net.encode([initial])[0])
        self.evidence=Evidence(initial)
        self.gallery=deque(maxlen=2)
        self.observed=0;self.missing=0
        self.seen=None
        self.support=0
        self.pending=None;self.active=False;self.contested=False

    def remember(self,frame,box):
        patch=sample(frame,box)
        if min(patch.shape[:2])<14 or gray(patch).std()<15:return
        feature=self.net.encode([patch])[0]
        if feature@self.pin.feature<.52:return
        if self.gallery and feature@self.gallery[-1].feature>.98:return
        self.gallery.append(View(patch,feature))

    def search(self,frame,image):
        rows,cols=image.shape;options=[]
        for ref in (self.pin,*self.gallery):
            for template in ref.templates:
                h,w=template.shape
                if h>rows or w>cols:continue
                field=cv2.matchTemplate(image,template,cv2.TM_CCOEFF_NORMED)
                _,peak,_,(x,y)=cv2.minMaxLoc(field)
                if peak<.68:continue
                field[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-1
                other=cv2.minMaxLoc(field)[1]
                if peak-other<.035:continue
                box=(x,y,x+w,y+h);patch=sample(frame,box)
                swatch=cv2.resize(patch,(6,5),interpolation=cv2.INTER_AREA)
                delta=float(cv2.absdiff(swatch,ref.swatch).mean())
                if delta<=36 and ref.palette.accepts(patch):options.append((peak,box,ref,delta))
        if not options:return None
        vectors=self.net.encode([sample(frame,row[1]) for row in options]);ranked=[]
        for z,(peak,box,ref,delta) in zip(vectors,options):
            root=float(z@self.pin.feature);near=float(z@ref.feature)
            if root<.42 or near<.68:continue
            rank=.5*near+.35*peak+.15*root-.002*delta
            ranked.append((rank,box,peak,near,ref))
        if not ranked:return None
        ranked.sort(reverse=True,key=lambda item:item[0])
        best,box,peak,near,ref=ranked[0]
        if best<.72 or near<.82 or peak<.74:return None
        if any(best-score<.07 and distance(box,b)>.55 for score,b,*_ in ranked[1:]):
            self.contested=True;return None
        return box,ref

    def follow(self,frame,image):
        old,ref,template,count=self.pending
        self.pending=None
        h,w=template.shape
        field=cv2.matchTemplate(image,template,cv2.TM_CCOEFF_NORMED)
        _,peak,_,(x,y)=cv2.minMaxLoc(field)
        if peak<.78:return None
        field[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-1
        if cv2.minMaxLoc(field)[1]>=min(.88,peak-.09):
            self.contested=True;return None
        box=(x,y,x+w,y+h)
        if distance(box,old)>.48:return None
        patch=sample(frame,box)
        swatch=cv2.resize(patch,(6,5),interpolation=cv2.INTER_AREA)
        if cv2.absdiff(swatch,ref.swatch).mean()>38:return None
        if not ref.palette.accepts(patch):return None
        feature=self.net.encode([patch])[0]
        if feature@self.pin.feature<.42 or feature@ref.feature<.78:return None
        # Every contributing frame is measured. A weak mask breaks the run
        # of supported boxes even if the measured texture is still visible.
        self.pending=(box,ref,template,count+1)
        corrected=refine(image,box,ref)
        self.support=self.support+1 if corrected is not None else 0
        return corrected if count>=6 and self.support>=3 else None

    def step(self,frame,primary,reason,stamp):
        self.contested=False
        ev=self.evidence
        if primary is not None:
            ev.reset_run();ev.until=stamp+15000
            self.missing=0;self.pending=None;self.active=False
            self.observed+=1
            self.seen=stamp
            if self.observed>=6 and self.observed%6==0:self.remember(frame,primary)
            return None
        self.observed=0;self.missing+=1
        if ev.until is not None and stamp>ev.until:
            ev.until=None;ev.reset_run();self.gallery.clear();self.seen=None
        if self.seen is None or stamp-self.seen<2000 or reason in ("confirming","absent"):
            ev.reset_run();self.pending=None;self.active=False;return None
        image=gray(frame)
        if self.pending is not None:
            found=self.follow(frame,image)
            if found is None:ev.reset_run()
            else:
                box,ref,_,_=self.pending
                if not ev.check(sample(frame,box),box,ref.independent,stamp,stamp-self.seen>15000):
                    # Weak evidence may be observed again but cannot vote for renewal.
                    found=None
            self.active=found is not None
            return found
        if self.missing<6 or self.missing%4!=2:return None
        self.support=0
        choice=self.search(frame,image)
        if choice:
            box,ref=choice
            self.pending=(box,ref,sample(image,box).copy(),1)
        return None
