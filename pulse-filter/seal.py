from controller import *
from pathlib import Path
import json,hashlib,numpy as np
def main():
    assert Path("precheck.json").exists() and readjson("precheck.json")["ok"] and not Path("lock.json").exists()
    root=Path("runs");trained=readjson(root/"trained.json");assert trained["models"]==len(P["models"])*len(P["seeds"]) and trained["updates"]==5280
    env=readjson(root/"environment.json");code=env["code"]
    sourceDrift=[f for f,v in code.items() if digest(f)!=v];assert set(sourceDrift).issubset({"make_data.py","train.py","seal.py"})
    choices={};scores={};allHashes=dict(code)
    for name in P["models"]:
        choices[name]=[]
        for seed in P["seeds"]:
            curvePath=root/f"{name}-{seed}/curve.json";curve=readjson(curvePath);allHashes[curvePath.as_posix()]=digest(curvePath)
            epochs=curve["epochs"];assert [e["epoch"] for e in epochs]==list(range(17))
            assert sum(e["updates"] for e in epochs)==352 and all(np.isfinite(e["train"]).all() for e in epochs if "train" in e)
            snapshots=[e for e in epochs if "snapshot" in e];assert [e["epoch"] for e in snapshots]==P["save"]
            data=base_feature(seed,"validation");cases=make_cases(data,"validation");ev=event_table(cases)
            checked=[]
            for item in snapshots:
                path=item["snapshot"];assert digest(path)==item["sha"];allHashes[path]=item["sha"];net=FilterNet(name);net.load_state_dict(torch.load(path,map_location="cpu",weights_only=True));net.eval()
                scoresAt=[]
                for tau in P["riskThresholds"]:
                    r=run_controller(cases,name,net,None,tau);delay,miss=event_cost(r["path"],ev);entry=dict(threshold=tau,cost=float(delay.mean()),miss=int(miss.sum()))
                    stored=item["validation"];storeThreshold=item["thresholds"]
                    match=next(v for v in storeThreshold if v["threshold"]==tau);scoresAt.append(dict(**entry,recomputedCost=entry["cost"],recordedCost=match["cost"],recomputedMiss=entry["miss"],recordedMiss=match["miss"],drift=entry["cost"]-match["cost"]))
                bestval=min(scoresAt,key=lambda q:(q["cost"],-q["threshold"]))
                checked.append(dict(epoch=item["epoch"],**bestval,path=path,sha=item["sha"]))
            best=min(checked,key=lambda q:(q["cost"],-q["threshold"]))
            assert best["epoch"]==curve["meta"]["epoch"] and best["threshold"]==curve["meta"]["threshold"]
            record=dict(seed=seed,epoch=best["epoch"],threshold=best["threshold"],cost=best["cost"],miss=best["miss"],path=best["path"],sha=best["sha"],params=curve["meta"]["parameters"])
            choices[name].append(record);allHashes[curvePath.as_posix()]=digest(curvePath)
        scores[name]=float(np.mean([r["cost"] for r in choices[name]]));print(name,round(scores[name],3),flush=True)
    winner=min(scores,key=scores.get);
    for seed in P["seeds"]:
        for folder in ["train","validation"]:
            f=Path("cache")/f"{folder}-{seed}.npz";allHashes[f.as_posix()]=digest(f)
    for f in Path("weights").glob("encoder-*.pt"):allHashes[f.as_posix()]=digest(f)
    metadata=dict(best=winner,validation=scores,choices=choices,hashes=allHashes,trainedUpdates=trained["updates"],
        criterion="Model+tau selected by recorded CUDA validation closed-loop cost averaged across the three seeds. The later CPU replay records cost and miss-count drift and independently checks whether the selected epoch and threshold remain unchanged.",testAccessed=False,sourceDrift=sourceDrift)
    dump("lock.json",metadata);print("LOCKED",winner,round(scores[winner],3),"files",len(allHashes))
def digest(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def readjson(path):return json.loads(Path(path).read_text(encoding="utf-8"))
def dump(path,value):
    p=Path(path);p.write_text(json.dumps(value,allow_nan=False,indent=2),encoding="utf-8")
if __name__=="__main__":main()
