from clock import *
import gzip,hashlib,base64,time
torch.set_num_threads(1);cfg=read("locked.json");res=read("results.json")
for path,h in cfg["hashes"].items():assert sha(path)==h
assert sha("paths.npz")==res["pathHash"]
files=read("data/info.json");used=set(read("previous_ids.json"));count=len(used);segments={};sp=[]
for split in ("train","val","test"):
    batches0=batches(split);assert len(batches0)==P[split];segments[split]=0
    for b in batches0:
        for lane,r in enumerate(b["rows"]):
            assert r["speaker"] not in used;used.add(r["speaker"])
            assert r["vad"]<=r["request"]<=r["chunks"][0][0]<=r["action"]<=r["done"]
            segments[split]+=sum(s<=1008 for s,e in r["events"])
            sp.append([r["chunks"][0][0]-r["request"],r["action"]-r["request"],r["done"]-r["request"]])
assert len(used)-count==608
gridtruth=[];obs=[];archive=np.load("paths.npz")
for b in batches("test"):
    for lane,r in enumerate(b["rows"]):
        lookup=[];ix=-1
        for dt in range(0,1009,16):
            while ix+1<len(b["frames"]) and b["frames"][ix+1][1]<=dt:ix+=1
            found=-1
            if ix>=0:
                start,done,b64=b["frames"][ix]
                if base64.b64decode(b64)[17*lane+16]==1:
                    found=next((k for k,(lo,hi) in enumerate(r["events"]) if lo<=start and dt<hi),-1)
            lookup.append(found)
        gridtruth.append(([s for s,e in r["events"] if s<=1008],lookup))
        obs.append(r["mode"])
checks=0
for k in P["methods"]:
    means=[]
    for seed in P["seedList"]:
        tag=f"{k}_{seed}";route0=archive[tag+"_path"].astype(int);d=[]
        assert route0.shape==(240,13) and np.all((np.diff(route0)>=2)&(np.diff(route0)<=8)) and np.all(route0[:,0]==0) and np.all(route0[:,-1]==63)
        for times,(events,lookup) in zip(route0,gridtruth):
            first={}
            for tick in times:
                e=lookup[tick]
                if e!=-1:first.setdefault(e,tick*16)
            d.extend([first[j]-s if j in first else 300 for j,s in enumerate(events)])
        assert len(d)==res["events"] and np.allclose(archive[tag+"_d"],d) and np.array_equal(archive[tag+"_m"],np.array(d)==300)
        means.append(np.mean(d));checks+=len(route0)
    assert abs(np.mean(means)-res["summary"][k]["all"]["cost"])<1e-6
x,events,meta=load("test");allTimings={};forecastErrors=[]
for seed in P["seedList"]:
    net=Forecaster();net.load_state_dict(torch.load(cfg["choices"][str(seed)]["residual"],weights_only=True,map_location="cpu"));net.eval()
    states=route(x,"uniform");z=torch.tensor(states["x"]);p=states["path"][:,:-1]
    with torch.no_grad():
        y=net(z);future=np.minimum(63,p[...,None]+np.arange(1,17));v=np.stack([np.sin(2*np.pi*phase(x["visual"])),np.cos(2*np.pi*phase(x["visual"]))],2)
        # Compare future phase to carry-forward ONLY at common fixed paths and horizons.
        src=np.arange(len(p))[:,None];before=v[src,p];item={}
        for lead in [1,4,8,16]:
            mask=p+lead<64;tar=v[src,future[...,lead-1]];estimate=y[1][:,:,lead-1].numpy()
            def err(pred):
                d=(np.arctan2(pred[...,0],pred[...,1])-np.arctan2(tar[...,0],tar[...,1]))/(2*np.pi)
                return float(np.abs((d[mask]+.5)%1-.5).mean())
            item[lead]=dict(network=err(estimate),hold=err(before))
        forecastErrors.append(item)
        if seed==17:
            for key,m,u in [("forecast",net,z[:1]),("dual",frozen(17),torch.zeros(1,12,44))]:
                costs=[]
                for q in range(260):
                    start=time.perf_counter_ns();m(u);end=time.perf_counter_ns()
                    if q>=40:costs.append((end-start)/1e6)
                allTimings[key]=np.percentile(costs,[50,95]).tolist()
            stats=[];example=initialize(1);m=np.array([0]);u=np.array([8])
            for i in range(660):
                t0=time.perf_counter_ns();p0=advance(x,m,u,m,1,example)[2];disc(nextgap(p0,np.array([5.]),22),legal(u,1));t1=time.perf_counter_ns()
                if i>=40:stats.append((t1-t0)/1e6)
            allTimings["pll_numpy_step"]=np.percentile(stats,[50,95]).tolist()
summary=dict(verifiedPaths=checks,scoredEvents=len(d)*checks//len(route0),segments=segments,ms=allTimings,phaseCycles=forecastErrors,newIDs=len(sp),sse=np.percentile(sp,[50,95],0).tolist(),snapshots=len(cfg["checks"]))
dump("verification.json",summary);print(json.dumps(summary)[:900])
