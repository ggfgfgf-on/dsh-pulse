"""Development-only fit. The previous split and predictor are never overwritten."""
import hashlib,json,math,sys
from pathlib import Path
import numpy as np

root=Path(__file__).resolve().parent
old=root.parent/"world-action"
def load(path):return json.loads(path.read_bytes())
def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
plan=load(root/"plan.json");actions=plan["actions"]

def dataset(split):
    assert split in ("train","calibrate")
    seal=load(old/"seal.json")["files"]
    for ext in ("-states.json","-truth.json"):
        assert digest(old/(split+ext))==seal[split+ext]
    states=load(old/(split+"-states.json"));labels=load(old/(split+"-truth.json"))
    assert len(states)==len(labels)==(240 if split=="train" else 80)
    assert all(s["status"]=="ready" for s in states)
    x=np.array([s["x"] for s in states]);v=np.array([s["v"] for s in states])
    y=np.array([[r["paths"][a] for a in actions] for r in labels])
    applied=np.array([l["fault"]!="reject" for l in labels])
    return x,v,y,applied

def fit():
    x,v,y,ok=dataset("train")
    # Equivalent delay at +300 ms from three observed displacements, one vote per reset.
    relative=(y[ok,1:,-1]-x[ok,None])*1000/v[ok,None]
    lags=np.column_stack([relative[:,0],relative[:,1]-100,(relative[:,2]+300)/2])
    lag=round(float(np.median(np.median(lags,axis=1))),3)
    original=np.einsum("n,nah->ah",v,y-x[:,None,None])/(v@v)
    cx,cv,cy,cok=dataset("calibrate")
    coast=cx+cv*.300
    expected=np.stack([coast,cx+cv*lag*.001,cx+cv*(lag+100)*.001,cx+cv*(2*lag-300)*.001],axis=1)
    # Nominal 90% absolute residual, calibrated per hypothesis, not a receipt probability.
    def radius(d):
        n=len(d);q=min(n,math.ceil((n+1)*.9))
        return math.ceil(float(np.sort(abs(d))[q-1])*1000)/1000
    radii=[radius(coast-cy[:,0,-1])]+[radius((expected[:,j]-cy[:,j,-1])[cok]) for j in range(1,4)]
    model=dict(domain=plan["scope"],lagMs=lag,trainingApplied=float(ok.mean()),radiusPx=radii)
    base=dict(actions=actions,slopes=original.round(12).tolist())
    return model,base

def save(name,value,check):
    path=root/name
    if check:assert load(path)==value,name
    else:
        with path.open("x",encoding="utf-8") as f:json.dump(value,f,indent=2,allow_nan=False)

def freeze(check):
    names=["plan.json","PROTOCOL.zh.md","PRECHECK.zh.md","fit.py","model.json","baseline.json","simple.mjs","LaneBoard.cs",
           "collect.mjs","decode.py","prefix.mjs","run.mjs","score.py","../authoring/host.mjs",
           "../world-action/seal.json","../world-action/observe.py","../world-action/score.py",
           "../../dsh-pulse/authoring/story-state.js","../../dsh-pulse/native/Window.cs",
           "../../dsh-pulse/authoring/sense/native.js",
           *["../../dsh-pulse/visual/"+s+".py" for s in ("story_track","track","motion","competition","freshness","pacing")]]
    for s in ("train","calibrate"):
        names.extend("../world-action/"+s+ext for ext in ("-states.json","-truth.json"))
    save("seal.json",{"files":{s:digest(root/s) for s in names}},check)

if __name__=="__main__":
    mode=sys.argv[1];assert mode in ("fit","seal","verify")
    if mode!="verify":
        assert not any((root/n).exists() for n in ("seal.json","first.json.gz","second.json.gz"))
    model,base=fit()
    save("model.json",model,mode!="fit");save("baseline.json",base,mode!="fit")
    if mode!="fit":freeze(mode=="verify")
    print(model,base["slopes"])
