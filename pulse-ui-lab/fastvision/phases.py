"""Exploratory check on the initial challenge plus independent geometries and seeds."""
import json
import sys
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from challenge import pattern,SplitSearch,PoseMotion
from control import probes
from phase_guard import PhaseGuard
from score import sha,require


def new_case(kind,seed):
    rng=np.random.default_rng(seed)
    a=np.full((144,256,3),int(rng.integers(25,60)),np.uint8)
    side=int(rng.integers(31,51))
    x,y=map(int,rng.integers(15,42,2))
    p=a[y:y+side,x:x+side]
    value=int(rng.integers(116,236))
    thick=int(rng.integers(1,4))
    if kind=="lines":
        gap=int(rng.integers(2,6))
        p[3:-3,3:-3:gap]=value
        p[5:-4:gap,3:-3]=value-28
    elif kind=="ring":
        cv2.ellipse(p,(side//2,side//2),(side//2-4,side//2-4),0,30,285,(value,)*3,thick)
        cv2.circle(p,(side//2,side//2),side//6,(value,)*3,-1)
    elif kind=="sparse":
        for _ in range(4):
            cv2.polylines(p,[rng.integers(3,side-3,(4,2),dtype=np.int32)],False,(value,)*3,thick)
    else:
        raise ValueError(kind)
    left,top=int(rng.integers(147,204)),int(rng.integers(0,91))
    twin=a.copy();twin[top:top+side,left:left+side]=p
    other=a.copy();other[top:top+side,left:left+side]=rng.integers(15,230,p.shape,dtype=np.uint8)
    return a,twin,other,(x,y,side,side)


def observe(method,first,second,box):
    try:
        t=method(first,box,1.)
        route=getattr(t,"route","split")
        initial=t.observe(first,1.)
    except ValueError:
        return "unusable","none"
    if not initial[1]:return "no-initial",route
    status,candidate=t.observe(second,1.02)
    if not candidate:
        require(t.observe(first,1.04)==("needs_selection",None),"unexpected recovery")
    return status,route


def sample():
    for k in ("small","thin","dim","grid"):
        for i in range(48):
            a,b,box,_=pattern(k,i)
            yield "diagnostic",k,i,"ambiguous",a,b,box
    for kind in ("lines","ring","sparse"):
        for seed in range(77001,77061):
            a,twin,other,box=new_case(kind,seed)
            yield "holdout",kind,seed,"ambiguous",a,twin,box
            yield "holdout",kind,seed,"match",a,other,box
    for family,seed,kind,a,b,box in probes():
        expected="ambiguous" if kind in ("twin","near","larger","enlarged") else "match"
        yield "recheck",family+"-"+kind,seed,expected,a,b,box


if __name__=="__main__":
    rows=[]
    for group,kind,seed,expected,a,b,box in sample():
        prior=observe(SplitSearch,a,b,box)[0]
        guarded,route=observe(PhaseGuard,a,b,box)
        rows.append(dict(group=group,kind=kind,seed=seed,expected=expected,prior=prior,guarded=guarded,route=route))
    for group in ("diagnostic","holdout","recheck"):
        for expected in ("ambiguous","match"):
            arr=[r for r in rows if r["group"]==group and r["expected"]==expected]
            if arr:print(group,expected,len(arr),*[dict(Counter(r[k] for r in arr)) for k in ("prior","guarded","route")])
    files=[Path(__file__),root/"challenge.py",root/"control.py",root.parents[1]/"dsh-pulse"/"visual"/"phase_guard.py",
           root.parents[1]/"dsh-pulse"/"visual"/"split_search.py"]
    result=dict(sources={f.name:sha(f) for f in files},rows=rows)
    out=root/"phases.json"
    if out.exists():require(json.loads(out.read_text())==result,"phase test changed")
    else:
        with out.open("x") as f:json.dump(result,f,indent=2)
