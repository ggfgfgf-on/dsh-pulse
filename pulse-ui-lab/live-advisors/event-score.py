"""Independent per-event reconstruction from recorded model paths and arrival times."""
import sys,gzip,json,hashlib
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parent/"candidate-review"))
from metrics import paired
cfg=json.loads((base/"plan.json").read_bytes());stamp=json.loads((base/"event-lock.json").read_bytes())
def sha(file):return hashlib.sha256((base/file).read_bytes()).hexdigest()
for name,h in stamp["files"].items():assert sha(name)==h,name

def compare(split):
    result=json.loads((base/(split+"-decisions.json")).read_bytes())
    assert result["threshold"]==stamp["threshold"] and result["split"]==split
    truth=json.loads(gzip.decompress((base/(split+"-truth.json.gz")).read_bytes()))
    obs=gzip.decompress((base/(split+"-timing.f32.gz")).read_bytes())
    assert hashlib.sha256(obs).hexdigest()==truth["obs"]
    data=np.frombuffer(obs,dtype="<f4").reshape(-1,64,35);cases=truth["cases"]
    groups=np.array([r["group"] for r in cases for _ in r["events"]]);modes=np.array([r["mode"] for r in cases for _ in r["events"]])
    scored={};arms={}
    for name,trial in result["results"].items():
        route=np.array(trial["route"]);delta=np.diff(route,axis=1)
        assert route.shape==(512,13) and np.all(route[:,0]==0) and np.all(route[:,-1]==63) and np.all((delta>=2)&(delta<=8))
        if name in ("dual1","dual2"):assert trial["route"]==truth["refs"][name]["route"]
        costs=[]
        for i,row in enumerate(cases):
            path=route[i];assert np.all(path[:-1]*16+data[i,path[:-1],34]<path[1:]*16)
            for start,end in row["events"]:
                done=path*16+data[i,path,34]
                valid=done[(path>=start)&(path<end)&(done<end*16)]
                costs.append(float(valid[0]-start*16) if valid.size else 300.)
        c=np.array(costs);info=result["scores"][name]
        assert len(c)==info["n"] and np.count_nonzero(c==300)==info["miss"]
        assert np.allclose([np.mean(c[modes==i]) for i in range(4)],info["by"])
        assert trial["ratio"]<=1 and all(len(v)<=3 and all(j%2==1 for j in v) for v in trial["pulses"])
        if name.startswith("event"):assert trial["updates"]==len(route)*6+sum(map(len,trial["pulses"]))
        scored[name]=c;arms[name]=info
    key=next(k for k in arms if k.startswith("event"))
    contrasts={ref:paired(scored[key],scored[ref],groups,modes) for ref in ["dual1","dual2"]}
    for ref,v in contrasts.items():assert abs(v["delta"]-(arms[key]["cost"]-arms[ref]["cost"]))<1e-5
    return dict(split=split,lock=sha("event-lock.json"),paths=sha(split+"-decisions.json"),arms=arms,key=key,
                contrasts=contrasts,gate=all(d["ci95"][1]<0 and d["miss"]<=d["baseMiss"] for d in contrasts.values()))
for split in ("first","second"):
    result=compare(split);dest=base/(split+"-events.json")
    if dest.exists():assert json.loads(dest.read_bytes())==result
    else:
        with dest.open("x") as f:json.dump(result,f,allow_nan=False,indent=2)
    print(split,result["gate"],[(k,v["delta"],v["ci95"],v["win"],v["loss"]) for k,v in result["contrasts"].items()])
