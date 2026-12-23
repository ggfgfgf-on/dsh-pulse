"""Post-hoc analysis only: when could a new image have invalidated the old location?"""
import json
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from shared import ARMS,MS,SCENES
from assess import check_manifest,poses
from evaluate import HAZARDS,SPAN,marker_intervals,fits
from score import rows,load,require,sha,stats


def classify(app,record):
    # The oracle is used only after capture. Per-version time is split at the first
    # relevant newer callback, then at the moment that evidence became consumable.
    seq=record["stream"]["events"]
    frames={d["digest"]:d["at"] for d in app["draws"]}
    end=min(record["seal"]["at"],app["start"]+SPAN*MS)
    if app["scene"] in HAZARDS:end=min(end,app["draws"][4]["at"])
    points=poses(app)
    result=Counter()
    for start,finish,box in marker_intervals(record)[0]:
        for j,location in enumerate(points):
            if fits(box,location):continue
            left=max(start,location["at"])
            right=min(finish,end,points[j+1]["at"] if j+1<len(points) else end)
            if right<=left:continue
            invalid=next((f for f in seq if frames.get(f["digest"],-1)>=location["at"]),None)
            if not invalid:
                result["missing"]+=right-left
                continue
            result["beforeArrival"]+=max(0,min(invalid["arrived"],right)-left)
            result["readback"]+=max(0,min(invalid["ready"],right)-max(invalid["arrived"],left))
            result["inSlot"]+=max(0,right-max(invalid["ready"],left))
    return result


def inspect_limits(a,t):
    series=[]
    for s in t["reads"]:
        if not s["box"]:continue
        f=next((d for d in a["draws"] if d["digest"]==s["digest"]),None)
        if f is None:continue
        series.append(dict(i=f["i"],ttl=s["ttl"],rule=s["phase"],age=round((s["at"]-f["at"])/MS,3),
                           held=max(0,(s["until"]-s["at"])/MS)))
    return series


def compute(folder):
    tasks=check_manifest(folder)
    ref=load(folder/"summary.json")
    require(ref["manifest"]==sha(folder/"manifest.json"),"different summary")
    grouped={name:{k:Counter() for k in ARMS} for name in SCENES}
    limits={key:{} for key in ("turn","tempo","burst","move")}
    for task,a,t in zip(tasks,rows(folder/"app.jsonl"),rows(folder/"observations.jsonl"),strict=True):
        name,seed,rule=task
        require((a["scene"],a["seed"],t["rule"])==task,"wrong group")
        grouped[name][rule].update(classify(a,t))
        if rule=="adaptive" and name in limits:
            for sample in inspect_limits(a,t):
                limits[name].setdefault(str(sample["i"]),[]).append(sample)
    for name in grouped:
        for rule,counts in grouped[name].items():
            expected=ref["scenes"][name][rule]["bad"]
            require(abs(sum(counts.values())/MS-expected)<.001,"wrong-time split")
            grouped[name][rule]={k:round(counts[k]/MS,3) for k in ("beforeArrival","readback","inSlot","missing")}
    summary={}
    for name,items in limits.items():
        summary[name]={i:dict(ttl=stats(a["ttl"] for a in seq),
                              held=stats(a["held"] for a in seq),
                              notices=sum(a["rule"]=="turn" for a in seq)) for i,seq in items.items()}
    return dict(source=sha(Path(__file__)),reference=sha(folder/"summary.json"),intervals=grouped,limits=summary)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    report=compute(folder)
    out=folder/"delays.json"
    if out.exists():require(load(out)==report,"timing changed")
    else:
        with out.open("x") as f:json.dump(report,f,indent=2)
    print(json.dumps(report["intervals"]["burst"]))
