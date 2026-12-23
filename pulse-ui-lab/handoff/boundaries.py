"""Boundary controls: synthetic model delays on one unambiguous local observation."""
import json
import sys
from pathlib import Path

import cv2

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from wire import Handoff,WIDTH,HEIGHT
from cases import selection,draw,normalized
from score import require,sha,load


def probe(seed,delay):
    frame=cv2.cvtColor(next(draw("steady",seed))[1],cv2.COLOR_BGRA2BGR)
    geometry=(1,WIDTH,HEIGHT,96)
    tracker=Handoff("chain",1,geometry,frame,1,0.)
    tracker.request("test")
    l,t,r,b=normalized(selection(seed))
    sequence=2
    for ms in range(40,min(201,delay),40):
        tracker.frame(frame,1,geometry,sequence,ms)
        sequence+=1
    result=tracker.accept(dict(kind="candidate",id=1,left=l,top=t,right=r,bottom=b),delay,geometry)
    proposal=tracker.frame(frame,1,geometry,sequence,((delay+39)//40)*40)
    return dict(delay=delay,seed=seed,state=result,proposed=bool(proposal))


if __name__=="__main__":
    records=[]
    for delay in (40,124,199,200,250,750,1800):
        group=[probe(seed,delay) for seed in range(66141,66147)]
        print(delay,sum(s["proposed"] for s in group),len(group),sorted(set(s["state"] for s in group)))
        require(all(s["proposed"]==(delay<200) for s in group),"unexpected deadline behavior")
        records+=group
    out=base/"boundaries.json"
    data=dict(script=sha(Path(__file__)),bridge=sha(base.parents[1]/"dsh-pulse"/"visual"/"handoff.py"),rows=records)
    if out.exists():require(load(out)==data,"changed deadline results")
    else:
        with out.open("x") as f:json.dump(data,f,indent=2)
