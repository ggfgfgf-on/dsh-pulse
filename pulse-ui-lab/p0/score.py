"""Score the actual observed pixels and monotonic times, not the requested timer ticks."""
import gzip
import hashlib
import json
import math
import re
import sys
from collections import Counter
from pathlib import Path
import numpy as np

base=Path(__file__).resolve().parent
arms=("fixed80","liquid","duplex")
spans=(16,32,48,64,80,96,128)
views=("grid","list")
cues=("strong","weak","none","shifted")

def pct(values):
    s=sorted(values)
    return {"n":len(s),**{f"p{q}":round(s[math.ceil(len(s)*q/100)-1],3) if s else None for q in (50,95,99)}}

def decode(color):
    for i,level in enumerate([82,119,159,201],1):
        if abs(color-level)<=9:return i
    return 0

def score(frames,mark):
    start,end=mark["appeared"],mark["removed"]
    slot=mark["slot"]
    seen=[(f["ready"],decode(f["px"][slot])) for f in frames if start<=f["issued"]<end and decode(f["px"][slot])]
    if not seen:return "missed",None
    ready,code=seen[0]
    if code!=mark["code"]:return "wrong",None
    if ready>=end:return "expired",None
    return "hit",ready-start

def version(data):
    if "timer.md" in data["locked"]:return {}
    file="wide-harness.json" if "wide.md" in data["locked"] else "original-harness.json"
    return json.loads((base/file).read_text(encoding="utf8"))


def check(data):
    expected=8 if data["mode"]=="pilot" else 104
    archived=version(data)
    assert len(data["logs"])==expected
    for name,value in data["locked"].items():
        path=(base/name).resolve();assert path.is_relative_to(base.parents[1])
        source=("\n".join(archived[name])+"\n").encode() if name in archived else path.read_bytes()
        assert hashlib.sha256(source).hexdigest()==value,name
    events=[];lures=[0,0,0];prev=0;strata=Counter()
    for i,row in enumerate(data["logs"],1):
        assert row["id"]==i==row["truth"]["id"] and row["start"]>prev
        prev=row["start"];strata[(row["view"],row["hint"])]+=1
        assert len(row["arms"])==3
        for a,frames in enumerate(row["arms"]):
            assert len(frames)==13 and frames[-1]["due"]==960
            due=0;last=-1
            for k,f in enumerate(frames):
                assert k==f["index"] and f["due"]==due
                assert f["issued"]>=due-.1 and f["issued"]>last and f["issued"]<=f["sent"]<=f["ready"]+1
                assert len(f["px"])==8 and list(map(decode,f["px"]))==f["observed"]
                assert len(f["light"])==16 and all(0<=x<=1.00001 for x in f["light"])
                assert 32<=f["interval"]<=160
                due=max(960-(11-k)*160,min(960-(11-k)*32,due+f["interval"]))
                last=f["ready"]
        marks=row["truth"]["marks"];assert len(marks)==16
        for pulse in (marks[:8],marks[8:]):
            assert sorted(m["slot"] for m in pulse)==list(range(8))
            assert sorted(m["span"] for m in pulse if m["code"]!=5)==list(spans)
            for m in pulse:
                assert m["off"]-m["on"]==m["span"] and m["appeared"]<=m["removed"]
                scored=[score(frames,m) for frames in row["arms"]]
                if m["code"]==5:
                    for a,(s,_) in enumerate(scored):lures[a]+=int(s!="missed")
                    continue
                assert 1<=m["code"]<=4
                events.append(dict(trial=i,span=m["span"],view=views[row["view"]],cue=cues[row["hint"]],
                    duration=m["removed"]-m["appeared"],outcomes=scored))
    assert len(strata)==8 and set(strata.values())=={expected//8}
    assert len(events)==expected*14
    return events,lures

def describe(rows):
    out={"n":len(rows),"actualMs":pct(r["duration"] for r in rows)}
    for i,arm in enumerate(arms):
        values=[r["outcomes"][i] for r in rows]
        c=Counter(status for status,_ in values)
        out[arm]={k:c[k] for k in ("hit","expired","wrong","missed")}
        out[arm]["rate"]=round(100*c["hit"]/len(rows),3)
        out[arm]["latencyMs"]=pct(t for _,t in values if t is not None)
    for a,b in ((0,1),(0,2),(1,2)):
        flags=Counter((r["outcomes"][a][0]=="hit",r["outcomes"][b][0]=="hit") for r in rows)
        out[arms[b]+"-"+arms[a]]={"both":flags[True,True],"neither":flags[False,False],
            "only"+arms[a]:flags[True,False],"only"+arms[b]:flags[False,True]}
    return out

def compare(rows):
    grouped={}
    for r in rows:
        key=(r["view"],r["cue"])
        item=grouped.setdefault(key,{}).setdefault(r["trial"],np.zeros(4))
        item+=np.array([int(s=="hit") for s,_ in r["outcomes"]]+[1])
    rng=np.random.default_rng(471350);total=np.zeros((5000,4))
    for cluster in grouped.values():
        x=np.array(list(cluster.values()))
        total+=x[rng.integers(len(x),size=(5000,len(x)))].sum(axis=1)
    result=describe(rows)
    for a,b in ((0,1),(0,2),(1,2)):
        stats=result[arms[b]+"-"+arms[a]]
        stats["gainPP"]=round(100*(result[arms[b]]["hit"]-result[arms[a]]["hit"])/len(rows),3)
        stats["ci95PP"]=np.percentile(100*(total[:,b]-total[:,a])/total[:,3],[2.5,97.5]).round(3).tolist()
    return result

def measure(name):
    assert re.fullmatch("[a-z]+[0-9]+",name)
    src=base/(name+".json.gz");data=json.loads(gzip.decompress(src.read_bytes()))
    events,lures=check(data);logs=data["logs"]
    short=[r for r in events if r["span"]<80]
    stats=dict(total=compare(events),short=compare(short),long=compare([r for r in events if r["span"]>=80]),
        bySpan={str(t):compare([r for r in events if r["span"]==t]) for t in spans},
        byView={k:compare([r for r in events if r["view"]==k]) for k in views},
        shortByCue={k:compare([r for r in short if r["cue"]==k]) for k in cues},
        byViewSpan={v:{str(t):describe([r for r in events if r["view"]==v and r["span"]==t]) for t in spans} for v in views})
    workload={k:round(data[k],3) for k in ("bootMs","compiled","nodePeakKiB","nodeCpuMs","elapsedMs")}
    workload.update(windowCpuMs=logs[-1]["truth"]["cpu"],windowPeakBytes=logs[-1]["truth"]["peak"])
    for a,arm in enumerate(arms):
        fs=[f for r in logs for f in r["arms"][a]]
        clipped=sum(t["due"]-s["due"]!=s["interval"] for r in logs for s,t in zip(r["arms"][a],r["arms"][a][1:]))
        workload[arm]=dict(reads=len(fs),clipped=clipped,firstReadyMs=round(fs[0]["ready"],3),
            captureMs=pct(f["ready"]-f["issued"] for f in fs),scheduleErrorMs=pct(f["issued"]-f["due"] for f in fs),
            decisionMs=pct(f["compute"] for f in fs))
    frozen=version(data)
    scorer=("\n".join(frozen["score.py"])+"\n").encode() if frozen else Path(__file__).read_bytes()
    out=dict(trials=len(logs),opportunities=len(events),negative=2*len(logs),falsePositive=dict(zip(arms,lures)),
             capture=hashlib.sha256(src.read_bytes()).hexdigest(),scorer=hashlib.sha256(scorer).hexdigest(),
             workload=workload,stats=stats)
    file=base/(name+"-score.json")
    if file.exists():assert out==json.loads(file.read_text())
    else:
        with file.open("x") as f:json.dump(out,f,indent=2)
    print(json.dumps(dict(total=stats["total"],short=stats["short"],lures=lures,load=workload)))

if __name__=="__main__":measure(sys.argv[1])
