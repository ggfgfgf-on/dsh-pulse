"""Re-score fixed schedules under an added delivery budget. Never call an actuator."""
from pathlib import Path
from collections import defaultdict
import json,hashlib
import numpy as np
base=Path(__file__).resolve().parent;root=base.parents[1]
archives={"N12":("sync/routes","delay"),"N13":("gate/routes","delay"),"N14":("value/second-routes","cost"),
          "N15":("dynamics/paths","d"),"N16":("vision/output/external","delay"),
          "N17":("world/output/external","cost"),"N20":("filter/output/external","cost")}

def stats(rows):
    v=np.stack(rows).astype(float);assert np.isfinite(v).all() and v.min()>=0
    # Normalise within each policy so one or three seeds do not change the denominator.
    hits=np.where(v<300,v,np.inf);rate=lambda t:round(float((hits<=t).mean()),6)
    return dict(events=v.shape[1],seeds=len(v),by50=rate(50),with16=rate(34),with32=rate(18),by100=rate(100))

result={}
for ident,(path,suffix) in archives.items():
    file=root/("pulse-"+path+".npz");groups=defaultdict(list)
    with np.load(file,allow_pickle=False) as data:
        for k in data.files:
            if k.endswith("_"+suffix):
                name,seed,kind=k.rsplit("_",2);assert seed.isdigit() and data[k].ndim==1
                groups[name].append(data[k])
    assert len(groups)>=2
    table={k:stats(v) for k,v in groups.items()}
    assert len({r["events"] for r in table.values()})==1
    result[ident]={"source":hashlib.sha256(file.read_bytes()).hexdigest(),"policies":table}
file=root/"pulse-hybrid/runs/main/result.json"
curves=json.loads(file.read_bytes())["events"]
result["N21"]=dict(source=hashlib.sha256(file.read_bytes()).hexdigest(),policies={
    key:stats([[row["latency"] if row["hit"] else 300 for row in rs]]) for key,rs in curves.items()})
for k,group in result.items():
    assert (base/("audit-"+k+".json")).exists()
    for s in group["policies"].values():assert 0<=s["with32"]<=s["with16"]<=s["by50"]<=s["by100"]<=1
    print(k," ".join(group["policies"]))
path=base/"budgets.json"
if path.exists():assert json.loads(path.read_bytes())==result
else:
    with path.open("x") as f:json.dump(result,f,allow_nan=False,indent=2)
