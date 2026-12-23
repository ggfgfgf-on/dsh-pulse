"""Frozen-model audit and post-hoc sensitivity diagnostics. No training or model selection."""
from validation import *
torch.set_num_threads(1)
meta=json.loads(Path("locked.json").read_text());report=json.loads(Path("output/results.json").read_text())
for f,h in meta["files"].items():assert digest(f)==h,f
data=np.load("output/paths.npz");raw=make("test");counts=np.array([len(r["events"]) for r in raw]);cases=data["cases"];assert np.array_equal(counts,data["events"])
assert np.array_equal(cases,[r["case"] for r in raw])
def avg(rows):
    return {k:sum(x[k] for x in rows)/len(rows) for k in rows[0]}
costs={};trials=0
for name,item in report["models"].items():
    sims=[];ws=[]
    for z in item["seeds"]:
        key=name+"_"+str(z["meta"].get("seed",0));route=data[key+"_path"];W=data[key+"_window"]
        assert np.all((np.diff(route)>=2)&(np.diff(route)<=8)) and route.shape==(960,13)
        assert (route[:,0]==0).all() and (route[:,-1]==63).all()
        loss=[];mistakes=[]
        for r,times in zip(raw,route):
            total=0;misses=0
            for s,e in r["events"]:
                a=next((16*(t-s)+r["work"][t] for t in times if t>=s),300)
                if a>=16*(e-s):a=300;misses+=1
                total+=a
            loss.append(total);mistakes.append(misses)
        assert np.array_equal(data[key+"_cost"],loss) and np.array_equal(data[key+"_miss"],mistakes)
        loss=np.array(loss);sims.append(loss);ws.append(W)
        assert abs(W[:,0].sum()/W[:,1].sum()-z["window"]["score"])<1e-6
        trials+=len(raw)
    costs[name]=np.mean(sims,0)
    check=np.mean([costs[name][cases==i].sum()/counts[cases==i].sum() for i in range(4)])
    assert abs(check-item["measurement"]["score"])<1e-6
rows=make("test");new=[];rng=np.random.default_rng(164009)
for r in rows:
    # Shift all cues, features, work and ground truth together; no circular wrap.
    d=int(rng.integers(-12,13));idx=np.arange(64)-d;valid=(idx>=0)&(idx<64)
    ev=[(s+d,e+d) for s,e in r["events"] if 0<s+d<64 and e+d<=64]
    if not ev:continue
    u={**r,"events":ev}
    for k,v in [("visual",.105),("audio",0.),("token",0.),("work",6.)]:
        x=np.full_like(r[k],v);x[valid]=r[k][idx[valid]];u[k]=x
    new.append(u)
blank=[{**r,"visual":np.zeros_like(r["visual"]),"token":np.zeros_like(r["token"]),"audio":np.zeros_like(r["audio"])} for r in rows]
contexts2={"timingOnly":genroll(blank),"shifted":genroll(new)}
checks={}
for name in ["fixed","ewma","hybrid64-predict","dual1","dual2"]:
    checks[name]={};measurements=[]
    for rec in meta["selected"].get(name,[{}]):
        m=restore(name,rec["path"]) if rec else name
        measurements.append({k:play(m,ctx,details=True)[0]["score"] for k,ctx in contexts2.items()})
    checks[name]=dict(original=report["models"][name]["measurement"]["score"],**avg(measurements))
audit=dict(checkedTraces=trials,totalSnapshots=meta["checkpoints"],newTraces=len(new),newSignals=sum(len(x["events"]) for x in new),clockOnly="Zeroed audio, token, visual; history retains time and capture cost. Post-hoc, not retrained.",shift="all branches shifted by -12..12 ticks; endpoints excluded; post hoc",diagnostic=checks)
dump("output/audit.json",audit);print(json.dumps(audit))
