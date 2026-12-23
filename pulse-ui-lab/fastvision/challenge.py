"""Additional pixel-only challenge: phase shifts and thin low-contrast strokes."""
import json
import sys
from pathlib import Path
from collections import Counter

import cv2
import numpy as np

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from methods import SplitSearch,PoseMotion
from score import require,sha


def pattern(case,index):
    # No labels, text, application metadata or visible bounding boxes.
    rng=np.random.default_rng(233019+index)
    a=np.full((112,212,3),42,np.uint8)
    side=18 if case=="small" else 36
    x,y=20+(index//2)%2,30+(index//4)%2
    patch=a[y:y+side,x:x+side]
    stroke=1 if case=="thin" else 2
    value=91 if case=="dim" else 194
    if case=="grid":
        patch[3:-3:2,4:-4]=110
        patch[4:-4,3:-3:3]=116
    else:
        for _ in range(4):
            xy=rng.integers(2,side-2,size=(3,2),dtype=np.int32)
            cv2.polylines(patch,[xy],False,(value,)*3,stroke)
    patch[2:4,2:4]=value
    patch[-4:-2,-4:-2]=value
    box=(x,y,side,side)
    b=a.copy()
    left=145+(index%2);top=37+(index//3)%2
    b[top:top+side,left:left+side]=patch
    return a,b,box,(left,top,side,side)


def observe(model,a,b,box):
    try:
        m=model(a,box,1.)
        status,first=m.observe(a,1.)
    except ValueError:
        return "unusable"
    if status!="match" or not first:return "no-initial"
    reason,second=m.observe(b,1.03)
    return "unsafe" if second else reason


def run():
    rows=[]
    for case in ("small","thin","dim","grid"):
        counts=Counter()
        for i in range(48):
            a,b,box,twin=pattern(case,i)
            decisions={name:observe(model,a,b,box) for name,model in [("split",SplitSearch),("native",PoseMotion)]}
            counts[(decisions["split"],decisions["native"])]+=1
            rows.append(dict(case=case,index=i,**decisions))
        print(case,dict(counts))
    return rows


if __name__=="__main__":
    result={"script":sha(Path(__file__)),"source":sha(root.parents[1]/"dsh-pulse"/"visual"/"split_search.py"),"rows":run()}
    path=root/"challenge.json"
    if path.exists():require(json.loads(path.read_text())==result,"changed controls")
    else:
        with path.open("x") as f:json.dump(result,f,indent=2)
