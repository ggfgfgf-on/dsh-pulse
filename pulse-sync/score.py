from syncdata import *
import time
torch.set_num_threads(1)
lock=read("lock.json")
for f,h in lock["hashes"].items():assert sha(f)==h,f
a=load("test");n=len(a["at"]);ids=np.arange(n);groups=a["group"];clusters=np.unique(groups)
assert len(clusters)==25 and len(np.unique(np.column_stack((groups,a["lane"])),axis=0))==n
assert all(len(set(r["clip"] for r in g["rows"]))==2 for g in streams("test"))
experiments=["fixed","ewma","stream-rule","pre1","pre2",*P["experiments"]]
byid={};archives={};loss={};miss={};results={}
def avg(rows):
    def combine(values):
        if isinstance(values[0],dict):return {k:combine([v[k] for v in values]) for k in values[0]}
        return np.mean(np.asarray(values),axis=0).tolist()
    return combine(rows)
@torch.inference_mode()
def run():
    for name in experiments:
        sub=[];times=[];penalties=[];misses=[]
        for s in ([0] if name in experiments[:3] else P["seeds"]):
            rec=next((x for x in lock["choices"].get(name,[]) if x["seed"]==s),None)
            m=build(name,s,rec["path"] if rec else None).eval() if s else None
            start=time.perf_counter();out=roll(a,ids,name,m)
            stats=summary(out,a);t=out["route"];d=out["delay"];failed=~out["found"]
            assert (np.diff(t,axis=1)>=2).all() and (np.diff(t,axis=1)<=8).all() and (t[:,0]==0).all() and (t[:,-1]==63).all()
            assert d.min()>=0 and d.max()<=300
            stats["missBy"]={k:int(failed[a["mode"]==j].sum()) for j,k in enumerate(P["modes"])}
            if m is not None:
                x=torch.from_numpy(out["x"][:1].copy());v=m(x)[0];assert torch.isfinite(v).all()
                sample=[]
                for step in range(112):
                    t0=time.perf_counter_ns();m(x)
                    if step>=12:sample.append((time.perf_counter_ns()-t0)/1e6)
                times.append(pct(sample))
            tag=f"{name}_{s}";archives[tag+"_delay"]=d;archives[tag+"_route"]=t.astype(np.uint8);archives[tag+"_failed"]=failed
            penalties.append(d);misses.append(failed.astype(float));sub.append(stats)
        loss[name]=np.mean(penalties,axis=0);miss[name]=np.mean(misses,axis=0)
        results[name]=dict(mean=avg(sub),seeds=sub,forwardMs=avg(times) if times else None)
        print(name,round(float(loss[name].mean()),3),"miss",round(float(miss[name].sum()),3),flush=True)
run()
rng=np.random.default_rng(110420);take=rng.integers(0,len(clusters),(2000,len(clusters)))
weights=np.array([np.bincount(row,minlength=len(clusters)) for row in take])[:,np.searchsorted(clusters,groups)]
def contrast(x,y,mask):
    chosen=mask[None,:]*weights;chosen=chosen[chosen.sum(1)>0]
    d=x-y;tmp=np.sum(chosen*d,axis=1)/chosen.sum(1)
    return dict(delta=float(d[mask].mean()),ci=np.percentile(tmp,[2.5,97.5]).tolist())
pairs=[("dual2",k) for k in ["pre2","fixed","dual1","stream-rule","ewma","dual2-notoken","dual2-noaudio","dual2-visual"]]+[("dual1","pre1"),("dual1","fixed"),("stream-rule","fixed")]
masks={"all":np.ones(n,bool),**{k:a["mode"]==i for i,k in enumerate(P["modes"])}}
contrasts={x+" vs "+y:{tag:{"cost":contrast(loss[x],loss[y],mask),"missRate":contrast(miss[x],miss[y],mask)} for tag,mask in masks.items()} for x,y in pairs}
def describe(v):return dict(timing=v["timing"],events=len(v["at"]),excluded=v["excluded"],sizes=np.bincount(v["mode"]).tolist(),
    lead=[pct(v["lead"][v["mode"]==k]) for k in range(3)])
def alltimes():
    rows=[r for s in P["splits"] for b in streams(s) for r in b["rows"]]
    return dict(count=len(rows),ttft=pct([x["chunks"][0][0]-x["request"] for x in rows]),prefix=pct([x["action"]-x["request"] for x in rows]),completion=pct([x["done"]-x["request"] for x in rows]),
        remaining=pct([x["done"]-x["action"] for x in rows]),chunks=sum(len(x["chunks"]) for x in rows),clipCount=len(set(x["clip"] for x in rows)))
np.savez_compressed("routes.npz",**archives,group=groups,mode=a["mode"],lane=a["lane"])
dump("results.json",dict(scope="13 samples per 64 ticks. Metrics cost in ms includes 300 ms penalty per miss. Not click latency. CI conditional on recorded speakers/seeds.",all=alltimes(),splits={s:describe(load(s)) for s in P["splits"]},results=results,contrasts=contrasts,routeSha=sha("routes.npz")))
