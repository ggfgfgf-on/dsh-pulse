"""Post-lock scorer validation against raw stimulus event times and per-pane pixel visibility."""
from controller import *
import gzip,json,base64
z=np.load("output/test.npz",allow_pickle=False)
rawCache=np.load("cache/test-17.npz",allow_pickle=False);test={k:rawCache[k] for k in rawCache.files};cases=make_cases(test,"test");rows=cases["group"];mechanism=cases["mechanism"];duration=cases["duration"];onset=cases["onset"]
base=[];meta=[]
with torch.serialization.safe_globals([]):episodes=torch.load("raw/test.pt",map_location="cpu",weights_only=False)
for i,g in enumerate(rows):
    for start,end in np.asarray(episodes[int(g)]["events"]):
        start=int(start);end=int(end)
        if start>=64:continue
        visible=np.zeros(64,bool);valid=cases["available"][i].copy();phaseTicks=np.arange(64)
        if mechanism[i]==2:valid&=~((phaseTicks>=onset[i])&(phaseTicks<onset[i]+duration[i]))
        visible[start:end]=valid[start:end]
        base.append((i,start,end,visible));meta.append((int(g),int(mechanism[i]),int(duration[i])))
events=np.array([v[0] for v in meta]);durationName={0:"clear",1:"stripe",2:"blackout",3:"drop"}
summary={};pathCount=0;scoreCount=0
for policy in P["models"]+["uniform","prior08"]:
    summary[policy]={};allCost=[];allMiss=[]
    for modelIndex in range(3):
        path=z[f"{policy}_{modelIndex}_path"].astype(int)
        calculated=[];failed=[];by={}
        for signal,(row,start,end,visible),detail in zip(range(len(base)),base,meta):
            found=next((tick*16-start*16 for tick in path[row] if visible[tick]),300.);calculated.append(found);failed.append(found==300)
            by.setdefault(detail,[]).append(found)
        calculated=np.asarray(calculated);failed=np.asarray(failed);pathCount+=len(path);scoreCount+=len(calculated)
        assert np.array_equal(calculated==300,z[f"{policy}_{modelIndex}_miss"]) and np.allclose(calculated,z[f"{policy}_{modelIndex}_cost"]),(policy,modelIndex)
        allCost.append(calculated);allMiss.append(failed)
        if modelIndex==0:
            for (group,condition,dur),values in by.items():
                summary[policy].setdefault(durationName[condition],[]).append(values)
    summary[policy]["all"]={"cost":float(np.concatenate(allCost).mean()),"missPct":float(np.concatenate(allMiss).mean()*100)}
print("counts",pathCount,scoreCount,"shapes",len(base),flush=True)
assert pathCount==80640 and scoreCount==482580
print(json.dumps({"rawEpisodes":len(episodes),"scoredTrueSignals":scoreCount,"paths":pathCount,
 "main":{k:summary[k]["all"] for k in ["uniform","prior08","neural-kalman","neural-kalman-gdn"]}},indent=1))
