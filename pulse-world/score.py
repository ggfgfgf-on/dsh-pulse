from world import *
from scipy.stats import rankdata
from collections import Counter
def check_lock():
    lock=read("lock.json")
    for f,h in lock["hashes"].items():assert sha(f)==h,f
    return lock
def metrics(p,truth):
    if len(p)==0:return None
    y=truth.astype(float);n=truth.sum();a=None
    if 0<n<len(p):a=float((rankdata(p)[truth].sum()-n*(n+1)/2)/n/(len(y)-n))
    ece=0.;summary=[]
    for j in range(10):
        sel=np.minimum((p*10).astype(int),9)==j
        if not sel.any():continue
        bias=float(p[sel].mean()-y[sel].mean());ece+=abs(bias)*float(sel.mean())
        summary.append(dict(n=int(sel.sum()),risk=float(p[sel].mean()),actual=float(y[sel].mean())))
    return dict(auc=a,observed=float(y.mean()),predicted=float(p.mean()),brier=float(np.mean((p-y)**2)),ece=ece,bins=summary)
def diag_by_duration(d,probes,duration):
    t=probes[0]["path"];i=np.arange(len(t))[:,None];age=d["age"][i,t];ts=t*16-age;valid=age>=0
    start=d["on"][:,None];end=start+16*duration;eligible=d["duration"]==duration
    covered=d["mask"][i,t]&valid;first=(ts>=end)&valid;firstAfter=first&(first.cumsum(1)==1)
    pre=(ts<start)&valid;prelast=pre&(pre[:,::-1].cumsum(1)[:,::-1]==1)
    error=np.stack([circ(z["phase"],d["phase"][i,t]) for z in probes]);rate=np.stack([1000*abs(z["rate"]-1/d["period"][i,t]) for z in probes])
    unc=np.stack([z["risk"] for z in probes]);out={}
    for name,mask in [("during",covered),("visible",valid&~covered),("pre",prelast),("first",firstAfter)]:
        sel=mask&eligible[:,None]
        if not sel.any():continue
        out[name]=dict(n=int(sel.sum()),phase=float(error[:,sel].mean()),hz=float(rate[:,sel].mean()),large=float((error[:,sel]>.125).mean()),
          risk=float(unc[:,sel].mean()),p90=float(np.percentile(error[:,sel],90)))
    if duration:
        # Reacquisition within a common 192ms window. Use decision time, not capture timestamp.
        wait=t*16-end;within=first&(wait>=0)&(wait<=192)&eligible[:,None]
        good=within[None]&(error<=.125);success=good.any(-1)[:,eligible];index=good.argmax(-1)
        values=np.take_along_axis(wait[None],index[:,:,None],axis=2).squeeze(-1)[:,eligible]
        out["recovery"]=dict(n=int(eligible.sum()),within192=float(success.mean()),meanCap192=float(np.where(success,values,192).mean()),
             medianSuccess=float(np.median(values[success])) if success.any() else None)
    return out
def event_masks(d):
    lane=d["lane"];start=d["start"];on=d["on"][lane];duration=d["duration"][lane];end=on+16*duration
    out={"all":lane>=0,"occludedRuns":duration>0,"during":(start>=on)&(start<end),"after":(start>=end)&(duration>0)}
    out.update({str(k*16):duration==k for k in MASKS})
    out.update({s:d["mode"][lane]==i for i,s in enumerate(P["cadences"])})
    for k in MASKS[1:]:
        out[f"during-{k*16}"]=out["during"]&(duration==k)
        out[f"firstPost-{k*16}"]=out["after"]&(duration==k)&(start-end<256)
    return out
def horizons(d,probes):
    out={};t=probes[0]["path"];idx=np.arange(len(t))[:,None];valid=d["age"][idx,t]>=0
    for j,x in enumerate(H):
        end=t+x;mask=(end<T)&valid;actual=d["phase"][idx,np.minimum(end,T-1)]
        diffs=np.stack([circ(p["forecast"][:,:,j],actual) for p in probes]);out[str(x*16)]=float(diffs[:,mask].mean())
    return out
def compare(costs,errors,base,ref,sel,cluster,draw):
    c=cluster[sel];count=np.bincount(c,minlength=draw.shape[1])[draw].sum(1);nz=count>0
    if not nz.any():return None
    def paired(arr):
        sums=np.bincount(c,weights=arr.mean(0),minlength=draw.shape[1]);boot=sums[draw].sum(1)[nz]/count[nz]
        return dict(diff=float(arr.mean()),ci=np.percentile(boot,[2.5,97.5]).tolist())
    x=costs[base][:,sel];y=costs[ref][:,sel];a=errors[base][:,sel];b=errors[ref][:,sel];joint=~(a|b)
    return dict(cost=paired(x-y),missPct=paired(100*(a.astype(float)-b)),
        added=float((a&~b).sum(1).mean()),recovered=float((~a&b).sum(1).mean()),bothMean=float((x-y)[joint].mean()) if joint.any() else None)
def evaluate(split,lock):
    best=lock["best"];names=["uniform","prior08","persist","holdover",*P["models"],"no-risk"]
    data=[load(split,s) for s in P["seeds"]];d=data[0];masks=event_masks(d);views=observations(d);cluster=d["group"][d["lane"]]
    for row in data[1:]:
        assert all(np.array_equal(row[k],d[k]) for k in ["phase","period","visible","mask","start","lane","group"])
    saved={k:d[k] for k in ["phase","period","age","group","layout","duration","on","start","end","mask","visible","lane","mode"]}
    baselines=[backbone(s,"cpu") for s in P["seeds"]];results={};costs={};errors={};phase={};total=0
    for name in names:
        dd=[];ff=[];probes=[];tails=[];early=[]
        for j,(part,prior) in enumerate(zip(data,baselines)):
            key=best if name=="no-risk" else name;net=load_net(lock["choices"][key][j]["path"],key) if key in P["models"] else None
            arguments=dict(kind=key,net=net,prior=prior,confidence=name!="no-risk");obs=observations(part)
            r=run_policy(obs,**arguments);x,bad=scores(part,r["path"]);total+=len(r["path"])
            tag=f"{name}_{j}";saved[tag+"_path"]=r["path"].astype(np.int8);saved[tag+"_cost"]=x;saved[tag+"_miss"]=bad
            dd.append(x);ff.append(bad);tails.append(np.percentile(x[~bad],95));early.append(np.percentile(x[~bad],50))
            if name!="uniform":
                p=run_policy(obs,probe=fixed_grid(),**arguments);probes.append(p)
                for field in ["phase","risk","rate"]:saved[tag+"_"+field]=p[field].astype(np.float32)
        costs[name]=np.stack(dd);errors[name]=np.stack(ff)
        result=dict(hitP50=float(np.mean(early)),hitP95=float(np.mean(tails)),seedCosts=costs[name].mean(1).tolist())
        for k,sel in masks.items():
            if sel.any():result[k]=dict(n=int(sel.sum()),cost=float(costs[name][:,sel].mean()),miss=float(errors[name][:,sel].sum(1).mean()),pct=float(100*errors[name][:,sel].mean()))
        results[name]=result;print(split,name,round(result["all"]["cost"],2),round(result["all"]["pct"],2),flush=True)
        if name!="uniform":
            phase[name]={str(dur*16):diag_by_duration(d,probes,dur) for dur in MASKS};phase[name]["horizons"]=horizons(d,probes)
            if name in (best,"no-risk"):
                t=probes[0]["path"];i=np.arange(len(t))[:,None];valid=d["age"][i,t]>=0
                delta=np.stack([circ(p["phase"],d["phase"][i,t]) for p in probes]);risk=np.stack([p["risk"] for p in probes]);cal={}
                for label,sel in [("all",valid),("masked",valid&d["mask"][i,t]),("clear",valid&~d["mask"][i,t])]:
                    prob=risk[:,sel].flatten();failure=delta[:,sel].flatten()>.125;cal[label]=metrics(prob,failure)
                phase[name]["calibration"]=cal
    B=len(np.unique(cluster));draw=np.random.default_rng(1918).integers(0,B,(P["bootstrap"],B));tests={}
    for ref in names:
        if ref==best:continue
        tests[ref]={k:compare(costs,errors,best,ref,s,cluster,draw) for k,s in masks.items() if s.any()}
    accepted=all(tests[k]["all"]["cost"]["ci"][1]<0 for k in ("uniform","prior08"))
    destination=Path("output")/f"{split}.npz";destination.parent.mkdir(exist_ok=True);np.savez_compressed(destination,**saved)
    dump(destination.with_suffix(".json"),dict(selected=best,passed=bool(accepted),paths=total,events=len(cluster),unobservable=int((~d["visible"].any(1)).sum()),
         clusters=B,rawFrames=int(d["frames"]),archiveSha=sha(destination),summary=results,phase=phase,paired=tests))
if __name__=="__main__":
    cfg=check_lock()
    for part in ("test","external"):evaluate(part,cfg)
