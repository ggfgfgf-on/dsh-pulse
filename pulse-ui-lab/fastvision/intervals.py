"""Reconcile stale time by when the marker first became wrong, using actual events."""
import json
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from methods import METHODS,MS
from assess import verify
from evaluate import marker_intervals,expected_pose,latest_at,fits
from score import rows,sha,load,require


def split_times(folder):
    tasks=verify(folder)
    summary=load(folder/"summary.json")
    samples=rows(folder/"observations.jsonl")
    totals={k:Counter() for k in METHODS}
    for a,t,(scene,seed,method) in zip(rows(folder/"app.jsonl"),samples,tasks,strict=True):
        if scene!="burst":continue
        poses=expected_pose(a)
        counter=totals[method]
        for start,end,box in marker_intervals(t)[0]:
            at=latest_at(poses,start)
            correct=bool(at and fits(box,at))
            for i,pose in enumerate(poses):
                dt=min(end,poses[i+1]["at"] if i+1<len(poses) else a["start"]+456*MS)-max(start,pose["at"])
                if dt<=0:continue
                key="current" if fits(box,pose) else "changedAfterPublish" if correct else "alreadyStale"
                counter[key]+=dt/MS
    result={}
    for k,c in totals.items():
        ref=summary["scenes"]["burst"][k]
        require(abs(c["current"]-ref["good"])<.001,"correct time mismatch")
        require(abs(c["alreadyStale"]+c["changedAfterPublish"]-ref["bad"])<.001,"late time mismatch")
        result[k]={name:round(c[name],3) for name in ["current","changedAfterPublish","alreadyStale"]}
    return dict(script=sha(Path(__file__)),summary=sha(folder/"summary.json"),ms=result)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=split_times(folder)
    path=folder/"intervals.json"
    if path.exists():require(load(path)==result,"changed result")
    else:
        with path.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps(result["ms"]))
