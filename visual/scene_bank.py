"""A single read-only preview stream shared by independent appearance groups."""
import sys,json,math
from pathlib import Path
import numpy as np
import cv2
sys.path.insert(0,str(Path(__file__).resolve().parent))
from view_bank import ViewBank,decode,LIMIT,bands

def collision(a,b):
    x,y,r,s=a;l,t,u,v=b
    common=max(0,min(r,u)-max(x,l))*max(0,min(s,v)-max(y,t))
    return common>=.45*((r-x)*(s-y)+(u-l)*(v-t)-common)

def contenders(groups):
    # A second candidate still owns a claim, even when its group is itself ambiguous.
    blocked=set()
    for i,left in enumerate(groups):
        for j in range(i):
            if any(collision(a[1],b[1]) for a in left for b in groups[j]):blocked.update((i,j))
    return blocked

def rim_hit(bank,image,gray,option):
    # A frame with a featureless interior may contain another, independently recognised object.
    _,cx,cy,(idx,scale,angle,mat,ref,_,u,v)=option
    template=bank.views[idx][1]
    if angle or template[7:25,7:25].std()>8:return None
    h,w=gray.shape;x=round(cx-u/2);y=round(cy-v/2);pad=math.ceil(1.6/bank.factor)
    x0=max(0,x-pad);y0=max(0,y-pad);piece=gray[y0:min(h,y+v+pad),x0:min(w,x+u+pad)]
    if piece.shape[0]<v or piece.shape[1]<u:return None
    _,peak,_,(dx,dy)=cv2.minMaxLoc(cv2.matchTemplate(piece,ref,cv2.TM_CCOEFF_NORMED))
    x=x0+dx;y=y0+dy
    if peak<.52 or x<1 or y<1 or x+u>=w or y+v>=h:return None
    tile=cv2.resize(image[y:y+v,x:x+u],(32,32),interpolation=cv2.INTER_AREA)
    measured=cv2.cvtColor(tile,cv2.COLOR_BGR2GRAY)
    def edges(a):return [a[:6,:],a[-6:,:],a[6:-6,:6],a[6:-6,-6:]]
    scores=[]
    for a,b in zip(edges(template),edges(measured)):
        if min(a.std(),b.std())<18:return None
        scores.append(float(cv2.matchTemplate(b,a,cv2.TM_CCOEFF_NORMED)[0,0]))
    if min(scores)<.70 or np.mean(scores)<.80:return None
    observed=bands(tile);outside=np.ones((4,4,2),bool);outside[1:3,1:3]=False
    if np.mean(abs(observed-bank.views[idx][3])[outside.ravel()])>3.0:return None
    return float(np.mean(scores)),(x,y,x+u,y+v),idx,angle,scale,observed

def hits(bank,image,gray):
    sites=bank.propose(gray)
    if sites is None:return None
    matches=[]
    for site in sites:
        selected=[bank.refine(image,gray,v) for v in site]
        best=max((v for v in selected if v),key=lambda t:t[0],default=None)
        if not best or best[0]<.9:
            for _,x,y,coarse in site[:2]:
                for fine in bank.refinements(coarse[:3]):
                    candidate=bank.refine(image,gray,(0,x,y,fine))
                    if candidate and (not best or candidate[0]>best[0]):best=candidate
        if not best or best[0]<.77:
            best=max((q for v in site if (q:=rim_hit(bank,image,gray,v))),key=lambda t:t[0],default=None)
        if best and best[0]>=.77:matches.append(best)
    return matches

def crowd_conflicts(bank,gray,box):
    # With an overflowing group, also check its non-winning peaks near a proposed box.
    small=cv2.resize(gray,bank.grid,interpolation=cv2.INTER_AREA)
    l,t,r,b=box;scale=bank.factor
    for _,_,_,_,_,template,w,h in bank.templates:
        if min(w*h,(r-l)*(b-t))<.40*max(w*h,(r-l)*(b-t)):continue
        tw,th=template.shape[1],template.shape[0]
        x0=max(0,math.floor(l*scale-tw/2)-3);y0=max(0,math.floor(t*scale-th/2)-3)
        local=small[y0:math.ceil(b*scale+th/2)+3,x0:math.ceil(r*scale+tw/2)+3]
        if local.shape[0]<th or local.shape[1]<tw:continue
        if cv2.minMaxLoc(cv2.matchTemplate(local,template,cv2.TM_CCOEFF_NORMED))[1]>=.53:return True
    return False

def part_support(gray,history,stamp,claims):
    # No inferred box leaves this helper. Only a recent full observation may seed it.
    if history is None:return False
    prior,box,seen=history
    if stamp-seen>650 or any(collision(box,c) for c in claims):return False
    x,y,r,b=box;w,h=r-x,b-y;pad=min(22,round(.24*min(w,h)))
    left=max(0,x-pad);top=max(0,y-pad);roi=gray[top:b+pad,left:r+pad]
    # Require several textured cells to agree on a displacement. Uniform backgrounds do not count.
    votes=[]
    for j in range(4):
        for i in range(4):
            x0,y0=i*w//4,j*h//4;tile=prior[y0:(j+1)*h//4,x0:(i+1)*w//4]
            if tile.std()<18:continue
            _,v,_,p=cv2.minMaxLoc(cv2.matchTemplate(roi,tile,cv2.TM_CCOEFF_NORMED))
            if v>.83:votes.append((p[0]-x0,p[1]-y0,i,j))
    for dx,dy,_,_ in votes:
        if abs(left+dx-x)>pad or abs(top+dy-y)>pad:continue
        same=[v for v in votes if abs(v[0]-dx)<=2 and abs(v[1]-dy)<=2]
        if len(same)>=6 and len({v[2] for v in same})>1 and len({v[3] for v in same})>1:return True
    return False

class Slot:
    def __init__(self,views):
        self.bank=ViewBank(views,"views");self.last=None;self.segment=0;self.expired=False;self.detached=False
        self.reset()

    def reset(self):
        self.active=None;self.pending=None;self.history=None;self.switch=None

    def observe(self,gray,stamp,options,conflict,partial,other):
        def hold(state,remember=False):
            self.switch=None
            self.active=None;self.pending=None
            if not remember:self.history=None
            return dict(state=state,segment=self.segment,view=None,region=None)
        if self.expired:return hold("expired")
        if conflict:return hold(conflict)
        if len(options)>1:return hold("ambiguous")
        if not options:
            if partial and part_support(gray,self.history,stamp,other):return hold("partial",True)
            return hold("missing")
        _,box,view,angle,ratio,_=options[0];x,y,r,b=box;center=((x+r)/2,(y+b)/2);size=min(r-x,b-y)
        previous=self.active or self.pending
        if previous:
            continuous=stamp-previous[1]<=180 and math.dist(center,previous[2])<=.55*min(size,previous[3])
            if not continuous or view!=previous[0]:
                old=self.active;self.reset()
                if continuous and old and old[0]!=view:self.switch=old[0]+1
        now=(view,stamp,center,size)
        if self.active is None:
            if self.pending is None or stamp-self.pending[1]<12:
                if self.pending is None:self.pending=now
                return dict(state="confirming",segment=self.segment,view=None,region=None)
            self.segment+=1;self.pending=None
        self.last=stamp;self.active=now;self.history=(gray[y:b,x:r].copy(),box,stamp)
        height,width=gray.shape;region=[round(v*1000/n) for v,n in zip(box,(width,height,width,height))]
        out=dict(state="candidate",segment=self.segment,view=view+1,region=region)
        if self.switch is not None:out["switchFrom"]=self.switch;self.switch=None
        return out

class SceneBank:
    def __init__(self,views,groups,partial=True,extended=False):
        if not 2<=len(groups)<=8 or not all(type(n) is int and 1<=n<=3 for n in groups) or sum(groups)!=len(views) or len(views)>12:raise ValueError("invalid")
        self.slots=[];offset=0;self.shape=None;self.clock=None;self.failed=None;self.partial=partial;self.extended=extended
        for n in groups:
            self.slots.append(Slot(views[offset:offset+n]));offset+=n

    def stop(self,why):
        self.failed=why
        for slot in self.slots:slot.reset()
        return dict(status="stopped",reason=why,targets=[])

    def step(self,img,stamp,control=None,gap=False):
        if self.failed:return self.stop(self.failed)
        if control is not None or type(gap) is not bool:return self.stop("protocol")
        if not math.isfinite(stamp) or stamp<0 or self.clock is not None and not 0<stamp-self.clock<=240:return self.stop("gap")
        self.clock=stamp;h,w=img.shape[:2];preview=cv2.resize(img,(12,8),interpolation=cv2.INTER_AREA)
        if self.shape is None:
            self.shape=(h,w);self.scene=preview;self.origin=stamp
            for slot in self.slots:slot.bank.prepare(w,h)
        if self.shape!=(h,w):return self.stop("geometry")
        if np.count_nonzero(cv2.absdiff(preview,self.scene).max(axis=2)>55)>42:return self.stop("scene")
        gray=cv2.cvtColor(img,cv2.COLOR_BGR2GRAY);options=[];overflows=[]
        for i,slot in enumerate(self.slots):
            if gap:slot.reset()
            elapsed=stamp-(self.origin if slot.last is None else slot.last)
            if elapsed>LIMIT:
                if self.extended:
                    # Keep the user-selected time window, never a stale track.
                    if not slot.detached:slot.reset();slot.detached=True
                else:slot.expired=True
            else:slot.detached=False
            group=[] if slot.expired else hits(slot.bank,img,gray)
            if group is None:overflows.append(i);group=[]
            options.append(group)
        if all(t.expired for t in self.slots):return self.stop("timeout")
        # Match collision checks to the exact coordinate space sent to the host.
        projected=[[(v[0],tuple(round(x*1000/n) for x,n in zip(v[1],(w,h,w,h)))) for v in candidates] for candidates in options]
        blocked=contenders(projected);targets=[]
        for i,(slot,values) in enumerate(zip(self.slots,options)):
            others=[hit[1] for j,group in enumerate(options) if i!=j for hit in group]
            conflict="crowded" if i in overflows else "contested" if i in blocked else None
            if not conflict and overflows and any(crowd_conflicts(self.slots[j].bank,gray,hit[1]) for j in overflows for hit in values):
                conflict="unresolved"
            result=slot.observe(gray,stamp,values,conflict,self.partial and not overflows,others)
            targets.append(dict(slot=i+1,**result))
        visible=any(v["region"] for v in targets)
        return dict(status="following" if visible else "searching",reason="match" if visible else "uncertain",targets=targets)

if __name__=="__main__":
    cv2.setNumThreads(1);cv2.ocl.setUseOpenCL(False)
    if sys.argv[1:]==["--warm"]:print("primed",flush=True)
    args=json.loads(sys.stdin.buffer.readline(49152))
    if set(args)!={"views","groups","seconds"} or type(args["seconds"]) is not int or not 4<=args["seconds"]<=300:raise ValueError("request")
    tracker=SceneBank(args["views"],args["groups"],extended=args["seconds"]>12);print("ready",flush=True)
    for _ in range(12*args["seconds"]):
        line=sys.stdin.buffer.readline(1000000)
        if not line:break
        try:
            f=json.loads(line);result=tracker.step(decode(f),f["at"],f.get("box"),f.get("gap",False))
        except (KeyError,ValueError,TypeError,cv2.error) as e:result=tracker.stop("size" if str(e)=="size" else "invalid")
        print(json.dumps(result,separators=(",",":"),allow_nan=False),flush=True)
        if result["status"]=="stopped":break
