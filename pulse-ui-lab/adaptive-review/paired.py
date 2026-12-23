import json,sys
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from score import read,save,measures,details
groups=read("results");main=groups["first"]+groups["second"];lookup={(r["seed"],r["method"]):r for r in main}
seeds=sorted({r["seed"] for r in main});assert len(seeds)==6 and len(lookup)==24
indices=np.random.default_rng(34751).integers(0,len(seeds),(5000,len(seeds)))
out=[]
for mode,base in [("fast","review"),("careful","review"),("fast","detail"),("careful","detail"),("fast","careful")]:
    for interval in [[16],[33],[16,33],[66,100],[16,33,66,100]]:
        pairs=[]
        for seed in seeds:
            a,b=lookup[seed,mode],lookup[seed,base]
            assert [(t["token"],t["span"],t["dx"],t["dy"]) for t in a["details"]]==[(t["token"],t["span"],t["dx"],t["dy"]) for t in b["details"]]
            x,y=[measures(details([r],interval)) for r in (a,b)];assert x["n"]==y["n"]
            pairs.append([100*(x[k]-y[k])/x["n"] for k in ("notified","timely","confirmed")])
        v=np.array(pairs);limits=np.percentile(v[indices].mean(1),[2.5,97.5],axis=0).round(5)
        result=dict(mode=mode,base=base,interval=interval,mean=v.mean(0).round(5).tolist(),low=limits[0].tolist(),high=limits[1].tolist(),pairs=pairs)
        if interval in ([16],[16,33,66,100]):print(mode,base,interval,result["mean"],result["low"],result["high"])
        out.append(result)
save("paired",dict(unit="percentage points",seeds=seeds,samples=5000,metrics=["notified","timely","confirmed"],results=out))
