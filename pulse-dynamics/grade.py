from clock import *
import time
torch.set_num_threads(2);lock=read("locked.json")
for f,h in lock["hashes"].items():assert sha(f)==h,f
x,ev,meta=load("test");target=flatten(ev);lane,at,cover=target
group=np.array([m["group"] for m in meta])[lane];mode=np.array([m["mode"] for m in meta])[lane]
when=np.array([m["change"] for m in meta])[lane];change=(mode==1)&(at>=when)
masks={"all":np.ones(len(at),bool),**{k:mode==i for i,k in enumerate(P["modes"])},"before":(mode==1)&(at<when),"after":change,"variable":mode!=0,"late":at>=512}
seeds=P["seedList"];summary={};archive=dict(at=at,lane=lane,mode=mode,group=group,when=when);losses={};errors={}
checks=0
for k in P["methods"]:
    costs=[];misses=[];seedscores=[];p95=[];p50=[];offsets=[]
    for s in seeds:
        base=frozen(s);net=Forecaster();choice=lock["choices"][str(s)]["world" if k=="world" else "residual"]
        net.load_state_dict(torch.load(choice,map_location="cpu",weights_only=True));net.eval()
        margin=lock["calibration"]["nominal" if k=="nominal" else "pll"]["margin"]
        r=route(x,k,margin,net,seed=s,baseNet=base);path=r["path"];d,bad=measure(path,target);checks+=len(path)
        assert (path[:,0]==0).all() and (path[:,-1]==63).all() and np.all((np.diff(path)>=2)&(np.diff(path)<=8))
        if k in ("residual","once"):assert np.max(abs(r["delta"]))<=1
        if k=="once":assert np.all((r["delta"]!=0).sum(1)<=1)
        costs.append(d);misses.append(bad);seedscores.append(float(d.mean()));p50.append(float(np.percentile(d[~bad],50)));p95.append(float(np.percentile(d[~bad],95)))
        tag=f"{k}_{s}";archive[tag+"_path"]=path.astype(np.int8);archive[tag+"_d"]=d;archive[tag+"_m"]=bad;archive[tag+"_delta"]=r["delta"]
        offsets.append(float((r["delta"]!=0).sum(1).mean()))
    losses[k]=np.array(costs);errors[k]=np.array(misses)
    entry=dict(conditionalP50=float(np.mean(p50)),conditionalP95=float(np.mean(p95)),seedCosts=seedscores,meanChanges=float(np.mean(offsets)))
    for key,mask in masks.items():
        z=losses[k][:,mask];f=errors[k][:,mask]
        entry[key]=dict(events=int(mask.sum()),cost=float(z.mean()),miss=float(f.sum(1).mean()),missPct=float(100*f.mean()))
    summary[k]=entry;print(k,entry["all"],entry["after"]["cost"],flush=True)
rng=np.random.default_rng(705321);B=P["test"];unique=np.unique(group);assert len(unique)==B
draw=rng.integers(0,B,(P["bootstrap"],B));pairs={}
def contrast(k,z,mask):
    m0=errors[z][:,mask];m1=errors[k][:,mask];d0=losses[z][:,mask];d1=losses[k][:,mask];joint=~(m0|m1);d=d1-d0
    c=group[mask];n=np.array([(c==g).sum() for g in unique]);den=n[draw].sum(1);assert (den>0).all()
    def stats(arr):
        nums=np.array([arr[:,c==g].sum()/len(seeds) for g in unique]);ci=np.percentile(nums[draw].sum(1)/den,[2.5,97.5]);return dict(diff=float(arr.mean()),ci=ci.tolist())
    return dict(cost=stats(d),missPct=stats(100*(m1.astype(float)-m0)),both=float(joint.sum()/3),bothDiff=float(d[joint].mean()),
        bothMedian=float(np.median(d[joint])),added=float((~m0&m1).sum()/3),recovered=float((m0&~m1).sum()/3),
        penalty={str(p):float((np.where(m1,p,d1)-np.where(m0,p,d0)).mean()) for p in (100,150,200,300,500)})
for k,z in [("residual","fixedStep"),("residual","pll"),("pll","fixedStep"),("pll","nominal"),("world","pll"),("once","pll"),("residual","once"),("fixedStep","dual")]:
    pairs[k+" vs "+z]={m:contrast(k,z,mask) for m,mask in masks.items()}
accepted=all(pairs["residual vs "+k]["all"]["cost"]["ci"][1]<0 for k in ("fixedStep","pll")) and summary["residual"]["all"]["miss"]<=summary["pll"]["all"]["miss"]
np.savez_compressed("paths.npz",**archive)
dump("results.json",dict(summary=summary,comparisons=pairs,accepted=bool(accepted),events=len(lane),notVisible=int((~cover.any(1)).sum()),paths=checks,pathHash=sha("paths.npz")))
