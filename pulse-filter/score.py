"""Locked heldout evaluator: synthetic groups and new external windows, group paired bootstrap."""
from controller import *
import json,hashlib,torch, numpy as np
from pathlib import Path
from external_data import read_capture
def digest(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def rjson(p):return json.loads(Path(p).read_text(encoding="utf-8"))
def jsave(p,x):
    p=Path(p);p.parent.mkdir(exist_ok=True);p.write_text(json.dumps(x,allow_nan=False,indent=2),encoding="utf-8")
def synthetic_cases(seed):
    d=base_feature(seed,"test");cases=make_cases(d,"test");raw=torch.load("raw/test.pt",map_location="cpu",weights_only=False)
    rows=cases["group"];events=[];group=[];allEpisodes=0
    for i,g in enumerate(rows):
        mechanism=int(cases["mechanism"][i]);onset=int(cases["onset"][i]);duration=int(cases["duration"][i])
        available=cases["available"][i];
        for s,e in np.asarray(raw[int(g)]["events"]):
            if int(s)>63:continue
            # Score every simulated cue, even if blackout or dropout makes it impossible to see.
            visible=np.arange(64);visible=(visible>=int(s))&(visible<int(e))&available
            if mechanism==2:visible&=~((np.arange(64)>=onset)&(np.arange(64)<(onset+duration)))
            events.append((i,int(s),int(e),visible));group.append(int(g));allEpisodes+=1
    table=dict(row=np.array([e[0] for e in events]),start=np.array([e[1] for e in events]),end=np.array([e[2] for e in events]),visible=np.stack([e[3] for e in events]),group=np.array(group))
    return d,cases,table
def external_cases(seed):
    f=np.load(f"cache/external-{seed}.npz",allow_pickle=False);data={k:f[k] for k in f.files};spec=rjson("external_events.json")
    cases=dict(z=data["z"],contrast=data["contrast"],available=data["available"],age=data["age"],phase=data["phase"],omega=data["omega"],group=data["group"],mode=data["mode"],style=data["style"],mechanism=data["mechanism"],duration=data["duration"],onset=data["onset"],cue=np.zeros_like(data["available"]))
    events=[];groups=[]
    for i,item in enumerate(spec):
        for e in item["events"]:
            if e["startMs"]>1008:continue
            vis=np.asarray(e["visible"],bool)&cases["available"][i]
            events.append((i,int(round(e["startMs"]/16)),int(round(e["endMs"]/16)),vis,float(e["startMs"]),float(e["endMs"])));groups.append(int(item["group"]))
    return cases,dict(row=np.array([e[0] for e in events]),start=np.array([e[1] for e in events]),end=np.array([e[2] for e in events]),startMs=np.array([e[4] for e in events]),endMs=np.array([e[5] for e in events]),visible=np.stack([e[3] for e in events]),group=np.array(groups))
def policies(lock):return ["uniform","uniform-cadence","prior08","visual-holdover","freeze",*P["models"]]
def run_one(cases,name,seed,lock):
    if name=="uniform-cadence":
        fixed=np.rint(np.linspace(0,63,13)).astype(np.int16)
        return dict(path=np.tile(fixed,(len(cases["age"]),1)))
    prior=load_prior(seed,"cpu")
    if name=="uniform":return run_controller(cases,"uniform")
    if name in ["prior08","visual-holdover","freeze"]:return run_controller(cases,name,prior=prior)
    rec=next(x for x in lock["choices"][name] if x["seed"]==seed);model=FilterNet(name);model.load_state_dict(torch.load(rec["path"],map_location="cpu",weights_only=True));model.eval()
    return run_controller(cases,name,model=model,riskGap=rec["threshold"])
def event_score(path,events):
    row=events["row"];ticks=path[row];visible=events["visible"][np.arange(len(row))[:,None],ticks];hit=visible.any(1);startMs=events.get("startMs",events["start"]*16);cost=np.where(hit,ticks[np.arange(len(row)),visible.argmax(1)]*16-startMs,300.)
    return cost,~hit
def summary_for(costs,misses,events):
    out={};mask=events["group"]>=0
    for key in ["all","clear","stripe","blackout","dropout","during","after"]:
        if key=="all":sel=mask
        elif key in ["clear","stripe","blackout","dropout"]:sel=np.array([x==key for x in events.get("kind",np.array([]))]) if "kind" in events else (events["group"]>=0)
        elif key=="during":sel=np.zeros(len(events["group"]),bool)
        else:sel=np.zeros(len(events["group"]),bool)
        if sel.any():out[key]=dict(n=int(sel.sum()),cost=float(costs[:,sel].mean()),miss=float(misses[:,sel].sum(1).mean()),pct=float(100*misses[:,sel].mean()))
    return out
def paired(base,other,costs,misses,events,draw):
    grp=events["group"];B=draw.shape[1];sel=np.ones(len(grp),bool);delta=costs[base][:,sel]-costs[other][:,sel];dm=misses[base][:,sel].astype(float)-misses[other][:,sel].astype(float);g=grp[sel];counts=np.bincount(g,minlength=B)[draw].sum(1);valid=counts>0
    def ci(x):
        sums=np.bincount(g,weights=x.mean(0),minlength=B);boot=sums[draw].sum(1)[valid]/counts[valid];return dict(diff=float(x.mean()),ci=np.percentile(boot,[2.5,97.5]).tolist())
    return dict(cost=ci(delta),missPct=ci(100*dm),recovered=float((misses[other][:,sel]&~misses[base][:,sel]).sum(1).mean()),added=float((misses[base][:,sel]&~misses[other][:,sel]).sum(1).mean()))
def evaluate(split,lock):
    seedData=[];baseData=[];eventData=[]
    for seed in P["seeds"]:
        if split=="test":d,c,e=synthetic_cases(seed)
        else:c,e=external_cases(seed)
        seedData.append(c);eventData.append(e);baseData.append(d if split=="test" else None)
    allNames=policies(lock);costs={};misses={};paths={};perSeed={};phase={}
    for name in allNames:
        ds=[];msk=[];per=[]
        for j,seed in enumerate(P["seeds"]):
            r=run_one(seedData[j],name,seed,lock);d,bad=event_score(r["path"],eventData[j]);ds.append(d);msk.append(bad);per.append(float(d.mean()));paths[f"{name}_{j}_path"]=r["path"].astype(np.int8);paths[f"{name}_{j}_cost"]=d;paths[f"{name}_{j}_miss"]=bad
        costs[name]=np.stack(ds);misses[name]=np.stack(msk);perSeed[name]=per
    events=dict(row=eventData[0]["row"],start=eventData[0]["start"],end=eventData[0]["end"],visible=eventData[0]["visible"],group=eventData[0]["group"])
    report={name:dict(all=dict(n=len(events["group"]),cost=float(costs[name].mean()),miss=float(misses[name].sum(1).mean()),pct=float(100*misses[name].mean()),seedCosts=perSeed[name]),p50=float(np.mean([np.percentile(x[~m],50) if (~m).any() else 300. for x,m in zip(costs[name],misses[name])])),p95=float(np.mean([np.percentile(x[~m],95) if (~m).any() else 300. for x,m in zip(costs[name],misses[name])]))) for name in allNames}
    groupIds=np.unique(events["group"]);B=len(groupIds);groupIndex=np.searchsorted(groupIds,events["group"]);draw=np.random.default_rng(9001).integers(B,size=(P["bootstrap"],B));selected=lock["best"]
    comparisons={name:paired(selected,name,costs,misses,events,draw) for name in allNames if name!=selected}
    archive={"events":events,**paths};outDir=Path("output");outDir.mkdir(exist_ok=True);np.savez_compressed(outDir/f"{split}.npz",**{**archive,**costs,**{k+"_miss":v for k,v in misses.items()}})
    result=dict(split=split,selected=selected,summary=report,paired=comparisons,paths=sum(len(x) for k,x in paths.items() if k.endswith("_path")),events=len(events["group"]),archiveSha=digest(outDir/f"{split}.npz"),sourceHashes=[digest(f"cache/{split}-{s}.npz") if split=="test" else digest(f"cache/external-{s}.npz") for s in P["seeds"]])
    jsave(outDir/f"{split}.json",result);print(split,selected,report[selected]["all"],comparisons.get("prior08"))
if __name__=="__main__":
    lock=rjson("lock.json");evaluate("test",lock);evaluate("external",lock)