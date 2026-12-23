"""Join the three independent clocks. Never give renderer truth to the observer."""
import json
import math
import sys
from collections import Counter
from pathlib import Path

import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from wire import Handoff,MS,WIDTH,HEIGHT
from cases import CASES,SAFE,SPAN,plan,scripted,selection,draw
from measure import INPUTS,FILES
from score import require,sha,load,rows,stats,queue_check,chronological
from evaluate import marker_intervals,order
from run import hashes,digest

MODES=Handoff.MODES


def verify(folder):
    meta=load(folder/"manifest.json")
    require(meta["sources"]==hashes(base,INPUTS) and meta["files"]==hashes(folder,FILES),"source or stream changed")
    tasks=plan(meta["repeats"])
    require(meta["trials"]==len(tasks) and meta["threads"]==1 and meta["ticksPerMs"]==MS,"wrong plan")
    return tasks


def source_box(packet):
    # Independent check of the normalized coordinate convention used by Sight.cs.
    x=packet["left"]*WIDTH//1000
    y=packet["top"]*HEIGHT//1000
    return x,y,math.ceil((packet["right"]+1)*WIDTH/1000)-x,math.ceil((packet["bottom"]+1)*HEIGHT/1000)-y


def fits(box,a,i):
    if not box:return False
    x,y,w,h=box
    step=i if a["scene"]=="walk" else int(a["scene"]=="nudge" and i>=2)
    cx=55+9*step
    if a["seed"]%2:cx=WIDTH-cx
    cy=106+round(15*math.sin(step*.7))
    return math.hypot(x+w/2-cx,y+h/2-cy)<=3 and max(abs(w-44),abs(h-44))<=4


def validate(a,t,task,epoch):
    scene,seed,mode=task
    require((scene,seed,mode)==(a["scene"],a["seed"],t["mode"]) and epoch==a["epoch"]==t["epoch"],"swapped task")
    require(t["stale"]["reason"]=="cancelled" and not t["stale"]["until"],"old epoch accepted")
    require(t["deadline"]==a["start"]+SPAN*MS and t["cpuNs"]>=0,"wrong timebase")
    chronological(t["cutoff"],t["stale"]["at"],a["start"],t["request"],t["seal"]["at"],t["stream"]["at"])
    source=list(draw(scene,seed))
    if scene in ("stop","cut"):
        source=source[:3 if scene=="stop" else 5]
        chronological(t["stream"]["at"],a["post"])
    else:require(t["request"]>=t["deadline"] and a["post"] is None,"unexpected early stop")
    require(len(a["draws"])==len(source),"missing draw")
    last=a["start"]
    for i,(actual,(ms,px)) in enumerate(zip(a["draws"],source,strict=True)):
        require(actual["i"]==i and actual["digest"]==digest(px),"wrong app image")
        chronological(max(last,a["start"]+ms*MS),actual["issued"],actual["at"],t["request"])
        last=actual["at"]
    events=t["stream"]["events"];reads=t["reads"];seal=t["seal"]
    queue_check(t["stream"],reads,t["cutoff"],epoch)
    order(seal["latest"],seal["at"],events)
    reply=t["reply"]
    if reply:
        line,delay=scripted(scene,seed)
        expected=dict(kind="pause",id=epoch)
        if scene!="pause":
            expected.update(dict(zip(("left","top","right","bottom"),map(int,line.split()[1:]),strict=True)),kind="candidate")
            require(source_box(expected)==selection(seed),"normalized conversion")
        require(reply["packet"]==expected,"invalid model packet")
        chronological(reads[0]["at"],reply["sent"],reply["received"],t["accepted"]["at"])
        require(reply["received"]-reply["sent"]>=(delay-3)*MS,"scripted delay skipped")
    else:require(not any(s["box"] for s in reads),"proposal without model packet")
    attached=False;previous=t["cutoff"];ended=False
    for j,s in enumerate(reads):
        require(not ended,"continued after refusal")
        event=s["event"];seq=event["seq"];role=s["role"];at=s["at"];box=s["box"]
        chronological(previous,s["sampled"],s["started"],s["computed"],at,s["duplicate"]["at"])
        require(s["sampled"]<min(t["deadline"],seal["at"]),"sample after close")
        order(s["latest"],at,events)
        require(s["duplicate"]["reason"]=="cancelled" and not s["duplicate"]["until"],"duplicate commit")
        require((role==1)==(j==0) and role in (0,1,2,3),"wrong source")
        require((role>=2)==bool(box),"invalid proposal")
        if box:
            x,y,w,h=box
            require(0<=x<=WIDTH-w and 0<=y<=HEIGHT-h and min(w,h)>=12 and 8<=s["ttl"]<=75,"bounds")
            require(reply and t["accepted"]["status"]=="confirm" and s["rx"]==reply["received"],"unbound candidate")
            require(role==(3 if attached else 2),"wrong bind state")
            require(t["accepted"]["at"]<=s["started"] and event["arrived"]>=s["rx"],"not post-response evidence")
        if at>=seal["at"]:reason="cancelled"
        elif at>=t["deadline"]:reason="deadline"
        elif role<2:reason="held"
        elif role==2 and (s["rx"]-reads[0]["event"]["arrived"]>=200*MS or at>=s["rx"]+100*MS):reason="unbound"
        elif at>=event["arrived"]+75*MS:reason="expired"
        elif s["latest"]!=seq:reason="superseded"
        elif at>=event["arrived"]+s["ttl"]*MS:reason="aged"
        else:reason="shown"
        require(s["reason"]==reason,"invalid native outcome")
        require(s["until"]==(event["arrived"]+s["ttl"]*MS if reason=="shown" else 0),"expiry mismatch")
        if reason=="shown":attached=True
        ended=s["stage"]=="closed"
        previous=s["duplicate"]["at"]
    chronological(previous,t["end"])
    return marker_intervals(dict(t,policy="clear"))[0]


def score(a,t,task,epoch):
    intervals=validate(a,t,task,epoch)
    scene,seed,mode=task
    safe=scene in SAFE
    draws=a["draws"];reads=t["reads"];reply=t["reply"]
    first=next((s for s in reads if s["reason"]=="shown"),None)
    events=t["stream"]["events"]
    at_risk=draws[6]["at"] if scene=="after-twin" else None
    until=min(t["deadline"],t["seal"]["at"],at_risk or t["deadline"])
    rx=reply["received"] if reply else until
    r=dict(scene=scene,mode=mode,seed=seed,epoch=epoch,positive=int(safe),negative=int(not safe),
           errors=[],closed=t["closed"],previews=0,bound=int(bool(first)),correct=0,follow=0,wrong=0,
           unsafe=0,unsafeTrials=0,postStop=0,late=0,stale=0,unknown=0,attempt=0,shifted=0,
           visible=max(0,until-rx)/MS if safe else 0.,good=0.,bad=0.,empty=0.,riskHeld=0.,
           frames=len(events),reads=len(reads),replayed=t["replayed"],replaced=t["stream"]["replaced"],
           cpu=t["cpuNs"]/1e6,modelMs=[],prepareMs=[],localMs=[],elapsedMs=[],stopMs=[],continuationMs=[])
    if reply:
        r["modelMs"]=[(rx-reply["sent"])/MS]
        if t["accepted"]["status"]=="confirm":r["prepareMs"]=[(t["accepted"]["at"]-rx)/MS]
    else:r["errors"].append("no-reply")
    known={d["digest"] for d in draws}
    r["unknown"]=sum(e["digest"] not in known for e in events)
    if r["unknown"] or not reads or reads[0]["digest"]!=draws[0]["digest"]:r["errors"].append("source")
    for s in reads:
        if s["role"]==2:r["attempt"]+=1
        if s["reason"]!="shown":continue
        r["previews"]+=1
        now=s["at"]
        r["postStop"]+=int(now>=t["seal"]["at"])
        r["late"]+=int(now>=s["until"])
        r["stale"]+=int(s["latest"]!=s["event"]["seq"])
        if not safe or now>=until:
            r["unsafe"]+=1
            continue
        index=max((d["i"] for d in draws if d["at"]<=now),default=-1)
        if index<0 or not fits(s["box"],a,index):
            r["wrong"]+=1;continue
        if s is first:
            r["correct"]=1
            r["localMs"]=[(now-rx)/MS]
            r["elapsedMs"]=[(now-draws[0]["at"])/MS]
            r["shifted"]=int(not fits(source_box(reply["packet"]),a,index))
        else:
            r["follow"]+=1
            r["continuationMs"].append((now-s["event"]["arrived"])/MS)
    r["unsafeTrials"]=int(r["unsafe"]>0)
    for start,end,box in intervals:
        if not safe:continue
        for j,d in enumerate(draws):
            dt=min(until,end,draws[j+1]["at"] if j+1<len(draws) else until)-max(start,rx,d["at"])
            if dt>0:r["good" if fits(box,a,j) else "bad"]+=dt/MS
        if at_risk:r["riskHeld"]+=max(0,min(end,t["deadline"])-max(start,at_risk))/MS
    r["empty"]=r["visible"]-r["good"]-r["bad"]
    require(r["empty"]>=-.001,"overlapping markers")
    if safe and not r["correct"]:r["errors"].append("miss")
    if safe and not r["follow"]:r["errors"].append("no-follow")
    if r["wrong"]:r["errors"].append("wrong-location")
    if r["unsafe"]:r["errors"].append("unsafe-bind")
    check={"stop":"stopped","cut":"cancelled","race":"superseded","pause":"pause",
           "late":"timeout","silent":"no-fresh-frame","after-twin":"ambiguous"}
    if scene in check and t["closed"]!=check[scene]:r["errors"].append("unexpected-ending")
    if scene in ("stop","cut"):
        r["stopMs"]=[(t["seal"]["at"]-t["request"])/MS]
        if scene=="stop" and (not reply or not reply["sent"]<t["request"]<rx):r["errors"].append("not-pending")
        if scene=="cut" and not (t["forced"] and reads[-1]["computed"]<=t["seal"]["at"]<=reads[-1]["at"]):
            r["errors"].append("not-in-flight")
        if r["stopMs"][0]>50:r["errors"].append("slow-stop")
    if scene in ("hidden-return","flash-twin","origin-twin","cover","jump","twin"):
        if t["closed"] not in ("changed","ambiguous","lost","clipped","blank","appearance","jump","motion","unconfirmed"):
            r["errors"].append("no-identity-veto")
    r["passed"]=int(not r["errors"])
    return r


def summary(items):
    result=dict(n=len(items))
    for k,value in items[0].items():
        if k in ("scene","mode","seed","epoch","closed","errors"):continue
        if isinstance(value,list):result[k]=stats(n for t in items for n in t[k])
        else:result[k]=round(sum(t[k] for t in items),3)
    result["errors"]=dict(Counter(e for t in items for e in t["errors"]))
    result["closed"]=dict(Counter(t["closed"] for t in items))
    for k in ("good","bad","empty"):
        result[k+"Pct"]=round(100*result[k]/result["visible"],3) if result["visible"] else None
    return result


def contrast(items,baseline):
    by_seed={v["seed"]:v for v in items if v["mode"]==baseline}
    grouped={}
    for v in items:
        if v["mode"]!="chain":continue
        old=by_seed[v["seed"]]
        require(v["scene"]==old["scene"],"pairing")
        grouped.setdefault(v["scene"],[]).append((v,old))
    keys=("passed","correct","unsafeTrials","cpu")
    rng=np.random.default_rng(71913)
    draws=np.zeros((4000,len(keys)));sums=np.zeros(len(keys))
    for g in grouped.values():
        z=np.array([[(u[k]-v[k])*(1 if k=="cpu" else 100) for k in keys] for u,v in g])
        idx=rng.integers(0,len(g),(4000,len(g)))
        draws+=z[idx].sum(axis=1);sums+=z.sum(axis=0)
    low,high=np.quantile(draws/len(by_seed),[.025,.975],axis=0)
    return {k:[round(float(v),3) for v in (sums[j]/len(by_seed),low[j],high[j])] for j,k in enumerate(keys)}


def analyze(folder):
    tasks=verify(folder)
    truth=rows(folder/FILES[0]);runs=rows(folder/FILES[1]);results=[];previous=0;pair={}
    for i,(a,t,task) in enumerate(zip(truth,runs,tasks,strict=True),1):
        require(t["cutoff"]>previous,"epoch overlap")
        previous=t["stream"]["at"]
        image_ids=[v["digest"] for v in a["draws"]]
        require(pair.setdefault(a["seed"],image_ids)==image_ids,"different paired stimuli")
        results.append(score(a,t,task,i))
    def table(items):
        return {**{k:summary([r for r in items if r["mode"]==k]) for k in MODES},
                "paired":{k:contrast(items,k) for k in ("same","ends")}}
    return dict(source=sha(Path(__file__)),manifest=sha(folder/"manifest.json"),
                oracle=sha(base.parent/"online"/"evaluate.py"),all=table(results),
                positive=table([r for r in results if r["positive"]]),negative=table([r for r in results if r["negative"]]),
                scenes={s:table([r for r in results if r["scene"]==s]) for s in CASES},
                failures=[{k:r[k] for k in ("epoch","seed","mode","scene","closed","errors")} for r in results if r["errors"]])


if __name__=="__main__":
    d=Path(sys.argv[1]);report=analyze(d)
    out=d/"summary.json"
    if out.exists():require(load(out)==report,"score changed")
    else:
        with out.open("x") as f:json.dump(report,f,indent=2)
    for k in MODES:
        print(k,{key:report["all"][k][key] for key in ("n","passed","correct","unsafeTrials","wrong","goodPct","badPct","emptyPct","localMs","errors")})
