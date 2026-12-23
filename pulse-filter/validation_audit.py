"""Independent CPU replay of every locked validation checkpoint and risk threshold."""
from pathlib import Path
from collections import Counter
import json,hashlib,numpy as np,torch
from controller import *
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def read(p):return json.loads(Path(p).read_text(encoding="utf-8"))
PVAL=read("protocol.json");LOCK=read("lock.json");rows=[];selection=[];configMiss=0;snapshotCount=0
for name in PVAL["models"]:
    for seed in PVAL["seeds"]:
        curve=read(f"runs/{name}-{seed}/curve.json");data=base_feature(seed,"validation");cases=make_cases(data,"validation");events=event_table(cases);atEpoch=[]
        for item in curve["epochs"]:
            if "snapshot" not in item:continue
            snapshotCount+=1;path=item["snapshot"];assert sha(path)==item["sha"]
            model=FilterNet(name).eval();model.load_state_dict(torch.load(path,map_location="cpu",weights_only=True));computed=[]
            for threshold in PVAL["riskThresholds"]:
                result=run_controller(cases,name,model=model,riskGap=threshold,device="cpu")
                delay,miss=event_cost(result["path"],events);current=dict(threshold=threshold,cpuCost=float(delay.mean()),cpuMisses=int(miss.sum()))
                gpu=next(x for x in item["thresholds"] if x["threshold"]==threshold)
                current.update(gpuCost=float(gpu["cost"]),gpuMisses=int(gpu["miss"]),costDrift=float(delay.mean()-gpu["cost"]),missDrift=int(miss.sum())-int(gpu["miss"]))
                rows.append(dict(model=name,seed=seed,epoch=item["epoch"],**current));computed.append(current)
            best=min(computed,key=lambda x:(x["cpuCost"],-x["threshold"]))
            atEpoch.append((item["epoch"],best))
        bestCPU=min((x for _,x in atEpoch),key=lambda x:(x["cpuCost"],-x["threshold"]))
        rec=next(x for x in LOCK["choices"][name] if x["seed"]==seed)
        chosenEpoch=next(e for e,x in atEpoch if x["cpuCost"]==bestCPU["cpuCost"] and x["threshold"]==bestCPU["threshold"])
        selection.append(dict(model=name,seed=seed,cpuChosenEpoch=chosenEpoch,cpuThreshold=bestCPU["threshold"],lockEpoch=rec["epoch"],lockThreshold=rec["threshold"],selectionSame=(chosenEpoch==rec["epoch"] and bestCPU["threshold"]==rec["threshold"])))
missCounts=Counter(int(x["missDrift"]) for x in rows);drifts=np.asarray([x["costDrift"] for x in rows],float);absd=np.abs(drifts);absMiss=np.asarray([abs(x["missDrift"]) for x in rows])
out=dict(note="CPU replay only; GPU execution records and weights untouched. Every snapshot and every locked risk threshold replayed with raw validation cache.",snapshots=snapshotCount,configurations=len(rows),costDrift=dict(mean=float(drifts.mean()),medianAbsolute=float(np.median(absd)),p95Absolute=float(np.percentile(absd,95)),maximumAbsolute=float(absd.max())),missDrift=dict(exactMatches=int((absMiss==0).sum()),mismatches=int((absMiss!=0).sum()),maximumAbsolute=int(absMiss.max()),histogram={str(k):v for k,v in sorted(missCounts.items())}),selection=dict(checked=len(selection),matches=sum(x["selectionSame"] for x in selection),rows=selection),rows=rows)
Path("output").mkdir(exist_ok=True);Path("output/validation-audit.json").write_text(json.dumps(out,indent=2,allow_nan=False),encoding="utf-8")
print({"snapshots":snapshotCount,"thresholdConfigurations":len(rows),"costDrift":out["costDrift"],"missDrift":out["missDrift"],"selectionMatches":out["selection"]["matches"],"selectionCount":len(selection)},flush=True)
