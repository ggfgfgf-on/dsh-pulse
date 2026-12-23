"""Bootstrap the six window plans as pairs, never individual exposures."""
import numpy as np
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from score import read,save,modes
groups=read("results")["groups"];rows=groups["first"]+groups["second"]
plans=sorted({r["seed"] for r in rows});assert len(plans)==6
lookup={(r["seed"],r["method"]):r for r in rows}
rng=np.random.default_rng(295504);indices=rng.integers(0,len(plans),size=(5000,len(plans)));diffs=[]
for mode,ref in [("direct","event"),("roi","event"),("direct","60"),("roi","60"),("roi","direct")]:
    for widths in [[8],[16],[8,16],[33,50,100],[8,16,33,50,100]]:
        paired=[]
        for seed in plans:
            cur,old=[lookup[seed,name] for name in (mode,ref)]
            assert [p["width"] for p in old["events"]]==[p["width"] for p in cur["events"]]
            both=[(a,b) for a,b in zip(cur["events"],old["events"],strict=True) if a["width"] in widths]
            paired.append([100*sum(int(a[key])-int(b[key]) for a,b in both)/len(both) for key in ["reported","timely"]])
        sample=np.array(paired);low,high=np.percentile(sample[indices].mean(1),[2.5,97.5],axis=0)
        v=dict(mode=mode,reference=ref,widths=widths,center=sample.mean(0).round(4).tolist(),lo=low.round(4).tolist(),hi=high.round(4).tolist(),paired=paired)
        diffs.append(v)
        if widths==[8,16]:print(mode,ref,v["center"],v["lo"],v["hi"])
save("paired",dict(units="percentage points",metrics=["reported","timely"],plans=plans,draws=5000,differences=diffs))
