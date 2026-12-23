"""Classify late publications using the first unseen relevant app revision."""
import json
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from evaluate import (load,rows,sha,require,latest_at,expected_pose,fits,stats,
                      marker_intervals,HAZARDS,MS,POLICIES)


def diagnose(folder):
    manifest=load(folder/"manifest.json")
    summary=load(folder/"summary.json")
    require(summary["manifest"]==sha(folder/"manifest.json"),"changed source")
    for name in ("app.jsonl","observations.jsonl"):
        require(sha(folder/name)==manifest["files"][name],"changed log")
    out={p:Counter() for p in POLICIES}
    lags={p:[] for p in POLICIES}
    gaps={p:[] for p in POLICIES}
    examples={p:{} for p in POLICIES}
    result={}
    for a,t in zip(rows(folder/"app.jsonl"),rows(folder/"observations.jsonl"),strict=True):
        policy=t["policy"];scene=a["scene"]
        c=out[policy]
        poses=expected_pose(a)
        risk=a["draws"][4]["at"] if scene in HAZARDS else None
        frames=t["stream"]["events"]
        cutoff=t["seal"]["at"]
        for j,r in enumerate(t["reads"]):
            if not r["box"]:
                continue
            event=r["event"];box=r["box"];at=r["at"]
            if event["seq"]<r["latest"]:
                if r["injection"]:
                    c["injectedNewer"]+=1
                else:
                    c["naturalNewer"]+=1
                    c["naturalShown"]+=int(r["reason"]=="shown")
            if at>=cutoff or r["reason"] not in ("shown","superseded"):
                continue
            pose=latest_at(poses,at)
            stale=(risk and at>=risk) or not pose or not fits(box,pose)
            if r["reason"]=="superseded":
                c["avoided" if stale else "discardedCurrent"]+=1
                continue
            if not stale:
                continue
            source=next((f for f in a["draws"] if f["digest"]==r["digest"]),None)
            if not source:
                c["foreign"]+=1
                continue
            changes=[f for f in poses if f["at"]>=source["at"] and not fits(box,f)]
            if risk:changes.append(a["draws"][4])
            require(changes,"could not reconstruct movement")
            change=changes[0]
            if event["seq"]<r["latest"]:
                label="alreadyReady"
            else:
                upcoming=next((e for e in frames if e["seq"]>event["seq"]),None)
                if upcoming is None:label="noLaterFrame"
                elif upcoming["arrived"]<=at:label="inReadback"
                else:label="notArrived"
                if upcoming:gaps[policy].append((upcoming["ready"]-at)/MS)
            c[label]+=1
            lag=(at-change["at"])/MS
            lags[policy].append(lag)
            if label not in examples[policy]:
                examples[policy][label]=dict(epoch=t["epoch"],scene=scene,read=j,seq=event["seq"],
                                             latest=r["latest"],lateMs=round(lag,4))
        # Verify logical evidence expiry separately from delayed physical cleanup.
        intervals,_=marker_intervals(t)
        if scene=="static" and intervals:
            c["silentMs"]+=round(sum(b-a for a,b,_ in intervals)/MS,4)
    for p in POLICIES:
        s=summary["all"][p]
        c=out[p]
        require(sum(c[k] for k in ("alreadyReady","noLaterFrame","inReadback","notArrived","foreign"))
                ==s["stale"]+s["riskBox"]+s["wrong"],"untallied late output")
        require(c["avoided"]+c["discardedCurrent"]==s["rejected"],"untallied rejection")
        result[p]=dict(counts=dict(c),lag=stats(lags[p]),pending=stats(gaps[p]),examples=examples[p])
    return dict(source=sha(Path(__file__)),summary=sha(folder/"summary.json"),groups=result)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=diagnose(folder)
    path=folder/"races.json"
    if path.exists():require(load(path)==result,"changed classification")
    else:
        with path.open("x") as f:json.dump(result,f,indent=2)
    for k,v in result["groups"].items():print(k,v["counts"])
