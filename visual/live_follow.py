"""Bounded read-only stream. No desktop handles, device or file inputs."""
import sys,math,json,base64
from pathlib import Path
import cv2
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from fluid_patch import FluidPatch,similar
cv2.setNumThreads(1)

def rect(region,w,h):
    x,y,r,b=[round(v*size/1000) for v,size in zip(region,(w,h,w,h))]
    if not 0<=x<r<=w or not 0<=y<b<=h or min(r-x,b-y)<20 or max(r-x,b-y)>250:raise ValueError("size")
    return x,y,r-x,b-y

def iou(a,b):
    area=lambda p:(p[2]-p[0])*(p[3]-p[1])
    common=max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]))
    return common/max(1,area(a)+area(b)-common)

def decode(frame):
    img=cv2.imdecode(np.frombuffer(base64.b64decode(frame["jpeg"],validate=True),np.uint8),cv2.IMREAD_COLOR)
    if img is None or img.shape[:2]!=(frame["height"],frame["width"]):raise ValueError("geometry")
    return img

class LiveTracker:
    def __init__(self,region,uia,scale="auto"):
        self.region=region;self.uia=uia;self.scale=scale;self.last=None;self.hold=None
        self.tracker=None;self.anchor=None;self.shape=None;self.segment=1;self.failure=None;self.choice=None

    def result(self,status,reason,box=None):
        if status=="stopped":self.failure=reason
        return dict(status=status,reason=reason,region=box,segment=self.segment,scale=self.choice)

    def select(self,img):
        h,w=img.shape[:2];x,y,bw,bh=rect(self.region,w,h)
        if self.scale!="auto":return self.scale
        # Downscale larger well-textured patches only when the reduced selection still
        # has enough trackable corners. No future frames or scenario labels enter here.
        if min(bw,bh)<56 or max(w,h)<380:return "full"
        patch=cv2.cvtColor(img[y:y+bh,x:x+bw],cv2.COLOR_BGR2GRAY)
        small=cv2.resize(patch,None,fx=.75,fy=.75,interpolation=cv2.INTER_AREA)
        p=cv2.goodFeaturesToTrack(small,40,.022,3,blockSize=5)
        return "small" if p is not None and len(p)>=18 and small.std()>18 else "full"

    def step(self,img,stamp,control):
        if self.failure:return self.result("stopped",self.failure)
        if not math.isfinite(stamp) or stamp<0 or self.last is not None and not 0<stamp-self.last<=240:return self.result("stopped","gap")
        if self.uia and control is None:return self.result("stopped","binding")
        if self.shape is not None and self.shape!=img.shape:return self.result("stopped","geometry")
        self.shape=img.shape;self.last=stamp
        if self.choice is None:self.choice=self.select(img)
        if self.choice=="small":img=cv2.resize(img,None,fx=.75,fy=.75,interpolation=cv2.INTER_AREA)
        h,w=img.shape[:2];gray=cv2.cvtColor(img,cv2.COLOR_BGR2GRAY)
        if self.anchor is None:
            x,y,bw,bh=rect(self.region,w,h)
            if self.uia and iou(self.region,control)<.55:return self.result("stopped","alignment")
            self.anchor=gray[y:y+bh,x:x+bw].copy()
            self.tracker=FluidPatch(img,(x,y,bw,bh),stamp/1000,max_gap=.240001)
        if self.hold is not None:
            # The UIA pin has been checked on every observation in this gap. Require
            # a fresh, unique match of the original texture at the same record again.
            if stamp-self.hold>850:return self.result("stopped","timeout")
            x,y,bw,bh=rect(control,w,h);patch=gray[y:y+bh,x:x+bw]
            pattern=cv2.resize(self.anchor,(bw,bh),interpolation=cv2.INTER_LINEAR)
            if similar(patch,pattern)<.84 or np.median(cv2.absdiff(patch,pattern))>25:return self.result("suspended","obscured")
            self.tracker=FluidPatch(img,(x,y,bw,bh),stamp/1000,max_gap=.240001)
        why,box=self.tracker.observe(img,stamp/1000)
        if box is None:
            if self.uia and why in ("lost","appearance","motion") and self.hold is None:
                self.hold=stamp;return self.result("suspended","obscured")
            return self.result("stopped",why)
        x,y,bw,bh=box;region=[round(v*1000/n) for v,n in zip((x,y,x+bw,y+bh),(w,h,w,h))]
        if self.uia and iou(region,control)<.47:return self.result("stopped","alignment")
        if self.hold is not None:
            self.hold=None;self.segment+=1;return self.result("resumed","new-segment",region)
        return self.result("following","match",region)

if __name__=="__main__":
    args=json.loads(sys.stdin.buffer.readline(65536));visual=args.get("visual") is True
    duration=args.get("seconds",4)
    recover=visual and args.get("recover") is True
    span=args.get("segmentSeconds")
    if span is not None and (not visual or type(span) is not int or not 4<=span<=300):raise ValueError("segment")
    limit=86400 if span is not None else 300 if recover else 60
    if type(duration) is not int or not 4<=duration<=limit or (not visual and duration!=4):raise ValueError("duration")
    if span is not None and span>duration:raise ValueError("segment")
    mode=args.get("review");review=None
    if mode is not None:
        if not visual or args["uia"]:raise ValueError("review")
        from semantic_review import SemanticReview
        review=SemanticReview(args["region"],mode)
    if visual:
        if args["uia"]:raise ValueError("mode")
        if "groups" in args:
            if recover or mode=="model":raise ValueError("mode")
            from auto_follow import AutoFollow
            tracker=AutoFollow(args["region"],args["groups"])
        elif mode=="model":tracker=None
        elif recover:
            from recovery import Recovery
            tracker=Recovery(args["region"])
        else:
            from pixel_follow import PixelFollow
            tracker=PixelFollow(args["region"])
    else:tracker=LiveTracker(args["region"],args["uia"])
    print("ready",flush=True)
    for i in range(12*duration):
        line=sys.stdin.buffer.readline(1000000)
        if not line:break
        try:
            row=json.loads(line);frame=decode(row);stamp=row["at"]
            if tracker is None:
                output=dict(status="searching",reason="review-wait",region=None,segment=1,scale="full",switches=0)
            elif "groups" in args:output=tracker.step(frame,stamp,row.get("box"),row.get("gap",False))
            else:output=tracker.step(frame,stamp,row.get("box"))
            if review is not None:output=review.step(frame,stamp,output,row.get("review"))
        except (ValueError,cv2.error) as e:
            why="size" if str(e)=="size" else "invalid"
            output=dict(status="stopped",reason=why,region=None,segment=1,scale="full")
        print(json.dumps(output,separators=(",",":"),allow_nan=False),flush=True)
        if output["status"]=="stopped":break
