"""Post-hoc consumer exposure. Models the last *image*, not tracker accuracy."""
import json
import sys
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from score import MS,SPAN,DYNAMIC,load,rows,require,sha


def exposure(a,t,reader,limit):
    shots=[r for r in t["readers"][reader] if r.get("valid")]
    end=a["start"]+SPAN*MS
    truth=a["draws"]
    durations={"current":0,"obsolete":0,"empty":0}
    for i,shot in enumerate(shots):
        start=shot["published"]
        until=min(end,shots[i+1]["published"] if i+1<len(shots) else end)
        if limit:
            # Local arrival, not SystemRelativeTime. A repeated PW read still counts.
            origin=shot["event"]["arrived"] if reader=="wgc" else shot["start"]
            until=min(until,origin+limit*MS)
        for j,p in enumerate(truth):
            dt=min(until,truth[j+1]["at"] if j+1<len(truth) else end)-max(start,p["at"])
            if dt>0:
                key="current" if p["digest"]==shot["digest"] else "obsolete"
                durations[key]+=dt
    durations["empty"]=SPAN*MS-durations["current"]-durations["obsolete"]
    require(min(durations.values())>=0,"invalid interval")
    return {k:100*v/(SPAN*MS) for k,v in durations.items()}


def main(poll,wake):
    paths={"PW":(poll/"pw","pw"),"poll":(poll/"wgc","wgc"),"wake":(wake,"wgc")}
    results={}
    for name,(path,reader) in paths.items():
        manifest=load(path/"manifest.json")
        for filename,digest in manifest["files"].items():
            require(sha(path/filename)==digest,"altered log")
        logs=list(zip(rows(path/"app.jsonl"),rows(path/"events.jsonl"),strict=True))
        results[name]={}
        for limit in (0,50):
            metrics={}
            for scene in (*DYNAMIC,"dynamic","static","redraw"):
                values=[exposure(a,t,reader,limit) for a,t in logs if a["scene"]==scene or
                        (scene=="dynamic" and a["scene"] in DYNAMIC)]
                metrics[scene]={k:round(sum(r[k] for r in values)/len(values),3) for k in values[0]}
            results[name][str(limit)]=metrics
    report=dict(script=sha(Path(__file__)),poll=sha(poll/"summary.json"),wake=sha(wake/"summary.json"),groups=results)
    out=wake/"exposure.json"
    if out.exists():
        require(load(out)==report,"changed exposure")
    else:
        with out.open("x") as f:
            json.dump(report,f,indent=2)
    for k,group in results.items():
        print(k,"unlimited",group["0"]["dynamic"],"50 ms",group["50"]["dynamic"],"static 50",group["50"]["static"])


if __name__=="__main__":
    main(Path(sys.argv[1]),Path(sys.argv[2]))
