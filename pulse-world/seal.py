from world import *
assert not Path("lock.json").exists() and not list(Path("cache").glob("external-*.npz")) and not list(Path("cache").glob("test-*.npz"))
root=Path("runs");env=read(root/"environment.json");hashes=env["hashes"].copy()
for f,h in hashes.items():assert sha(f)==h,f
done=read(root/"trained.json");assert len(done["models"])==18 and done["updates"]==7776
selected={};stats={};verified=0
for seed in P["seeds"]:
    val=load("validation",seed);obs=observations(val)
    for name in P["models"]:
        path=f"runs/{name}-{seed}/curve.json";record=read(path);hashes[path]=sha(path)
        rows=record["epochs"];assert [e["epoch"] for e in rows]==list(range(19)) and sum(e["updates"] for e in rows)==432
        states=[e for e in rows if "score" in e];assert [e["epoch"] for e in states]==P["save"]
        for item in states:
            file=item["path"];assert sha(file)==item["sha"];hashes[file]=item["sha"]
            net=load_net(file,name);check=assess(val,run_policy(obs,name,net))
            assert check==item["score"],(file,check,item["score"]);verified+=1
        best=min(states,key=lambda x:x["score"]["cost"]);assert record["meta"]["path"]==best["path"]
        selected.setdefault(name,[]).append(record["meta"])
for name in P["models"]:stats[name]=float(np.mean([z["cost"] for z in selected[name]]))
best=min(stats,key=stats.get)
for p in ["seal.py","score.py","audit.py","diagnostic.py","plan.json","runs/environment.json","runs/progress.json","runs/trained.json","prepare.py","inspect_capture.py"]:hashes[p]=sha(p)
for p in Path("weights").glob("*.pt"):hashes[p.as_posix()]=sha(p)
assert verified==72
dump("lock.json",dict(hashes=hashes,best=best,validation=stats,choices=selected,verified=verified,
    diagnostics="Separate fixed 4-tick probe, 1/8-cycle phase recovery and 192ms sustained follow-up. Large error = greater than 1/8. BCE risk scored against validation base rate. Extra blackouts never change primary scoring."))
print("locked",verified,best,stats)
