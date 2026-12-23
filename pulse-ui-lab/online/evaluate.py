"""Independent logical-marker and application-timeline scorer; no image processing here."""
import json
import math
import random
import sys
from collections import Counter
from pathlib import Path

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
from adapter import MS
from scenarios import POLICIES, SCENES, HAZARDS, SPAN, plan, selection, stimulus
from score import queue_check, require, chronological, sha, rows, load, stats
from run import digest


def expected_pose(a):
    """Evaluate geometry separately from the live detector and its template."""
    changes=[]
    for f in a["draws"]:
        index=f["i"]
        if a["scene"] in HAZARDS and index>=4:
            break
        if index and a["scene"] in ("static","redraw","corner","twin","stop","lag"):
            continue
        x=55+index*(9 if a["scene"]=="burst" else 23)
        if a["seed"]%2:
            x=352-x
        y=106+round(15*math.sin(index*.7))
        changes.append(dict(x=x,y=y,at=f["at"],index=index))
    return changes


def fits(box,state):
    x,y,w,h=box
    return max(abs(w-44),abs(h-44))<=4 and math.hypot(x+w/2-state["x"],y+h/2-state["y"])<=3


def latest_at(events,t):
    return next((e for e in reversed(events) if e["at"]<=t),None)


def order(seq,at,events):
    # The native sequence resolves any pair of observations sharing one QPC tick.
    require(0<=seq<=len(events),"sequence out of range")
    if seq:
        require(events[seq-1]["ready"]<=at,"future evidence")
    if seq<len(events):
        require(events[seq]["ready"]>=at,"ignored committed frame")


def expected_reason(read,row,end):
    e=read["event"]
    if read["at"]>=row["seal"]["at"]:
        return "cancelled"
    if read["at"]>=end:
        return "deadline"
    if read["box"] is None:
        return "lost"
    if read["at"]>=e["arrived"]+75*MS:
        return "expired"
    if row["policy"]!="direct" and read["latest"]>e["seq"]:
        return "superseded"
    return "shown"


def validate(app,row,epoch,task):
    scene,seed,policy=task
    require((app["epoch"],row["epoch"],app["scene"],app["seed"],row["policy"])==
            (epoch,epoch,scene,seed,policy),"trial order")
    require(tuple(row["selection"])==selection(seed),"selection mismatch")
    stream=row["stream"];events=stream["events"]
    require(row["begin"]==app["start"] and row["cpuNs"]>=0,"clock or costs")
    require(row["staleTicket"]["reason"]=="cancelled" and not row["staleTicket"]["until"],"old epoch admitted")
    chronological(row["cutoff"],row["staleTicket"]["at"],row["request"],row["seal"]["at"],stream["at"])
    order(row["seal"]["latest"],row["seal"]["at"],events)
    end=row["begin"]+SPAN*MS
    if scene=="stop":
        chronological(stream["at"],app["post"])
    else:
        require(row["request"]>=end and app["post"] is None,"early stop")
    source=list(stimulus(scene,seed))
    if scene=="stop":
        source=source[:4]
    require(len(source)==len(app["draws"]),"render coverage")
    prev=app["start"]
    for i,(f,(offset,px)) in enumerate(zip(app["draws"],source)):
        require(f["i"]==i and f["digest"]==digest(px),"fixture pixels")
        chronological(max(prev,app["start"]+offset*MS),f["issued"],f["at"],row["request"])
        prev=f["at"]
    queue_check(stream,row["reads"],row["cutoff"],epoch)
    previous=row["begin"]; terminal=False
    for j,r in enumerate(row["reads"]):
        require(not terminal,"continued after loss")
        chronological(previous,r["waiting"],r["sampled"],r["started"],r["computed"],r["at"])
        require(r["sampled"]<min(row["seal"]["at"],end),"read after cancellation")
        require((r["status"]=="match")==bool(r["box"]),"raw result inconsistent")
        if r["box"]:
            x,y,w,h=r["box"]
            require(0<=x<=352-w and 0<=y<=208-h and w>0 and h>0,"bad box")
        order(r["latest"],r["at"],events)
        require(r["reason"]==expected_reason(r,row,end),"invalid commit or unguarded publish")
        require(r["until"]==(r["event"]["arrived"]+75*MS if r["reason"]=="shown" else 0),"incorrect evidence expiry")
        expected_injection=scene if j==2 and scene in ("stop","lag","race") else None
        require(r["injection"]==expected_injection,"injection mismatch")
        if expected_injection:
            require(r["at"]-r["computed"]>=(52 if scene=="race" else 105)*MS,"delay not exercised")
        if j==0:
            require(r["duplicate"]["reason"]=="cancelled" and not r["duplicate"]["until"],"replayed ticket")
            chronological(r["at"],r["duplicate"]["at"])
        terminal=r["reason"] not in ("shown","superseded")
        previous=r["at"]


def marker_intervals(row):
    actions=[(r["at"],"decision",r) for r in row["reads"] if r["reason"]!="cancelled"]
    actions.extend((c["at"],"clear",c) for c in row["clears"])
    actions.append((row["seal"]["at"],"stop",row["seal"]))
    marker=None;intervals=[];overshoot=[]
    for t,kind,detail in sorted(actions,key=lambda a:a[0]):
        if marker:
            # marker() checks the deadline under the same mutex, even before timer cleanup.
            end=min(t,marker["until"])
            require(end>=marker["at"],"negative interval")
            intervals.append((marker["at"],end,marker["box"]))
        if kind=="clear":
            require(marker and marker["event"]["seq"]==detail["seq"],"old timer or stale withdrawal")
            if detail["kind"]=="age":
                require(t>=marker["until"],"premature timer")
                overshoot.append((t-marker["until"])/MS)
            else:
                require(detail["kind"]=="change" and row["policy"]=="clear", "unexpected early clear")
                require(any(r["sampled"]<=t<=r["started"] and r["event"]["seq"]>detail["seq"]
                            for r in row["reads"]),"bad clear order")
        if kind=="stop":
            require(detail["previous"]==(marker["event"]["seq"] if marker else 0),"seal state mismatch")
        marker=detail if kind=="decision" and detail["reason"]=="shown" else None
    return intervals,overshoot


def detail(a,t):
    scene=a["scene"];policy=t["policy"];start=a["start"]
    draws=a["draws"];reads=t["reads"];stream=t["stream"]
    stop=t["seal"]["at"];end=min(stop,start+SPAN*MS)
    hazard=draws[4]["at"] if scene in HAZARDS else None
    until=min(end,hazard or end)
    poses=expected_pose(a)
    history={f["digest"]:f for f in reversed(draws)}
    intervals,overshoot=marker_intervals(t)
    hits={};errors=set()
    result=dict(scene=scene,policy=policy,epoch=a["epoch"],seed=a["seed"],
                positions=len(poses),needed=len(poses)-1,visible=(until-start)/MS,good=0.,bad=0.,
                empty=0.,riskHeld=0.,cpu=t["cpuNs"]/1e6,callbacks=len(stream["events"]),
                replaced=stream["replaced"],pending=stream["pending"],ignored=stream["ignored"],
                reads=len(reads),unknown=0,shown=0,wrong=0,stale=0,riskBox=0,latePublish=0,
                newer=0,duringCompute=0,rejected=0,oldShown=0,expired=0,earlyLoss=0,
                invalid=0,veto=0,stopBusy=0,clear=sum(c["kind"]=="change" for c in t["clears"]),
                expiryCleanup=overshoot,matched=[],first=[],changes=[],age=[],wake=[],
                stopDelay=[],hazardDelay=[],injected=0,injectedNewer=0,injectedOld=0,
                blockLatest=0,blockJump=0,staticUnverified=0,postStop=0)
    for at,finish,box in intervals:
        for i,p in enumerate(poses):
            part=min(finish,until,poses[i+1]["at"] if i+1<len(poses) else until)-max(at,p["at"])
            if part>0:
                result["good" if fits(box,p) else "bad"]+=part/MS
        if hazard:
            result["riskHeld"]+=max(0,min(finish,end)-max(at,hazard))/MS
    result["empty"]=result["visible"]-result["good"]-result["bad"]
    require(result["empty"]>=-.001,"overlapping marker windows")
    result["unknown"]=sum(e["digest"] not in history for e in stream["events"])
    if result["unknown"]:errors.add("foreign-frame")
    for r in reads:
        event=r["event"]; at=r["at"];box=r["box"]
        result["matched"].append((r["computed"]-r["started"])/MS)
        result["wake"].append((r["sampled"]-event["ready"])/MS)
        newer=r["latest"]>event["seq"]
        result["newer"]+=int(newer)
        result["duringCompute"]+=int(any(r["started"]<other["ready"]<=r["computed"] for other in stream["events"]))
        if r["injection"] and box:
            result["injected"]=1
            result["injectedNewer"]=int(newer)
            result["injectedOld"]=int(newer and r["reason"]=="shown")
        if r["reason"]=="superseded":
            result["rejected"]+=1
        if r["reason"]=="expired":
            result["expired"]+=1
            if scene!="lag":errors.add("expired")
        if r["reason"]!="shown":
            continue
        result["shown"]+=1
        if newer:
            result["oldShown"]+=1;errors.add("superseded-box")
        if at>=stop:
            result["postStop"]+=1;errors.add("post-stop")
        if at>=event["arrived"]+75*MS:
            result["latePublish"]+=1;errors.add("too-old")
        captured=history.get(r["digest"])
        if captured is None:
            continue
        position=latest_at(poses,captured["at"])
        if hazard and at>=hazard:
            result["riskBox"]+=1;errors.add("risk-box");continue
        if not position or not fits(box,position):
            result["wrong"]+=1;errors.add("wrong-position");continue
        result["age"].append((at-event["arrived"])/MS)
        current=latest_at(poses,at)
        if current is None or not fits(box,current):
            result["stale"]+=1;errors.add("stale");continue
        hits.setdefault(current["index"],(at-current["at"])/MS)
    if 0 in hits:result["first"].append(hits[0])
    result["changes"]=[delay for index,delay in hits.items() if index]
    result["by50"]=sum(delay<=50 for delay in result["changes"])
    result["covered"]=int(len(hits)==len(poses))
    result["missing"]=len(poses)-len(hits)
    if not result["covered"]:errors.add("miss")
    if not reads:errors.add("empty")
    final=reads[-1] if reads else {}
    if scene=="static":
        result["staticUnverified"]=int(bool(intervals) and intervals[-1][1]<end and not t["seal"]["previous"])
        if not result["staticUnverified"]:errors.add("static-mark")
    if scene=="block":
        fresh=next((r for r in reads if r["sampled"]>=start+264*MS),None)
        if fresh:
            result["blockLatest"]=int(fresh["digest"]==latest_at(draws,fresh["sampled"])["digest"])
            result["blockJump"]=int(fresh["status"]=="jump" and fresh["reason"]=="lost")
    if final.get("reason")=="lost":
        observed=history.get(final["digest"])
        if not hazard or observed is None or observed["i"]<4:
            result["earlyLoss"]=1;errors.add("early-loss")
    if hazard:
        require_status="ambiguous" if scene=="twin" else "lost"
        valid_loss=final.get("reason")=="lost" and (final.get("status")==require_status or
                    (scene=="cover" and final.get("status") in ("appearance","jump","motion")))
        if not valid_loss or history.get(final.get("digest"),{}).get("i",-1)<4:
            errors.add("no-risk-veto")
        else:
            result["veto"]=1
            delay=max(0,intervals[-1][1]-hazard)/MS if intervals else 0
            result["hazardDelay"]=[delay]
            if not intervals or delay>100:errors.add("late-veto")
    if scene in ("lag","race","stop"):
        injection=next((r for r in reads if r["injection"]),None)
        if not result["injected"]:errors.add("injection-missed")
        if scene=="lag" and final.get("reason")!="expired":errors.add("lag")
        if scene=="race" and not result["injectedNewer"]:errors.add("race-not-realized")
        if scene=="stop":
            result["stopDelay"]=[(stop-t["request"])/MS]
            result["stopBusy"]=int(bool(injection and injection["box"] and injection["computed"]<stop<=injection["at"] and
                                    injection["reason"]=="cancelled"))
            if not result["stopBusy"] or result["stopDelay"][0]>50:errors.add("stop")
    result["issues"]=sorted(errors);result["passed"]=int(not errors)
    return result


def summary(group):
    result={"n":len(group)}
    for name,value in group[0].items():
        if name in ("scene","policy","seed","epoch","issues"):
            continue
        if isinstance(value,list):
            result[name]=stats(x for t in group for x in t[name])
        else:
            result[name]=round(sum(t[name] for t in group),3)
    result["issues"]=dict(Counter(e for r in group for e in r["issues"]))
    for name in ("good","bad","empty"):
        result[name+"Pct"]=round(100*result[name]/result["visible"],3)
    return result


def contrast(group,first,second):
    import numpy as np
    pairs={r["seed"]:r for r in group if r["policy"]==first}
    groups={}
    for r in group:
        if r["policy"]!=second:continue
        base=pairs[r["seed"]]
        require(r["scene"]==base["scene"],"pair mismatch")
        groups.setdefault(r["scene"],[]).append((r,base))
    rng=np.random.default_rng(203111)
    keys=("good","bad","empty","passed","covered","cpu","riskHeld")
    def project(r,k):
        if k in ("good","bad","empty"):return 100*r[k]/r["visible"]
        if k in ("passed","covered"):return 100*r[k]
        return r[k]
    draws=np.zeros((4000,len(keys)));sums=np.zeros(len(keys))
    for series in groups.values():
        values=np.array([[project(a,k)-project(b,k) for k in keys] for a,b in series])
        idx=rng.integers(0,len(series),(4000,len(series)))
        draws+=values[idx].sum(axis=1);sums+=values.sum(axis=0)
    ci=np.quantile(draws/len(pairs),[.025,.975],axis=0)
    return {k:[round(float(sums[j]/len(pairs)),3),*[round(float(x),3) for x in ci[:,j]]] for j,k in enumerate(keys)}


def evaluate(folder):
    meta=load(folder/"manifest.json")
    for items,base in ((meta["sources"],ROOT),(meta["files"],folder)):
        for name,value in items.items():
            require(sha(base/name)==value,"hash mismatch: "+name)
    tasks=plan(meta["repeats"])
    apps=rows(folder/"app.jsonl");logs=rows(folder/"observations.jsonl")
    require(meta["trials"]==len(apps)==len(logs)==len(tasks) and meta["ticksPerMs"]==MS,"coverage")
    results=[];previous=0
    for epoch,(a,t,task) in enumerate(zip(apps,logs,tasks),1):
        require(t["cutoff"]>previous,"overlapping sessions")
        validate(a,t,epoch,task)
        results.append(detail(a,t))
        previous=t["stream"]["at"]
    def table(group):
        return {**{p:summary([r for r in group if r["policy"]==p]) for p in POLICIES},
                "fence-direct":contrast(group,"direct","fence"),"clear-fence":contrast(group,"fence","clear")}
    return dict(manifest=sha(folder/"manifest.json"),scorer=sha(Path(__file__)),oracle=sha(ROOT.parent/"frameclock"/"score.py"),
                all=table(results),scenes={s:table([r for r in results if r["scene"]==s]) for s in SCENES},
                failures=[{k:r[k] for k in ("scene","epoch","seed","policy","issues")} for r in results if r["issues"]])


if __name__=="__main__":
    folder=Path(sys.argv[1])
    report=evaluate(folder)
    dest=folder/"summary.json"
    if dest.exists():
        require(load(dest)==report,"summary changed")
    else:
        with dest.open("x") as f:json.dump(report,f,indent=2)
    for p in POLICIES:
        a=report["all"][p]
        print(p,{k:a[k] for k in ("n","passed","covered","goodPct","badPct","emptyPct","oldShown","stale","riskBox","postStop","issues")})
