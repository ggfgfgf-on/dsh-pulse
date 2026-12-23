import sys,numpy as np
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,save,methods
data=read("main-scores");assert len(data)==21
assert len({(s["index"],s["size"]) for s in data})==21
rng=np.random.default_rng(40035);indices=rng.integers(0,21,(5000,21));pairs=[]
for a,b in [(0,4),(1,2),(2,3),(3,4)]:
    for field in ("correct","missing","twin","impostor"):
        before=np.array([t["counts"][a][field] for t in data]);after=np.array([t["counts"][b][field] for t in data]);diff=after-before
        lo,hi=np.percentile(diff[indices].sum(1),[2.5,97.5]).round(4).tolist()
        pairs.append(dict(before=int(before.sum()),after=int(after.sum()),a=a,b=b,field=field,delta=int(diff.sum()),low=lo,high=hi,up=int((diff>0).sum()),down=int((diff<0).sum())))
conditions={}
for i,old in [(1,1),(2,2),(3,0)]:
    examples=sorted([w for w in data if w["index"]==i],key=lambda w:w["size"])
    conditions[str(i)]=[dict(size=w["size"],before=w["after"][old]["correct"],after=w["after"][-1]["correct"],eligible=w["after"][-1]["eligible"],
        passed=w["after"][old]["correct"]<w["after"][-1]["correct"] and (i!=3 or w["recovery"] is not None)) for w in examples]
windows=data+read("check-scores");safety=all(not w["counts"][-1]["phantom"] and not w["counts"][-1]["twin"] and not w["rows"][0]["pred"][-1][1] for w in windows)
passed=all(x["passed"] for q in conditions.values() for x in q) and safety
out=dict(pairs=pairs,iterations=5000,conditions=conditions,safety=safety,passed=passed);save("paired",out);print(conditions,safety,passed)
