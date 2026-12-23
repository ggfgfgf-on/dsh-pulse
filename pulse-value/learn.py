from value import *
def learn(seed,train):
    models=nets(seed);roll=policy(clean(train),models);gains,switch=branch_targets(train,models,roll)
    save=Path("fit")/str(seed);save.mkdir(parents=True,exist_ok=True);assert not (save/"net-0.pt").exists()
    if (save/"targets.npz").exists():
        previous=np.load(save/"targets.npz");assert np.array_equal(gains,previous["gains"]) and np.array_equal(roll["x"],previous["features"])
    else:np.savez_compressed(save/"targets.npz",path=roll["path"],features=roll["x"],gains=gains,change=switch)
    x=torch.tensor(roll["x"]);group=np.unique(train["group"]);n=len(x);summary=[]
    for replica in range(6):
        torch.manual_seed(seed+501*replica);rng=np.random.default_rng(seed+501*replica)
        cols=slice(0,2) if not replica else slice(2,4);y=torch.tensor(gains[:,:,cols]);mask=torch.tensor(switch[:,:,cols]).float()
        draws=rng.choice(group,len(group)) if replica else group;ids=np.concatenate([np.flatnonzero(train["group"]==g) for g in draws])
        net=ValueNet();opt=torch.optim.AdamW(net.parameters(),lr=.002,weight_decay=.001)
        history=[]
        for ep in range(P["epochs"]):
            losses=[];net.train()
            for ix in np.array_split(rng.permutation(ids),6):
                out=net(x[ix]);sel=mask[ix];loss=(((out-y[ix])/100).square()*sel).sum()/sel.sum().clamp_min(1)
                opt.zero_grad(set_to_none=True);loss.backward();gn=torch.nn.utils.clip_grad_norm_(net.parameters(),1);opt.step()
                assert torch.isfinite(gn) and torch.isfinite(loss);losses.append(loss.detach().item())
            history.append(float(np.mean(losses)))
        file=save/f"net-{replica}.pt";torch.save(net.state_dict(),file)
        summary.append(dict(replica=replica,trainLoss=history,sha=sha(file),uniqueGroups=len(set(draws.tolist()))))
    dump(save/"train.json",dict(seed=seed,branches=int(switch.sum()),n=n,runs=summary,params=sum(p.numel() for p in net.parameters())))
    print(seed,"branches",switch.sum(),"regression losses",[round(v["trainLoss"][-1],4) for v in summary],flush=True)
if __name__=="__main__":
    assert not Path("sealed.json").exists() and not list(Path("fit").glob("*/*.pt"))
    data=load("train");assert len(data["work"])==300
    for seed in P["seeds"]:learn(seed,data)
