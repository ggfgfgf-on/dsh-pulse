"""Pixel-only discovery. Select once; use appearance and motion, never positional rank, to follow."""
import base64, json, math, sys
from pathlib import Path
import cv2
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from live_follow import decode, iou

HUES={"red":((0,7),(173,179)),"orange":((8,20),),"yellow":((21,35),),"green":((36,80),),
      "cyan":((81,98),),"blue":((99,128),),"purple":((129,152),),"pink":((153,172),)}
AXIS={"left":(0,-1),"top":(1,-1),"right":(0,1),"bottom":(1,1)}

def center(box):
    return ((box[0]+box[2])/2,(box[1]+box[3])/2)

def dimensions(box):
    return (box[2]-box[0],box[3]-box[1])

def scene(img):
    return cv2.resize(img,(12,8),interpolation=cv2.INTER_AREA)

def changed(a,b):
    return np.mean(np.max(cv2.absdiff(a,b),axis=2)>40)>.42

def descriptor(img,box):
    x,y,r,b=box
    return cv2.resize(cv2.cvtColor(img[y:b,x:r],cv2.COLOR_BGR2GRAY),(12,12),interpolation=cv2.INTER_AREA)

def distance(a,b):
    delta=a.astype(np.float32)-b
    return math.sqrt(float(np.mean(delta*delta)))

class Picture:
    def __init__(self,img):
        self.img=img
        self.hsv=cv2.cvtColor(img,cv2.COLOR_BGR2HSV)
        self.cache={}

    def components(self,color):
        mask=np.zeros(self.img.shape[:2],np.uint8)
        for lo,hi in HUES[color]:
            mask|=cv2.inRange(self.hsv,(lo,94,95),(hi,255,255))
        mask=cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
        contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        for curve in contours:
            x,y,w,h=cv2.boundingRect(curve)
            if min(w,h)<14 or max(w,h)>280:continue
            fraction=cv2.contourArea(curve)/((w-1)*(h-1))
            if fraction<.45:continue
            equal=.81<=w/h<=1.24
            kinds={"any"}
            sides=len(cv2.approxPolyDP(curve,.032*cv2.arcLength(curve,True),True))
            if equal and .64<=fraction<.89 and sides>=6:kinds.add("circle")
            if fraction>=.89 and 4<=sides<=6:
                kinds.add("rect")
                if equal:kinds.add("square")
            yield (x,y,x+w,y+h),kinds

    def all(self,query):
        color=query["color"]
        if color not in self.cache:self.cache[color]=list(self.components(color))
        return [b for b,kinds in self.cache[color] if query["shape"] in kinds]

    def initial(self,query):
        boxes=self.all(query)
        if len(boxes)>48:return [],"ambiguous"
        if "anchor" in query:
            refs=self.all(query["anchor"])
            if len(refs)!=1:return [],"ambiguous" if refs else "missing"
            d,sign=AXIS[query["side"]]
            boxes=[b for b in boxes if sign*(center(b)[d]-center(refs[0])[d])>=(dimensions(b)[d]+dimensions(refs[0])[d])/2]
        if "extreme" in query and boxes:
            d,sign=AXIS[query["extreme"]]
            edge=max(sign*center(b)[d] for b in boxes)
            boxes=[b for b in boxes if edge-sign*center(b)[d]<6]
        return boxes,"ambiguous" if boxes else "missing"

def glyphs(img,template):
    gray=cv2.cvtColor(img,cv2.COLOR_BGR2GRAY)
    h,w=template.shape
    scores=cv2.matchTemplate(gray,template,cv2.TM_CCOEFF_NORMED)
    hits=[]
    for _ in range(2):
        _,score,_,(x,y)=cv2.minMaxLoc(scores)
        if score<.88:break
        hits.append((x,y,x+w,y+h))
        scores[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-1
    return hits

class Track:
    def __init__(self,img,box,others,again):
        self.size=dimensions(box)
        self.anchor=descriptor(img,box)
        self.twins=[descriptor(img,b) for b in others if b!=box]
        self.position=center(box)
        self.velocity=(0.,0.)
        self.segment=1 if again else 0
        self.seen=None
        self.hold=again
        self.pending=None
        self.expired=False

    def choose(self,img,boxes,time):
        if self.expired or self.seen is not None and time-self.seen>1300:
            self.expired=True;return None,"expired"
        if len(boxes)>len(self.twins)+1:return None,"ambiguous"
        reduced=len(boxes)<len(self.twins)+1
        dt=time-self.seen if self.seen is not None else 0
        prediction=[p+v*min(650,dt) for p,v in zip(self.position,self.velocity)]
        ranked=[]
        for box in boxes:
            if any(not .72<=a/b<=1.35 for a,b in zip(dimensions(box),self.size)):continue
            patch=descriptor(img,box)
            diff=distance(self.anchor,patch)
            if diff>24:continue
            # A remaining sibling is usable only if it is intact and visually distinct.
            if reduced and (diff>10 or any(abs(a-b)>3 for a,b in zip(dimensions(box),self.size))):continue
            gap=math.dist(center(box),prediction)
            if gap>20+min(100,.23*dt):continue
            if self.twins and (self.hold or reduced) and min(distance(patch,t) for t in self.twins)<diff+9:continue
            ranked.append((diff*1.5+gap,box))
        if reduced and not ranked:return None,"ambiguous"
        if not ranked:return None,"different" if boxes else "missing"
        ranked.sort()
        if len(ranked)>1 and ranked[1][0]-ranked[0][0]<12:return None,"ambiguous"
        return ranked[0][1],None

    def update(self,box,why,time):
        if box is None:
            self.hold=True;self.pending=None
            return None,why
        point=center(box)
        if self.hold:
            if self.pending is None or math.dist(self.pending,point)>28:
                self.pending=point;return None,"confirming"
            self.segment+=1;self.velocity=(0.,0.)
        elif self.seen is not None:
            self.velocity=tuple(.6*(a-b)/(time-self.seen)+.4*v for a,b,v in zip(point,self.position,self.velocity))
        self.position=point;self.seen=time;self.hold=False;self.pending=None
        self.segment=max(self.segment,1)
        return box,"candidate" if self.segment>1 else "following"

class Finder:
    def __init__(self,queries,prior=None):
        self.queries=queries;self.tracks=[];self.last=None;self.sample=None;self.shape=None;self.glyph=None
        self.prior=base64.b64decode(prior,validate=True) if prior else None
        self.failure=None

    def stop(self,reason):
        self.failure=reason
        return dict(status="stopped",reason=reason,targets=[])

    def recognize(self,seed):
        img=decode(seed);x,y,r,b=seed["hit"]
        if not 0<=x<r<=img.shape[1] or not 0<=y<b<=img.shape[0] or min(b-y,r-x)<6:return False
        self.glyph=cv2.cvtColor(img[y:b,x:r],cv2.COLOR_BGR2GRAY)
        self.sample=scene(img);self.shape=img.shape
        return self.glyph.std()>12

    def step(self,img,time):
        if self.failure:return self.stop(self.failure)
        if not math.isfinite(time) or time<0 or self.last is not None and not 0<time-self.last<=240:return self.stop("gap")
        self.last=time
        if self.shape and self.shape!=img.shape:return self.stop("geometry")
        self.shape=img.shape;h,w=img.shape[:2]
        if self.sample is None:self.sample=scene(img)
        if changed(self.sample,scene(img)):return self.stop("scene")
        view=Picture(img);init=not self.tracks;selected=[];memory=None
        if init and self.prior:
            if len(self.prior)!=292+144*len(self.queries):return self.stop("invalid")
            if self.prior[:4]!=w.to_bytes(2,"little")+h.to_bytes(2,"little"):return self.stop("geometry")
            if changed(self.sample,np.frombuffer(self.prior[4:292],np.uint8).reshape(8,12,3)):return self.stop("scene")
        for i,q in enumerate(self.queries):
            words="glyph" in q
            found=glyphs(img,self.glyph) if words else view.all(q)
            if init:
                eligible,why=(found,"ambiguous" if found else "missing") if words else view.initial(q)
                if len(eligible)!=1:return self.stop(why)
                if len(found)>48:return self.stop("ambiguous")
                box=eligible[0];new=Track(img,box,found,bool(self.prior))
                if self.prior:
                    old=np.frombuffer(self.prior,np.uint8,count=144,offset=292+144*i).reshape(12,12)
                    if distance(new.anchor,old)>16:return self.stop("different")
                    if any(distance(t,old)<24 for t in new.twins):return self.stop("ambiguous")
                self.tracks.append(new);selected.append((box,None))
            else:selected.append(self.tracks[i].choose(img,found,time))
        collisions={i for i,(a,_) in enumerate(selected) if a and any(i!=j and b and iou(a,b)>.35 for j,(b,_) in enumerate(selected))}
        if init and collisions:return self.stop("collision")
        targets=[]
        for i,(box,why) in enumerate(selected):
            track=self.tracks[i]
            if i in collisions:box,why=None,"ambiguous"
            box,state=track.update(box,why,time)
            region=[round(v*1000/axis) for v,axis in zip(box,(w,h,w,h))] if box else None
            targets.append(dict(slot=i+1,state=state,region=region,segment=track.segment))
        anybox=any(t["region"] for t in targets)
        result=dict(status="following" if anybox else "searching",reason="match" if anybox else "uncertain",targets=targets)
        if init and self.glyph is None:
            data=w.to_bytes(2,"little")+h.to_bytes(2,"little")+self.sample.tobytes()+b"".join(t.anchor.tobytes() for t in self.tracks)
            result["memory"]=base64.b64encode(data).decode("ascii")
        return result

if __name__=="__main__":
    # This worker compares tiny CPU-resident patches. OpenCL startup can exceed an entire preview interval.
    cv2.ocl.setUseOpenCL(False)
    def cpu_rms(a,b):
        return cv2.norm(a,b,cv2.NORM_L2)/12
    distance=cpu_rms
    config=json.loads(sys.stdin.buffer.readline(4096))
    finder=Finder(config["queries"],config.get("previous"))
    # Force one-time backend setup outside the live acquisition clock.
    dummy=np.zeros((48,64),np.uint8)
    cv2.matchTemplate(dummy,dummy[:12,:12],cv2.TM_CCOEFF_NORMED)
    print("ready",flush=True)
    for _ in range(720):
        line=sys.stdin.buffer.readline(2000000)
        if not line:break
        try:
            row=json.loads(line)
            if "seed" in row and not finder.recognize(row["seed"]):result=finder.stop("invalid")
            else:result=finder.step(decode(row),row["at"])
        except (ValueError,TypeError,KeyError,cv2.error):result=finder.stop("invalid")
        print(json.dumps(result,separators=(",",":"),allow_nan=False),flush=True)
        if result["status"]=="stopped":break
