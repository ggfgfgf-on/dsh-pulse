"""Bounded, frame-local proposal fusion. A winning path is only a new appearance."""
import math
import cv2
import numpy as np


def extent(box):
    x,y,r,b=box
    return min(r-x,b-y)


def separation(a,b):
    return math.hypot(a[0]+a[2]-b[0]-b[2],a[1]+a[3]-b[1]-b[3])/(2*min(extent(a),extent(b)))


def descriptor(crop):
    rgb=cv2.resize(crop,(16,12),interpolation=cv2.INTER_AREA)
    image=cv2.cvtColor(rgb,cv2.COLOR_BGR2GRAY)
    edges=tuple(cv2.Sobel(image,cv2.CV_32F,x,y) for x,y in ((1,0),(0,1)))
    return rgb,image,edges,float(image.std()),cv2.resize(crop,(6,5),interpolation=cv2.INTER_AREA)


def correlation(a,b):
    return float(cv2.matchTemplate(a,b,cv2.TM_CCOEFF_NORMED)[0,0])


def similarity(ref,observed):
    a,gray,edges,stdev,pin=ref
    b,now,changes,spread,swatch=observed
    if min(stdev,spread)<10 or not .55<spread/stdev<1.8:return -1.
    delta=float(cv2.absdiff(a,b).mean())
    offset=float(cv2.absdiff(pin,swatch).mean())
    if offset>38:return -1.
    tint=np.subtract(cv2.mean(a)[:3],cv2.mean(b)[:3])
    if np.ptp(tint)>28:return -1.
    level=correlation(gray,now);colour=correlation(a,b)
    if offset>24 and min(level,colour)<.87:return -1.
    edge=sum(correlation(x,y) for x,y in zip(edges,changes))*.5
    if min(level,colour)<.65 or edge<.35:return -1.
    return .50*colour+.22*level+.28*edge-.005*delta-.15*abs(1-spread/stdev)


class Landmarks:
    """Sparse pin geometry, then two independent current-frame checks against the same view."""
    def __init__(self,patch):
        self.detector=None;self.pending=None;self.skip=0
        if not hasattr(cv2,"SIFT_create") or min(patch.shape[:2])<20:return
        try:self.detector=cv2.SIFT_create(nfeatures=480,contrastThreshold=.025)
        except cv2.error:return  # Some older builds expose a disabled implementation.
        self.matcher=cv2.BFMatcher(cv2.NORM_L2)
        self.h,self.w=patch.shape[:2]
        self.pin=cv2.cvtColor(patch,cv2.COLOR_BGR2GRAY)
        self.colour=cv2.resize(patch,(6,5),interpolation=cv2.INTER_AREA)
        self.points,self.features=self.extract(self.pin)
        if len(self.points)<6:self.detector=None

    def extract(self,image):
        points,values=self.detector.detectAndCompute(image,None)
        if values is None:return [],None
        return (np.float32([point.pt for point in points]),
                np.sqrt(values/(1.+values.sum(1,keepdims=True))))

    def locate(self,image):
        points,features=self.extract(image)
        if len(points)<6:return None
        neighbours=self.matcher.knnMatch(self.features,features,k=2)
        reverse=self.matcher.match(features,self.features)
        pairs=[(a.queryIdx,a.trainIdx) for a,b in neighbours
               if a.distance<.86*b.distance and reverse[a.trainIdx].trainIdx==a.queryIdx]
        if len(pairs)<5:return None
        left,right=zip(*pairs);source=self.points[list(left)]
        matrix,inliers=cv2.estimateAffinePartial2D(source,points[list(right)],method=cv2.RANSAC,
                                                  ransacReprojThreshold=2,maxIters=120)
        if matrix is None or not np.isfinite(matrix).all():return None
        used=source[inliers[:,0]>0]
        if len(used)<max(5,.6*len(pairs)) or cv2.contourArea(cv2.convexHull(used))<.05*self.w*self.h:return None
        scale=float(np.linalg.norm(matrix[0,:2]))
        if not .55<=scale<=2.2:return None
        x,y=matrix@np.array([self.w/2,self.h/2,1])
        w,h=round(self.w*scale),round(self.h*scale);l,t=round(x-w/2),round(y-h/2)
        if min(l,t)<0 or l+w>image.shape[1] or t+h>image.shape[0]:return None
        return (l,t,l+w,t+h),matrix

    def observe(self,frame,image):
        if self.detector is None:return None
        pending=self.pending;self.pending=None
        if pending is None:
            # Keep the expensive scene scan off most frames, never extrapolate.
            self.skip=(self.skip+1)%3
            if self.skip:return None
            seed=self.locate(image)
            if seed is None:return None
            box,matrix=seed;x,y,r,b=box;tile=image[y:b,x:r].copy();n=1
        else:
            prior,matrix,tile,n=pending
        field=cv2.matchTemplate(image,tile,cv2.TM_CCOEFF_NORMED)
        _,peak,_,(x,y)=cv2.minMaxLoc(field);h,w=tile.shape
        if peak<.8:return None
        field[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-1
        if cv2.minMaxLoc(field)[1]>min(.88,peak-.08):return None
        current=(x,y,x+w,y+h)
        if pending is not None:
            if separation(current,prior)>.45:return None
            matrix[:,2]+=(x-prior[0],y-prior[1]);n+=1
        elif current!=box:return None
        projected=cv2.warpAffine(frame,matrix,(self.w,self.h),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
        swatch=cv2.resize(projected,(6,5),interpolation=cv2.INTER_AREA)
        if cv2.absdiff(self.colour,swatch).mean()>24:return None
        if correlation(self.pin,cv2.cvtColor(projected,cv2.COLOR_BGR2GRAY))<.55:return None
        if n<3:
            self.pending=(current,matrix,tile,n);return None
        matrix[:,2]-=(x,y)
        return current,(matrix,w,h)


class Paths:
    def __init__(self,frame,seed):
        x,y,r,b=seed;self.width=r-x;self.height=b-y
        patch=frame[y:b,x:r]
        self.pin=descriptor(patch)
        self.dark=cv2.mean(self.pin[1])[0]<cv2.mean(cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY))[0]
        self.landmarks=Landmarks(patch)
        self.reset()

    def reset(self):
        self.pose=None
        self.paths=[]
        self.landmarks.pending=None;self.landmarks.skip=0
        self.contested=False

    def regions(self,image):
        # Search connected foreground independently of the fixed template scales.
        plane=image if self.dark else cv2.bitwise_not(image)
        plane=cv2.GaussianBlur(plane,(3,3),.7)
        w,h=self.width,self.height;rects=set();rows,cols=image.shape
        for level in (40,75,110,145,180):
            _,mask=cv2.threshold(plane,level,255,cv2.THRESH_BINARY_INV)
            contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
            for poly in contours:
                x,y,a,b=cv2.boundingRect(poly)
                if min(a,b)<10 or not .12*w*h<a*b<5*w*h:continue
                if not .45*w/h<a/b<2.2*w/h or cv2.contourArea(poly)<.35*a*b:continue
                rects.add((x,y,x+a,y+b))
        scores=[]
        for x,y,r,b in sorted(rects)[:80]:
            dx=(r-x)//4;dy=(b-y)//2
            patch=plane[y:b,x:r];context=plane[max(0,y-dy):min(rows,b+dy),max(0,x-dx):min(cols,r+dx)]
            if context.size==patch.size:continue
            contrast=(cv2.mean(context)[0]-cv2.mean(patch)[0])/(1-patch.size/context.size)
            if contrast>=14:scores.append((contrast,(x,y,r,b)))
        return [box for _,box in sorted(scores,reverse=True)[:5]]

    def observe(self,frame,image,proposals):
        self.contested=False
        # Several scales of a single site count as one vote. Evidence is never
        # carried over a missing observation or borrowed by a different branch.
        ranked=[]
        for box in dict.fromkeys(proposals+self.regions(image)):
            x,y,r,b=box;item=descriptor(frame[y:b,x:r])
            score=similarity(self.pin,item)
            if score>.30:ranked.append((score,box,item[1]))
        current=[]
        for score,box,tile in sorted(ranked,key=lambda row:row[0],reverse=True):
            if any(separation(box,q[1])<.50 for q in current):continue
            compatible=[p for p in self.paths if separation(box,p[1])<.40 and
                        .8<=extent(box)/extent(p[1])<=1.25 and correlation(tile,p[2])>.72]
            run=1;strength=score
            if len(compatible)==1:
                prior=compatible[0];run=prior[3]+1;strength=.6*prior[4]+.4*score
            current.append((score,box,tile,run,strength))
            if len(current)==4:break
        self.paths=current
        if current:
            score,box,_,run,strength=current[0]
            if score>=.57 and any(score-alt<.11 or strength-ema<.1 for alt,_,_,_,ema in current[1:]):
                self.reset();self.contested=True;return None
        if not current or run<3 or score<.57 or strength<.60:
            registered=self.landmarks.observe(frame,image)
            if registered is None:return None
            found,pose=registered
            if any(s>.57 and separation(q,found)>.55 for s,q,*_ in current):
                self.reset();self.contested=True;return None
            self.reset();self.pose=pose
            return found
        x,y,r,b=box;w,h=r-x,b-y
        field=cv2.matchTemplate(image,image[y:b,x:r],cv2.TM_CCOEFF_NORMED)
        field[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-1
        if cv2.minMaxLoc(field)[1]>.88:
            self.reset();self.contested=True;return None
        self.reset()
        return box
