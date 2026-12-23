"""Shared-window supervised visual forecast plus on-policy scheduling cost. No sensor access."""
from syncdata import *
import time,sys,math
torch.set_num_threads(2)
device="cuda" if torch.cuda.is_available() and "--cpu" not in sys.argv else "cpu"

def update(net,a,idx,rng,name,opt):
    # Independent samples for each of four replicas; leave the current path out of its baseline.
    R=P["paths"];idx=np.tile(idx,R)
    tray=roll(a,idx,name,net,device,rng)
    toT=lambda x:torch.as_tensor(x,device=device)
    steps=np.arange(12)[None,:]
    # Pay cost at first detected sample, or at the end on failure. No credit for choices after detection.
    stop=np.where(tray["found"],tray["first"],12)
    cost=(tray["delay"][:,None]*(steps<stop[:,None])).astype(np.float32)
    costs=toT(cost).view(R,-1,L)
    ca=((costs-costs.mean(dim=0))*(R/(R-1))).reshape(-1,L)/100
    q,pred,unused=net(toT(tray["x"]))
    logp=(-q).masked_fill(~toT(tray["mask"]),-1e7).log_softmax(-1)
    policy=(ca*logp.gather(-1,toT(tray["g"]).long().unsqueeze(2)).squeeze(-1)).mean()
    ent=(logp.exp()*logp).sum(-1).mean()
    ft=tray["future"];target=a["visual"][idx[:,None],ft.clip(max=T-1)]
    valid=toT(ft<T);visual=((pred-toT(target)).square().mean(-1)*valid).sum()/valid.sum().clamp_min(1)
    loss=policy+.002*ent+2.5*visual
    opt.zero_grad(set_to_none=True);loss.backward();norm=torch.nn.utils.clip_grad_norm_(net.parameters(),1.)
    opt.step();return [float(tray["delay"].mean()),float(visual.detach()),float(policy.detach()),float(norm)]

def fit(train,val,seed,name,smoke):
    torch.manual_seed(seed);rng=np.random.default_rng(80207+seed)
    net=build(name,seed,dev=device);initial={k:v.clone().detach() for k,v in net.named_parameters()}
    fast=[k for k,_ in net.named_parameters() if k.startswith(("fast.","cross.","value."))]
    opt=torch.optim.AdamW([dict(params=[v for k,v in net.named_parameters() if k in fast],lr=.0016),
        dict(params=[v for k,v in net.named_parameters() if k not in fast],lr=.00017)],weight_decay=.0003,fused=device=="cuda")
    hist=[];location=Path("fit")/f"{name}-{seed}"
    if not smoke:location.mkdir(parents=True,exist_ok=False)
    for epoch in range(1+(2 if smoke else P["epochs"])):
        record={"epoch":epoch}
        if epoch:
            net.train();order=rng.permutation(len(train["at"]))
            batches=[update(net,train,order[start:start+P["perBatch"]],rng,name,opt) for start in range(0,len(order),P["perBatch"])]
            record.update(steps=len(batches),mean=np.mean(batches,axis=0).tolist())
            assert np.isfinite(batches).all() and record["mean"][-1]>0
        if epoch in P["steps"] or smoke:
            # Run the discrete policy with unperturbed actions. Selection sees only validation batches.
            net.eval();out=roll(val,np.arange(len(val["at"])),name,net,device)
            record["validation"]=summary(out,val)
            if not smoke:
                file=location/f"step-{epoch:02d}.pt";torch.save(net.state_dict(),file);record["sha256"]=sha(file)
        hist.append(record)
    best=min([r for r in hist if "validation" in r],key=lambda r:r["validation"]["cost"])
    changed={k:int(((v.detach()-initial[k]).abs()>1e-7).sum()) for k,v in net.named_parameters()}
    assert all(sum(x for k,x in changed.items() if k.startswith(g))>0 for g in ["local.","memory.","future.","value."])
    report=dict(name=name,seed=seed,chosen=best["epoch"],initial=hist[0]["validation"]["cost"],cost=best["validation"]["cost"],changed=sum(changed.values()),steps=sum(x.get("steps",0) for x in hist))
    if not smoke:dump(location/"metrics.json",dict(report=report,history=hist,changed=changed))
    return report

def main():
    assert not Path("lock.json").exists();smoke="--smoke" in sys.argv
    for key,rec in read("lineage.json").items():assert sha(Path("start")/(key+".pt"))==rec["sha256"]
    a,b=load("train"),load("validation");assert len(a["at"])==300 and len(b["at"])==80
    start=time.perf_counter();reports=[];loc=Path("fit")
    files=["plan.json","sources.json","lineage.json","syncdata.py","model.py","dual.py","finetune.py","data/splits.json","data/train.json.gz","data/validation.json.gz","collector.py","server.py","TimingForm.cs"]
    manifest={f:sha(f) for f in files}
    if not smoke:
        loc.mkdir(exist_ok=True);env=loc/"environment.json"
        if env.exists():assert read(env)["sha256"]==manifest
        else:dump(env,dict(device=device,hardware=torch.cuda.get_device_name(0) if device=="cuda" else None,torch=torch.__version__,numpy=np.__version__,sha256=manifest))
    for name in P["experiments"] if not smoke else ["dual2","dual1"]:
        for seed in P["seeds"] if not smoke else [17]:
            m=loc/f"{name}-{seed}"/"metrics.json"
            if not smoke and m.exists():report=read(m)["report"]
            else:report=fit(a,b,seed,name,smoke)
            reports.append(report);print(len(reports),name,seed,"initial/selected",round(report["initial"],3),round(report["cost"],3),"epoch",report["chosen"],"elapsed",round(time.perf_counter()-start,2),flush=True)
            if not smoke:dump(loc/"progress.json",reports)
    if not smoke:dump(loc/"complete.json",dict(models=len(reports),steps=sum(x["steps"] for x in reports),seconds=time.perf_counter()-start))
if __name__=="__main__":main()
