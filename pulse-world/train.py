from world import *
def fit(d,val,name,seed):
    seedval=seed+409*P["models"].index(name);torch.manual_seed(seedval)
    model=StateNet(name).to(device);opt=torch.optim.AdamW(model.parameters(),lr=P["lr"],weight_decay=P["weightDecay"],fused=device=="cuda")
    dest=Path("runs")/f"{name}-{seed}";dest.mkdir(parents=True,exist_ok=False);log=[]
    for epoch in range(P["epochs"]+1):
        row=dict(epoch=epoch,updates=0)
        if epoch:
            model.train();lr=P["lr"]*(.15+.85*(1+math.cos(math.pi*(epoch-1)/17))/2);opt.param_groups[0]["lr"]=lr
            sums=[];norms=[]
            for x,y in batches(d,seed,epoch,device):
                opt.zero_grad(set_to_none=True);loss,parts=criterion(model,x,y);loss.backward()
                norm=nn.utils.clip_grad_norm_(model.parameters(),1.);opt.step();model.update_target()
                sums.append(parts);norms.append(norm)
            sums=torch.stack(sums);grad=torch.stack(norms);assert torch.isfinite(sums).all() and torch.isfinite(grad).all() and (grad>0).all()
            row.update(train=sums.mean(0).tolist(),updates=len(sums),lr=lr,grad=float(grad.mean()))
        if epoch in P["save"]:
            f=dest/f"epoch-{epoch:02d}.pt";torch.save(model.state_dict(),f);cpu=load_net(f,name)
            state=run_policy(observations(val),name,net=cpu);probe=run_policy(observations(val),name,net=cpu,probe=fixed_grid())
            row.update(path=f.as_posix(),sha=sha(f),score=assess(val,state),fixed=probe_phase(val,probe))
        log.append(row)
    best=min([r for r in log if "score" in r],key=lambda r:r["score"]["cost"])
    meta=dict(name=name,seed=seed,epoch=best["epoch"],cost=best["score"]["cost"],path=best["path"],updates=sum(v["updates"] for v in log),
        trainable=sum(p.numel() for p in model.parameters() if p.requires_grad))
    dump(dest/"curve.json",dict(meta=meta,epochs=log));return meta
def main():
    assert not Path("lock.json").exists() and read("checks.json")["ok"]
    root=Path("runs");root.mkdir(exist_ok=True);start=time.perf_counter();models=[]
    inputs=["protocol.json","world_data.py","world_model.py","world.py","vision.py","sample_world.py","train.py","precheck.py","checks.json","Memory.cs","capture.py","external.gz"]
    hashes={f:sha(f) for f in inputs};env=root/"environment.json"
    if env.exists():assert read(env)["hashes"]==hashes
    else:dump(env,dict(hashes=hashes,torch=torch.__version__,numpy=np.__version__,gpu=torch.cuda.get_device_name() if device=="cuda" else "CPU"))
    for seed in P["seeds"]:
        d=load("train",seed);v=load("validation",seed)
        for name in P["models"]:
            f=root/f"{name}-{seed}"/"curve.json"
            meta=read(f)["meta"] if f.exists() else fit(d,v,name,seed)
            models.append(meta);print(len(models),seed,name,"selected",meta["epoch"],round(meta["cost"],2),round(time.perf_counter()-start,2),flush=True)
            dump(root/"progress.json",models)
    dump(root/"trained.json",dict(models=models,updates=sum(r["updates"] for r in models),seconds=time.perf_counter()-start))
if __name__=="__main__":main()
