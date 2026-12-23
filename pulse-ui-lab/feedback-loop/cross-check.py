"""Audit time, identity and attribution from the per-frame records in a second implementation."""
from pathlib import Path
import gzip,json,hashlib,collections
import numpy as np
base=Path(__file__).resolve().parent;workspace=base.parents[1]
def read(file):return json.loads((base/file).read_bytes())
def sha(file):return hashlib.sha256((base/file).read_bytes()).hexdigest()
cfg=read("plan.json")
def check(part,mode):
    filename=part+"-"+mode+".json.gz";raw=json.loads(gzip.decompress((base/filename).read_bytes()))
    summary=read(part+("-panel.json" if mode=="panel" else "-handoff.json"))
    assert summary["seal"]==raw["seal"]==sha(mode+"-lock.json") and summary["source"]==sha(filename)
    grouped=collections.defaultdict(dict);out=[];witness=[]
    for trial in raw["trials"]:
        seed=trial["seed"];tag=trial["arm"];assert tag not in grouped[seed] and trial["truth"]["seed"]==seed
        assert [r["next"] for r in trial["ledger"]]==trial["accepted"]
        assert all(32<=v<=160 for v in trial["accepted"])
        grouped[seed][tag]=trial
    for seed,tests in grouped.items():
        assert set(tests)==set(summary["native"]["arms"])
        ref=tests["discover"]["truth"];sizes={arm:sum(0<=r["t"]<cfg["live"]["ms"] for r in v["ledger"]) for arm,v in tests.items()}
        for tag,item in tests.items():
            truth=item["truth"];assert truth["targets"]==ref["targets"] and truth["cues"]==ref["cues"]
            edges={(typ,i):t for typ,t,i in truth["marks"]};targets=np.array(truth["targets"]);n=len(targets)
            assert len(edges)==len(truth["marks"]) and len(truth["cues"])==n
            starts=np.array([edges.get((1,k+1),1e8) for k in range(n)])
            stops=np.array([edges.get((0,k+1),-1) for k in range(n)])
            frames=[r for r in item["ledger"] if 0<=r["t"]<cfg["live"]["ms"]]
            begin=np.array([f["t"] for f in frames]);end=np.array([f["end"] for f in frames])
            grid=np.array([f["grid"] for f in frames]);assert np.all((0<=grid)&(grid<=1))
            assert np.all(end>=begin) and sizes[tag]<=3+cfg["live"]["ms"]//80
            valid=(grid[:,targets]>.426)&(begin[:,None]>=starts)&(end[:,None]<stops)&(end[:,None]<cfg["live"]["ms"])
            for style,width in [("native",sizes[tag]),("equalPrefix",min(sizes.values()))]:
                delays=np.min(np.where(valid[:width],end[:width,None]-starts,300.),axis=0)
                out.append(dict(seed=seed,style=style,arm=tag,events=n,reads=width,ok=int((delays<300).sum()),
                          timely=int((delays<=50).sum()),total=float(delays.sum())))
            if tag not in ("discover","recovery"):continue
            moves=next((a for a,c in zip(starts,targets) if c!=targets[0]),None)
            position=[int(targets[max(0,np.count_nonzero(starts<=t)-1)])+1 for t in begin]
            old=sum(f.get("cell") is not None and f["cell"]!=x for x,f in zip(position,frames))
            entry=next(v for v in summary["returns"] if v["seed"]==seed and v.get("arm",tag)==tag)
            assert entry["wrong"]==old and old+entry["correct"]==sum(r["route"]=="periodic" for r in frames)
            witness.append(dict(seed=seed,arm=tag,style=cfg["live"]["styles"][seed%4],target=int(targets[0])+1,
               move=None if moves is None else round(float(moves)),last=int(targets[-1])+1,
               frames=[[round(v["t"],1),v.get("cell"),v["reason"],v.get("confirm"),v["next"]] for v in frames]))
    for style in ("native","equalPrefix"):
        for k,s in summary[style]["arms"].items():
            entries=[v for v in out if v["style"]==style and v["arm"]==k]
            for f in ("reads","timely","ok","events"):assert sum(v[f] for v in entries)==s[f]
            assert abs(sum(v["total"] for v in entries)/s["events"]-s["cost"])<1e-6
    return dict(trials=len(raw["trials"]),checks=len(out),witness=witness)
if __name__=="__main__":
    for name in ("panel","transfer","adaptive","move"):
        versions=read("capture-version.json")
        for f,h in read(name+"-lock.json").items():
            actual=hashlib.sha256(("\n".join(versions[f])+"\n").encode()).hexdigest() if f in versions else sha(f)
            assert actual==h,f
    data={mode:{k:check(k,mode) for k in ("first","second")} for mode in ("panel","transfer")}
    file=base/"cross-check.json"
    if file.exists():assert read(file)==data
    else:
        with file.open("x") as f:json.dump(data,f,allow_nan=False,indent=1)
    print(sum(d["checks"] for arm in data.values() for d in arm.values()),"scoring checks")
