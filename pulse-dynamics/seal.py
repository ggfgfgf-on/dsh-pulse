from train import *
assert not Path("locked.json").exists()
torch.set_num_threads(2)
x,y,b=load("val");tgt=flatten(y);cfg=read("runs/calibration.json");stats=read("runs/trained.json");lag=cfg["selected"]["pll"]["margin"]
assert cfg["selected"]==calibrate(x,tgt)[0]
files=["plan.json","sources.json","lineage.json","collector.py","server.py","Dynamics.cs","corpus.py","dual.py","model.py","clock.py","train.py","causal.py","seal.py","grade.py","verify.py","runs/calibration.json","runs/trained.json","data/info.json","data/train.gz","data/val.gz","data/test.gz","previous_ids.json"]
files.extend(p.as_posix() for p in Path("weights").glob("*.pt"))
choice={};checks=[]
for seed in P["seedList"]:
    for kind in ("dual","fixedStep"):route(x,kind,seed=seed,baseNet=frozen(seed))
    path=f"runs/{seed}/curve.json";files.append(path);rows=read(path)
    assert [r["epoch"] for r in rows]==list(range(1,41));assert sum(int(r["updates"]) for r in rows)==600
    candidates=[r for r in rows if r["epoch"]%5==0];assert len(candidates)==8
    for rec in candidates:
        f=rec["path"];assert sha(f)==rec["sha"];files.append(f);net=Forecaster()
        net.load_state_dict(torch.load(f,map_location="cpu",weights_only=True));net.eval()
        for kind in ["world","residual","once"]:
            z=route(x,kind,lag,net);out=result(z["path"],tgt);assert abs(out["cost"]-rec["scores"][kind]["cost"])<1e-6
        checks.append(f)
    best=min(candidates,key=lambda r:r["scores"]["residual"]["cost"])
    assert stats["selected"][str(seed)]==best
    choice[str(seed)]=dict(residual=best["path"],world=min(candidates,key=lambda r:r["scores"]["world"]["cost"])["path"])
dump("locked.json",dict(choices=choice,checks=checks,hashes={p:sha(p) for p in files},calibration=cfg["selected"]))
print(choice,lag)
