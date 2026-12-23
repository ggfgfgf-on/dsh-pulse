"""Late-pose attribution without feeding application data to the observer."""
import json
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import verify,score_trial
from methods import METHODS, MS
from evaluate import expected_pose,latest_at,fits
from scenarios import HAZARDS
from score import load,rows,require,sha,stats


def classify(folder):
    summary=load(folder/"summary.json")
    require(summary["manifest"]==sha(folder/"manifest.json"),"manifest changed")
    totals={p:Counter() for p in METHODS}
    examples={p:{} for p in METHODS}
    times={p:[] for p in METHODS}
    tasks=verify(folder)
    app=rows(folder/"app.jsonl");logs=rows(folder/"observations.jsonl")
    for i,(task,a,t) in enumerate(zip(tasks,app,logs,strict=True),1):
        method=task[2];count=totals[method]
        score_trial(a,t,i,task)
        hazard=a["draws"][4]["at"] if a["scene"] in HAZARDS else None
        poses=expected_pose(a)
        for j,r in enumerate(t["reads"]):
            if r["reason"]!="shown":continue
            seq=r["event"]["seq"];events=t["stream"]["events"]
            moment=r["at"]
            if hazard and moment>=hazard:count["risk"]+=1;continue
            current=latest_at(poses,moment)
            first=next((f for f in a["draws"] if f["digest"]==r["digest"]),None)
            if not first or not fits(r["box"],latest_at(poses,first["at"])):count["wrong"]+=1;continue
            if current and fits(r["box"],current):continue
            newer=events[seq] if seq<len(events) else None
            if newer is None:why="noLaterFrame"
            elif r["latest"]>seq:why="alreadyInSlot"
            elif newer["arrived"]<=moment:why="readingBack"
            else:why="notArrived"
            count[why]+=1
            if current:times[method].append((moment-current["at"])/MS)
            if why not in examples[method]:
                examples[method][why]=dict(epoch=i,index=j,seq=seq,scene=a["scene"],
                    afterDrawMs=round((moment-current["at"])/MS,4) if current else None,
                    untilNextArrivalMs=round((newer["arrived"]-moment)/MS,4) if newer else None)
    for p,c in totals.items():
        s=summary["all"][p]
        require(sum(c.values())==s["wrong"]+s["stale"]+s["riskBox"],"unaccounted case")
    return dict(script=sha(Path(__file__)),summary=sha(folder/"summary.json"),counts=totals,examples=examples,
                afterDrawMs={p:stats(v) for p,v in times.items()})


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=classify(folder)
    out=folder/"timing.json"
    if out.exists():require(load(out)==result,"diagnostic changed")
    else:
        with out.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps(result["counts"]))
