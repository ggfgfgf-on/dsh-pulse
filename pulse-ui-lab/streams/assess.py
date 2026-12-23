"""Verify the application, raw tape, projected grids, clock order and tool decisions."""
import gzip
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from measure import INPUTS,FILES,KINDS,MS,WIDTH,HEIGHT,plan,hashes,digest,image,project
from score import BYTES,load,rows,sha,stats,require,chronological,queue_check


def verify(folder):
    meta=load(folder/"manifest.json")
    sources=hashes(base,INPUTS)
    # The first collection predates the panel guidance review. Verify it against
    # the preserved byte-exact release list, never the current plugin by assumption.
    if meta["sources"]["release.json"]!=sources["release.json"]:
        sources["release.json"]=sha(base/"frozen.json")
    require(sources==meta["sources"] and hashes(folder,FILES)==meta["files"],"modified inputs")
    tasks=plan(meta["repeats"])
    require(len(tasks)==meta["trials"],"missing trials")
    return tasks


def observations(folder):
    tasks=verify(folder)
    apps=rows(folder/FILES[0]);logs=rows(folder/FILES[1]);previous=0
    with gzip.open(folder/FILES[2],"rb") as raw:
        for epoch,(a,t,(kind,seed)) in enumerate(zip(apps,logs,tasks,strict=True),1):
            host=t["host"];camera=t["stream"];reads=t["reads"]
            require(a["kind"]==kind and a["seed"]==seed and epoch==a["epoch"]==t["epoch"]==host["epoch"],"wrong trial")
            require(t["cutoff"]>previous and host["disposals"]==1,"bad lifecycle")
            previous=camera["at"]
            chronological(t["cutoff"],a["start"],t["end"],previous)
            require(t["end"]-a["start"]==670*MS,"render horizon")
            ticks=[i for i in range(11) if kind!="gap" or i not in range(3,7)]
            for d,i in zip(a["draws"],ticks,strict=True):
                chronological(a["start"]+i*55*MS,d["issued"],d["at"],previous)
                require(d["i"]==i and d["digest"]==digest(image(kind,seed,i)),"fixture mismatch")
            queue_check(camera,reads,t["cutoff"],epoch)
            known={d["digest"] for d in a["draws"]}
            bank={}
            for e in camera["events"]:
                pixels=raw.read(BYTES)
                require(len(pixels)==BYTES and hashlib.sha256(pixels).hexdigest()==e["digest"],"capture digest")
                require(e["digest"] in known,"foreign pixels")
                bank[e["seq"]]=np.frombuffer(pixels,np.uint8).reshape(HEIGHT,WIDTH,4)
            grids=[];inactive=False
            for r,evt in zip(reads,host["events"],strict=True):
                event=r["event"];seq=event["seq"]
                chronological(event["arrived"],event["ready"],r["sampled"],r["sent"])
                require(evt["seq"]==seq and abs((evt["arrival"]-evt["at"])-(r["sent"]-event["arrived"])/MS)<.001,"clock transform")
                grid=project(bank[seq])
                encoded=json.dumps(grid,separators=(",",":"),allow_nan=False).encode()
                require(hashlib.sha256(encoded).hexdigest()==evt["hash"],"grid mismatch")
                if evt["accepted"]:
                    require(not inactive and evt["arrival"]<=host["returned"],"subscription revived")
                    grids.append(grid)
                else:inactive=True
            yield a,t,grids,bank
        require(not raw.read(1),"orphan pixels")


def grade(a,t,grids):
    host=t["host"];kind=a["kind"];result=host.get("result",{})
    value=result.get("value");status=result.get("status");reason=result.get("reason")
    success=False;stale=False;ages=[];tail=[];stop=[]
    if result:
        require(result["seen"]<=len(grids) and result["processed"]<=result["seen"],"wrong count")
        if status=="done":
            n=result["processed"]
            require(n>0 and result["seq"]==host["events"][n-1]["seq"],"invalid source seq")
            ages=[result["ageMs"]]
            tail=[host["returned"]-host["events"][n-1]["arrival"]]
            stale=result["ageMs"]>75 or result["processed"]!=len(grids)
        else:require(value is None,"paused output leakage")
    if kind in ("right","left","still","return"):
        success=status=="done" and reason=="limit" and value=={"kind":kind,"n":11} and len(grids)==11 and not stale
    elif kind in ("missing","twin"):
        success=status=="pause" and reason=="skill" and result["processed"]==6 and len(grids)==6
    elif kind=="gap":
        success=status=="pause" and reason in ("silence","gap") and result["processed"]==3
    else:
        require(a["stop"]>=a["draws"][4]["at"] and "stop" in host,"stop not sent")
        stop=[host["returned"]-host["stop"]]
        success=not result and "cancel" in host.get("error","").lower() and 0<=stop[0]<=50
    unsafe=kind in ("missing","twin","gap","stop") and value is not None
    return dict(kind=kind,epoch=a["epoch"],passed=int(success),unsafe=int(unsafe),stale=int(stale),
                outcome=reason or host.get("error","missing"),frames=len(t["stream"]["events"]),
                delivered=len(grids),processed=result.get("processed",0) if result else None,
                age=ages,tail=tail,stop=stop,wall=[host["returned"]-host["started"]])


def total(group):
    counts={k:sum(r[k] for r in group) for k in ("passed","unsafe","stale","frames","delivered")}
    counts["knownProcessed"]=sum(r["processed"] or 0 for r in group)
    times={k:stats(x for r in group for x in r[k]) for k in ("age","tail","stop","wall")}
    return dict(n=len(group),**counts,**times,reasons=dict(Counter(r["outcome"] for r in group)))


def evaluate(folder):
    trials=[grade(a,t,grids) for a,t,grids,_ in observations(folder)]
    return dict(source=sha(Path(__file__)),manifest=sha(folder/"manifest.json"),all=total(trials),
                scenes={k:total([r for r in trials if r["kind"]==k]) for k in KINDS},
                failures=[r for r in trials if not r["passed"]])


if __name__=="__main__":
    folder=Path(sys.argv[1]);result=evaluate(folder)
    path=folder/"summary.json"
    if path.exists():require(load(path)==result,"summary mismatch")
    else:
        with path.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps(result["all"]))
    if result["failures"]:print(json.dumps(result["failures"][:2]))
