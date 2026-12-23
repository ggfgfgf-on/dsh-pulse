from syncdata import *
import time
torch.set_num_threads(1)
if Path("lock.json").exists():raise FileExistsError("Already sealed")
files=read("fit/environment.json")["sha256"]
for f,v in files.items():assert sha(f)==v,f
for f in ["fit/complete.json","fit/progress.json","fit/environment.json","data/test.json.gz","sync.jsonl.gz","split.py","check_inputs.py","seal.py","score.py","test_audit.py"]:files[f]=sha(f)
for key,rec in read("lineage.json").items():
    name="start/"+key+".pt";files[name]=sha(name);assert files[name]==rec["sha256"]
done=read("fit/complete.json");assert done["models"]==15 and done["steps"]==2700
v=load("validation");ids=np.arange(len(v["at"]));valRows=[];choices={};checks=0
for key in P["experiments"]:
    group=[]
    for s in P["seeds"]:
        root=Path("fit")/f"{key}-{s}";meta=root/"metrics.json";files[meta.as_posix()]=sha(meta)
        m=read(meta);h=m["history"];assert [r["epoch"] for r in h]==list(range(37))
        assert all(x["mean"][-1]>0 and np.isfinite(x["mean"]).all() for x in h[1:]);assert sum(x["steps"] for x in h[1:])==180
        c=[r for r in h if "validation" in r];assert [r["epoch"] for r in c]==P["steps"]
        chosen=min(c,key=lambda r:r["validation"]["cost"]);assert chosen["epoch"]==m["report"]["chosen"]
        for r in c:
            p=(root/("step-%02d.pt"%r["epoch"])).as_posix();assert sha(p)==r["sha256"];files[p]=r["sha256"];checks+=1
            net=build(key,s,p).eval();out=roll(v,ids,key,net);cost=out["delay"].mean()
            valRows.append(dict(name=key,seed=s,epoch=r["epoch"],cpu=float(cost),cuda=r["validation"]["cost"]))
            if r is chosen:
                group.append(dict(name=key,seed=s,path=p,epoch=r["epoch"],val=r["validation"]["cost"],recheck=float(cost),initial=m["report"]["initial"]))
    choices[key]=group
assert checks==105
dump("validation.json",valRows)
dump("lock.json",dict(choices=choices,hashes=files,checkpoints=checks,rule="per seed, lowest validation cost; no test-based choice",maxValDiff=max(abs(e["cuda"]-e["cpu"]) for e in valRows)))
for name,group in choices.items():print(name,[x["epoch"] for x in group],"val",round(np.mean([x["val"] for x in group]),3),flush=True)
