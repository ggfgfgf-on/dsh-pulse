from gate import *
from pathlib import Path
assert not Path("sealed.json").exists()
files=["gate.py","train.py","prepare.py","dual.py","model.py","plan.json","observations.py","evaluate.py","seal.py","audit.py","collector.py","TimingForm.cs","server.py","sources.json","lineage.json","data/train.json.gz","data/validation.json.gz","data/splits.json","data/external.jsonl.gz","run/fitted.json"]
hashes={f:sha(f) for f in files}
a=load("validation");checks=[];rng=np.random.default_rng(713)
for rec in read("run/fitted.json")["selected"]:
    seed=rec["seed"];p=f"run/{seed}/log.json";history=read(p);hashes[p]=sha(p)
    assert [r["epoch"] for r in history]==list(range(P["trainSteps"]+1))
    assert sum(x.get("steps",0) for x in history)==720
    experts=nets(seed);gate=Gate().eval();snapshots=[r for r in history if "cost" in r]
    assert [r["epoch"] for r in snapshots]==P["checkpoints"]
    for r in snapshots:
        f=r["path"];hashes[f]=sha(f);assert hashes[f]==r["sha"]
        gate.load_state_dict(torch.load(f,weights_only=True,map_location="cpu"))
        s=assess(a,route(a,experts,"gate",gate))[0];c=s["linked"]["cost"]
        actual=.5*(c+s["independent"]["cost"])+2*max(0,c-r["base"]-5)
        assert abs(r["cost"]-actual)<1e-5
    best=min(snapshots,key=lambda r:r["cost"]);assert best["path"]==rec["path"]
    gate.load_state_dict(torch.load(rec["path"],map_location="cpu",weights_only=True))
    r=route(a,experts,"gate",gate);changed={**a,"mode":rng.permutation(a["mode"]),"hit":~a["hit"],"loss":-a["loss"],"group":a["group"]+5,"lane":-a["lane"],"at":-a["at"]}
    assert np.array_equal(r["path"],route(changed,experts,"gate",gate)["path"])
    varied={k:v.copy() for k,v in a.items() if k in ["audio","token","visual","work"]}
    for arr in varied.values():arr[:,31:]=0
    q=route(varied,experts,"gate",gate);mask=r["path"][:,:-1]<31
    assert np.array_equal(r["path"][:,1:][mask],q["path"][:,1:][mask])
    xs=torch.tensor(r["x"]);ys=xs.clone();ys[1:]=0;ys[0,6:]=0
    with torch.no_grad():
        error=max(float((b[0,:6]-c[0,:6]).abs().max()) for b,c in zip(gate(xs),gate(ys)))
    assert error<1e-6 and np.max(abs(r["weights"].sum(-1)-1))<1e-5
    checks.append(dict(seed=seed,epoch=best["epoch"],futureBatchError=error,steps=720))
for f in Path("weights").glob("*.pt"):hashes[f.as_posix()]=sha(f)
assert sum(f.endswith(".pt") for f in hashes)==27
dump("sealed.json",dict(sha=hashes,checks=checks));print(checks)
