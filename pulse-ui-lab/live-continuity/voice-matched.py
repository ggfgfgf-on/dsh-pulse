"""Same detector mode × duration × threshold on paired, already held-out audio."""
import sys
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from voice import load,read,save,spans,agree,np,modes,stats,delta
rows=load("new");out={};selected=read("voice-lock.json")["selection"]["params"]
assert selected["mode"]==1
for i,tag in enumerate(("first","second")):
    subset=[r for r in rows if r["batch"]==i];y=np.array([r["label"]=="speech" for r in subset]);u=~y;out[tag]={}
    for j,name in enumerate(modes):
        records=[r["conditions"][j] for r in subset];result={}
        for run,weak in [(15,.34),(selected["run"],selected["weak"])]:
            arms={};metrics={}
            for field in ("raw","filtered"):
                signals=[spans(r["raw"] if field=="raw" else r["vad"][0],run) for r in records]
                present=np.array([bool(v) for v in signals])
                paired=np.array([any(v>=.60 for _,_,v in r["segments"]) or bool(agree(s,r["segments"],weak)) for r,s in zip(records,signals)])
                metrics[field]=dict(only=stats(y,u,present),paired=stats(y,u,paired));arms[field]=paired
            metrics["change"]=delta(y,arms["filtered"],arms["raw"])
            result[str(run)]=metrics
        out[tag][name]=result
for run in ["15","5"]:
    for field in ["raw","filtered"]:
        g=[m[run][field] for d in out.values() for m in d.values()]
        print(run,field,[(key,sum(a[key]["hit"] for a in g),sum(a[key]["fp"] for a in g)) for key in ["only","paired"]])
save("voice-matched.json",out)
