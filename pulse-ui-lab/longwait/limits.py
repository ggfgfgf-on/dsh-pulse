"""Synthetic boundary labels only: no service, real desktop, or marker publication."""
import json
import sys
from collections import Counter
from pathlib import Path

import cv2

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from setup_lab import Continuity,normalized,selection
from stimuli import image
from score import load,sha,require


def run(seed,kind):
    geom=(1,352,208,96)
    def frame(i):return cv2.cvtColor(image("steady",seed,i),cv2.COLOR_BGRA2BGR)
    first=frame(0);box=selection(seed)
    if kind=="crowded":
        for i in range(5):cv2.circle(first,(28+60*i,50),10,(53,173,210),-1)
    worker=Continuity(1,"locate",geom,first,1,0.)
    worker.request();worker.prepare()
    for j in range(1,7):
        if kind in ("skipped","blind") and j==3:continue
        now=frame(j)
        if kind=="visible" and j==3:now=cv2.cvtColor(image("twin",seed,j),cv2.COLOR_BGRA2BGR)
        seq=j+1-int(kind=="blind" and j>3)
        worker.frame(now,1,geom,seq,j*40.)
    # An intentionally wrong unique object, and a backend-only replacement whose
    # pixels do not differ from the original object. Both must remain counterexamples.
    if kind=="semantic":box=(93,152,38,38)
    l,t,r,b=normalized(box)
    msg=dict(kind="candidate",id=1,left=l,top=t,right=r,bottom=b)
    worker.accept(msg,4100. if kind=="timeout" else 250.,geom,"new target" if kind=="retarget" else "locate")
    result=worker.frame(frame(7),1,geom,7 if kind=="blind" else 8,280.)
    return dict(seed=seed,case=kind,box=list(result[0]) if result else None,reason=worker.reason)


if __name__=="__main__":
    samples=[]
    for k in ("normal","visible","skipped","blind","semantic","indistinguishable","timeout","crowded","retarget"):
        seq=[run(seed,k) for seed in range(99201,99213)]
        print(k,dict(Counter(s["reason"] or "proposal" for s in seq)))
        samples+=seq
    require(all(samples[i]["box"]==samples[i+5*12]["box"] for i in range(12)),"impossible identity oracle")
    out=base/"limits.json"
    result=dict(script=sha(Path(__file__)),source=sha(base.parents[1]/"dsh-pulse"/"visual"/"continuity.py"),rows=samples)
    if out.exists():require(load(out)==result,"changed boundary probe")
    else:
        with out.open("x") as f:json.dump(result,f,indent=2)
