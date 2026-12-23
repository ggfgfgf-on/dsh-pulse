"""Second implementation of presentation accounting and saved call validation."""
import json,gzip,hashlib,sys
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;plugin=base.parents[1]/"dsh-pulse"
def read(n):return json.loads((base/n).read_bytes())
def sha(p):return hashlib.sha256((base/p).read_bytes()).hexdigest()
plan=read("plan.json")["live"]

def assess(name):
    score=read(name+"-panel.json");archive=base/(name+"-panel.json.gz")
    assert score["source"]==sha(archive)
    report=json.loads(gzip.decompress(archive.read_bytes()));groups={};rows=[]
    assert report["seal"]==sha("panel-lock.json") and len(report["trials"])==plan["n"]*4
    for trial in report["trials"]:
        k=trial["seed"];name=trial["arm"];assert name in plan["arms"]
        group=groups.setdefault(k,{})
        assert name not in group;group[name]=trial
        assert trial["accepted"]==[row["next"] for row in trial["ledger"]]
    assert len(groups)==plan["n"] and all(len(x)==4 for x in groups.values())
    for seed,batch in sorted(groups.items()):
        prefix=min(sum(0<=r["t"]<plan["lengthMs"] for r in t["ledger"]) for t in batch.values())
        for arm,trial in batch.items():
            frames=[r for r in trial["ledger"] if 0<=r["t"]<plan["lengthMs"]]
            stamp=trial["truth"]["marks"]
            assert len(stamp)==2*len(trial["truth"]["cues"])
            at=np.array([r["t"] for r in frames]);ready=np.array([r["end"] for r in frames])
            start=np.array([r[1] for r in stamp[::2]]);end=np.array([r[1] for r in stamp[1::2]])
            assert (start<end).all() and (end[:-1]<start[1:]).all()
            assert all(hi[2]==lo[2] and hi[0]==1 and lo[0]==0 for hi,lo in zip(stamp[::2],stamp[1::2]))
            grid=np.array([r["grid"] for r in frames]);lamp=np.minimum(grid[:,9],grid[:,10])>.39
            assert np.array_equal(lamp,np.mean(grid[:,9:11],axis=1)>.39)
            valid=lamp[None,:]&(at[None,:]>=start[:,None])&(ready[None,:]<end[:,None])&(ready<plan["lengthMs"])[None,:]
            for i,(style,n) in enumerate((("native",len(at)),("equalPrefix",prefix))):
                deltas=np.where(valid,ready[None,:]-start[:,None],300.)[:,:n].min(axis=1)
                rows.append(dict(group=seed,arm=arm,mode=seed%4,style=style,total=len(start),reads=n,
                    hits=int((deltas<300).sum()),timely=int((deltas<=50).sum()),cost=float(deltas.sum())))
    for style in ("native","equalPrefix"):
        for arm in plan["arms"]:
            table=score[style]["arms"][arm];part=[r for r in rows if r["style"]==style and r["arm"]==arm]
            for field,ref in [("hits","ok"),("reads","reads"),("total","events"),("timely","timely")]:
                assert sum(r[field] for r in part)==table[ref]
            assert abs(sum(r["cost"] for r in part)/table["events"]-table["cost"])<1e-6
    return rows

def audio():
    sys.path.insert(0,str(plugin/"authoring/sense"));from voice_hint import hint,load_head
    model=load_head();total=0
    for split in ("retained","fresh"):
        score=read(split+"-voice.json")
        assert sha(split+"-features.npz")==score["stamp"]
        with np.load(base/(split+"-features.npz"),allow_pickle=False) as z:
            basic,level,temp=[z[n] for n in ("pooled","level","temporal")]
            truth=np.array([score["classes"].index(row["label"]) for row in json.loads(str(z["meta"]))])
            for k,mode in enumerate(("clean","noise")):
                mat=np.zeros((5,5),int)
                for i in range(len(truth)):
                    v=hint(model,basic[i,k],level[i,k],temp[i,k]);assert not v["command"]
                    old=int(np.argmax(model["labels"]@basic[i,k]+model["offset"]))
                    result=3 if v["candidate"] else 4 if v["eligible"] else old
                    mat[truth[i],result]+=1;total+=1
                assert np.array_equal(mat,score[mode]["temporal"]["matrix"])
    return total

if __name__=="__main__":
    out={k:assess(k) for k in ("first","second")};out["audio"]=audio()
    path=base/"cross-check.json"
    if path.exists():assert json.loads(path.read_bytes())==out
    else:
        with path.open("x") as f:json.dump(out,f,indent=1)
    print(out["audio"],"audio comparisons",len(out["first"])+len(out["second"]),"panel checks")
