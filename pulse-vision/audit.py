from policy import *
import time
torch.set_num_threads(1);torch.manual_seed(88003)
cfg=read("locked.json")
for f,h in cfg["hashes"].items():assert sha(f)==h,f
def audit(data,rows,report):
    assert sha(data)==report["sha"];saved=np.load(data,allow_pickle=False)
    measured=0;rechecked=0
    for name,item in report["summary"].items():
        by=[]
        for i,seedScore in enumerate(item["seeds"]):
            key=name+"_"+str(i);traj=saved[key+"_path"].astype(int);assert traj.shape==(len(rows),13)
            assert np.all(np.diff(traj)>=2) and np.all(np.diff(traj)<=8) and (traj[:,0]==0).all() and (traj[:,-1]==63).all()
            delays=[]
            for t,r in zip(traj,rows):
                for s,e,is_visible in r["events"]:
                    if s>1008:continue
                    first=next((tick*16-s for tick in t if is_visible[tick]),300.)
                    assert first==300 or 0<=first<e-s;delays.append(first)
            assert np.allclose(delays,saved[key+"_delay"]) and np.array_equal(np.array(delays)==300,saved[key+"_miss"])
            assert abs(float(np.mean(delays))-seedScore)<1e-6
            by.append(seedScore);measured+=len(traj);rechecked+=len(delays)
        assert abs(np.mean(by)-item["all"]["cost"])<1e-6
    return dict(routes=measured,scores=rechecked)
def timing(rows):
    times={};seq=np.stack([r["rgb"][np.linspace(0,63,12).astype(int)] for r in rows[:5]])
    x=torch.from_numpy(seq);tm=torch.full((5,12,2),.5)
    with torch.inference_mode():
        for name in P["architectures"]:
            model=Vision(name).eval();f=cfg["seedChoices"][name][0]["file"];model.load_state_dict(torch.load(f,map_location="cpu",weights_only=True))
            original=model(x,tm)[0];cut=x.clone();cut[:,7:]=0;cut[1:]=0;post=model(cut,tm)[0]
            assert torch.allclose(original[0,:7],post[0,:7],atol=1e-5)
            lat=[];code=model.encode(x[:1,:11])
            for n in range(130):
                t=time.perf_counter_ns();z=model.encode(x[:1,11:]);y=model.heads(torch.cat((code,z),1),tm[:1]);dt=(time.perf_counter_ns()-t)/1e6
                if n>=20:lat.append(dt)
            assert torch.allclose(y[0],original[:1],atol=2e-5)
            times[name]=np.percentile(lat,[50,95]).tolist()
    return times
def validate():
    full=0;maximum=0
    for name,selected in cfg["seedChoices"].items():
        for record in selected:
            hist=read(f"runs/{name}-{record['seed']}/curve.json")["history"];full+=sum(e["steps"] for e in hist)
            snap=min([x for x in hist if "val" in x],key=lambda x:x["val"]["all"]["cost"]);assert snap["path"]==record["file"]
            assert all(np.isfinite(x["train"]).all() for x in hist)
    assert full==4032;return full
if __name__=="__main__":
    held=read("output/synthetic.json");actual=read("output/windows.json");evidence=dict(trainingUpdates=validate())
    evidence["synthetic"]=audit("output/test.npz",synth("test"),held)
    windows,native=external();assert native==actual["frames"];evidence["windows"]=audit("output/external.npz",windows,actual)
    evidence["cpu"]=timing(windows)
    dump("output/audit.json",evidence);print(json.dumps(evidence))
