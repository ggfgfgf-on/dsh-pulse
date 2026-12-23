from pathlib import Path
import json,sys,hashlib
import numpy as np
base=Path(__file__).resolve().parent
rows=json.loads((base/"results.json").read_bytes())["groups"]
runs=rows["first"]+rows["second"]
ordered=sorted(set(r["seed"] for r in runs));assert len(ordered)==6
paired={(r["seed"],r["method"]):r for r in runs}
rng=np.random.default_rng(282800);samples=rng.integers(0,len(ordered),(5000,len(ordered)))
out=[]
for route in ("auto","60"):
    for width in (0,8,16,33,50,100):
        trials=[]
        for seed in ordered:
            a,b=[paired[seed,key] for key in ("event",route)]
            assert [p["requested"] for p in a["events"]]==[p["requested"] for p in b["events"]]
            score=[]
            for key in ["hit","timely"]:
                av=[(x[key],y[key]) for x,y in zip(a["events"],b["events"]) if not width or x["requested"]==width]
                score.append(100*sum(int(p)-int(q) for p,q in av)/len(av))
            trials.append(score)
        d=np.array(trials);ci=np.percentile(d[samples].mean(1),[2.5,97.5],axis=0).round(3)
        out.append(dict(reference=route,width=width,delta=d.mean(0).round(3).tolist(),lower=ci[0].tolist(),upper=ci[1].tolist(),paired=trials))
        if width in (0,8,16):print(route,width,out[-1]["delta"],out[-1]["lower"],out[-1]["upper"])
report=dict(unit="percentage points",windows=len(ordered),samples=5000,basis=["recorded","timely"],rows=out)
dest=base/"paired.json"
if dest.exists():assert json.loads(dest.read_bytes())==report
else:
    with dest.open("x") as f:json.dump(report,f,indent=1)
