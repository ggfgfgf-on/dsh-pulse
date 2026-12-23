import sys,collections,numpy as np
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,save,aggregate
runs=read("final-results");assert len(runs)==21 and len({(t["seed"],t["index"]) for t in runs})==21
baseline=read("main-results");rng=np.random.default_rng(41421);pick=rng.integers(0,21,(5000,21));pairs=[]
for a,b in [(0,1),(1,2)]:
    for key in ["correct","missed","duplicated","unsupported","relationCorrect","partialHints","inherited"]:
        values=np.asarray([[r["counts"][m][key] for m in (a,b)] for r in runs],dtype=int);d=values[:,1]-values[:,0];lo,hi=np.percentile(d[pick].sum(1),[2.5,97.5]).round(4).tolist()
        pairs.append(dict(a=a,b=b,key=key,before=int(values[:,0].sum()),after=int(values[:,1].sum()),delta=int(d.sum()),low=lo,high=hi,up=int((d>0).sum()),down=int((d<0).sum())))
for r in runs:
    c=r["counts"][2];assert c["duplicated"]==c["phantom"]==c["multiBoxes"]==c["partialBoxes"]==c["unsupported"]==0
    if r["index"]==4:assert r["counts"][0]["duplicated"]>0
    if r["index"]==5:assert r["recovery"] is not None
overall=aggregate(runs);print("final",overall["counts"][2],overall["delay"])
save("paired",dict(iterations=5000,pairs=pairs,first=aggregate(baseline)["counts"][0]["duplicated"],final=overall["counts"][0]["duplicated"]))
