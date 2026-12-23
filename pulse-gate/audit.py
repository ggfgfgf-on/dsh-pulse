from gate import *
import base64
for f,h in read("sealed.json")["sha"].items():assert sha(f)==h,f
r=read("results.json");assert sha("routes.npz")==r["routeSha"]
data=np.load("routes.npz");frames={b["group"]:b for b in streams("test")};lookup=[]
for group,lane in zip(data["group"],data["lane"]):
    b=frames[group];row=b["rows"][lane];begin=row.get("B",1e6);end=row.get("E",1024);v=[]
    for k in range(64):
        avail=[x for x in b["frames"] if x[1]<=k*16];score=300
        if avail:
            at,done,raw=avail[-1]
            if at>=begin and k*16<end and base64.b64decode(raw)[int(lane)*17+16]==1:score=k*16-begin
        v.append(score)
    lookup.append(v)
checked=0;costs={}
for mode in P["methods"]:
    seeds=[]
    for seed in P["seeds"]:
        prefix=mode+"_"+str(seed);times=data[prefix+"_path"].astype(int)
        assert times.shape==(320,13) and (times[:,0]==0).all() and (times[:,-1]==63).all()
        assert np.all(np.diff(times)>=2) and np.all(np.diff(times)<=8)
        scores=np.array([next((v[t] for t in path if v[t]!=300),300.) for v,path in zip(lookup,times)])
        assert np.allclose(scores,data[prefix+"_delay"]) and np.array_equal(scores==300,data[prefix+"_miss"])
        checked+=len(times);seeds.append(scores)
    x=np.mean(seeds,axis=0);costs[mode]=x
    for i,label in enumerate(P["modes"]):assert abs(float(x[data["mode"]==i].mean())-r["report"][mode][label]["cost"])<1e-6
    assert abs(x.mean()-r["report"][mode]["all"]["cost"])<1e-6
assert checked==6720
x=costs["gate"]-costs["dual"];c=r["paired"]["dual"]
assert abs(x.mean()-c["all"]["cost"]["delta"])<1e-6
log=dict(recomputed=checked,groups=len(frames),clips=len(set(row["clip"] for b in frames.values() for row in b["rows"])),
    allBetter=c["all"]["cost"]["interval"][1]<0,independentBetter=c["independent"]["cost"]["interval"][1]<0,
    linkedNoninferiority=c["linked"]["cost"]["interval"][1]<=5)
dump("audit.json",log);print(log)
