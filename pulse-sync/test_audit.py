import base64,numpy as np, json
from syncdata import *
from pathlib import Path
from check_inputs import check
import collections
torch.set_num_threads(1)
def audit():
    check();r=read("results.json");lock=read("lock.json")
    assert sha("routes.npz")==r["routeSha"]
    assert all(sha(f)==h for f,h in lock["hashes"].items())
    counts=collections.Counter();frameCount=0;packets=0;seen=set();files={};ids=set();index={};truth={}
    for split in P["splits"]:
        clips=set();src=streams(split);assert len(src)*4==P["splits"][split]
        for b in src:
            assert b["group"] not in ids;ids.add(b["group"]);frameCount+=len(b["frames"])
            for k,z in enumerate(b["rows"]):
                clips.add(z["clip"]);packets+=len(z["chunks"]);counts[z["mode"]]+=1
                assert z["request"]>=z["vad"] and z["action"]>=z["chunks"][0][0] and z["done"]>=z["action"]
                assert z["vad"]==16*(z["offset"]+1+next(i for i,x in enumerate(z["voice"]) if x[-1]>.018))
                if split=="test":truth[b["group"],k]=(z,b["frames"])
        assert not seen.intersection(clips);seen|=clips;files[split]=len(clips)
    assert len(ids)==120 and frameCount==sum(x["frames"] for x in read("data/splits.json").values())
    sample=np.load("routes.npz");checks=0;summary=[]
    for name in P["experiments"]+P["extra"]:
        for j,seed in enumerate([0] if name in ("fixed","ewma","stream-rule") else P["seeds"]):
            label=f"{name}_{seed}";t=sample[label+"_route"].astype(int)
            assert t.shape[1]==13 and (t[:,0]==0).all() and (t[:,-1]==63).all() and np.all((np.diff(t)>=2)&(np.diff(t)<=8))
            den=[];miss=0
            for i,(g,lane) in enumerate(zip(sample["group"],sample["lane"])):
                row,f=truth[int(g),int(lane)];at=row["B"];end=row.get("E",1024);arrivals=[]
                # Independent of syncdata.snapshots and its searchsorted implementation.
                for tick in t[i]:
                    clock=tick*16;hits=[v for v in f if v[1]<=clock]
                    if not hits:continue
                    start,ready,gridString=hits[-1];det=base64.b64decode(gridString)[int(lane)*17+16]
                    if start>=at and clock<end and det==1:arrivals.append(clock-at)
                d=arrivals[0] if arrivals else 300;miss+=int(not arrivals);den.append(d);checks+=1
                assert abs(sample[label+"_delay"][i]-d)<1e-5 and sample[label+"_failed"][i]==(not arrivals)
            v=r["results"][name]["seeds"][j];assert abs(v["cost"]-np.mean(den))<1e-6 and v["miss"]==miss
    for k,choices in lock["choices"].items():
        for rec in choices:
            z=read(f"fit/{k}-{rec['seed']}/metrics.json");v=[e for e in z["history"] if "validation" in e];assert len(v)==7
            assert rec["epoch"]==min(v,key=lambda e:e["validation"]["cost"])["epoch"]
    out=dict(recomputedRoutes=checks,cuesByMode=dict(counts),capturedFrames=frameCount,sseChunks=packets,clips=files,testBatches=len(set(sample["group"].tolist())),checkpoints=lock["checkpoints"])
    dump("audit.json",out);print(json.dumps(out))
if __name__=="__main__":audit()
