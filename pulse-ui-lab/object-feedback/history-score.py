import json,sys,hashlib
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent
cfg=json.loads((base/"plan.json").read_bytes());rows=json.loads((base/"history.json").read_bytes())
out={"sessions":rows["logs"],"source":hashlib.sha256((base/"history.json").read_bytes()).hexdigest()}
for k,data in zip(("first","second"),rows["cohorts"],strict=True):
    n=cfg["history"]["cycles"];assert len(data)==cfg["history"]["groups"]
    rng=np.random.default_rng(cfg["seed"]);out[k]={}
    for kind in ["all","stable","opposite","shift","unpredictable"]:
        g=data if kind=="all" else [r for r in data if r["kind"]==kind]
        means={p:np.array([s[p]/n for s in g]) for p in ("fixed","last","history","always")}
        take=rng.integers(len(g),size=(cfg["draws"],len(g)))
        stats={p:round(float(v.mean()),5) for p,v in means.items()}
        for method in ("last","fixed","always"):
            d=means["history"]-means[method];stats[method+"CI"]=np.percentile(d[take].mean(1),[2.5,97.5]).round(4).tolist()
        stats["offered"]=sum(r["advised"] for r in g);stats["n"]=len(g)*n
        assert stats["offered"]+sum(r["withheld"] for r in g)==stats["n"]
        out[k][kind]=stats
    print(k,out[k]["all"])
path=base/"history-score.json"
if path.exists():assert json.loads(path.read_bytes())==out
else:
    with path.open("x") as f:json.dump(out,f,indent=2)
