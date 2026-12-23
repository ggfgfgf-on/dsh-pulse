"""Opt-in continuous, rotation-aware matching on an already recorded history."""
import math
import cv2
import numpy as np

def points(image,box):
    x,y,w,h=box
    patch=image[y:y+h,x:x+w]
    found=cv2.goodFeaturesToTrack(patch,90,.018,3,blockSize=5)
    if found is None or len(found)<8:return None
    return found.reshape(-1,2)+np.array([x,y],np.float32)

def similar(a,b):
    a=a.astype(np.float32);b=b.astype(np.float32)
    a-=a.mean();b-=b.mean()
    return float((a*b).sum()/max(1.,math.sqrt(float((a*a).sum())*float((b*b).sum()))))

class FluidPatch:
    def __init__(self,frame,selection,stamp,max_gap=.090001):
        x,y,w,h=selection
        if min(w,h)<20 or max(w,h)>250:raise ValueError("selection")
        self.gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
        self.pattern=self.gray[y:y+h,x:x+w].copy()
        initial=points(self.gray,selection)
        if initial is None or self.pattern.std()<13:raise ValueError("low texture")
        self.local=initial-np.array([x,y],np.float32);self.w=w;self.h=h
        self.corners=np.float32([[0,0],[w,0],[w,h],[0,h]])
        self.max_gap=max_gap
        self.affine=np.float32([[1,0,x],[0,1,y]])
        self.last=None;self.scale=1.;self.angle=0.;self.quality=1.;self.rejected=None

    def reject(self,reason):
        self.rejected=reason;return reason,None

    def register(self,gray,model):
        canonical=cv2.warpAffine(gray,model,(self.w,self.h),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
        params=dict(winSize=(13,13),maxLevel=1,criteria=(cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,15,.02))
        location,status,error=cv2.calcOpticalFlowPyrLK(self.pattern,canonical,self.local,None,**params)
        good=(status.ravel()>0)&(error.ravel()<36)&(np.linalg.norm(location-self.local,axis=1)<3.5)
        if good.sum()<max(6,.32*len(good)):return model
        residual,mask=cv2.estimateAffinePartial2D(self.local[good],location[good],method=cv2.RANSAC,
            ransacReprojThreshold=1.2,maxIters=80,confidence=.99,refineIters=4)
        if residual is None or mask.sum()<.7*good.sum() or not np.isfinite(residual).all():return model
        if np.linalg.norm(cv2.transform(self.corners[None],residual)[0]-self.corners,axis=1).max()>3.5:return model
        updated=model@np.vstack([residual,[0.,0.,1.]])
        return updated

    def observe(self,frame,stamp):
        if self.rejected:return self.rejected,None
        gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY);H,W=gray.shape
        if gray.shape!=self.gray.shape:return self.reject("geometry")
        if self.last is not None and not 0<stamp-self.last<=self.max_gap:return self.reject("gap")
        model=self.affine;ratio=self.scale;angle=self.angle
        if self.last is not None and not np.array_equal(gray,self.gray):
            # Project the immutable seed, not the last visible subset. Occluded points
            # must pass both directions and a fresh photometric check before contributing.
            before=cv2.transform(self.local[None],model)[0]
            args=dict(winSize=(17,17),maxLevel=2,criteria=(cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,20,.02))
            current,good,err=cv2.calcOpticalFlowPyrLK(self.gray,gray,before,None,**args)
            inverse,back,_=cv2.calcOpticalFlowPyrLK(gray,self.gray,current,None,**args)
            valid=(good.ravel()>0)&(back.ravel()>0)&(err.ravel()<38)&(np.linalg.norm(before-inverse,axis=1)<1.5)
            if valid.sum()<max(6,len(valid)*.30):return self.reject("lost")
            model,used=cv2.estimateAffinePartial2D(self.local[valid],current[valid],method=cv2.RANSAC,
                         ransacReprojThreshold=2.0,maxIters=160,confidence=.995,refineIters=6)
            if model is None or not np.isfinite(model).all() or used.sum()<max(6,valid.sum()*.62):return self.reject("motion")
            support=self.local[valid][used.ravel()>0]
            if cv2.contourArea(cv2.convexHull(support))<.13*self.w*self.h:return self.reject("motion")
            model=self.register(gray,model)
            ratio=math.hypot(*model[0,:2]);angle=math.atan2(model[1,0],model[0,0])
            if not .62<=ratio<=1.55 or not .85<ratio/self.scale<1.18 or abs(angle)>.88 or abs(angle-self.angle)>.27:return self.reject("motion")
            step=np.linalg.norm((model-self.affine)@np.array([self.w/2,self.h/2,1]))
            if step>max(6.,.52*min(self.w,self.h)*self.scale):return self.reject("jump")
        corners=cv2.transform(self.corners[None],model)[0]
        if (corners<0).any() or (corners[:,0]>W).any() or (corners[:,1]>H).any():return self.reject("clipped")
        x,y=np.floor(corners.min(0)+.01).astype(int);right,bottom=np.ceil(corners.max(0)-.01).astype(int)
        rectified=cv2.warpAffine(gray,model,(self.w,self.h),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
        scores=[]
        for a,b in zip(np.array_split(self.pattern,3),np.array_split(rectified,3)):
            for tile,observed in zip(np.array_split(a,3,axis=1),np.array_split(b,3,axis=1)):
                if tile.std()>8:scores.append(similar(tile,observed))
        if len(scores)<5 or sum(v>.64 for v in scores)<math.ceil(.60*len(scores)) or np.median(scores)<.74:return self.reject("appearance")
        colour=cv2.absdiff(rectified,self.pattern)
        if np.mean(colour>64)>.32 or np.median(colour)>28:return self.reject("appearance")
        # A competing global match vetoes the estimate even when velocity is smooth.
        patch=gray[y:bottom,x:right]
        for candidate in (patch,self.pattern):
            h,w=candidate.shape
            if min(w,h)<10 or candidate.std()<10:return self.reject("flat")
            prob=cv2.matchTemplate(gray,candidate,cv2.TM_CCOEFF_NORMED)
            cx,cy=map(int,corners.mean(0))
            prob[max(0,cy-h):cy+1,max(0,cx-w):cx+1]=-1
            if cv2.minMaxLoc(prob)[1]>.86:return self.reject("ambiguous")
        self.gray=gray;self.last=stamp;self.affine=model;self.scale=ratio;self.angle=angle;self.quality=float(np.median(scores))
        return "match",(int(x),int(y),int(right-x),int(bottom-y))
