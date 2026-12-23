"""Recompute from on/off timestamps, grid and publish timestamps only, not the candidate route."""
import json,hashlib,gzip,collections
from pathlib import Path
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/name).read_bytes())
cfg=read("plan.json")["panel"]
def evaluate(run,n):
    records=run["ledger"][:n];marks=run["truth"]["marks"];labels=run["truth"]["cues"]
    edge={(r[0],r[2]):r[1] for r in marks}
    assert len(edge)==len(marks)
    latencies=[]
    for j in range(1,len(labels)+1):
        start=edge.get((1,j));end=edge.get((0,j))
        if start is None or end is None:latencies.append(300);continue
        assert start<end
        valid=[r["end"]-start for r in records if start<=r["t"] and r["end"]<min(end,cfg["lengthMs"]) and sum(r["grid"][9:11])>.78]
        latencies.append(min(valid,default=300))
    return dict(n=len(labels),timely=sum(d<=50 for d in latencies),valid=sum(d<300 for d in latencies),reads=n,total=sum(latencies))

def inspect_batch(split,variant):
    file=base/f"{split}-{variant}.json.gz";raw=json.loads(gzip.decompress(file.read_bytes()))
    official=read(f"{split}-{variant}.json");assert official["source"]==hashlib.sha256(file.read_bytes()).hexdigest()
    assert raw["split"]==split and raw["seal"]==hashlib.sha256((base/(variant+"-lock.json")).read_bytes()).hexdigest()
    batches=collections.defaultdict(dict);rows=[]
    for run in raw["trials"]:
        assert run["truth"]["seed"]==run["seed"] and run["arm"] not in batches[run["seed"]]
        assert run["accepted"]==[r["next"] for r in run["ledger"]]
        assert all(32<=n<=160 for n in run["accepted"])
        assert run["ledger"][0]["t"]>=0
        batches[run["seed"]][run["arm"]]=run
    for seed,batch in sorted(batches.items()):
        assert set(batch)==set(official["evidence"])
        counts={a:sum(r["t"]<cfg["lengthMs"] for r in run["ledger"]) for a,run in batch.items()}
        for arm,run in batch.items():
            for mode,n in [("native",counts[arm]),("equalPrefix",min(counts.values()))]:
                part=evaluate(run,n)
                rows.append(dict(seed=seed,arm=arm,condition=cfg["styles"][seed%4],mode=mode,**part))
    for mode in ["native","equalPrefix"]:
        for arm,metrics in official[mode]["arms"].items():
            items=[r for r in rows if r["arm"]==arm and r["mode"]==mode]
            for key,field in [("events","n"),("timely","timely"),("ok","valid"),("reads","reads")]:
                assert metrics[key]==sum(r[field] for r in items)
            assert abs(metrics["cost"]-sum(r["total"] for r in items)/metrics["events"])<1e-6
    return rows
out={k:{s:inspect_batch(s,k) for s in ("first","second")} for k in ("panel","guard")}
filename=base/"cross-check.json"
if filename.exists():assert read(filename)==out
else:
    with filename.open("x") as f:json.dump(out,f,allow_nan=False,indent=1)
print("Rechecked",sum(len(v) for k in out.values() for v in k.values()),"groups including prefix diagnostics")
