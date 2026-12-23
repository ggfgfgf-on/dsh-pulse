import json,collections,hashlib
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent
def read(file):return json.loads((base/file).read_bytes())
settings=read("plan.json");cfg=settings["memory"];out={}
for file,h in read("memory-lock.json")["files"].items():assert hashlib.sha256((base/file).read_bytes()).hexdigest()==h
for part in ("first","second"):
    groups=read(part+"-memory.json");assert len(groups)==cfg["groups"];out[part]={}
    for kind in ("all","steady","switch","run","random"):
        data=[g for g in groups if kind=="all" or g["style"]==kind];arr=[];windows=collections.Counter()
        for g in data:
            steps=g["record"];assert len(steps)==cfg["rounds"]
            assert all(t[4] is None and t[5] is None for t in steps[:12])
            values=[]
            for j,(f,m,last,old,dynamic,best,horizon) in enumerate(steps):
                assert last==(j>0 and steps[j-1][1]<steps[j-1][0])
                windows[str(horizon)]+=1
                values.append([f,m if last else f,m if old else f,m if dynamic=="discover" else f,m if best=="discover" else f])
            arr.append(np.mean(values,axis=0))
        x=np.asarray(arr);rng=np.random.default_rng(settings["seed"]);ix=rng.integers(len(x),size=(settings["draws"],len(x)))
        names=["fixed","last","prior","dynamic","blend"];score=dict(zip(names,x.mean(0).round(5).tolist()))
        score["n"]=len(data)*cfg["rounds"];score["windows"]=windows
        score["ci"]={k:np.percentile((x[:,4]-x[:,i])[ix].mean(1),[2.5,97.5]).round(5).tolist() for i,k in enumerate(names[:4])}
        score["offered"]=score["n"]-windows["None"];out[part][kind]=score
    print(part,out[part]["all"])
out["passed"]=all(r["all"]["ci"][k][1]<0 for r in out.values() for k in ["last","dynamic"]) and all(r[scene]["ci"][k][0]<=0 for r in out.values() for k in ("last","dynamic") for scene in ("steady","switch","run","random"))
path=base/"memory.json"
if path.exists():assert read(path)==out
else:
    with path.open("x") as f:json.dump(out,f,indent=2)
