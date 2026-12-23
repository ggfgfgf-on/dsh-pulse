from value import *
def execute(a,seed,k,frozen,learners,g5,guards):
    if k in ["uniform","ewma","vision","oldgate"]:return route(a,frozen,"gate" if k=="oldgate" else k,g5)
    if k=="uncertain0":return policy(clean(a),frozen,"uncertain",learners,0)
    return policy(clean(a),frozen,k,learners,guards[k]["guard"] if k!="dual" else 0)
def grade():
    for f,h in read("sealed.json")["hashes"].items():assert sha(f)==h,f
    guards=read("chosen.json")["settings"];rows=streams("test");a=load("test");n=len(a["at"]);seeds=P["seeds"]
    assert len(rows)==144 and len({r["speaker"] for b in rows for r in b["rows"]})==n==576
    assert all(sorted(r["mode"] for r in b["rows"])==[0,1,2,3] for b in rows)
    modes=a["mode"];ids=a["group"];masks=dict(all=ids>=0,linked=modes<2,independent=modes>=2,**{name:modes==i for i,name in enumerate(P["modes"])})
    keys=[*P["policies"],"uncertain0"];archive=dict(mode=modes,group=ids,lane=a["lane"]);scores={key:[] for key in keys};errs={k:[] for k in keys};p95={k:[] for k in keys};details={k:[] for k in keys[5:]}
    for seed in seeds:
        frozen=nets(seed);learners=load_nets(seed);g5=old(seed)
        for k in keys:
            r=execute(a,seed,k,frozen,learners,g5,guards);stats,d,miss=assess(a,r);tag=f"{k}_{seed}"
            archive[tag+"_path"]=r["path"].astype(np.uint8);archive[tag+"_cost"]=d;archive[tag+"_miss"]=miss
            scores[k].append(d);errs[k].append(miss);p95[k].append(stats["all"]["p50p95"][1])
            if k in details:
                intervene=r["first"]>=0;delta=scores["dual"][-1]-d;baseline=errs["dual"][-1]
                new=miss&~baseline;save=~miss&baseline
                details[k].append(dict(count=int(intervene.sum()),expected=float(r["expected"].sum()),saved=float(delta.sum()),added=int(new.sum()),recovered=int(save.sum()),
                    better=int((delta>1e-5).sum()),worse=int((delta< -1e-5).sum())))
                for what in ["first","delta","expected","base"]:archive[tag+"_"+what]=r[what]
        print("seed complete",seed,flush=True)
    rng=np.random.default_rng(95015);B=P["batchCount"];draw=rng.integers(0,B,(P["bootstrap"],B))
    summary={};ci={}
    for k in keys:
        x=np.array(scores[k]);f=np.array(errs[k],float);summary[k]={};ci[k]={}
        for key,mask in masks.items():
            summary[k][key]=dict(n=int(mask.sum()),cost=x[:,mask].mean().item(),miss=f[:,mask].sum(1).mean().item(),perSeed=x[:,mask].mean(1).tolist())
            ci[k][key]={}
            for axis,diff in [("cost",x-np.array(scores["dual"])),("missRate",f-np.array(errs["dual"],float))]:
                per=np.array([diff[:,mask&(ids==i)].mean() for i in range(B)]);pair=per[draw].mean(1)
                ci[k][key][axis]=dict(delta=per.mean().item(),ci=np.percentile(pair,[2.5,97.5]).tolist())
        summary[k]["p95"]=float(np.mean(p95[k]));print(k,round(summary[k]["all"]["cost"],3),round(summary[k]["all"]["miss"],2))
    np.savez_compressed("routes.npz",**archive)
    extra={k:{f:np.mean([t[f] for t in recs]).item() for f in recs[0]} for k,recs in details.items()}
    dump("results.json",dict(scores=summary,paired=ci,interventions=extra,seedDetails=details,frameCount=sum(len(b["frames"]) for b in rows),timing=a["timing"],
        censored=len(a["excluded"]),observable=int(a["hit"].any(1).sum()),routesHash=sha("routes.npz")))
if __name__=="__main__":grade()
