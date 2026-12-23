"""Rebuild deadlines from past observations. Join renderer truth only during scoring."""
import json
import math
import sys
from pathlib import Path
from unittest.mock import patch

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from shared import MS,SCENES,ARMS,Validity,plan,render
from measure import INPUTS
from collect import FILES
from run import hashes
from score import require,sha,rows,load
import evaluate as original
from evaluate import detail,summary,contrast,marker_intervals,latest_at,fits,expected_pose,expected_reason


def poses(a):
    if a["scene"] not in ("turn","tempo"):
        return expected_pose(a)
    result=[]
    for f in a["draws"]:
        i=f["i"]
        step=20-i if a["scene"]=="turn" and i>10 else i
        x=55+step*9
        result.append(dict(x=352-x if a["seed"]%2 else x,y=106+round(15*math.sin(step*.7)),
                           index=i,at=f["at"]))
    return result


def check_manifest(folder):
    manifest=load(folder/"manifest.json")
    require(manifest["sources"]==hashes(base,INPUTS) and manifest["files"]==hashes(folder,FILES),"modified tape")
    tasks=plan(manifest["repeats"])
    require(manifest["ticksPerMs"]==MS and len(tasks)==manifest["trials"],"invalid run")
    return tasks


def verify_schedule(t,rule):
    # Validate the new boundary, then project to the archived 75 ms contract solely
    # for its independent ticket, queue, timing and fixture checks. Score real times.
    require(t["rule"]==rule,"swapped lifetime rule")
    clock=Validity(rule)
    projected=[]
    routes=set()
    for sample in t["reads"]:
        arrival=sample["event"]["arrived"]
        box=sample["box"]
        limit,phase=clock.limit(arrival/MS,box) if box else (75,"lost")
        require((limit,phase)==(sample["ttl"],sample["phase"]),"wrong lifetime or future evidence")
        require(1<=limit<=75,"beyond hard deadline")
        if sample["route"] is not None:
            routes.add(sample["route"])
        require(len(routes)<=1 and (not box or sample["route"] in ("native","split")),"unexpected reselection")
        base_reason=expected_reason(sample,t,t["begin"]+original.SPAN*MS)
        deadline=arrival+limit*MS
        reason="aged" if base_reason=="shown" and sample["at"]>=deadline else base_reason
        require(reason==sample["reason"],"late publication or incorrect veto")
        require(sample["until"]==(deadline if reason=="shown" else 0),"marker deadline mismatch")
        projected.append(dict(sample,reason=base_reason,until=arrival+75*MS if base_reason=="shown" else 0))
    return dict(t,reads=projected)


def measure_trial(a,t,epoch,task):
    scene,seed,rule=task
    checked=verify_schedule(t,rule)
    with patch.object(original,"stimulus",render),patch.object(original,"expected_pose",poses):
        original.validate(a,checked,epoch,(scene,seed,"clear"))
        result=detail(a,t)
    result["policy"]=rule
    result["aged"]=sum(s["reason"]=="aged" for s in t["reads"])
    result["turnNotices"]=sum(s["phase"]=="turn" for s in t["reads"])
    result["ttlMs"]=[s["ttl"] for s in t["reads"] if s["reason"]=="shown"]
    result["native"]=int(any(s["route"]=="native" for s in t["reads"]))
    result["shownTooLate"]=0
    result["alreadyOff"]=0.
    result["movedLater"]=0.
    result["postMoveCount"]=0
    result["noCurrent"]=0
    result["laggedMs"]=[]
    positions=poses(a)
    until=a["start"]+round(result["visible"]*MS)
    for start,stop,box in marker_intervals(t)[0]:
        state=latest_at(positions,start)
        late=not state or not fits(box,state)
        result["shownTooLate"]+=int(late and start<until)
        moved=False
        for j,p in enumerate(positions):
            dt=min(stop,until,positions[j+1]["at"] if j+1<len(positions) else until)-max(p["at"],start)
            if dt>0 and not fits(box,p):
                result["alreadyOff" if late else "movedLater"]+=dt/MS
                if not late:moved=True
        result["postMoveCount"]+=int(moved)
    for s in t["reads"]:
        if s["reason"]!="shown" or s["at"]>=until:continue
        state=latest_at(positions,s["at"])
        if state and not fits(s["box"],state):
            if s["latest"]==s["event"]["seq"]:result["noCurrent"]+=1
            result["laggedMs"].append((s["at"]-state["at"])/MS)
    require(abs(result["alreadyOff"]+result["movedLater"]-result["bad"])<.001,"bad-time accounting")
    require(abs(result["good"]+result["bad"]+result["empty"]-result["visible"])<.001,"time not conserved")
    require(not result["oldShown"] and not result["latePublish"] and not result["postStop"],"invalid commit")
    return result


def evaluate(folder):
    tasks=check_manifest(folder)
    truth=rows(folder/"app.jsonl");traces=rows(folder/"observations.jsonl")
    results=[]
    previous=0
    for epoch,(a,t,task) in enumerate(zip(truth,traces,tasks,strict=True),1):
        require(t["cutoff"]>previous,"overlapping generation")
        results.append(measure_trial(a,t,epoch,task))
        previous=t["stream"]["at"]
    def summarize(items):
        report={policy:summary([r for r in items if r["policy"]==policy]) for policy in ARMS}
        report["paired"]={p:contrast(items,p,"adaptive") for p in ("long","short")}
        return report
    return dict(manifest=sha(folder/"manifest.json"),scorer=sha(Path(__file__)),
                oracle=sha(base.parent/"online"/"evaluate.py"),all=summarize(results),
                scenes={s:summarize([r for r in results if r["scene"]==s]) for s in SCENES},
                failures=[{k:r[k] for k in ("epoch","seed","scene","policy","issues")} for r in results if r["issues"]])


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=evaluate(folder)
    out=folder/"summary.json"
    if out.exists():require(load(out)==result,"changed result")
    else:
        with out.open("x") as f:json.dump(result,f,indent=2)
    for policy in ARMS:
        for scene,group in (("all",result["all"]),("burst",result["scenes"]["burst"])):
            print(policy,scene,{k:group[policy][k] for k in ("passed","covered","goodPct","badPct","emptyPct","by50","needed","aged","wrong","riskBox")})
