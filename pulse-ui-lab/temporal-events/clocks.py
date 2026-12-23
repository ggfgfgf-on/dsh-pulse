"""Frozen policy sweep on two new sets of 256 causal sequences; equal 13-read budgets."""
from pathlib import Path
import sys,json,hashlib,collections
import numpy as np,torch
base=Path(__file__).resolve().parent;repo=base.parents[1];study=repo/"pulse-duplex/study";sys.path.insert(0,str(study))
from validation import restore,synth,genroll,play
torch.set_num_threads(1);torch.manual_seed(42099)
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
lock=json.loads((study/"locked.json").read_bytes())
for f in ("model.py","validation.py","refine.py","policy.py","tapes.py"):assert digest(study/f)==lock["files"][f]
def bench(shift):
    data=[]
    for i in range(256):
        seed=42154200+i+1000*shift;item=synth(seed,i%4,"test")
        if shift:
            rng=np.random.default_rng(seed+2900)
            for field in ("token","audio"):
                d=int(rng.integers(3,10));item[field][d:]=item[field][:-d].copy();item[field][:d]=0
            item["work"]=np.minimum(31,item["work"]+rng.integers(4,15,64)).astype(np.float32)
        data.append(item)
    return genroll(data)
def summarize(num,cost,miss):
    c=np.stack(cost).mean(0);m=np.stack(miss).mean(0)
    return c,m,round(float(m.sum()),3),round(float(np.mean([c[j::4].sum()/num[j::4].sum() for j in range(4)])),5)
@torch.inference_mode()
def evaluate(shift):
    b=bench(shift);den=np.array([len(t["events"]) for t in b[0]]);result={};raw={};rng=np.random.default_rng(100+shift)
    choices=[rng.integers(0,64,(5000,64))*4+j for j in range(4)]
    for method in ("fixed","ewma","dual2","ltc64","cfc64","gdn64","gru64","lstm64","transformer64"):
        entries=lock["selected"].get(method,[None]);assert len(entries)==1 or [v["seed"] for v in entries]==[17,73,211]
        costs=[];misses=[];params=0;paths=[]
        for item in entries:
            if item is not None:
                f=item["path"];assert digest(study/f)==lock["files"][f];controller=restore(method,study/f)
                params=sum(p.numel() for p in controller.parameters());x=torch.randn((3,12,44));y=x.clone();y[:,7:]*=-2;y[1:]=0
                for a,z in zip(controller(x),controller(y),strict=True):assert torch.isfinite(a).all() and torch.allclose(a[0,:7],z[0,:7],atol=1e-5)
            else:controller=method
            report,cost,miss,route=play(controller,b,details=True)
            assert route.shape==(256,13) and np.all((np.diff(route)>=2)&(np.diff(route)<=8))
            paths.append(hashlib.sha256(route.astype("u1").tobytes()).hexdigest());costs.append(cost);misses.append(miss)
        c,m,lost,score=summarize(den,costs,misses);raw[method]=(c,m)
        result[method]=dict(params=params,score=score,lost=lost,seeds=len(entries),events=int(den.sum()),routeHashes=paths)
    best=min(("fixed","ewma"),key=lambda k:result[k]["score"])
    for method,(c,m) in raw.items():
        for ref in (best,"dual2"):
            dif=c-raw[ref][0];dist=np.mean([dif[v].sum(1)/den[v].sum(1) for v in choices],axis=0)
            interval=np.percentile(dist,[2.5,97.5]).round(4).tolist();result[method][ref]=dict(delta=round(result[method]["score"]-result[ref]["score"],5),ci=interval,missDelta=round(float((m-raw[ref][1]).sum()),3))
    print("late" if shift else "normal",best,[(m,r["score"],r["lost"]) for m,r in result.items()]);return dict(baseline=best,rows=result)
totals=dict(lock=digest(study/"locked.json"),normal=evaluate(False),late=evaluate(True))
p=base/"clocks.json"
if p.exists():assert json.loads(p.read_bytes())==totals
else:
    with p.open("x") as f:json.dump(totals,f,indent=1,allow_nan=False)
