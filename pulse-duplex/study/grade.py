from validation import *
torch.set_num_threads(1);torch.manual_seed(810)
lock=json.loads(Path("locked.json").read_text());wins=lock["winners"]
for f,h in lock["files"].items():assert digest(f)==h,f
testset=make("test");env=genroll(testset);pack0=torch.tensor(dataset("test"));window=source_windows()
assert len(testset)==960
conditions=np.array([row["case"] for row in testset]);n=np.array([len(r["events"]) for r in testset])
flat={};agg={};costs={};winLoss={};winCounts=None;rows=[]
def avg(d):return {k:float(np.mean([x[k] for x in d])) for k in d[0] if d[0][k] is not None and not isinstance(d[0][k],dict)}
for name in ["fixed","ewma",*lock["selected"]]:
    metrics=[];c=[];w=[]
    for rec in lock["selected"].get(name,[{}]):
        ctl=restore(name,rec["path"]) if rec else name
        m,cost,miss,path=play(ctl,env,"cpu",details=True);aux=extra(ctl,pack0);v,r=replay(ctl,window)
        assert (np.diff(path,axis=1)<=8).all() and np.isfinite(cost).all()
        if winCounts is None:winCounts=r[:,1]
        assert np.array_equal(winCounts,r[:,1])
        key=name+"_"+str(rec.get("seed",0));flat[key+"_path"]=path.astype(np.int8);flat[key+"_cost"]=cost;flat[key+"_miss"]=miss;flat[key+"_window"]=r
        metrics.append(dict(meta=rec,measurement=m,window=v,extra=aux));c.append(cost);w.append(r[:,0])
    costs[name]=np.mean(c,axis=0);winLoss[name]=np.mean(w,axis=0)
    item=dict(name=name,measurement=avg([a["measurement"] for a in metrics]),window=avg([a["window"] for a in metrics]),extra=avg([a["extra"] for a in metrics]),
        bycase=avg([a["measurement"]["bycase"] for a in metrics]),seeds=metrics)
    agg[name]=item;print(name,round(item["measurement"]["score"],3),round(item["window"]["score"],3),flush=True)
    dump("output/progress.json",agg)

def paired(a,b):
    rng=np.random.default_rng(5534);values=np.zeros(2000)
    for i in range(len(NAMES)):
        ids=np.flatnonzero(conditions==i);draw=rng.choice(ids,(2000,len(ids)))
        values+=(costs[a]-costs[b])[draw].sum(1)/n[draw].sum(1)/len(NAMES)
    full=agg[a]["measurement"]["score"]-agg[b]["measurement"]["score"]
    entries=rng.integers(0,len(winCounts),(2000,len(winCounts)));x=(winLoss[a]-winLoss[b])[entries].sum(1)/winCounts[entries].sum(1)
    return dict(a=a,b=b,delta=full,ci=np.percentile(values,[2.5,97.5]).tolist(),windows=agg[a]["window"]["score"]-agg[b]["window"]["score"],winCI=np.percentile(x,[2.5,97.5]).tolist())
pairs=[("hybrid64","gru64"),(wins["main"],"fixed"),(wins["main"],"ewma")]
pairs+=[("hybrid64",m) for m in P["experiments"] if m not in ["gru64","hybrid64"]]
pairs+=[("dual1",m) for m in ["fixed","ewma","hybrid64-predict","hybrid64"]]+[("dual2",m) for m in ["fixed","ewma","dual1","hybrid64-predict","hybrid64"]]
contrasts=[paired(a,b) for a,b in pairs]
np.savez_compressed("output/paths.npz",cases=conditions,events=n,**flat)
dump("output/results.json",dict(winners=wins,events=int(n.sum()),windowSignals=int(winCounts.sum()),cases=NAMES,models=agg,contrasts=contrasts))
print("events",n.sum(),"window signals",winCounts.sum(),"done",flush=True)
