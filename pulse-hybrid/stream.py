"""One camera read per update; the interface has no access to stimulus labels."""
import base64, hashlib, json, math
from pathlib import Path
import numpy as np
import torch
from torch.nn import functional as F
from filter_model import FilterNet, delta_step
from vision import Vision

P = json.loads(Path("plan.json").read_text(encoding="utf-8"))
LOCK = json.loads(Path("source-lock.json").read_text(encoding="utf-8"))
UNIFORM = np.rint(np.linspace(0,63,13)).astype(int).tolist()
FIXED = ("uniform-cadence", "dense")
EKF = "neural-kalman-gdn"


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def check_inputs():
    for f, expected in LOCK["hashes"].items():
        actual=sha(f)
        assert actual==expected, (f, expected, actual)
    for name, items in LOCK["models"].items():
        assert [r["seed"] for r in items]==P["seeds"]
        assert all(r["sha"]==LOCK["hashes"][r["path"]] for r in items)


def models(seed):
    def load(net, path):
        net.load_state_dict(torch.load(path,map_location="cpu",weights_only=True))
        return net.eval()
    def head(name):
        item=next(x for x in LOCK["models"][name] if x["seed"]==seed)
        return load(FilterNet(name),item["path"])
    return load(Vision("resnet-ltc-gdn"),f"weights/encoder-{seed}.pt"),head("gru"),head(EKF)


def decode(raw):
    if not raw: return None,False,0.
    a=np.frombuffer(raw,dtype=np.uint8).reshape(32,48,4)
    rgb=a[:,:,2::-1].copy()
    region=rgb[13:22,12:28].astype(np.int16)
    lamp=np.count_nonzero((region[:,:,1]>135) & (region[:,:,1]-region[:,:,0]>48))>=3
    lum=rgb[:12].astype(np.float32) @ np.array([.2126,.7152,.0722],np.float32)
    return rgb,bool(lamp),float(lum.std()/40)


def step_pll_head(net,z,c,carry):
    t=c[...,:1]*.16
    u=z+net.time(c[...,:2])
    cell=net.cell
    h=carry.get("liquid",torch.zeros_like(u))
    v,gate=(cell.x(u)+cell.h(h)).chunk(2,-1)
    alpha=-torch.expm1(-(1+3*gate.sigmoid())*t/(.025+.85*cell.tau.sigmoid()))
    h=h+alpha*(v.tanh()-h)
    carry["liquid"]=h
    memory=delta_step(net.globalmem,u,t[:,0],carry)
    return float((net.instant(z)+net.merge(torch.cat((z,h,memory),-1))).sigmoid().item())


class Tracker:
    def __init__(self,arm,nets):
        self.arm=arm
        self.eye,self.gru,self.ekf=nets
        self.g={}; self.k={}; self.pll={}
        self.previous=None; self.last_image=None
        self.phase=0.; self.rate=6.3

    @torch.inference_mode()
    def step(self,rgb,contrast,start,paint):
        if self.arm in FIXED: return {}
        valid=rgb is not None
        dt=0. if self.previous is None else max(0.,start-self.previous)
        self.previous=start
        if valid: self.last_image=paint
        age=max(0.,start-self.last_image) if self.last_image is not None else 16.
        clock=torch.tensor([[[dt/160.,min(age/32.,128.),float(valid),min(contrast/1.2,1.)]]],dtype=torch.float32)
        needsPixels=self.arm in ("gru","ekf","hybrid","pll")
        z=self.eye.encode(torch.from_numpy(rgb)[None,None]) if valid and needsPixels else torch.zeros(1,1,48)
        info=valid and float(clock[0,0,3])>.03
        extra={}
        if self.arm=="pll":
            predicted=(self.phase+self.rate*dt/1000.)%1.
            self.phase=predicted
            if info:
                theta=step_pll_head(self.eye,z,clock,self.pll)
                residual=(theta-predicted+.5)%1.-.5
                self.phase=(predicted+.9*residual)%1.
                self.rate=min(9.,max(4.,self.rate+.48*residual/max(.024,dt/1000.)))
        else:
            override=None
            if self.arm in ("gru","hybrid"):
                gout=self.gru(z,clock,carry=self.g);out=gout
                if self.arm=="hybrid": override=torch.stack((gout["phase"],gout["rate"]),-1)
            if self.arm in ("hybrid","ekf"):
                out=self.ekf(z,clock,measurement_override=override,carry=self.k)
                gain=out["gain"][0,-1].detach().tolist();extra["gain"]=gain
                if not info: assert gain==[0.,0.]
                extra.update(variance=float(out["var"][0,-1].detach()),risk=float(out["risk"][0,-1].detach()))
            elif self.arm=="gru":
                extra.update(variance=float(gout["var"][0,-1].detach()),risk=float(gout["risk"][0,-1].detach()))
            self.phase=float(out["phase"][0,-1].detach())%1.
            self.rate=float(out["rate"][0,-1].detach())
        return dict(phase=self.phase,rate=self.rate,evidence=info,age=age,dt=dt,**extra)


def following(arm, j, target, prediction, delay_ms=0.):
    if arm == "dense": return target + 1
    if arm == "uniform-cadence": return UNIFORM[j+1]
    remaining = (63-target)/(12-j)
    desired = remaining
    if j:
        age = prediction["age"] if prediction["evidence"] else 0.
        due = max(0., ((1.-prediction["phase"])%1.)*1000./max(.001,prediction["rate"]) - age + delay_ms) / 16.
        if 2<=due<=8: desired=due
        if due<1.5: desired=2.
        if due>8.5: desired=min(7.,max(3.,(due+remaining)/3.))
    left=11-j
    feasible=[g for g in range(2,9) if 2*left<=63-target-g<=8*left]
    return target+min(feasible,key=lambda g:(abs(g-desired),g))

@torch.inference_mode()
def parity(bank):
    from filter_original import FilterNet as Reference
    gen=torch.Generator().manual_seed(79201)
    errors=[]
    for seed,(eye,gru,ekf) in bank.items():
        z=torch.randn(1,13,48,generator=gen)
        c=torch.rand(1,13,4,generator=gen); c[...,0]*=.8; c[0,0,0]=0
        c[...,2:]=1.; c[:,4:7,2:]=0.; c[:,9:11,3]=0.
        g=gru(z,c); base=ekf(z,c)
        ref=Reference(EKF).eval();ref.load_state_dict(ekf.state_dict())
        original=ref(z,c)
        for k in ("phase","rate","var","gain"):torch.testing.assert_close(base[k],original[k],rtol=0,atol=0)
        m=torch.stack((g["phase"],g["rate"]),-1)
        fused=ekf(z,c,measurement_override=m)
        assert not torch.allclose(fused["phase"],base["phase"])
        head=eye.heads(z,c[...,:2])[0]
        cg,ck,cf,cp={},{},{},{}
        for j in range(13):
            x=z[:,j:j+1]; t=c[:,j:j+1]
            gv=gru(x,t,carry=cg);kv=ekf(x,t,carry=ck)
            fv=ekf(x,t,torch.stack((gv["phase"],gv["rate"]),-1),carry=cf)
            errors.append(abs(step_pll_head(eye,x,t,cp)-float(head[0,j])))
            for a,b in ((gv,g),(kv,base),(fv,fused)):
                for k in a:
                    diff=a[k]-b[k][:,j:j+1]
                    if k=="phase":diff=(diff+.5)%1-.5
                    errors.append(float(diff.abs().max()))
            if j in (4,5,6,9,10):
                for a in (kv,fv):assert not a["gain"].any()
            assert float(torch.linalg.det(cf["state"][1]))>0
    assert max(errors)<0.0001,max(errors)
    return dict(comparisons=len(errors),maxAbsoluteDelta=max(errors))


def setup():
    torch.set_num_threads(1);torch.set_num_interop_threads(1)
    check_inputs()
    return {s:models(s) for s in P["seeds"]}


if __name__=="__main__":
    print(parity(setup()))
