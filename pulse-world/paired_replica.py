"""Additional paired resamples as specified in the native replication plan. No retraining."""
from score import *
cfg=check_lock();name=cfg["best"];source=read("replication/windows.json");plan=read("replication-plan.json")
assert "3000" in plan["primary"] and sha("replication/windows.npz")==source["archiveSha"]
z=np.load("replication/windows.npz");n=plan["groups"];lane=z["lane"];group=z["group"][lane]
rng=np.random.default_rng(1918);draw=rng.integers(n,size=(3000,n))
names=list(source["summary"]);data={};errors={}
for k in names:
    data[k]=np.stack([z[f"{k}_{j}_cost"] for j in range(3)])
    errors[k]=np.stack([z[f"{k}_{j}_miss"] for j in range(3)])
masks=event_masks({k:z[k] for k in ["lane","duration","start","mode","on"]})
deltas={} 
for other in names:
    if name==other:continue
    deltas[other]={}
    for label,mask in masks.items():
        if not mask.any():continue
        entry=compare(data,errors,name,other,mask,group,draw)
        assert abs(entry["cost"]["diff"]-source["paired"][other][label]["cost"]["diff"])<1e-8
        deltas[other][label]=entry
brief={k:{s:v[s]["cost"] for s in ("all","during")} for k,v in deltas.items() if k in ["prior08","uniform","holdover"]}
final=dict(bootstrap=3000,selected=name,passed=all(deltas[k]["all"]["cost"]["ci"][1]<0 for k in ("prior08","uniform")),paired=deltas)
dump("replication/paired3000.json",final);print(brief)
print("passed",final["passed"])
