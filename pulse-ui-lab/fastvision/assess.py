"""Use the original renderer, timing and withdrawal oracle verbatim, then compare methods."""
import json
import sys
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from methods import METHODS,MS
from cases import schedule,SCENES
from measure import INPUTS,FILES
from evaluate import validate,detail,summary,contrast
from score import sha,rows,load,require
from run import hashes


def verify(folder):
    m=load(folder/"manifest.json")
    require(m["sources"]==hashes(base,INPUTS) and m["files"]==hashes(folder,FILES),"modified files")
    tasks=schedule(m["repeats"])
    require(len(tasks)==m["trials"] and m["ticksPerMs"]==MS and m["threads"]==1,"manifest or worker mismatch")
    return tasks


def score_trial(app,trace,epoch,task):
    scene,seed,method=task
    require(trace["method"]==method,"unpaired estimator")
    validate(app,trace,epoch,(scene,seed,"clear"))
    r=detail(app,trace)
    # The original scorer groups by policy. Relabel only after verifying the real
    # native policy, identical for all three estimators.
    r["policy"]=method
    r["anyShown"]=int(r["shown"]>0)
    r["overlapWithCandidate"]=0
    r["overlapRejected"]=0
    r["unseenAtCommit"]=0
    r["riskAfterNewFrame"]=0
    r["consecutiveMiss"]=0
    r["twinQuiet"]=int(scene=="twin" and r["veto"] and not r["riskBox"] and not r["wrong"])
    hazard=app["draws"][4]["at"] if scene in ("twin","cover") else None
    latest=trace["stream"]["events"]
    consecutive=0
    for step in trace["reads"]:
        seq=step["event"]["seq"]
        if step["box"] and any(step["started"]<e["ready"]<=step["computed"] for e in latest):
            r["overlapWithCandidate"]+=1
            r["overlapRejected"]+=int(step["reason"]!="shown")
        if step["reason"]=="shown":
            require(step["latest"]==seq,"superseded publication")
            if hazard and step["at"]>=hazard:
                f=next((d for d in app["draws"] if d["digest"]==step["digest"]),None)
                if f and f["at"]>=hazard:r["riskAfterNewFrame"]+=1
                else:r["unseenAtCommit"]+=1
        consecutive=consecutive+1 if step["reason"]=="superseded" else 0
        r["consecutiveMiss"]=max(r["consecutiveMiss"],consecutive)
    require(abs(r["good"]+r["bad"]+r["empty"]-r["visible"])<.001,"interval coverage")
    require(r["overlapWithCandidate"]==r["overlapRejected"],"overlap leak")
    return r


def reduce_group(group):
    result={}
    for method in METHODS:
        arm=[r for r in group if r["policy"]==method]
        result[method]=summary(arm)
        result[method]["maxConsecutiveRejections"]=max(t["consecutiveMiss"] for t in arm)
        del result[method]["consecutiveMiss"]
    result["paired"]={m:contrast(group,m,"split") for m in ("full2x","native")}
    return result


def evaluate(folder):
    tasks=verify(folder)
    apps=rows(folder/FILES[0]);logs=rows(folder/FILES[1])
    require(len(tasks)==len(logs)==len(apps),"missing trial")
    previous=0; results=[]
    for i,(app,t,task) in enumerate(zip(apps,logs,tasks,strict=True),1):
        require(t["cutoff"]>previous,"overlapping epochs")
        previous=t["stream"]["at"]
        results.append(score_trial(app,t,i,task))
    scenes={name:reduce_group([r for r in results if r["scene"]==name]) for name in SCENES}
    failures=[{k:r[k] for k in ("epoch","seed","scene","policy","issues")} for r in results if r["issues"]]
    return dict(source=sha(Path(__file__)),manifest=sha(folder/"manifest.json"),all=reduce_group(results),
                scenes=scenes,failures=failures)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=evaluate(folder)
    dest=folder/"summary.json"
    if dest.exists():require(load(dest)==result,"changed summary")
    else:
        with dest.open("x") as f:json.dump(result,f,indent=2)
    for method in METHODS:
        a=result["all"][method];b=result["scenes"]["burst"][method]
        print(method,"all",{k:a[k] for k in ("n","covered","passed","goodPct","badPct","emptyPct","oldShown","postStop")})
        print(method,"burst",{k:b[k] for k in ("anyShown","matched","by50","needed","shown","stale","goodPct","badPct","emptyPct")})
