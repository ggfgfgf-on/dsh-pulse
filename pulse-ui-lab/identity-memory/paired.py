"""Window-level paired bootstrap; both coverage and denied responses stay in the denominator."""
import sys,numpy as np
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from score import read,save,cfg
groups=read("verified-results");modes=cfg["methods"];rng=np.random.default_rng(38751)
rows=[x for k in cfg["groups"] for x in groups[k]];seeds=sorted({r["seed"] for r in rows});by={(r["seed"],r["method"]):r for r in rows}
assert len(seeds)==9 and len(by)==len(rows)==27
def shape(r):return ([(t["token"],t["terminal"],t["eligible"],t["cover"],t["dx"]) for t in r["details"]],[(n["token"],n["mode"]) for n in r["negative"]])
assert all(shape(by[s,m])==shape(by[s,"fixed"]) for m in modes for s in seeds)
def metric(r):
    return [sum(t["confirmed"] for t in r["details"]),sum(t["confirmed"] and t["eligible"] for t in r["details"]),sum(t["confirmed"] and not t["eligible"] for t in r["details"]),
        r["unexpected"],sum(t["fired"] for t in r["negative"] if t["mode"]==2),sum(t["fired"] for t in r["negative"] if t["mode"] in (2,3,4,9)),r["unknown"]]
data={m:np.array([metric(by[s,m]) for s in seeds],dtype=int) for m in modes};index=rng.integers(0,9,(5000,9));pairs={}
for old,new in [("fixed","motion"),("motion","record")]:
    diff=data[new]-data[old];dist=diff[index].sum(1);lo,hi=np.percentile(dist,[2.5,97.5],axis=0)
    pairs[new]=dict(old=old,new=new,before=data[old].sum(0).tolist(),after=data[new].sum(0).tolist(),delta=diff.sum(0).tolist(),low=lo.round(4).tolist(),high=hi.round(4).tolist(),bySize=diff.reshape(3,3,7).sum(0).tolist())
    print(new,pairs[new])
gate=pairs["record"];raw=data["record"].sum(0);exposure=read("counterfactual")["main"]
conditions=dict(reduced=all(t[4]<0 for t in gate["bySize"]),missingSilent=all(not t["notified"] for r in rows if r["method"]=="record" for t in r["details"] if not t["eligible"]),
    coverage=bool(raw[1]>=.8*126),counterfactual=all(t["extraNoise"]==0 for t in exposure))
save("paired",dict(seeds=seeds,fields=["confirmed","eligible","missing","noise","instance","replacement","unattributed"],samples=5000,pairs=pairs,conditions=conditions,passed=all(conditions.values())))
