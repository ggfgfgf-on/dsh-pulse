"""Classify post-publication errors by causal evidence at the moment a box is shown."""
import json
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import check_manifest,poses
from shared import MS,ARMS
from evaluate import HAZARDS,fits,latest_at
from score import stats,load,rows,require,sha


def report(folder):
    tasks=check_manifest(folder)
    summary=load(folder/"summary.json")
    counter={p:Counter() for p in ARMS}
    clearance={p:[] for p in ARMS}
    instances={p:{} for p in ARMS}
    for a,t,task in zip(rows(folder/"app.jsonl"),rows(folder/"observations.jsonl"),tasks,strict=True):
        scene,seed,arm=task
        require(a["seed"]==seed and t["rule"]==arm,"broken pair")
        positions=poses(a)
        hazard=a["draws"][4]["at"] if scene in HAZARDS else None
        events=t["stream"]["events"]
        for r in t["reads"]:
            if r["reason"]=="aged":
                counter[arm]["aged"]+=1
            if r["reason"]!="shown":continue
            at=r["at"]
            current=latest_at(positions,at)
            if hazard and at>=hazard:
                counter[arm]["risk"]+=1
                continue
            if current and fits(r["box"],current):continue
            seq=r["event"]["seq"]
            next_frame=events[seq] if seq<len(events) else None
            if not next_frame:category="noNextEvent"
            elif next_frame["ready"]<=at:category="alreadyReady"
            elif next_frame["arrived"]<=at:category="readback"
            else:category="beforeArrival"
            counter[arm][category]+=1
            clearance[arm].append((r["until"]-at)/MS)
            if category not in instances[arm]:
                instances[arm][category]=dict(epoch=a["epoch"],scene=scene,seq=seq,ttl=r["ttl"],
                    published=at,draw=current["at"] if current else None,
                    nextArrival=next_frame["arrived"] if next_frame else None)
    for arm,c in counter.items():
        ref=summary["all"][arm]
        require(c["aged"]==ref["aged"] and c["risk"]==ref["riskBox"],"missing fault")
        require(len(clearance[arm])==ref["wrong"]+ref["stale"],"missing bad output")
    return dict(script=sha(Path(__file__)),summary=sha(folder/"summary.json"),classifications=counter,
        remainingBudget={p:stats(v) for p,v in clearance.items()},examples=instances)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    data=report(folder)
    dest=folder/"races.json"
    if dest.exists():require(load(dest)==data,"changed timing profile")
    else:
        with dest.open("x") as f:json.dump(data,f,indent=2)
    print(json.dumps(data["classifications"]))
