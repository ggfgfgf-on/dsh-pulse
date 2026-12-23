from value import *
import hashlib
def audit():
    for f,h in read("sealed.json")["hashes"].items():assert sha(f)==h,f
    r=read("results.json");assert sha("routes.npz")==r["routesHash"]
    arch=np.load("routes.npz");src={b["group"]:b for b in streams("test")};truth=[]
    for i,lane in zip(arch["group"],arch["lane"]):
        b=src[int(i)];ev=b["rows"][int(lane)];s=ev.get("B",1e6);end=ev.get("E",1024);scores=[]
        for tick in range(64):
            wall=tick*16.;taken=next((f for f in reversed(b["frames"]) if f[1]<=wall),None);value=300.
            if taken and taken[0]>=s and wall<end and base64.b64decode(taken[2])[17*lane+16]==1:value=wall-s
            scores.append(value)
        truth.append(scores)
    checks=0;tests={} ;n=0
    for k,summary in r["scores"].items():
        pool=[];miss=[]
        for s in P["seeds"]:
            tag=f"{k}_{s}";path=arch[tag+"_path"].astype(int);gaps=np.diff(path)
            assert path.shape==(576,13) and (path[:,0]==0).all() and (path[:,-1]==63).all() and ((gaps>=2)&(gaps<=8)).all()
            if k in r["interventions"]:
                change=gaps-arch[tag+"_base"];assert np.all((change!=0).sum(1)<=1)
                assert np.array_equal(change.sum(1),arch[tag+"_delta"])
                if k=="residual":assert np.abs(change).max()<=1
                for j,a in enumerate(arch[tag+"_first"]):
                    before=a+1 if a>=0 else 13
                    assert np.array_equal(path[j,:before],arch[f"dual_{s}_path"][j,:before])
            d=np.array([next((row[t] for t in rr if row[t]<300),300.) for row,rr in zip(truth,path)])
            assert np.allclose(d,arch[tag+"_cost"]) and np.array_equal(d==300,arch[tag+"_miss"])
            checks+=len(d);pool.append(d);miss.append(d==300)
        assert abs(np.mean(pool)-summary["all"]["cost"])<1e-6 and abs(np.sum(miss)/3-summary["all"]["miss"])<1e-6
        u=r["paired"][k];tests[k]=dict(better=u["all"]["cost"]["ci"][1]<0,independent=u["independent"]["cost"]["ci"][1]<0,
            linkedGuardrail=u["linked"]["cost"]["ci"][1]<=5,missOK=summary["all"]["miss"]<=r["scores"]["dual"]["all"]["miss"])
    for s in P["seeds"]:
        f=read(f"fit/{s}/train.json");assert len(f["runs"])==6 and all(len(z["trainLoss"])==48 for z in f["runs"])
        n+=f["branches"]
    result=dict(paths=checks,trainingBranches=n,models=18,tests=tests,passPrimary=all(tests["uncertain"].values()))
    print(json.dumps(result));dump("audit.json",result)
if __name__=="__main__":audit()
