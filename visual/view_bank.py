"""Bounded appearance search. Only the current preview and explicitly saved descriptors enter here."""
from pathlib import Path
import sys,math,json
import cv2
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from live_follow import decode

SCALES=(.74,.88,1.,1.16,1.34)
ANGLES=(-30,-15,0,15,30)
LIMIT=2500

def transform(w,h,angle):
    a=math.radians(angle);c,s=math.cos(a),math.sin(a)
    u=max(1,round(abs(w*c)+abs(h*s)));v=max(1,round(abs(h*c)+abs(w*s)))
    return u,v,np.array([[w*c/32,-h*s/32],[w*s/32,h*c/32]],np.float32)

def warp(matrix,cx,cy):
    return np.column_stack((matrix,np.asarray((cx,cy),np.float32)-matrix.sum(1)*15.5))

def bands(patch):
    small=cv2.resize(patch,(4,4),interpolation=cv2.INTER_AREA).astype(np.float32)
    return (small[:,:,[2,0]]-small[:,:,1:2]).reshape(-1)/8

def normalized(image):
    a=image.astype(np.float32);a-=a.mean()
    return a/max(1.,float(np.linalg.norm(a)))

class ViewBank:
    def __init__(self,views,policy="adaptive",gpu=False):
        if not 1<=len(views)<=3 or policy not in ("fixed","single","views","adaptive"):raise ValueError("invalid")
        self.policy=policy;self.gpu=gpu;self.shape=None;self.previous=None;self.last_hit=None;self.segment=0
        self.pending=None;self.active=None;self.failed=None;self.calibration={};self.streak=0;self.updates=0
        self.views=[];self.templates=[];self.fine={}
        for item in (views[:1] if policy in ("fixed","single") else views):
            x,y,r,b=item["box"];levels=item["shade"];chroma=np.asarray(item["chroma"],dtype=np.float32)
            if not (0<=x<r<=1000 and 0<=y<b<=1000 and len(levels)==1024 and chroma.shape==(32,) and np.isfinite(chroma).all() and np.max(abs(chroma))<=32):raise ValueError("invalid")
            image=np.fromiter((int(c,16)*17 for c in levels),dtype=np.uint8).reshape(32,32)
            if image.std()<14:raise ValueError("flat")
            size=((r-x)*item["aspect"]/10000,b-y)
            self.views.append((size,image,normalized(cv2.GaussianBlur(image,(3,3),.8)),chroma))

    def prepare(self,w,h):
        self.shape=(h,w);self.factor=min(1.,144/max(w,h))
        self.grid=(round(w*self.factor),round(h*self.factor))
        for idx,(size,image,_,_) in enumerate(self.views):
            for scale in (SCALES if self.policy!="fixed" else (1.,)):
                bw,bh=[x*scale*h/1000 for x in size]
                if min(bw,bh)<16 or max(bw,bh)>300:continue
                for angle in (ANGLES if self.policy!="fixed" else (0,)):
                    u,v,mat=transform(bw,bh,angle);rw=round(u*self.factor);rh=round(v*self.factor)
                    if min(rw,rh)<6 or u>w or v>h:continue
                    ref=cv2.warpAffine(image,warp(mat,(u-1)*.5,(v-1)*.5),(u,v),borderMode=cv2.BORDER_REPLICATE)
                    reduced=cv2.resize(ref,(rw,rh),interpolation=cv2.INTER_AREA)
                    if reduced.std()<8:continue
                    self.templates.append((idx,scale,angle,mat,ref,reduced,u,v))
        if not self.templates:raise ValueError("size")

    def refinements(self,key):
        # The coarse pass normally accepts a view without touching its neighbours.
        if key in self.fine:return self.fine[key]
        idx,scale,angle=key;h,w=self.shape;size,image,_,_=self.views[idx]
        extra=[]
        for ds in (-.065,0,.065):
            for da in (-7,0,7):
                size2=round(scale+ds,3);angle2=angle+da
                if not .70<=size2<=1.40 or not -30<=angle2<=30 or not (ds or da):continue
                uu,vv,affine=transform(size[0]*size2*h/1000,size[1]*size2*h/1000,angle2)
                if min(uu,vv)<16 or uu>w or vv>h:continue
                planar=cv2.warpAffine(image,warp(affine,(uu-1)*.5,(vv-1)*.5),(uu,vv),borderMode=cv2.BORDER_REPLICATE)
                extra.append((idx,size2,angle2,affine,planar,None,uu,vv))
        self.fine[key]=extra
        return extra

    def propose(self,gray):
        mini=cv2.resize(gray,self.grid,interpolation=cv2.INTER_AREA);options=[]
        if self.gpu:mini=cv2.UMat(mini)
        for template in self.templates:
            part=template[5];rh,rw=part.shape
            score=cv2.matchTemplate(mini,part,cv2.TM_CCOEFF_NORMED)
            if self.gpu:score=score.get()
            for _ in range(2):
                _,best,_,(x,y)=cv2.minMaxLoc(score)
                if best<.53:break
                options.append((best,(x+rw/2)/self.factor,(y+rh/2)/self.factor,template))
                score[max(0,y-rh//2):y+rh//2+1,max(0,x-rw//2):x+rw//2+1]=-1
        # Reserve a separate shortlist per physical site. A strong match cannot hide a twin.
        sites=[]
        for item in sorted(options,key=lambda q:-q[0]):
            _,cx,cy,t=item
            found=next((g for g in sites if math.hypot(cx-g[0][1],cy-g[0][2])<.36*min(t[6],t[7],g[0][3][6],g[0][3][7])),None)
            if found is None:
                if len(sites)>=10:return None
                sites.append([item])
            elif len(found)<5:found.append(item)
        return sites

    def refine(self,img,gray,option):
        _,cx,cy,(idx,scale,angle,mat,ref,_,u,v)=option;h,w=self.shape
        x=round(cx-u/2);y=round(cy-v/2);pad=math.ceil(1.6/self.factor)
        x0=max(0,x-pad);y0=max(0,y-pad);piece=gray[y0:min(h,y+v+pad),x0:min(w,x+u+pad)]
        if piece.shape[0]<v or piece.shape[1]<u:return None
        _,peak,_,(dx,dy)=cv2.minMaxLoc(cv2.matchTemplate(piece,ref,cv2.TM_CCOEFF_NORMED))
        x=x0+dx;y=y0+dy
        if peak<.65 or x<1 or y<1 or x+u>=w or y+v>=h:return None
        patch=cv2.warpAffine(img,warp(mat,x+(u-1)*.5,y+(v-1)*.5),(32,32),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
        luma=cv2.cvtColor(patch,cv2.COLOR_BGR2GRAY)
        if luma.std()<13:return None
        shape=normalized(cv2.GaussianBlur(luma,(3,3),.8));measured=bands(patch)
        reference=self.views[idx];correlation=float(np.sum(shape*reference[2]))
        difference=float(np.mean(np.abs(reference[3]-measured)))
        if correlation<.79 or difference>2.65:return None
        value=.7*correlation+.3*peak-.025*difference
        return (value,(x,y,x+u,y+v),idx,angle,scale,measured)

    def result(self,status,reason,hit=None):
        if status=="stopped":self.failed=reason
        region=None;view=None;angle=None;ratio=None
        if hit:
            h,w=self.shape;region=[round(x*1000/extent) for x,extent in zip(hit[1],(w,h,w,h))]
            view=hit[2]+1;angle=hit[3];ratio=hit[4]
        return dict(status=status,reason=reason,region=region,segment=max(1,self.segment),scale="full",view=view,angle=angle,ratio=ratio,updates=self.updates)

    def pause(self,reason):
        self.active=None;self.pending=None;self.streak=0;self.calibration.clear()
        return self.result("searching",reason)

    def step(self,img,stamp,control=None,gap=False):
        if self.failed:return self.result("stopped",self.failed)
        if control is not None:return self.result("stopped","protocol")
        if not math.isfinite(stamp) or stamp<0 or self.previous is not None and not 0<stamp-self.previous<=240:return self.result("stopped","gap")
        self.previous=stamp;h,w=img.shape[:2]
        if self.shape is None:
            self.origin=stamp;self.prepare(w,h);self.scene=cv2.resize(img,(12,8),interpolation=cv2.INTER_AREA)
        if self.shape!=(h,w):return self.result("stopped","geometry")
        if not getattr(self,"cooperative",False) and stamp-(self.origin if self.last_hit is None else self.last_hit)>LIMIT:return self.result("stopped","timeout")
        scene=cv2.resize(img,(12,8),interpolation=cv2.INTER_AREA)
        if int((cv2.absdiff(scene,self.scene).max(axis=2)>55).sum())>42:return self.result("stopped","scene")
        if gap:self.pause("gap")
        gray=cv2.cvtColor(img,cv2.COLOR_BGR2GRAY);sites=self.propose(gray)
        if sites is None:return self.pause("ambiguous")
        hits=[]
        for site in sites:
            choices=[self.refine(img,gray,v) for v in site]
            best=max((v for v in choices if v),key=lambda t:t[0],default=None)
            if self.policy!="fixed" and (not best or best[0]<.9):
                for rank,x,y,coarse in site[:2]:
                    for fine in self.refinements(coarse[:3]):
                        hit=self.refine(img,gray,(rank,x,y,fine))
                        if hit and (not best or hit[0]>best[0]):best=hit
            if best and best[0]>=.77:hits.append(best)
        if not hits:return self.pause("obscured" if not sites else "uncertain")
        if len(hits)!=1:return self.pause("ambiguous")
        # Decide uniqueness against the saved views before the private calibration veto.
        prior=self.calibration.get(hits[0][2])
        if prior is not None and float(np.mean(np.abs(prior-hits[0][5])))>3.:return self.pause("uncertain")
        hit=hits[0];x,y,r,b=hit[1];xy=((x+r)/2,(y+b)/2);size=min(r-x,b-y)
        prev=self.active or self.pending
        if prev and (prev[1]!=hit[2] or stamp-prev[2]>180 or math.dist(prev[0],xy)>.55*min(size,prev[3])):
            self.pause("jump")
        observation=(xy,hit[2],stamp,size)
        if self.active is None:
            if self.pending is None:self.pending=observation;return self.result("searching","confirming")
            if stamp-self.pending[2]<12:return self.result("searching","confirming")
            self.segment+=1;self.pending=None
        self.last_hit=stamp;self.active=observation;self.streak+=1
        if self.policy=="adaptive" and self.streak>=3 and hit[0]>=.89:
            idx=hit[2];base=self.views[idx][3];current=self.calibration.get(idx,base)
            self.calibration[idx]=np.clip(.8*current+.2*hit[5],base-1,base+1);self.updates+=1
        return self.result("candidate","reappeared" if self.segment>1 else "match",hit)

if __name__=="__main__":
    cv2.ocl.setUseOpenCL(False);args=json.loads(sys.stdin.buffer.readline(16384))
    cooperative=args.get("review")=="hybrid"
    if set(args)!=({"seconds","views","review"} if cooperative else {"seconds","views"}) or not 4<=args["seconds"]<=12:raise ValueError("request")
    tracker=ViewBank(args["views"]);tracker.cooperative=cooperative;review=None
    if cooperative:from semantic_review import SemanticReview
    print("ready",flush=True)
    for _ in range(12*args["seconds"]):
        line=sys.stdin.buffer.readline(1000000)
        if not line:break
        try:
            frame=json.loads(line);image=decode(frame);stamp=frame["at"]
            result=tracker.step(image,stamp,frame.get("box"),frame.get("gap",False))
            if cooperative and result["status"]!="stopped":
                # The saved descriptor stays local. Initialize review only from
                # an actual live match in this preview, never the stored sample.
                if review is None and result["region"]:
                    w,h=image.shape[1],image.shape[0];x,y,r,b=result["region"]
                    if min((r-x)*w,(b-y)*h)>=21000 and max((r-x)*w,(b-y)*h)<=249000:
                        review=SemanticReview(result["region"],"hybrid")
                if review is None:result["review"]={"state":"unseeded"}
                else:
                    result=review.step(image,stamp,result,frame.get("review"))
                    if result["region"] is None or result["reason"]=="reviewed":
                        result.update(view=None,angle=None,ratio=None)
        except (cv2.error,ValueError,KeyError,TypeError) as e:
            result=tracker.result("stopped","size" if str(e)=="size" else "invalid")
        print(json.dumps(result,separators=(",",":"),allow_nan=False),flush=True)
        if result["status"]=="stopped":break
