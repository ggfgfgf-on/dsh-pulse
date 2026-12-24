"""Bounded, causal, one-observation adapter for the locked Pulse sampling heads."""
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
import hashlib, json, math, os, sys, zipfile

import numpy as np
import torch

HERE=Path(__file__).resolve().parent
CAT=json.loads((HERE/"catalog.json").read_bytes())
LOCK=HERE.parents[1]/"experiments/research/models.lock.json"
GAPS=np.arange(2,9)

class Unavailable(Exception):pass
def require(ok,code="invalid"):
    if not ok:raise Unavailable(code)

@contextmanager
def materials(pack,route,stage):
    spec=CAT["routes"][route];family=spec["family"]
    lock=LOCK.read_bytes()
    require(hashlib.sha256(lock).hexdigest()==CAT["lock"],"integrity")
    group=json.loads(lock)[family]["files"]
    require(pack.stat().st_size==CAT["bytes"],"integrity")
    raw=pack.read_bytes()
    require(hashlib.sha256(raw).hexdigest()==CAT["sha256"],"integrity")
    modules=set();previous=Path.cwd()
    # Only the pinned family is staged. The launching process also owns cleanup on a forced exit.
    with zipfile.ZipFile(BytesIO(raw)) as z:
        for name,pin in group.items():
            path=(stage/name).resolve();require(path.is_relative_to(stage),"integrity")
            content=z.read(family+"/"+name)
            require(hashlib.sha256(content).hexdigest()==pin,"integrity")
            path.parent.mkdir(parents=True,exist_ok=True)
            with path.open("xb") as f:f.write(content)
            if path.suffix==".py":modules.add(path.stem)
    require(not modules.intersection(sys.modules),"module-collision")
    try:
        os.chdir(stage);sys.path.insert(0,str(stage))
        yield spec,[n for n in group if n.endswith(".pt")]
    finally:
        sys.path.remove(str(stage));os.chdir(previous)
        for key in modules:sys.modules.pop(key,None)

def restore(net,path):
    net.load_state_dict(torch.load(path,map_location="cpu",weights_only=True))
    return net.eval()

def load(spec,params):
    kind=spec["family"]
    if kind=="temporal":
        from model import Duplex
        head=spec["head"];path,=[p for p in params if p.startswith("runs/"+head+"-")]
        return [restore(Duplex(head),path)]
    if kind=="sync":
        from dual import Hier
        return [restore(Hier(2),params[0])]
    if kind in ("gate","value"):
        from gate import Gate,nets
        experts=nets(17)
        if kind=="gate":return experts+[restore(Gate(),next(p for p in params if p.startswith("run/")))]
        from value import load_nets
        return experts+load_nets(17)
    if kind=="hybrid":
        from stream import models
        return list(models(17))
    from vision import Vision
    eye=restore(Vision("resnet-ltc-gdn"),params[0])
    if kind=="vision":return [eye]
    if kind=="world":
        from world_model import StateNet
        return [eye,restore(StateNet("resnet-gru"),params[1])]
    from filter_model import FilterNet
    return [eye,restore(FilterNet("neural-kalman-gdn"),params[1])]

@contextmanager
def open_model(pack,route,stage,device="cpu"):
    require(route in CAT["routes"] and device in ("cpu","cuda"))
    if device=="cuda":
        require(torch.cuda.is_available(),"gpu-unavailable")
        mem=torch.cuda.get_device_properties(0).total_memory
        torch.cuda.set_per_process_memory_fraction(min(.25,256*1024**2/mem),0)
    torch.manual_seed(17)
    with materials(pack,route,stage) as (spec,params):
        weights=load(spec,params)
        torch.set_num_threads(1)
        for net in weights:net.eval().to(device)
        yield Stream(spec,weights,device)

def closest(target,legal):return int(GAPS[np.argmin(np.where(legal,abs(GAPS-target),np.inf))])
def argmin(q,legal):
    q=q.detach().cpu().numpy()
    require(q.shape==(7,) and np.isfinite(q).all(),"numeric")
    return int(GAPS[np.argmin(np.where(legal,q,np.inf))])

class Stream:
    def __init__(self,spec,nets,device):
        self.kind=spec["family"];self.pixels=spec["input"]=="rgb"
        self.nets=nets;self.device=device;self.reset()

    def reset(self):
        self.times=[];self.ticks=[];self.z=[];self.history=[];self.extra=[];self.clock=[]
        self.g={};self.k={};self.seen=1000;self.motion=0.;self.intervened=False;self.last=None

    def tensor(self,data):return torch.as_tensor(np.asarray(data,dtype=np.float32),device=self.device)

    def schedule(self,feature,t,j,remaining,legal):
        self.history.append(feature)
        seq=self.tensor([self.history])
        chosen=argmin(self.nets[0](seq)[0][0,-1],legal)
        if self.kind not in ("gate","value"):return chosen
        from gate import sensors
        masked=seq.clone();masked[:,:,:10]=0;masked[:,:,26:34]=0
        vision=argmin(self.nets[1](masked)[0][0,-1],legal)
        self.motion=.65*self.motion+.35*float(feature[36])
        ew=closest(remaining+1-3.5*self.motion-1.4*float(feature[36]),legal)
        if self.seen==1000 and feature[0]>.05:self.seen=t
        answers=np.array([[chosen,vision,ew]])
        signal=sensors(feature[None],answers,np.array([(t-self.seen)/16]),np.array([self.motion]),np.array([remaining]))
        if self.kind=="gate":
            self.extra.append(signal[0]);weights=self.nets[2](self.tensor([self.extra]))[1][0,-1].cpu().numpy()
            require(np.isfinite(weights).all(),"numeric")
            return closest((answers[0]*weights).sum(),legal)
        from value import alternatives,model_inputs,P
        cand=alternatives(answers,np.array([t]),j)
        self.extra.append(model_inputs(feature[None],signal,answers,cand)[0])
        if self.intervened:return chosen
        x=self.tensor([self.extra])
        ensemble=torch.stack([net(x)[:,-1] for net in self.nets[3:]])
        estimate=(ensemble.mean(0)-P["confidence"]*ensemble.std(0))[0].cpu().numpy()
        require(np.isfinite(estimate).all(),"numeric")
        estimate=np.where(cand[0,2:]!=chosen,estimate,-np.inf)
        if estimate.max()>0:
            self.intervened=True;return int(cand[0,2+estimate.argmax()])
        return chosen

    def image(self,image,dt,work,t,j,remaining,legal):
        eye=self.nets[0];z=eye.encode(torch.as_tensor(image,device=self.device)[None,None])
        contrast=float(np.ptp(image[:12].astype(float)))/255
        if self.kind=="hybrid":
            from stream import following
            score=float(np.std(image[:12].astype(float)))/40
            clock=self.tensor([[[dt/160,work/32,1.,min(score/1.2,1.)]]])
            a=self.nets[1](z,clock,carry=self.g)
            b=self.nets[2](z,clock,measurement_override=torch.stack((a["phase"],a["rate"]),-1),carry=self.k)
            phase=float(b["phase"][0,-1])%1.;rate=float(b["rate"][0,-1])
            require(all(math.isfinite(v) for v in [phase,rate,float(b["var"][0,-1]),float(b["risk"][0,-1])]),"numeric")
            info=score/1.2>.03
            gap=following("hybrid",j,t,dict(phase=phase,rate=rate,evidence=info,age=work)) - t
            return int(gap),"ok" if info and j else "weak"
        # Retain embeddings only; never build a 64-frame buffer or revise an earlier decision.
        self.z.append(z);self.clock.append([dt/160,work/32,1.,contrast])
        z=torch.cat(self.z,1);clock=self.tensor([self.clock])
        if self.kind=="vision":
            phase_seq=eye.heads(z,clock[...,:2])[0][0].cpu().numpy()
            phase=float(phase_seq[-1]);rates=(np.diff(phase_seq)%1.)/(np.diff(self.times)/1000)
            supported=rates[(rates>=2)&(rates<=10)]
            if len(supported)<3:return closest(remaining,legal),"weak"
            rate=float(np.median(supported[-4:]))
        else:
            out=self.nets[1](z,clock)
            if self.kind=="world":
                vx,vy=out["vec"][0,-1,0].tolist();phase=math.atan2(vy,vx)/(2*math.pi)
                rate=float(out["freq"][0,-1])*1000
            else:phase,rate=float(out["phase"][0,-1]),float(out["rate"][0,-1])
        require(math.isfinite(phase+rate) and rate>0,"numeric")
        due=((1-phase)%1.)*1000/rate/16
        if contrast<.03 or not 2<=due<=8:return closest(remaining,legal),"weak"
        return closest(due,legal),"ok"

    @torch.inference_mode()
    def step(self,stamp,work,grid=None,rgb=None,token=None,audio=None):
        require(math.isfinite(stamp+work) and stamp>=0 and 0<=work<=40)
        if len(self.times)>=12 or self.times and stamp-self.times[-1]>320:self.reset()
        j=len(self.times);dt=stamp-self.times[-1] if j else 0.
        require(not j or dt>0)
        # Project the elapsed prefix onto the training horizon; no unobserved samples are inserted.
        if j:
            low=max(self.ticks[-1]+2,63-8*(12-j));high=min(self.ticks[-1]+8,63-2*(12-j))
            t=int(np.clip(round((stamp-self.times[0])/16),low,high))
        else:t=0
        self.times.append(stamp);self.ticks.append(t)
        left=11-j;remaining=(63-t)/(12-j)
        legal=(t+GAPS+left*2<=63)&(t+GAPS+left*8>=63)
        require(legal.any())
        if self.pixels:
            require(rgb is not None and rgb.shape==(32,48,3) and rgb.dtype==np.uint8)
            gap,reason=self.image(rgb,dt,work,t,j,remaining,legal)
        else:
            v=np.asarray(grid,dtype=np.float32);require(v.shape==(16,) and np.isfinite(v).all() and v.min()>=0 and v.max()<=1)
            diff=abs(v-self.last) if j else np.zeros(16);self.last=v.copy()
            delta=dt if j else 80
            h=np.clip([delta/160,work/40,diff.mean()*8,diff.max(),t/63,j/12,4*(t/63-j/12),
                       float(j==0),min(1,delta/80),1],-1,1)
            x=np.concatenate((np.zeros(10) if token is None else token,v,np.zeros(8) if audio is None else audio,h)).astype(np.float32)
            require(x.shape==(44,) and np.isfinite(x).all())
            gap=self.schedule(x,t,j,remaining,legal)
            reason="ok" if j and (float(np.ptp(v))>.02 or diff.max()>.02) else "weak"
        require(2<=gap<=8 and legal[gap-2],"numeric")
        return {"interval":gap*16,"reason":reason,"depth":j+1}
