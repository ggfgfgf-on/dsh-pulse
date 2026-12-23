from policy import *
import os
assert not Path("locked.json").exists()
env=read("runs/environment.json");hashes=env["hashes"].copy()
for f,h in hashes.items():assert sha(f)==h,f
done=read("runs/done.json");assert (done["models"],done["updates"])==(21,4032)
assert read("causal.json")["pass"]
for f in ("capture.py","Visual.cs","causal.json","external.gz","runs/done.json","runs/environment.json","runs/progress.json","seal.py","score.py","audit.py"):hashes[f]=sha(f)
choices={};valmeans={};num=0
for name in P["architectures"]:
    choices[name]=[]
    for seed in P["seeds"]:
        path=f"runs/{name}-{seed}/curve.json";hashes[path]=sha(path);curve=read(path);hist=curve["history"]
        assert [h["epoch"] for h in hist]==list(range(1,25)) and sum(h["steps"] for h in hist)==192
        assert all(np.isfinite(r["train"]).all() and r["train"][-1]>0 for r in hist)
        points=[r for r in hist if "val" in r];assert [r["epoch"] for r in points]==P["epochsToSave"]
        for r in points:
            f=r["path"];assert sha(f)==r["sha"];hashes[f]=r["sha"];num+=1
        best=min(points,key=lambda r:r["val"]["all"]["cost"]);assert best["epoch"]==curve["meta"]["selected"]
        choices[name].append({**curve["meta"],"file":best["path"]})
    valmeans[name]=float(np.mean([r["score"] for r in choices[name]]))
assert num==84
winner=min((k for k in choices if k!="resnet-fixed"),key=lambda k:valmeans[k])
dump("locked.json",dict(best=winner,seedChoices=choices,valmeans=valmeans,hashes=hashes,weights=num))
print(winner,valmeans)
