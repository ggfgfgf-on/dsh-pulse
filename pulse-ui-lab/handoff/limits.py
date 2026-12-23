"""Stress the identity assumptions, including cases that pixels cannot resolve."""
import json
import sys
from collections import Counter
from pathlib import Path

import cv2

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from wire import Handoff,WIDTH,HEIGHT
from cases import normalized,selection,draw
from score import load,require,sha


def trial(seed,style):
    geom=(1,WIDTH,HEIGHT,96)
    frames=[cv2.cvtColor(f,cv2.COLOR_BGRA2BGR) for _,f in draw("steady",seed)]
    x,y,w,h=selection(seed)
    roi=(x,y,w,h)
    if style=="inexact":roi=(x+2,y-1,w,h+2)
    if style=="other-object":roi=(93,152,38,38)
    if style=="background":roi=(154,55,44,44)
    if style in ("invisible-replacement","same-target"):
        # These two labels deliberately have identical sensory evidence.
        frames[2]=frames[2].copy()
    if style=="short-absence":frames[2][y:y+h,x:x+w]=frames[2][0,0]
    l,t,r,b=normalized(roi)
    packet=dict(kind="candidate",id=1,left=l,top=t,right=r,bottom=b)
    worker=Handoff("chain",1,geom,frames[0],1,0.)
    worker.request("locate")
    for i in range(1,4):worker.frame(frames[i],1,geom,i+1,i*40.)
    worker.accept(packet,132.,geom)
    value=worker.frame(frames[4],1,geom,5,160.)
    return dict(seed=seed,case=style,proposal=list(value[0]) if value else None,reason=worker.reason)


if __name__=="__main__":
    samples=[]
    for name in ("same-target","inexact","background","short-absence","invisible-replacement","other-object"):
        group=[trial(i,name) for i in range(71301,71331)]
        print(name,dict(Counter(t["reason"] or "proposed" for t in group)))
        samples+=group
    require(all(samples[i]["proposal"]==samples[i+120]["proposal"] for i in range(30)),"impossible pixel oracle")
    output=base/"limits.json"
    sources=(Path(__file__),base/"cases.py",base.parents[1]/"dsh-pulse"/"visual"/"handoff.py")
    result=dict(sources={f.name:sha(f) for f in sources},rows=samples)
    if output.exists():require(load(output)==result,"changed controls")
    else:
        with output.open("x") as f:json.dump(result,f,indent=2)
