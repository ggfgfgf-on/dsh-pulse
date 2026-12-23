from policy import *
import time,gc
torch.set_num_threads(2);lock=read("locked.json");primary=lock["best"]
for f,h in lock["hashes"].items():assert sha(f)==h,f
def models(name):
    if name in ["uniform","pll"]:return [name]
    result=[]
    for c in lock["seedChoices"][name]:
        model=Vision(name);model.load_state_dict(torch.load(c["file"],weights_only=True,map_location="cpu"));result.append(model.eval())
    return result
def scoring(rows,tag):
    views=np.array([r["view"] for r in rows]);seq=np.array([r["group"] for r in rows]);s=sensor_data(rows);y=truth(rows);lane,on,hit=y
    groups=seq[lane];labels=views[lane];period=np.array([r["mode"] for r in rows])[lane];categories={"all":on>=0,**{k:labels==k for k in P["views"]},"shift":labels!="original",**{k:period==j for j,k in enumerate(P["period"])}}
    assert len(rows)==P[tag]["groups"]*4
    assert all(sum(groups==g)==4*sum((groups==g)&(labels=="original")) for g in set(groups))
    archive=dict(lane=lane,at=on,group=groups,view=labels,period=period,hit=hit);summary={};costs={};misses={}
    for name in ["uniform","pll",*P["architectures"]]:
        dd=[];ff=[];p50=[];p95=[];per=[]
        for j,model in enumerate(models(name)):
            result,path,d,bad=replay(s,y,views,model);key=f"{name}_{j}"
            archive[key+"_path"]=path.astype(np.int8);archive[key+"_delay"]=d;archive[key+"_miss"]=bad
            assert (path[:,0]==0).all() and (path[:,-1]==63).all() and np.all(np.isfinite(d))
            dd.append(d);ff.append(bad);per.append(float(d.mean()));p50.append(float(np.percentile(d[~bad],50)));p95.append(float(np.percentile(d[~bad],95)))
        costs[name]=np.stack(dd);misses[name]=np.stack(ff);m={}
        for k,b in categories.items():
            m[k]=dict(cost=float(costs[name][:,b].mean()),miss=float(misses[name][:,b].sum(1).mean()),pct=float(100*misses[name][:,b].mean()),events=int(b.sum()))
        m.update(p50=float(np.mean(p50)),p95=float(np.mean(p95)),seeds=per);summary[name]=m
        print(tag,name,round(m["all"]["cost"],3),round(m["all"]["pct"],2),flush=True)
    rng=np.random.default_rng(70108);n=P[tag]["groups"];indices=rng.integers(n,size=(P["bootstrap"],n))
    def paired(first,other,mask):
        g=groups[mask];count=np.bincount(g,minlength=n)[indices].sum(1);keep=count>0
        d=costs[first][:,mask]-costs[other][:,mask];mf=misses[first][:,mask];mb=misses[other][:,mask];both=~(mf|mb)
        def stat(x):
            bins=np.bincount(g,weights=x.mean(0),minlength=n);v=bins[indices].sum(1)[keep]/count[keep]
            return dict(diff=float(x.mean()),ci=np.percentile(v,[2.5,97.5]).tolist())
        return dict(cost=stat(d),missPct=stat(100*(mf.astype(float)-mb.astype(float))),recovered=float((~mf&mb).sum(1).mean()),added=float((mf&~mb).sum(1).mean()),bothMean=float(d[both].mean()) if both.any() else None)
    contrasts={}
    comparisons=[(primary,"pll"),(primary,"uniform"),(primary,"resnet-fixed"),("resnet","resnet-fixed"),("resnet-ltc","resnet"),("resnet-ltc-gdn","resnet-ltc"),("resnet-ltc-gdn-aux","resnet-ltc-gdn"),("multi","resnet"),("vit","resnet")]
    for first,other in comparisons:
        contrasts[first+" vs "+other]={k:paired(first,other,m) for k,m in categories.items()}
    f=f"output/{tag}.npz";np.savez_compressed(f,**archive)
    return dict(summary=summary,comparisons=contrasts,events=len(on),neverVisible=int((~hit.any(1)).sum()),sha=sha(f))
if __name__=="__main__":
    out=Path("output");out.mkdir(exist_ok=True)
    a=scoring(synth("test"),"test");dump(out/"synthetic.json",a);gc.collect()
    win,frames=external();b=scoring(win,"external");b["frames"]=frames
    b["passed"]=all(b["comparisons"][primary+" vs "+m]["all"]["cost"]["ci"][1]<0 for m in ("uniform","pll")) and b["summary"][primary]["all"]["miss"]<=b["summary"]["pll"]["all"]["miss"]
    dump(out/"windows.json",b);print("primary",primary,"external",b["passed"],frames,flush=True)
