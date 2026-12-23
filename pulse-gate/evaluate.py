from gate import *
import time
seal=read("sealed.json")
for f,h in seal["sha"].items():assert sha(f)==h,f
test=streams("test");a=load("test");ids=a["group"];modes=a["mode"];fit=read("run/fitted.json")
clips=[r["clip"] for b in test for r in b["rows"]];assert len(set(clips))==320
assert all(s.split("_")[1]=="lucas" and int(s.split("_")[2][:-4])>=5 for s in clips)
assert not set(clips)&{r["clip"] for s in ["train","validation"] for b in streams(s) for r in b["rows"]}
assert len(test)==80 and all(sorted(b["mode"] for b in g["rows"])==[0,1,2,3] for g in test)
report={};archive={};by={};predictions={}
masks={"all":ids>=0,"linked":modes<2,"independent":modes>=2,**{k:modes==i for i,k in enumerate(P["modes"])}}
for mode in P["methods"]:
    rows=[];delays=[];misses=[];weights=[];times=[];risks=[]
    for rec in fit["selected"]:
        seed=rec["seed"];models=nets(seed);net=Gate().eval();net.load_state_dict(torch.load(rec["path"],weights_only=True,map_location="cpu"))
        r=route(a,models,mode,net);t=r["path"];assert t.shape==(320,13) and np.all(np.diff(t,axis=1)>=2) and np.all(np.diff(t,axis=1)<=8)
        s,d,m=assess(a,r);rows.append(s);delays.append(d);misses.append(m);weights.append(r["weights"]);risks.append(r["risk"])
        tag=mode+"_"+str(seed);archive[tag+"_path"]=t.astype(np.int8);archive[tag+"_delay"]=d;archive[tag+"_miss"]=m
        if mode=="gate":
            archive[tag+"_w"]=r["weights"];archive[tag+"_risk"]=r["risk"]
            with torch.inference_mode():
                x=torch.from_numpy(r["x"][:1]);sx=torch.from_numpy(inputs(a,np.arange(1),np.array([0]),np.array([0]),0,"dual"));sx=sx[:,None,:].repeat(1,12,1);v=sx.clone();v[...,:10]=0;v[...,26:34]=0
                for j in range(132):
                    t0=time.perf_counter_ns();models[0](sx);models[1](v);t1=time.perf_counter_ns();net(x);t2=time.perf_counter_ns()
                    if j>=12:times.append([(t2-t1)/1e6,(t2-t0)/1e6])
    loss=np.mean(delays,axis=0);miss=np.mean(misses,axis=0);by[mode]=(loss,miss)
    summary={}
    for key,mask in masks.items():
        summary[key]=dict(events=int(mask.sum()),cost=float(loss[mask].mean()),miss=float(miss[mask].sum()),perSeed=[r[key]["cost"] for r in rows],p95=float(np.mean([r[key]["p50p95"][1] for r in rows])))
    report[mode]=summary;print(mode,[(k,round(s["cost"],3),round(s["miss"],2)) for k,s in summary.items()],flush=True)
    if mode=="gate":
        meta={k:dict(meanExpertWeight=np.asarray(weights)[:,mask].mean((0,1,2)).tolist(),meanRisk=float(np.asarray(risks)[:,mask].mean())) for k,mask in masks.items()}
        latency=np.percentile(times,[50,95],axis=0).tolist()
rng=np.random.default_rng(415);groups=np.unique(ids);draw=rng.integers(0,len(groups),size=(P["bootstrap"],len(groups)))
def paired(base):
    out={}
    for name,mask in masks.items():
        metrics=[]
        for values,ref in zip(by["gate"],by[base]):
            contrast=values-ref
            per=np.array([contrast[mask&(ids==i)].mean() for i in groups]);sim=per[draw].mean(1)
            metrics.append(dict(delta=float(per.mean()),interval=np.percentile(sim,[2.5,97.5]).tolist()))
        out[name]=dict(cost=metrics[0],missRate=metrics[1])
    return out
tests={k:paired(k) for k in P["methods"] if k!="gate"}
np.savez_compressed("routes.npz",**archive,group=ids,mode=modes,lane=a["lane"])
dump("results.json",dict(report=report,paired=tests,gate=meta,latency=latency,frames=sum(len(b["frames"]) for b in test),
    timing=a["timing"],censored=a["excluded"],available=int(a["hit"].any(1).sum()),routeSha=sha("routes.npz")))
