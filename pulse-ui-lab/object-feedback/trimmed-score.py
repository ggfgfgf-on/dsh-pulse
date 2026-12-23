from pathlib import Path
import json,numpy as np
base=Path(__file__).resolve().parent;out={}
for batch,groups in zip(["first","second"],json.loads((base/"trimmed.json").read_bytes()),strict=True):
    matrix=[]
    for g in groups:
        part=[]
        for a,b,last,old,new in g["rows"]:
            part.append([a,b if last else a,b if old=="discover" else a,b if new=="discover" else a])
        matrix.append(np.mean(part,axis=0))
    z=np.array(matrix);modes=["fixed","last","prior","trimmed"];r=np.random.default_rng(21551)
    ix=r.integers(len(z),size=(5000,len(z)));stats={m:round(float(v),4) for m,v in zip(modes,z.mean(0))}
    stats["ci"]={m:np.percentile((z[:,3]-z[:,i])[ix].mean(1),[2.5,97.5]).round(4).tolist() for i,m in enumerate(modes[:3])}
    out[batch]=stats;print(batch,stats)
out["passed"]=all(d["ci"][key][1]<0 for d in out.values() for key in ("last","prior"))
f=base/"trimmed-score.json"
if f.exists():assert json.loads(f.read_bytes())==out
else:
    with f.open("x") as handle:json.dump(out,handle,indent=2)
