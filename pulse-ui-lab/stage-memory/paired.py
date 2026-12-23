"""Bootstrap paired windows within each registered scenario; valid comparisons use all three sizes."""
import json,sys,numpy as np
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from score import read,save,cfg
groups=read("results");rng=np.random.default_rng(37751);results={}
for g,old,new in [("first","legacy","ordered"),("second","ordered","variants"),("covered","variants","memory")]:
    rows=groups[g];by={(r["size"],r["method"]):r for r in rows};assert len(rows)==len(by)==12
    def shape(r):return ([(e["token"],e["shift"],e["span"],e["prelude"],e["terminal"],e["cover"]) for e in r["details"]],[(e["token"],e["mode"]) for e in r["negative"]])
    for s in range(3):assert all(shape(by[s,old])==shape(by[s,m]) for m in cfg["methods"])
    def counts(m):return np.array([[sum(t["confirmed"] for t in by[i,m]["details"]),sum(n["fired"] for n in by[i,m]["negative"] if n["mode"]!=9),by[i,m]["unexpected"],by[i,m]["unknown"]] for i in range(3)],dtype=int)
    a=counts(old);b=counts(new);diff=b-a;idx=rng.integers(0,3,(5000,3));lo,hi=np.percentile(diff[:,0][idx].mean(1)*100/16,[2.5,97.5])
    ok=bool(min(diff[:,0])>0 and lo>0 and diff[:,1].sum()<=0)
    results[g]=dict(old=old,new=new,before=a.tolist(),after=b.tolist(),delta=diff.tolist(),low=round(float(lo),5),high=round(float(hi),5),passed=ok)
    print(g,old,new,a.sum(0),b.sum(0),diff[:,0],lo,hi,ok)
save("paired",dict(samples=5000,comparisons=results))
