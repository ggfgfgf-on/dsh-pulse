"""Opt-in appearance recovery. No desktop, reference or identity lookup."""
import os
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import cv2
import math
import numpy as np
from pixel_follow import crop_at
from trajectory import Paths
from reidentify import Palette, Reidentify

PARAMS = dict(scales=[0.55,0.68,0.83,1.0,1.21,1.47,1.78,2.15],coarse=0.57,
              match=0.71,margin=0.075,maxColour=38,confirm=3,shift=0.55,ratio=1.40,maxGapMs=240)


def centre(b):return ((b[0]+b[2])/2,(b[1]+b[3])/2)


def size(b):return min(b[2]-b[0],b[3]-b[1])


def distance(a,b):return math.dist(centre(a),centre(b))/min(size(a),size(b))


class Confirmation:
    def __init__(self,required=PARAMS["confirm"]):
        self.last=None;self.count=0;self.segment=0
        self.required=required

    def clear(self):
        self.last=None;self.count=0

    def accept_path(self,box):
        self.last=box;self.count=self.required;self.segment+=1
        return "candidate",self.segment,box

    def observe(self, box, reason):
        if box is None:
            self.clear()
            return reason,self.segment,None
        if self.last:
            ratio=size(box)/size(self.last)
            if distance(box,self.last)>PARAMS["shift"] or not 1/PARAMS["ratio"]<=ratio<=PARAMS["ratio"]:
                self.clear()
        self.last=box
        self.count+=1
        if self.count<self.required:return "confirming",self.segment,None
        if self.count==self.required:self.segment+=1
        return "candidate",self.segment,box


@lru_cache(maxsize=1)
def search_pool():
    # One pool per capture process. No frames are queued across observations.
    workers=min(4,os.cpu_count() or 1)
    return ThreadPoolExecutor(max_workers=workers) if workers>1 else None


def template_fields(image,templates):
    def locate(model):return cv2.matchTemplate(image,model,cv2.TM_CCOEFF_NORMED)
    pool=search_pool() if image.size>=48000 and len(templates)>=4 else None
    if pool is not None:
        try:
            # Consume results in scale order, not finish order. Tie-breaking and
            # competing-site vetoes must be identical to the sequential path.
            return list(pool.map(locate,templates))
        except RuntimeError:
            pass
    return map(locate,templates)


class Recheck:
    def __init__(self,frame,box):
        self.shape=frame.shape
        x,y,r,b=box
        if not (0<=x<r<=frame.shape[1] and 0<=y<b<=frame.shape[0]):raise ValueError("first box")
        patch=frame[y:b,x:r].copy()
        anchor=cv2.cvtColor(patch,cv2.COLOR_BGR2GRAY)
        if anchor.std()<12:raise ValueError("not enough texture")
        self.colour=cv2.resize(patch,(6,5),interpolation=cv2.INTER_AREA)
        self.palette=Palette(patch)
        self.small=cv2.resize(anchor,(32,24),interpolation=cv2.INTER_AREA)
        self.recent=[]
        self.confidence=0.;self.alternative=0.
        self.templates=[]
        for factor in PARAMS["scales"]:
            w,h=round((r-x)*factor),round((b-y)*factor)
            if w>frame.shape[1] or h>frame.shape[0] or min(w,h)<12:continue
            self.templates.append(cv2.resize(anchor,(w,h),interpolation=cv2.INTER_LINEAR))

    def remember(self,frame,box):
        # A short-lived exemplar can improve a proposal, never replace the pin.
        x,y,r,b=box; patch=frame[y:b,x:r]
        lum=gray(patch); small=cv2.resize(lum,(32,24),interpolation=cv2.INTER_AREA)
        colour=cv2.resize(patch,(6,5),interpolation=cv2.INTER_AREA)
        anchor=likeness(self.small,small)
        if anchor<.69 or cv2.absdiff(colour,self.colour).mean()>24:return
        if anchor>.96 or any(likeness(a,small)>.96 for a in self.recent):return
        self.recent.append(small.copy());self.recent=self.recent[-2:]

    def locate(self,frame):
        image=gray(frame);options=[]
        for model,field in zip(self.templates,template_fields(image,self.templates)):
            h,w=model.shape
            for _ in range(3):
                _,val,_,(x,y)=cv2.minMaxLoc(field)
                if not math.isfinite(val) or val<PARAMS["coarse"]:break
                field[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-1
                small=cv2.resize(image[y:y+h,x:x+w],(32,24),interpolation=cv2.INTER_AREA)
                pin=float(cv2.matchTemplate(small,self.small,cv2.TM_CCOEFF_NORMED)[0,0])
                options.append(((val+pin)/2,(x,y,x+w,y+h),small))
        self.confidence=0.;self.alternative=0.
        options.sort(key=lambda row:row[0],reverse=True)
        self.proposals=[b for _,b,_ in options[:8]]
        if not options:return None,"no-match"
        best,box,small=options[0]
        self.confidence=best
        if best<PARAMS["match"]:return None,"weak"
        x,y,r,b=box
        colour=cv2.resize(frame[y:b,x:r],(6,5),interpolation=cv2.INTER_AREA)
        offset=float(cv2.absdiff(colour,self.colour).mean())
        # Keep the strongest seed proposal. A visually distinct site may veto
        # it, but rejecting it must not promote the next-best distractor.
        self.alternative=max((v for v,other,_ in options if distance(other,box)>.65),default=0.)
        if self.alternative>=best-PARAMS["margin"]:return None,"competing"
        if offset>PARAMS["maxColour"] or (offset>24 and best<.87):return None,"colour"
        if not self.palette.accepts(frame[y:b,x:r]):return None,"colour"
        if self.recent and best<.80 and max(likeness(small,prior) for prior in self.recent)<.57:return None,"weak"
        return box,"seen"

RULES=dict(minCorners=6, support=0.5, forwardBack=1.4, localScore=0.57, seedScore=0.28, seedDelta=53,
           minScale=0.55, maxScale=2.2, stepScale=1.09, minimumCoverage=0.07, gapMs=240)


def gray(img):return cv2.cvtColor(img,cv2.COLOR_BGR2GRAY)


def likeness(a,b):
    if min(a.std(),b.std())<10:return -1
    return float(cv2.matchTemplate(a,b,cv2.TM_CCOEFF_NORMED)[0,0])


class ShortBridge:
    """Use motion only to corroborate two real, unique measurements after a brief loss."""
    def __init__(self,history):
        self.history=list(history[-4:]);self.pending=None;self.veto=False

    def update(self,stamp,box,reason):
        if box is None:
            if reason in ("competing","colour"):self.veto=True
            return
        if self.history and stamp-self.history[-1][0]>240:self.history.clear()
        self.history=(self.history+[(stamp,np.array(centre(box)))])[-4:]
        self.pending=None;self.veto=False

    def linked(self,search,image,stamp,box):
        prior=self.pending;self.pending=None
        if self.veto or box is None or len(self.history)<4:return False
        end,p=self.history[-1];start,p0=self.history[0]
        if not 0<stamp-end<=900 or end-start<80:return False
        if search.confidence<.90 or search.confidence-search.alternative<.15:return False
        velocity=(p-p0)/(end-start)
        expect=p+(stamp-end)*velocity
        if np.linalg.norm(p-p0)<.12*size(box) or np.linalg.norm(expect-centre(box))>.8*size(box):return False
        x,y,r,b=box
        patch=cv2.resize(image[y:b,x:r],(32,24),interpolation=cv2.INTER_AREA)
        self.pending=(stamp,box,patch)
        if prior is None:return False
        at,old,appearance=prior
        if not 0<stamp-at<=240 or distance(box,old)>.35 or abs(size(box)/size(old)-1)>.15:return False
        delta=np.subtract(centre(box),centre(old))
        return (likeness(patch,appearance)>=.8 and delta@velocity>0 and
                np.linalg.norm(delta-(stamp-at)*velocity)<=.25*size(box))


class MotionSegment:
    def __init__(self,frame,seed):
        self.search=Recheck(frame,seed);self.shape=frame.shape;self.gate=Confirmation();self.checked=0
        self.last=None;self.image=None;self.failure=False;self.timestamp=None;self.origin=None
        self.bridge=None
        self.paths=Paths(frame,seed)
        x,y,r,b=seed;self.source=gray(frame)[y:b,x:r].copy()
        self.width=r-x;self.height=b-y

    def align(self,now):
        x,y,r,b=self.last;w=r-x;h=b-y
        prev=self.image[y:b,x:r]
        points=cv2.goodFeaturesToTrack(prev,72,0.018,3,blockSize=3)
        if points is None or len(points)<RULES["minCorners"]:return None
        p=points.reshape(-1,2)+np.float32([x,y])
        options=dict(winSize=(15,15),maxLevel=2,criteria=(cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,16,.03))
        q,alive,error=cv2.calcOpticalFlowPyrLK(self.image,now,p,None,**options)
        inv,back,_=cv2.calcOpticalFlowPyrLK(now,self.image,q,None,**options)
        ok=(alive.ravel()>0)&(back.ravel()>0)&(error.ravel()<30)&(np.linalg.norm(inv-p,axis=1)<RULES["forwardBack"])
        if ok.sum()<RULES["minCorners"]:return None
        affine,support=cv2.estimateAffinePartial2D(p[ok],q[ok],method=cv2.RANSAC,ransacReprojThreshold=1.9,
                                                 maxIters=120,confidence=.99,refineIters=5)
        if affine is None or not np.isfinite(affine).all() or support.sum()<max(RULES["minCorners"],len(p)*RULES["support"]):return None
        inside=p[ok][support.ravel()>0]
        if cv2.contourArea(cv2.convexHull(inside))<w*h*RULES["minimumCoverage"]:return None
        scale=math.hypot(affine[0,0],affine[1,0])
        if not 1/RULES["stepScale"]<scale<RULES["stepScale"]:return None
        # Preserve the fractional centre when rasterising each successive crop.
        mx,my=self.centre
        cx,cy=affine@np.float64([mx,my,1])
        if math.hypot(cx-mx,cy-my)>.5*min(w,h):return None
        next_scale=self.scale*scale
        if not RULES["minScale"]<=next_scale<=RULES["maxScale"]:return None
        ww,hh=round(self.width*next_scale),round(self.flowHeight*next_scale)
        l,t=round(cx-ww*.5),round(cy-hh*.5)
        if min(l,t)<0 or l+ww>now.shape[1] or t+hh>now.shape[0]:return None
        tile=now[t:t+hh,l:l+ww]
        same=cv2.resize(tile,(w,h),interpolation=cv2.INTER_LINEAR)
        self.agreement=likeness(same,prev)
        if self.agreement<RULES["localScore"]:return None
        if self.pose is None:
            anchor=cv2.resize(tile,(self.width,self.height),interpolation=cv2.INTER_AREA)
        else:
            # Keep the verified in-plane rotation when handing off to flow.
            # Verify each fresh crop in the original pin coordinates.
            transform,aw,ah=self.pose
            local=transform*np.float64([[ww/aw],[hh/ah]])
            anchor=cv2.warpAffine(tile,local,(self.width,self.height),
                                 flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
        if likeness(anchor,self.source)<RULES["seedScore"] or cv2.absdiff(anchor,self.source).mean()>RULES["seedDelta"]:return None
        self.scale=next_scale
        self.centre=(cx,cy)
        return (l,t,l+ww,t+hh)

    def step(self,frame,stamp):
        if self.failure:return "ended",self.gate.segment,None
        if frame.shape!=self.shape or not math.isfinite(stamp) or stamp<0 or self.timestamp is not None and not 0<stamp-self.timestamp<=RULES["gapMs"]:
            self.failure=True;self.gate.clear();self.last=self.image=None
            self.paths.reset()
            return "stop:source",self.gate.segment,None
        self.timestamp=stamp;current=gray(frame)
        correction=None
        if self.last is None:
            self.checked=0
            box,reason=self.search.locate(frame)
            # A clear near match or a corroborated short trajectory may use two frames.
            near=box and self.origin and stamp-self.origin[0]<=900 and (
                distance(box,self.origin[1])<=1.2 or (self.gate.last and distance(box,self.gate.last)<=.35))
            strong=near and self.search.confidence>=.89
            linked=self.bridge and self.bridge.linked(self.search,current,stamp,box)
            if linked and self.gate.count==1:
                self.gate.required=2
            elif self.gate.count==0 or not strong:
                self.gate.required=2 if strong else PARAMS["confirm"]
            response=self.gate.observe(box,reason)
            # A second search earns its own consecutive observations. Never use
            # a single lower-ranked site after a rejected primary result.
            path=None
            if box is None and (not self.origin or stamp-self.origin[0]>900):
                path=self.paths.observe(frame,current,self.search.proposals)
                if path is not None:
                    x,y,r,b=path;patch=frame[y:b,x:r];coverage=None
                    if self.paths.pose is not None:
                        transform,_,_=self.paths.pose
                        flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP
                        dimensions=(self.width,self.height)
                        coverage=cv2.warpAffine(np.ones(patch.shape[:2],np.float32),transform,dimensions,flags=flags)
                        patch=cv2.warpAffine(patch,transform,dimensions,flags=flags)
                    if self.search.palette.accepts(patch,coverage):response=self.gate.accept_path(path)
                    else:response=("colour",self.gate.segment,None)
                elif self.paths.contested:response=("competing",self.gate.segment,None)
            else:self.paths.reset()
            if response[2] is not None:
                self.scale=(response[2][2]-response[2][0])/self.width
                # Re-detection can change aspect. Keep its measured geometry for
                # flow, but always verify appearance against the unmodified pin.
                self.flowHeight=self.height if path is None else (path[3]-path[1])/self.scale
                self.pose=self.paths.pose if path is not None else None
                self.centre=centre(response[2])
                if self.origin:self.origin=(stamp,response[2])
        else:
            box=self.align(current);self.checked+=1
            why="lost"
            # A texture with few surviving corners can still be confirmed by
            # a unique, strong, colocated search on THIS frame. No forecast.
            if box is None:
                local,reason=self.search.locate(frame)
                if local and self.search.confidence>=.89 and distance(local,self.last)<=.4 and .85<=size(local)/size(self.last)<=1.18:
                    box=local;self.agreement=self.search.confidence
                    self.scale=(box[2]-box[0])/self.width
                    self.flowHeight=self.height
                    self.pose=None
                    self.centre=centre(box)
                elif reason in ("competing","colour","weak"):why=reason
            if box is not None:
                x,y,r,b=box;tile=current[y:b,x:r]
                # Veto a twin on each frame, not just at periodic full searches.
                field=cv2.matchTemplate(current,tile,cv2.TM_CCOEFF_NORMED)
                h,w=tile.shape
                field[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-1
                if cv2.minMaxLoc(field)[1]>.88:box=None;why="competing"
                elif cv2.absdiff(cv2.resize(frame[y:b,x:r],(6,5),interpolation=cv2.INTER_AREA),
                                 self.search.colour).mean()>RULES["seedDelta"]:box=None;why="colour"
            if box is not None and (self.checked%6==0 or self.agreement<.72):
                other,reason=self.search.locate(frame)
                # A match elsewhere is a veto. A weak seed match alone is not
                # enough to withdraw a well-supported continuous motion segment.
                if other is not None and distance(other,box)>.55:box=None;why="competing"
                elif reason=="competing" and (self.agreement<.80 or self.search.alternative>.86):box=None;why=reason
                elif other is not None and self.agreement>.82:
                    self.search.remember(frame,box)
                    # Reset accumulated rounding drift for the NEXT flow measurement.
                    if (self.bridge and self.checked%6==0 and self.search.confidence>=.90 and
                        distance(other,box)<=.15 and other[2]-other[0]==box[2]-box[0] and
                        other[3]-other[1]==box[3]-box[1]):correction=other
            response=self.gate.observe(box,"seen" if box is not None else why)
            if self.origin and response[2] is not None:self.origin=(stamp,response[2])
        self.last=response[2];self.image=current if self.last is not None else None
        if self.bridge:
            self.bridge.update(stamp,self.last,response[0])
            if self.last is not None and correction is not None:
                self.last=self.gate.last=correction
                self.centre=centre(correction)
                self.origin=(stamp,correction)
        return response


class Recovery:
    """Forward-backward motion between full, unique matches; a gap always starts a new segment."""
    def __init__(self,region):
        self.region=region;self.motion=None;self.failed=None;self.last=None;self.segment=1;self.scale="full"
        self.assisted=0

    def result(self,status,reason,region=None):
        if status=="stopped":self.failed=reason
        result=dict(status=status,reason=reason,region=region,segment=self.segment,scale=self.scale,switches=0)
        if self.motion is not None:
            ev=self.recognizer.evidence
            result.update(renewals=ev.renewals,rejected=ev.rejected)
        return result

    def initialize(self,frame,previous=None,box=None,at=0,history=()):
        self.shape=frame.shape
        x,y,w,h=crop_at(frame,self.region)
        self.factor=min(1.,max(16/min(w,h),400/max(frame.shape[:2])))
        if self.factor<1:self.scale="small"
        img=self.scaled(frame);height,width=img.shape[:2]
        seed=[round(v*e/1000) for v,e in zip(self.region,(width,height,width,height))]
        self.motion=MotionSegment(img,seed)
        self.recognizer=Reidentify(img,seed)
        if box is not None:
            x,y,w,h=box
            last=tuple(round(v*self.factor) for v in (x,y,x+w,y+h))
            self.motion.origin=(at,last)
            self.motion.bridge=ShortBridge([(t,p*self.factor) for t,p in history])
            self.motion.search.remember(self.scaled(previous),last)

    def scaled(self,frame):
        return frame if self.factor==1 else cv2.resize(frame,None,fx=self.factor,fy=self.factor,interpolation=cv2.INTER_AREA)

    def step(self,frame,stamp,control=None):
        if self.failed:return self.result("stopped",self.failed)
        if control is not None:return self.result("stopped","protocol")
        if not math.isfinite(stamp) or stamp<0 or self.last is not None and not 0<stamp-self.last<=240:
            return self.result("stopped","gap")
        if self.motion is None:self.initialize(frame)
        if self.shape!=frame.shape:return self.result("stopped","geometry")
        self.last=stamp;img=self.scaled(frame);height,width=img.shape[:2]
        mode,number,box=self.motion.step(img,stamp)
        if mode in ("stop:source","ended"):return self.result("stopped","gap")
        # A rejected primary cannot refresh either branch or enter memory.
        evidence=self.recognizer.evidence
        if box is None:
            evidence.sizes.clear();evidence.distractor=False;evidence.settle=0
        else:
            x,y,r,b=box
            if not evidence.primary(img[y:b,x:r],box,self.motion.pose):
                mode="absent";box=None
        previous=self.recognizer.active
        count=evidence.rejected
        found=self.recognizer.step(img,box,mode,stamp)
        if evidence.rejected>count:mode="absent"
        if found is not None:
            if not previous:self.assisted+=1
            box=found
        elif self.recognizer.contested:mode="competing"
        number+=self.assisted
        reappeared=number>self.segment
        self.segment=max(1,number)
        if box is None:
            reason={"absent":"unverified","competing":"ambiguous","confirming":"triple","weak":"uncertain","colour":"appearance","no-match":"lost"}.get(mode,"obscured")
            return self.result("searching",reason)
        region=[round(v*1000/e) for v,e in zip(box,(width,height,width,height))]
        return self.result("candidate","reappeared" if reappeared else "candidateOnly",region)
