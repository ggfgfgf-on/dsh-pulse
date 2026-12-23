"""Train only on the training prefixes and outcomes; keep held-out and calibration roles separate."""
import hashlib,json,math,sys
from pathlib import Path
import numpy as np

root=Path(__file__).resolve().parent
def read(name):return json.loads((root/name).read_bytes())
def digest(name):return hashlib.sha256((root/name).read_bytes()).hexdigest()
plan=read("plan.json")

def pairs(split):
    assert split in ("train","calibrate")
    s=read(split+"-states.json");labels=read(split+"-truth.json")
    assert len(s)==len(labels)==plan["groups"][split]
    valid=[(r,l) for r,l in zip(s,labels) if r["status"]=="ready"]
    assert len(valid)>=.95*len(s)
    speed=np.array([r["v"] for r,_ in valid])/160
    design=np.column_stack([np.ones_like(speed),speed,speed*abs(speed)])
    displacement=np.array([[l["paths"][a] for a in plan["actions"]] for _,l in valid])-np.array([r["x"] for r,_ in valid])[:,None,None]
    return design,displacement

def fit():
    x,y=pairs("train");cal,obs=pairs("calibrate")
    penalty=np.diag([0,plan["alpha"],plan["alpha"]])
    def regress(target):return np.linalg.solve(x.T@x+penalty,x.T@target)
    weights=np.stack([regress(y[:,i]) for i in range(y.shape[1])]).round(9)
    blind=regress(y.mean(axis=1)).round(9)
    pred=np.einsum("nf,afh->nah",cal,weights)
    residual=abs(obs-pred);k=min(len(cal),math.ceil((len(cal)+1)*plan["quantile"]))
    radius=np.sort(residual,axis=0)[k-1]
    return dict(schema=plan["schema"],environment="branch-board-v1",actions=plan["actions"],times=plan["times"],
                quantile=plan["quantile"],samples=len(x),calibration=len(cal),weights=weights.tolist(),
                actionBlind=blind.tolist(),actionOnly=y.mean(axis=0).round(9).tolist(),
                radius=(np.ceil(radius*10000)/10000).tolist())

def commit(name,value,verify):
    if verify:assert read(name)==value,name
    else:
        with (root/name).open("x",encoding="utf-8") as f:json.dump(value,f,allow_nan=False,indent=2)

def seal(verify):
    files=["plan.json","PROTOCOL.zh.md","BranchBoard.cs","collect.mjs","observe.py","project.mjs","fit.py",
           "predict.mjs","predict-host.mjs","score.py","model.json","../authoring/host.mjs",
           "../../dsh-pulse/authoring/story-state.js","../../dsh-pulse/authoring/sense/native.js","../../dsh-pulse/native/Window.cs",
           *["../../dsh-pulse/visual/"+n+".py" for n in ("story_track","track","motion","competition","freshness","pacing")]]
    for split in ("train","calibrate"):
        files.extend(split+s for s in (".json.gz","-states.json","-poses.json","-truth.json"))
    manifest={"files":{name:digest(name) for name in files}}
    commit("seal.json",manifest,verify)

if __name__=="__main__":
    mode=sys.argv[1];assert mode in ("train","seal","verify")
    if mode!="verify":
        assert not any((root/(s+".json.gz")).exists() for s in ("hold","repeat","guard"))
        assert not (root/"seal.json").exists()
    model=fit();commit("model.json",model,mode!="train")
    if mode!="train":seal(mode=="verify")
    print(mode,model["samples"],model["calibration"],model["radius"])
