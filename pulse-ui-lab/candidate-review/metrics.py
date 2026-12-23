"""Shared scoring and immutable manifests for Pulse 17. No training code reads scores."""
import json,hashlib
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent
root=base.parents[1]
def read(p):return json.loads((base/p).read_bytes())
cfg=read("plan.json")
def sha(p):return hashlib.sha256((base/p).read_bytes()).hexdigest()
def save(name,record):
    raw=json.dumps(record,ensure_ascii=False,allow_nan=False,indent=2,default=lambda x:x.tolist() if hasattr(x,"tolist") else str(x))+"\n"
    path=base/name
    if path.exists():assert read(name)==json.loads(raw),name
    else:
        with path.open("x",encoding="utf8",newline="\n") as f:f.write(raw)
def freeze(section,artifacts):
    path=section+"-lock.json"
    save(path,{"files":{n:sha(n) for n in ["plan.json","PROTOCOL.zh.md","metrics.py",*artifacts]}})
    return sha(path)
def verify(section):
    path=section+"-lock.json"
    for f,h in read(path)["files"].items():assert sha(f)==h,f
    return sha(path)
def rnd(v):return round(float(v),6)

def effect(delta,groups,strata=None):
    # Average training seeds first, then resample a whole recording batch at a time.
    x=np.asarray(delta,dtype=float);group=np.asarray(groups);assert x.shape==group.shape
    rng=np.random.default_rng(cfg["ciSeed"])
    bands=np.zeros_like(group) if strata is None else np.asarray(strata)
    means=[];boot=[]
    for band in np.unique(bands):
        use=bands==band;ids,labels=np.unique(group[use],return_inverse=True)
        sums=np.bincount(labels,weights=x[use]);count=np.bincount(labels)
        pick=rng.integers(len(ids),size=(cfg["bootstrap"],len(ids)))
        means.append(x[use].mean());boot.append(sums[pick].sum(1)/count[pick].sum(1))
    return dict(delta=rnd(np.mean(means)),ci95=np.percentile(np.mean(boot,axis=0),[2.5,97.5]).round(6).tolist())

def paired(a,b,groups,strata=None):
    a,b=np.broadcast_arrays(np.atleast_2d(a),np.atleast_2d(b))
    assert a.shape[1]==len(groups) and np.isfinite(a+b).all()
    missA=a==300;missB=b==300;wins=missB&~missA;loss=missA&~missB;both=~(missA|missB)
    def meanCount(mask):return rnd(mask.sum(axis=1).mean())
    def avg(z):
        if strata is None:return rnd(z.mean())
        return rnd(np.mean([z[:,np.asarray(strata)==c].mean() for c in np.unique(strata)]))
    assert np.all((a>=0)&(b>=0))
    gap=effect((a-b).mean(0),groups,strata)
    def recost(p):return avg(np.where(missA,p,a)-np.where(missB,p,b))
    slope=(recost(500)-recost(100))/400
    return dict(n=a.shape[1],seeds=a.shape[0],groups=len(np.unique(groups)),candidate=avg(a),baseline=avg(b),
        **gap,win=meanCount(wins),loss=meanCount(loss),net=meanCount(wins)-meanCount(loss),
        miss=meanCount(missA),baseMiss=meanCount(missB),both=meanCount(both),
        sharedLag=rnd((a-b)[both].mean()) if both.any() else None,
        upperBound=avg(np.minimum(a,b)),price={str(p):recost(p) for p in [100,200,300,500]},
        breakEven=rnd(100-recost(100)/slope) if abs(slope)>1e-8 else None)

def summary(cost):
    a=np.atleast_2d(cost);seen=a[a!=300];assert seen.size
    return dict(events=a.shape[1],cost=rnd(a.mean()),miss=rnd((a==300).sum(1).mean()),
        by50=rnd((a<=50).mean()),p50=rnd(np.median(seen)),p95=rnd(np.percentile(seen,95)))
