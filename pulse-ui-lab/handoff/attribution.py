"""Offline comparison with an old-coordinate marker and audit of real hazard exposure."""
import json
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import verify,MODES,SAFE,load,rows,fits,source_box,MS,require,sha,stats


def check(folder):
    schedule=verify(folder)
    result=load(folder/"summary.json")
    require(result["manifest"]==sha(folder/"manifest.json"),"old score")
    grouped={m:Counter() for m in MODES}
    elapsed={m:[] for m in MODES}
    chains=[]
    for (scene,seed,mode),a,t in zip(schedule,rows(folder/"app.jsonl"),rows(folder/"observations.jsonl"),strict=True):
        c=grouped[mode];reply=t["reply"]
        if not reply:continue
        rx=reply["received"]
        events=t["stream"]["events"]
        shown=[s for s in t["reads"] if s["reason"]=="shown"]
        if scene in SAFE:
            # An offline shadow only: evaluate the old coordinates at response time.
            index=max(f["i"] for f in a["draws"] if f["at"]<=rx)
            old=source_box(reply["packet"])
            c["shadowChecked"]+=1
            if not fits(old,a,index):
                c["oldAlreadyWrong"]+=1
                if shown:
                    idx=max(f["i"] for f in a["draws"] if f["at"]<=shown[0]["at"])
                    c["recovered"]+=int(fits(shown[0]["box"],a,idx))
            if shown:
                c["continuedTrials"]+=int(len(shown)>1)
                elapsed[mode].append((shown[0]["at"]-shown[0]["event"]["arrived"])/MS)
        if scene in ("flash-twin","hidden-return"):
            start=a["draws"][0]["digest"]
            evidence=[e for e in events if e["arrived"]<rx and e["digest"]!=start]
            next_frame=next((e for e in events if e["arrived"]>=rx),None)
            if evidence and next_frame and next_frame["digest"]==start:
                c["identicalEndsWithInterruption"]+=1
                c["resumedAcrossInterruption"]+=int(bool(shown))
        if scene=="race":c["verifiedRace"]+=int(any(s["role"]==2 and s["reason"]=="superseded" and
            s["latest"]>s["event"]["seq"] and s["at"]-s["computed"]>=54*MS for s in t["reads"]))
        if scene=="cut":c["cancelledDuringCommit"]+=int(t["forced"] and t["closed"]=="cancelled")
        if scene=="stop":c["cancelledBeforeReply"]+=int(reply["sent"]<t["seal"]["at"]<rx and not shown)
        if scene=="after-twin":c["withdrewAfterBind"]+=int(bool(shown) and t["closed"]=="ambiguous" and
            not any(s["at"]>=a["draws"][6]["at"] for s in shown))
        if mode=="chain":
            pending=[s for s in t["reads"] if s["before"]=="pending" and s["stage"]=="pending"]
            chains.append(len(pending))
    for k,c in grouped.items():
        require(c["shadowChecked"]==result["positive"][k]["n"],"coverage of shadow")
        require(c["resumedAcrossInterruption"]<=result["negative"][k]["unsafeTrials"],"bad incident count")
    return dict(report=sha(folder/"summary.json"),script=sha(Path(__file__)),groups=grouped,
                afterFreshMs={k:stats(v) for k,v in elapsed.items()},history=stats(chains),peakFrames=max(chains))


if __name__=="__main__":
    folder=Path(sys.argv[1]);report=check(folder)
    path=folder/"attribution.json"
    if path.exists():require(load(path)==report,"attribution changed")
    else:
        with path.open("x") as out:json.dump(report,out,indent=2)
    print(json.dumps(report["groups"]))
