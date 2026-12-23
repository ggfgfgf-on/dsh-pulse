"""Post-hoc TTL diagnostic on the exact same captured and computed trace, no new run."""
import json
import sys
from pathlib import Path

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from methods import MS
from assess import verify
from evaluate import marker_intervals,expected_pose,fits
from score import load,rows,sha,require


def measure(app,t,limit):
    origin={s["at"]:s["event"]["arrived"] for s in t["reads"] if s["reason"]=="shown"}
    positions=expected_pose(app)
    until=min(t["seal"]["at"],app["start"]+456*MS)
    good=bad=0;hits=set()
    for start,stop,box in marker_intervals(t)[0]:
        stop=min(stop,origin[start]+limit*MS,until)
        for i,f in enumerate(positions):
            end=positions[i+1]["at"] if i+1<len(positions) else until
            dt=min(stop,end)-max(f["at"],start)
            if dt<=0:continue
            if fits(box,f):
                good+=dt
                if i and f["at"]<=start<end and start-f["at"]<=50*MS:hits.add(i)
            else:
                bad+=dt
    return good,bad,until-app["start"]-good-bad,len(hits)


def compare(folder):
    verify(folder)
    samples=rows(folder/"observations.jsonl")
    truth=rows(folder/"app.jsonl")
    summary=load(folder/"summary.json")
    groups={}
    for scene in ("burst","move","static","redraw"):
        group=[(a,t) for a,t in zip(truth,samples,strict=True) if a["scene"]==scene and t["method"]=="split"]
        groups[scene]={}
        for limit in (8,12,16,24,40,75):
            samples_by_limit=[measure(a,t,limit) for a,t in group]
            g,b,e,h=map(sum,zip(*samples_by_limit))
            require(min(g,b,e)>=0,"invalid time allocation")
            total=g+b+e
            row=dict(goodPct=round(g*100/total,3),badPct=round(b*100/total,3),
                     emptyPct=round(e*100/total,3),hits=h)
            if limit==75:
                s=summary["scenes"][scene]["split"]
                require(all(abs(row[k]-s[k])<=.001 for k in ("goodPct","badPct","emptyPct")),"TTL control mismatch")
                require(h==s["by50"],"event coverage mismatch")
            groups[scene][str(limit)]=row
    return dict(source=sha(Path(__file__)),report=sha(folder/"summary.json"),groups=groups)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    result=compare(folder)
    out=folder/"ttl.json"
    if out.exists():require(load(out)==result,"TTL result mismatch")
    else:
        with out.open("x") as f:json.dump(result,f,indent=2)
    for scene,limits in result["groups"].items():print(scene,json.dumps(limits))
