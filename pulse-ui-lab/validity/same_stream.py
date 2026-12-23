"""Deadline-only counterfactual using the long arm: no new sampling or model calls."""
import json
import sys
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from shared import Validity,ARMS,SCENES,MS
from assess import check_manifest,poses
from evaluate import marker_intervals,fits,latest_at,HAZARDS,SPAN
from score import load,rows,sha,require


def estimate(a,t,rule):
    events=poses(a)
    start=a["start"]
    risk=a["draws"][4]["at"] if a["scene"] in HAZARDS else None
    end=min(t["seal"]["at"],start+SPAN*MS)
    until=min(risk or end,end)
    horizons={}
    clock=Validity(rule)
    for r in t["reads"]:
        if r["box"]:
            arrival=r["event"]["arrived"]
            limit,_=clock.limit(arrival/MS,r["box"])
            if r["reason"]=="shown":horizons[r["at"]]=arrival+limit*MS
    result=dict(visible=(until-start)/MS,good=0.,bad=0.,empty=0.,riskHeld=0.,
                correctRemoved=0.,wrongRemoved=0.,vetoed=0,seen=0,hits=0)
    seen=set()
    for begin,finish,box in marker_intervals(t)[0]:
        limit=min(finish,horizons[begin])
        if limit<=begin:
            result["vetoed"]+=1
        else:
            result["seen"]+=1
            p=latest_at(events,begin)
            if p and begin<until and p["index"] and fits(box,p) and begin-p["at"]<=50*MS:
                seen.add(p["index"])
        if risk:
            result["riskHeld"]+=max(0,min(end,limit)-max(risk,begin))/MS
        for i,event in enumerate(events):
            lo=max(event["at"],begin)
            hi=min(until,events[i+1]["at"] if i+1<len(events) else until,finish)
            if hi<=lo:continue
            kept=max(0,min(hi,limit)-lo)
            was_correct=fits(box,event)
            result["good" if was_correct else "bad"]+=kept/MS
            result["correctRemoved" if was_correct else "wrongRemoved"]+=(hi-lo-kept)/MS
    result["empty"]=result["visible"]-result["good"]-result["bad"]
    result["hits"]=len(seen)
    return result


def total(series):
    sums={k:sum(r[k] for r in series) for k in series[0]}
    for k in ("good","bad","empty"):
        sums[k+"Pct"]=sums[k]*100/sums["visible"]
    return {k:round(v,3) for k,v in sums.items()}


def report(folder):
    check_manifest(folder)
    reference=load(folder/"summary.json")
    require(reference["scorer"]==sha(base/"assess.py") and reference["manifest"]==sha(folder/"manifest.json"),"old summary")
    groups={k:[] for k in (*SCENES,"all")}
    for a,t in zip(rows(folder/"app.jsonl"),rows(folder/"observations.jsonl"),strict=True):
        if t["rule"]!="long":continue
        require(a["epoch"]==t["epoch"],"misaligned trial")
        samples={p:estimate(a,t,p) for p in ARMS}
        groups[a["scene"]].append(samples);groups["all"].append(samples)
    output={}
    for kind,records in groups.items():
        measured=(reference["all"] if kind=="all" else reference["scenes"][kind])["long"]
        summary={p:total([r[p] for r in records]) for p in ARMS}
        for k in ("good","bad","empty","riskHeld"):
            require(abs(summary["long"][k]-measured[k])<.002,"reference time mismatch "+kind)
        require(summary["long"]["hits"]==measured["by50"],"reference coverage mismatch")
        for p in ("short","adaptive"):
            for k,removed in (("good","correctRemoved"),("bad","wrongRemoved")):
                require(abs(summary[p][k]+summary[p][removed]-summary["long"][k])<.002,"time not conserved")
        output[kind]=summary
    return dict(source=sha(Path(__file__)),reference=sha(folder/"summary.json"),groups=output)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=report(folder)
    path=folder/"same-stream.json"
    if path.exists():require(load(path)==result,"simulation changed")
    else:
        with path.open("x") as f:json.dump(result,f,indent=2)
    for scene in ("all","burst","move","turn","tempo"):
        print(scene, result["groups"][scene]["adaptive"])
