from value import *
assert not Path("sealed.json").exists()
assert P["epochs"]==48 and P["ensemble"]==5
data=load("validation");tables=[];policies={};validate=[]
for seed in P["seeds"]:
    record=read(f"fit/{seed}/train.json");nets0=nets(seed);nets1=load_nets(seed)
    assert len(record["runs"])==6 and all(len(r["trainLoss"])==48 and np.isfinite(r["trainLoss"]).all() for r in record["runs"])
    base=policy(clean(data),nets0);assert np.array_equal(base["path"],route(data,nets0,"dual")["path"])
    b=assess(data,base)[0];validate.append(b)
    for method in METHODS:
        for guard in P["thresholds"]:
            r=policy(clean(data),nets0,method,nets1,guard);s,d,_=assess(data,r)
            if guard==1000:assert np.array_equal(base["path"],r["path"])
            tables.append(dict(seed=seed,method=method,guard=guard,cost=s["all"]["cost"],miss=s["all"]["miss"],
                linked=s["linked"]["cost"]-b["linked"]["cost"],rate=float((r["first"]>=0).mean())))
    print("validation",seed,"base cost",round(b["all"]["cost"],3),flush=True)
for method in METHODS:
    records=[]
    for g in P["thresholds"]:
        choices=[r for r in tables if r["method"]==method and r["guard"]==g]
        assert len(choices)==3
        records.append(dict(guard=g,**{k:float(np.mean([z[k] for z in choices])) for k in ["cost","linked","rate","miss"]}))
    best=min((r for r in records if r["linked"]<=5),key=lambda x:(x["cost"],x["rate"],-x["guard"]))
    print(method,best,flush=True);policies[method]=best
champion=min(policies,key=lambda k:policies[k]["cost"])
dump("validation.json",dict(base=validate,details=tables))
dump("chosen.json",dict(settings=policies,champion=champion))
