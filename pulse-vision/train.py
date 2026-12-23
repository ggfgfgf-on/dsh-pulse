from policy import *
torch.set_float32_matmul_precision("highest")
dev="cuda" if torch.cuda.is_available() and "--cpu" not in sys.argv else "cpu"
def training_arrays(rows):
    # Observed RGB on a random causal path only; future patches and true phase are output targets.
    rgb=np.stack([r["rgb"] for r in rows]);n=len(rgb)
    patch=rgb.reshape(n,64,4,8,8,6,3).mean((3,5,6)).astype(np.float32).reshape(n,64,32)/255
    data=(rgb,np.stack([r["age"] for r in rows]).astype(np.float32),np.stack([r["phase"] for r in rows]).astype(np.float32),patch)
    return tuple(torch.from_numpy(x).to(dev) for x in data)
def training_indices(total,seed):
    rng=np.random.default_rng(seed);t=np.zeros(total,int);xs=[t]
    for j in range(L):
        desire=(63-t)/(L-j)+rng.uniform(-3.35,3.35,total)
        t=t+snap(desire,t,j);xs.append(t)
    return torch.tensor(np.stack(xs[:-1],1),device=dev,dtype=torch.long)
def batch(data,idx,times):
    rgb,age,phase,patch=data;i=idx[:,None];t=times[idx];dt=torch.cat((torch.full_like(t[:,:1],5),t[:,1:]-t[:,:-1]),1)
    a=age[i,t];timing=torch.stack(((dt*.1).clamp(0,1),(a/32).clamp(0,1)),2)
    return (rgb[i,t],timing,phase[i,t],patch[i,(t+4).clamp(max=63)],a>=0,t+4<64)
def learn(name,seed,data,val,smoke):
    torch.manual_seed(seed);net=Vision(name).to(dev);B=P["batch"];n=data[0].shape[0]
    assert n%B==0;steps=n//B;opt=torch.optim.AdamW(net.parameters(),lr=P["lr"],weight_decay=.0002,fused=dev=="cuda")
    static=batch(data,torch.arange(B,device=dev),training_indices(n,seed));graph=None
    def fb():
        net.zero_grad(set_to_none=True)
        with torch.autocast(device_type=dev,dtype=torch.bfloat16,enabled=dev=="cuda"):loss,parts=objective(net,*static)
        loss.backward();norm=torch.nn.utils.clip_grad_norm_(net.parameters(),1.)
        return torch.cat([parts.float(),norm.view(1)])
    if dev=="cuda" and "--eager" not in sys.argv:
        stream=torch.cuda.Stream();stream.wait_stream(torch.cuda.current_stream())
        with torch.cuda.stream(stream):
            for _ in range(2):fb()
        torch.cuda.current_stream().wait_stream(stream);torch.cuda.synchronize()
        graph=torch.cuda.CUDAGraph()
        with torch.cuda.graph(graph):out=fb()
    root=Path("runs")/f"{name}-{seed}"
    if not smoke:root.mkdir(parents=True,exist_ok=False)
    g=torch.Generator().manual_seed(seed+78019);history=[];epochs=1 if smoke else P["epochs"]
    for e in range(1,epochs+1):
        opt.param_groups[0]["lr"]=P["lr"]*(.1+.45*(1+math.cos(math.pi*(e-1)/23)))
        net.train();ts=training_indices(n,seed*700+e);acc=torch.zeros(4,device=dev)
        for ids in torch.randperm(n,generator=g).to(dev).split(B):
            for st,x in zip(static,batch(data,ids,ts)):st.copy_(x)
            if graph is None:values=fb()
            else:graph.replay();values=out
            opt.step();acc+=values
        assert torch.isfinite(acc).all() and acc[3]>0
        row=dict(epoch=e,train=(acc/steps).tolist(),steps=steps)
        if e in P["epochsToSave"] or smoke:
            net.eval();metric,_,_,_=replay(*val,net,dev);row["val"]=metric
            if not smoke:
                f=root/f"epoch-{e:02d}.pt";torch.save(net.state_dict(),f);row.update(path=f.as_posix(),sha=sha(f))
        history.append(row)
    best=min((r for r in history if "val" in r),key=lambda r:r["val"]["all"]["cost"])
    meta=dict(name=name,seed=seed,parameters=sum(p.numel() for p in net.parameters()),selected=best["epoch"],score=best["val"]["all"]["cost"],steps=steps*epochs)
    if not smoke:dump(root/"curve.json",dict(meta=meta,history=history))
    return meta
def main():
    import gc
    smoke="--smoke" in sys.argv;assert not Path("locked.json").exists()
    root=Path("runs");start=time.perf_counter();models=[]
    files=["plan.json","vision.py","frames.py","policy.py","train.py","test_causality.py"];hashes={f:sha(f) for f in files}
    if not smoke:
        assert read("causal.json")["pass"];root.mkdir(exist_ok=True);env=root/"environment.json"
        if env.exists():assert read(env)["hashes"]==hashes
        else:dump(env,dict(hashes=hashes,torch=torch.__version__,numpy=np.__version__,device=dev,gpu=torch.cuda.get_device_name() if dev=="cuda" else None))
    valid=synth("validation");val=sensor_data(valid),truth(valid),np.array([r["view"] for r in valid]);del valid
    data=training_arrays(synth("train"))
    for name in P["architectures"]:
        if name=="resnet-fixed":
            del data;gc.collect();data=training_arrays(synth("train","original"))
        for seed in P["seeds"][:1 if smoke else 3]:
            path=root/f"{name}-{seed}"/"curve.json"
            if not smoke and path.exists():meta=read(path)["meta"]
            else:meta=learn(name,seed,data,val,smoke)
            models.append(meta);gc.collect();print(len(models),name,seed,meta["selected"],round(meta["score"],2),round(time.perf_counter()-start,2),flush=True)
            if not smoke:dump(root/"progress.json",models)
    print("peak MB",torch.cuda.max_memory_allocated()/1e6 if dev=="cuda" else None,flush=True)
    if not smoke:dump(root/"done.json",dict(models=len(models),updates=sum(m["steps"] for m in models),seconds=time.perf_counter()-start,peakMB=torch.cuda.max_memory_allocated()/1e6 if dev=="cuda" else None))
if __name__=="__main__":main()
