"""Bounded-history counterexamples. Synthetic timestamps, separate from measured latency."""
import json
import sys
from collections import Counter
from pathlib import Path

import cv2

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from wire import Handoff,WIDTH,HEIGHT
from score import load,require,sha
from cases import draw,selection,normalized


def simulate(seed,kind):
    frames=[cv2.cvtColor(px,cv2.COLOR_BGRA2BGR) for _,px in draw("steady",seed)]
    x,y,w,h=selection(seed)
    target=frames[2][y:y+h,x:x+w]
    far=WIDTH-x-w
    frames[2][y:y+h,far:far+w]=target
    l,t,r,b=normalized((x,y,w,h))
    geometry=(1,WIDTH,HEIGHT,96)
    trial=Handoff("chain",1,geometry,frames[0],1,0.)
    trial.request("test")
    timeline=[(i+1,i*40,i) for i in range(1,4)]
    if kind=="slot-gap":timeline=[(2,40,1),(4,120,3)]
    if kind=="before-callback":timeline=[(2,40,1),(3,120,3)]
    if kind=="long-gap":timeline=[(2,40,1),(3,135,3)]
    times=[]
    for seq,at,i in timeline:
        trial.frame(frames[i],1,geometry,seq,at)
        times.append(at)
    packet=dict(kind="candidate",id=1,left=l,top=t,right=r,bottom=b)
    response=trial.accept(packet,140.,geometry)
    result=trial.frame(frames[4],1,geometry,timeline[-1][0]+1,160.)
    return dict(seed=seed,kind=kind,times=times,accept=response,reason=trial.reason,visibleProposal=bool(result))


if __name__=="__main__":
    records=[]
    for kind in ("observed","slot-gap","before-callback","long-gap"):
        group=[simulate(seed,kind) for seed in range(98301,98331)]
        print(kind,dict(Counter(r["reason"] or "proposed" for r in group)))
        records.extend(group)
    dest=base/"gaps.json"
    object_data=dict(source=sha(Path(__file__)),policy=sha(base.parents[1]/"dsh-pulse"/"visual"/"handoff.py"),rows=records)
    if dest.exists():require(load(dest)==object_data,"different controls")
    else:
        with dest.open("x") as out:json.dump(object_data,out,indent=2)
