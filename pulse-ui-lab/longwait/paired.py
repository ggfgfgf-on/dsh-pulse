"""Offline controls on the identical captured frames. Never send or publish a box."""
import json
import math
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from audit import pixels
from assess import load,rows,verify,require,sha,MS,POSITIVE,expected,at,fits,candidate
from continuity import components,aligns,PhaseGuard,Continuity
from handoff import Handoff
from stimuli import TEXTS


def end_only(origin,fresh,box):
    # Diagnostic: suppress the elapsed-time veto so only the two images are compared.
    options=[p for p in components(origin) if aligns(box,p)]
    if len(options)!=1:return None
    tracker=PhaseGuard(origin,options[0],1.)
    if tracker.observe(origin,1.)!=("match",options[0]):return None
    return tracker.observe(fresh,1.05)[1]


def old_window(epoch,log,images):
    source=log["reads"][0]["event"]
    bridge=Handoff("chain",epoch,(epoch,),images[source["seq"]],source["seq"],source["arrived"]/MS)
    bridge.request("offline check")
    rx=log["reply"]["received"]
    for e in log["stream"]["events"][1:]:
        if e["arrived"]>=rx:break
        bridge.frame(images[e["seq"]],epoch,(epoch,),e["seq"],e["arrived"]/MS)
        if bridge.stage=="closed":return bridge.reason
    return bridge.accept(log["reply"]["packet"],rx/MS,(epoch,))


def compare(folder):
    tasks=verify(folder)
    reference=load(folder/"summary.json")
    require(reference["manifest"]==sha(folder/"manifest.json"),"score source")
    apps=rows(folder/"app.jsonl")
    by_case={scene:Counter() for scene,_,_ in tasks}
    old=Counter();total=Counter()
    for epoch,(scene,seed,delay),log,images in pixels(folder,tasks):
        a=apps[epoch-1]
        r=reference["trials"][epoch-1]
        require(a["epoch"]==r["epoch"]==epoch,"trial")
        c=by_case[scene];safe=scene in POSITIVE
        box=candidate(log["reply"]["packet"])
        rx=log["reply"]["received"]
        latest=next((e for e in log["stream"]["events"] if e["arrived"]>=rx),None)
        old[old_window(epoch,log,images)]+=1
        c["n"]+=1;c["bound"]+=r["bound"];c["unsafe"]+=r["unsafe"]
        if safe:
            c["positive"]+=1;c["correct"]+=r["correct"]
            if box:
                x,y,w,h=box;u,v,p,q=expected(a,at(a,rx))
                displaced=math.hypot(x+w/2-u-p/2,y+h/2-v-q/2)>3
                c["oldCenterOff"]+=int(displaced)
                c["rescued"]+=int(displaced and r["correct"])
        if not box or not latest or scene in ("stop","race","pause"):continue
        try:proposal=end_only(images[1],images[latest["seq"]],box)
        except ValueError:proposal=None
        c["endProposals"]+=int(proposal is not None)
        if safe:
            c["endCorrect"]+=int(fits(proposal,a,at(a,latest["ready"])))
        else:
            c["endUnsafe"]+=int(proposal is not None)
    for c in by_case.values():total.update(c)
    return dict(source=sha(Path(__file__)),summary=sha(folder/"summary.json"),oldWindow=old,counts=total,cases=by_case)


def retime(folder):
    # Reuse real, captured model packets with delayed release into the same history.
    # A positive is measured on a newly observed frame, not on the original pattern.
    tasks=verify(folder)
    require(load(folder/"manifest.json")["mode"]=="flash","real packets only")
    a=rows(folder/"app.jsonl")
    outcomes=[]
    for epoch,(scene,seed,_),log,images in pixels(folder,tasks):
        source=log["stream"]["events"][0];packet=log["reply"]["packet"]
        for delay in (1050,2050,3050):
            rx=source["arrived"]+delay*MS
            if rx<log["reply"]["received"]:continue
            geometry=(epoch,);text=TEXTS[seed%3]
            worker=Continuity(epoch,text,geometry,images[1],1,source["arrived"]/MS)
            worker.request();worker.prepare()
            proposal=None;active=False;correct=False
            for e in log["stream"]["events"][1:]:
                if e["arrived"]>=rx and not active:
                    worker.accept(packet,rx/MS,geometry,text);active=True
                proposal=worker.frame(images[e["seq"]],epoch,geometry,e["seq"],e["arrived"]/MS)
                if proposal:
                    correct=scene in POSITIVE and fits(proposal[0],a[epoch-1],at(a[epoch-1],e["ready"]))
                    break
                if worker.stage=="closed":break
            outcomes.append(dict(epoch=epoch,delay=delay,scene=scene,proposed=bool(proposal),correct=correct,
                                 unsafe=bool(proposal and scene not in POSITIVE),reason=worker.reason))
    return outcomes


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=compare(folder)
    if load(folder/"manifest.json")["mode"]=="flash":
        result["retimed"]=retime(folder)
        print("retimed",len(result["retimed"]),sum(r["correct"] for r in result["retimed"]),sum(r["unsafe"] for r in result["retimed"]))
    dest=folder/"comparison.json"
    if dest.exists():require(load(dest)==result,"diagnostic changed")
    else:
        with dest.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps([result["counts"],result["oldWindow"]]))
