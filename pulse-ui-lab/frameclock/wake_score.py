"""Recheck event-driven consumption and compare the same seed set to timed polling."""
import gzip
import json
import sys
from pathlib import Path

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from score import (load,sha,rows,require,application,queue_check,chronological,observations,
                   group,compare,stats,MS,SPAN,SCENES,DYNAMIC,schedule,SKIP)


def evaluate(folder, baseline):
    meta=load(folder/"manifest.json")
    require(meta["profile"]=="wake" and meta["ticksPerMs"]==MS,"invalid profile")
    for group_name,parent in [("sources",root),("files",folder)]:
        for name,sig in meta[group_name].items():
            require(sha(parent/name)==sig,"modified "+name)
    app=rows(folder/"app.jsonl")
    logs=rows(folder/"events.jsonl")
    scheduled=schedule(meta["repeats"])
    require(len(logs)==len(app)==len(scheduled)==meta["trials"],"incomplete run")
    items=[]
    warnings=[]
    with gzip.open(folder/"raw.gz","rb") as raw:
        for epoch,(task,a,t) in enumerate(zip(scheduled,app,logs),1):
            application(a,epoch,task)
            require(t["epoch"]==epoch and t["begin"]==a["start"],"generation mismatch")
            source=t["stream"]
            end=t["stops"]["wgc"]
            chronological(t["cutoff"],t["begin"],a["draws"][-1]["at"],t["stop_request"],end["at"],source["at"])
            scene=a["scene"]
            deadline=t["stop_request"] if scene=="stop" else t["begin"]+SPAN*MS
            if scene=="stop":
                chronological(source["at"],a["post"])
            else:
                require(t["stop_request"]>=deadline and a["post"] is None,"early closure")
            received=t["readers"]["wgc"]
            fifo=queue_check(source,received,t["cutoff"],epoch,raw)
            previous=a["start"]
            points=[]
            for r in received:
                chronological(previous,r["issued"],r["start"],r["sampled"],r["end"],r["published"])
                require(r["valid"]==(r["published"]<end["at"]) and r["event"] is not None,"late event")
                previous=r["published"]
                if r["valid"]:
                    points.append((r["published"],r["digest"]))
            result=observations(a["draws"],points,scene,deadline)
            result.update(epoch=epoch,seed=a["seed"],scene=scene,mode="wake",delivered=len(source["events"]),
                          replaced=source["replaced"],pending=source["pending"],ignored=source["ignored"],
                          afterCut=sum(r["valid"] and r["published"]>=end["at"] for r in received),
                          wakeMs=[(r["published"]-r["event"]["ready"])/MS for r in received if r["valid"]],
                          stopLatency=[],inflight=0,ageAfterPause=[],fifoAgeAfterPause=[],recovery=0,fifoRecovery=0)
            if scene=="stop":
                result["stopLatency"]=[(end["at"]-t["stop_request"])/MS]
                result["inflight"]=int(end["busy"] and any(r["start"]<end["at"]<=r["published"] and not r["valid"] for r in received))
            if scene=="block":
                for i,r in enumerate(received):
                    if r["sampled"]<a["start"]+SKIP[1]*MS:
                        continue
                    available=[f for f in a["draws"] if f["at"]<=r["published"]]
                    for f,k,n in [(r,"ageAfterPause","recovery"),(fifo[i],"fifoAgeAfterPause","fifoRecovery")]:
                        if f:
                            target=next((v for v in available if v["digest"]==f["digest"]),None)
                            if target:
                                result[k]=[(r["published"]-target["at"])/MS]
                                result[n]=int(target==available[-1])
                    break
            if result["unknown"] or result["early"] or (scene=="stop" and not result["inflight"]):
                warnings.append(epoch)
            items.append(result)
        require(not raw.read(1),"extra frames")
    summary={s:group([r for r in items if r["scene"]==s]) for s in SCENES}
    summary["dynamic"]=group([r for r in items if r["scene"] in DYNAMIC])
    summary["all"]=group(items)
    reference=load(baseline/"summary.json")
    require(reference["index"]==sha(baseline/"index.json") and reference["verifier"]==sha(root/"score.py"),"stale baseline")
    diffs={}
    for mode in ("wgc","pw"):
        sub=baseline/mode
        original=load(sub/"manifest.json")
        require(load(baseline/"index.json")["manifests"][mode]==sha(sub/"manifest.json"),"changed baseline")
        for f in ("events.jsonl","app.jsonl"):
            require(sha(sub/f)==original["files"][f],"changed paired inputs")
        refs=[]
        for a,t in zip(rows(sub/"app.jsonl"),rows(sub/"events.jsonl")):
            points=[(r["published"],r["digest"]) for r in t["readers"][mode] if r.get("valid")]
            v=observations(a["draws"],points,a["scene"],min(t["stop_request"],t["begin"]+SPAN*MS))
            refs.append(dict(seed=a["seed"],scene=a["scene"],**v))
        diffs[mode]=compare(items,refs)
    return dict(source=sha(Path(__file__)),manifest=sha(folder/"manifest.json"),baseline=sha(baseline/"summary.json"),
                groups=summary,paired=diffs,warnings=warnings)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=evaluate(folder,Path(sys.argv[2]))
    dest=folder/"summary.json"
    if dest.exists():
        require(load(dest)==result,"modified result")
    else:
        with dest.open("x") as output:
            json.dump(result,output,indent=2)
    print(json.dumps(result["groups"]["dynamic"]))
    print("inflight",result["groups"]["stop"]["inflight"],"warnings",result["warnings"])
