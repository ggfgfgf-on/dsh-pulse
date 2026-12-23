"""Timed offline PoseMotion consumer. Measurements describe replay, never a live overlay."""
import gzip
import hashlib
import json
import math
import sys
import time
from pathlib import Path

import cv2
import numpy as np

root=Path(__file__).resolve().parent
visual=root.parents[1]/"dsh-pulse"/"visual"
sys.path[:0]=[str(root),str(visual)]
from competition import PoseMotion
from score import BYTES, DYNAMIC, MS, SPAN, load, require, rows, sha, stats, schedule


def trials(folder,reader):
    """Read only the consumer stream. Fixture poses are never sent to the matcher."""
    meta=load(folder/"manifest.json")
    for name in ("raw.gz","events.jsonl"):
        require(sha(folder/name)==meta["files"][name],"changed raw trace")
    planned=schedule(meta["repeats"])
    with gzip.open(folder/"raw.gz","rb") as raw:
        for t,(scene,seed) in zip(rows(folder/"events.jsonl"),planned,strict=True):
            samples=t["readers"][reader]
            payloads=t["stream"]["events"] if reader=="wgc" else [s for s in samples if s.get("digest")]
            bank={}
            for s in payloads:
                data=raw.read(BYTES)
                require(hashlib.sha256(data).hexdigest()==s["digest"],"pixel mismatch")
                bank[s["digest"]]=data
            if scene not in DYNAMIC:
                continue
            selected=[s for s in samples if s.get("valid")]
            # Two possible manual first boxes, fixed before capture by the seed.
            selection=(275 if seed%2 else 33,84,44,44)
            yield t["epoch"],selection,selected,bank,t["begin"]+SPAN*MS
        require(not raw.read(1),"extra data")


def run_trial(selection,stream,bank,end,prior=None):
    output=[]
    free=0
    cursor=0
    worker=None
    while cursor<len(stream):
        start=max(free,stream[cursor]["published"])
        if start>=end:
            break
        while cursor+1<len(stream) and stream[cursor+1]["published"]<=start:
            cursor+=1
        item=stream[cursor]
        data=bank[item["digest"]]
        at=item["published"]/(1000*MS)
        t0=time.perf_counter_ns()
        image=cv2.cvtColor(np.frombuffer(data,np.uint8).reshape(208,352,4),cv2.COLOR_BGRA2BGR)
        try:
            if worker is None:
                worker=PoseMotion(image,selection,at)
            status,box=worker.observe(image,at)
        except ValueError:
            status,box="invalid-initial-selection",None
        ns=time.perf_counter_ns()-t0 if prior is None else prior[len(output)]["ns"]
        free=start+math.ceil(ns/100)
        if free-item["published"]>=75*MS:
            status,box="expired",None
        output.append(dict(index=cursor,digest=item["digest"],start=start,ns=ns,at=free,status=status,
                           box=list(box) if box else None))
        if not box:
            break
        cursor+=1
    return output


def correct(a,frame,box):
    if box is None or (a["scene"]=="cover" and frame["index"]>=4):
        return False
    i=frame["index"]
    x=55+i*(9 if a["scene"]=="burst" else 23)
    if a["seed"]%2:
        x=352-x
    y=106+round(15*math.sin(i*.7))
    return math.hypot(box[0]+box[2]/2-x,box[1]+box[3]/2-y)<=3 and max(abs(box[2]-44),abs(box[3]-44))<=4


def grade(truth,replayed):
    measurements=[]
    for epoch,outputs in replayed.items():
        a=truth[int(epoch)-1]
        require(a["epoch"]==int(epoch) and a["scene"] in DYNAMIC,"trial mismatch")
        frames=a["draws"]
        end=a["start"]+SPAN*MS
        active=frames[4]["at"] if a["scene"]=="cover" else end
        visible=active-a["start"]
        times=[];hit={};good=bad=unsafe=stale=wrong=risk=0
        for j,r in enumerate(outputs):
            times.append(r["ns"]/1e6)
            if not r["box"] or r["at"]>=end:
                continue
            current=next((f for f in reversed(frames) if f["at"]<=r["at"]),None)
            original=next((f for f in frames if f["digest"]==r["digest"]),None)
            if original is None or not correct(a,original,r["box"]):
                wrong+=1
            if r["at"]>=active:
                unsafe+=1
            elif current and correct(a,current,r["box"]):
                hit.setdefault(current["index"],(r["at"]-current["at"])/MS)
            else:
                stale+=1
            until=min(end,outputs[j+1]["at"] if j+1<len(outputs) else end)
            risk+=max(0,until-max(active,r["at"]))
            for k,f in enumerate(frames):
                dt=min(until,active,frames[k+1]["at"] if k+1<len(frames) else end)-max(f["at"],r["at"])
                if dt>0:
                    if correct(a,f,r["box"]):good+=dt
                    else:bad+=dt
        count=4 if a["scene"]=="cover" else len(frames)
        measurements.append(dict(scene=a["scene"],total=count-1,correct=sum(i!=0 for i in hit),
                                 complete=int(count==len(hit)),stale=stale,unsafe=unsafe,wrong=wrong,
                                 riskMs=risk/MS,visible=visible,good=good,bad=bad,times=times,
                                 delays=[v for k,v in hit.items() if k]))
    def aggregate(group):
        out={k:sum(r[k] for r in group) for k in ("total","correct","complete","stale","unsafe","wrong","riskMs")}
        out["riskMs"]=round(out["riskMs"],3)
        visible=sum(r["visible"] for r in group)
        for k in ("good","bad"):
            out[k+"Pct"]=round(100*sum(r[k] for r in group)/visible,3)
        out["emptyPct"]=round(100-out["goodPct"]-out["badPct"],3)
        out["trials"]=len(group)
        for k in ("times","delays"):out[k]=stats(v for r in group for v in r[k])
        return out
    return {"all":aggregate(measurements),**{s:aggregate([r for r in measurements if r["scene"]==s]) for s in DYNAMIC}}


def main(poll,wake):
    sources={f.name:sha(f) for f in [Path(__file__),root/"score.py",root/"fixture.py",
             *[visual/n for n in ("motion.py","pacing.py","track.py","freshness.py","competition.py")]]}
    evidence=wake/"tracker.json"
    recorded=load(evidence) if evidence.exists() else None
    output={"sources":sources,"sets":{},"scores":{}}
    for name,folder,reader in [("pw",poll/"pw","pw"),("poll",poll/"wgc","wgc"),("wake",wake,"wgc")]:
        prior=recorded["sets"][name]["trials"] if recorded else None
        results={}
        for epoch,selection,stream,bank,end in trials(folder,reader):
            results[str(epoch)]=run_trial(selection,stream,bank,end,prior[str(epoch)] if prior else None)
        output["sets"][name]={"manifest":sha(folder/"manifest.json"),"trials":results}
        require(sha(folder/"app.jsonl")==load(folder/"manifest.json")["files"]["app.jsonl"],"oracle changed")
        output["scores"][name]=grade(rows(folder/"app.jsonl"),results)
        print(name,json.dumps(output["scores"][name]["all"]),flush=True)
    if recorded:
        require(output==recorded,"replayed decisions or scores changed")
    else:
        with evidence.open("x") as f:json.dump(output,f,separators=(",",":"))


if __name__=="__main__":
    main(Path(sys.argv[1]),Path(sys.argv[2]))
