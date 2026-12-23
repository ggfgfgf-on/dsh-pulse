import sys,math,numpy as np
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from score import read,save,total,pct
runs=read("results");measured=[t for t in runs if t["group"]=="final"];assert len(measured)==21
rng=np.random.default_rng(39133);take=rng.integers(0,len(measured),(5000,len(measured)))
comparisons=[]
for left,right in [(0,1),(0,2),(1,2)]:
    for field in ("correct","wrong","withheld","duringMerge","inherited"):
        diff=np.array([r["stats"][right].get(field,0)-r["stats"][left].get(field,0) for r in measured])
        lo,hi=np.percentile(diff[take].sum(1),[2.5,97.5]).tolist()
        comparisons.append(dict(left=left,right=right,field=field,delta=int(diff.sum()),lo=lo,hi=hi,positive=int((diff>0).sum()),negative=int((diff<0).sum()),tied=int((diff==0).sum())))
subgroups=[]
for group,scenes in [("final",range(7)),("check",(1,2,13)),("guard",range(7,13))]:
    for scene in scenes:
        subset=sorted([t for t in runs if t["group"]==group and t["index"]==scene],key=lambda t:t["size"])
        assert len(subset)==(1 if group=="guard" else 3)
        times=[t["delay"] for r in subset for t in r["recovery"][2]]
        subgroups.append(dict(group=group,scene=scene,counts=[total(subset,j) for j in range(3)],restored=len(times),delay=pct(times)))
cross=[w for w in measured if w["index"]==1];short=[w for w in measured if w["index"]==2];replacement=[w for w in measured if w["index"]==5]
conditions=dict(cross=all(t["stats"][2].get("wrong",0)<t["stats"][0].get("wrong",0) for t in cross),
    short=all(any(q["slot"]==2 and q["delay"]>=0 for q in w["recovery"][2]) for w in short),
    replace=all(not w["stats"][2].get("inherited",0) and w["stats"][2]["replaced"]>0 for w in replacement))
save("paired",dict(conditions=conditions,iterations=5000,paired=comparisons,scenes=subgroups))
print(conditions,[(x["group"],x["scene"],x["restored"],x["delay"][0]) for x in subgroups])
