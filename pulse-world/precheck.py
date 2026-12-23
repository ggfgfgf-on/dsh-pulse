from world import *
assert not Path("lock.json").exists()
torch.manual_seed(150);d=load("train",17);v=load("validation",17);checks=[]
assert len(d["age"])==768 and len(v["age"])==768
assert all(len(np.unique(v["duration"][v["group"]==i]))==4 for i in range(192))
s={k:a[:36].copy() for k,a in observations(v).items()};q={k:a.copy() for k,a in s.items()}
for a in q.values():a[:,29:]=0
x,y=next(batches(d,17,1,"cpu"));base=backbone(17,"cpu")
for name in P["models"]:
    model=StateNet(name);loss,_=criterion(model,x,y);loss.backward()
    assert torch.isfinite(loss) and all(p.grad is not None and torch.isfinite(p.grad).all() for p in model.parameters() if p.requires_grad)
    model.eval();r=run_policy(s,name,model);other=run_policy(q,name,model);valid=r["path"][:,:-1]<29
    assert np.array_equal(r["path"][:,1:][valid],other["path"][:,1:][valid])
    with torch.no_grad():
        a=model(*x);b=[item.clone() for item in x]
        for item in b:item[1:]=0;item[0,6:]=0
        also=model(*b);delta=max(float((a[k][0,:6]-also[k][0,:6]).abs().max()) for k in ["vec","freq","risk","hazard"])
    assert delta<1e-5;checks.append(dict(name=name,error=delta,loss=float(loss.detach())))
for k in ["uniform","prior08","persist","holdover"]:
    r=run_policy(observations(v),k,prior=base);print(k,assess(v,r))
p=random_path(len(d["age"]),43);x1=sensor_path(observations(d),p);f={**d,"phase":1-d["phase"],"clean":-d["clean"],"mask":~d["mask"]}
x2=sensor_path(observations(f),p);assert all(np.array_equal(a,b) for a,b in zip(x1,x2))
assert not np.array_equal(teacher(f,p)["vec"],teacher(d,p)["vec"])
print(checks);dump("checks.json",dict(ok=True,models=checks,changedTargetsSameInputs=True))
