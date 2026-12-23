"""Run from this directory. Checkpoints saved by validation epochs, test is not used here."""
from policy import *
import time,sys,math,gc,os
torch.set_num_threads(2);torch.set_float32_matmul_precision("highest")
dev="cuda" if torch.cuda.is_available() and "--cpu" not in sys.argv else "cpu"
def fit(name,seed,train,val,env,smoke):
    torch.manual_seed(seed);m=Duplex(name).to(dev);B=P["batch"];size=len(train)
    init={k:v.detach().clone() for k,v in m.named_parameters()}
    opt=torch.optim.AdamW(m.parameters(),lr=P["lr"],weight_decay=P["weight_decay"],fused=dev=="cuda")
    generator=torch.Generator().manual_seed(10000+seed);static=train[:B].clone();graph=None
    def run():
        m.zero_grad(set_to_none=True);loss,parts=losses(m(static[...,:44]),static,m.ab);loss.backward()
        norm=torch.nn.utils.clip_grad_norm_(m.parameters(),1.0)
        return torch.cat([loss.detach().view(1),parts,norm.view(1)])
    if dev=="cuda" and "--eager" not in sys.argv:
        side=torch.cuda.Stream();side.wait_stream(torch.cuda.current_stream())
        with torch.cuda.stream(side):
            for _ in range(2):run()
        torch.cuda.current_stream().wait_stream(side);torch.cuda.synchronize()
        graph=torch.cuda.CUDAGraph()
        with torch.cuda.graph(graph):rec=run()
    history=[];epochs=2 if smoke else P["epochs"];batchCount=size//B;assert size%B==0
    where=Path("runs")/(name+"-"+str(seed))
    if not smoke:where.mkdir(exist_ok=False)
    for epoch in range(1,epochs+1):
        m.train();lr=P["lr"]*(.1+.45*(1+math.cos(math.pi*(epoch-1)/(P["epochs"]-1))))
        opt.param_groups[0]["lr"]=lr;tot=torch.zeros(6,device=dev)
        for ids in torch.randperm(size,generator=generator).to(dev).split(B):
            static.copy_(train.index_select(0,ids))
            if graph is not None:graph.replay();out=rec
            else:out=run()
            opt.step();tot+=out
        assert torch.isfinite(tot).all() and tot[-1]>0
        m.eval()
        with torch.no_grad():
            vl,vs=losses(m(val[...,:44]),val,m.ab)
            row=dict(epoch=epoch,lr=lr,train=(tot/batchCount).tolist(),val=[vl.item()]+vs.tolist())
        if epoch in P["save"] or (smoke and epoch==epochs):
            row["replay"]=play(m,env,dev)
            if not smoke:
                f=where/f"epoch-{epoch:02d}.pt";torch.save(m.state_dict(),f);row["sha"]=digest(f)
        history.append(row)
    active=sum(int((v.detach()!=init[k]).sum()) for k,v in m.named_parameters());assert active>0
    best=min((r for r in history if "replay" in r),key=lambda r:r["replay"]["score"])
    summary=dict(name=name,seed=seed,best=best["epoch"],score=best["replay"]["score"],parameters=sum(v.numel() for v in m.parameters()),changed=active,steps=epochs*batchCount)
    if not smoke:dump(where/"history.json",dict(meta=summary,history=history))
    return summary

def main():
    smoke="--smoke" in sys.argv;torch.manual_seed(0)
    a,b=[torch.from_numpy(np.load(f"data/{s}.npy")).to(dev) for s in ("train","val")]
    assert tuple(a.shape)==(2304,12,76) and tuple(b.shape)==(384,12,76)
    assert len(json.loads(Path("causality.json").read_text()))==len(P["experiments"])
    env=genroll(make("val")); start=time.perf_counter();records=[]
    files=["tapes.py","policy.py","model.py","plan.json","train.py","data/train.npy","data/val.npy"]
    signature={f:digest(f) for f in files}
    if not smoke:
        root=Path("runs");root.mkdir(exist_ok=True)
        info=dict(hashes=signature,device=dev,torch=torch.__version__,gpu=torch.cuda.get_device_name() if dev=="cuda" else None)
        if (root/"environment.json").exists():assert json.loads((root/"environment.json").read_text())["hashes"]==signature
        else:dump(root/"environment.json",info)
    for key in (P["experiments"] if not smoke else ["gru64","lstm64","transformer64","hybrid64","hybrid64-predict"]):
        for seed in (P["seeds"] if not smoke else [17]):
            path=Path("runs")/(key+"-"+str(seed))/"history.json"
            if not smoke and path.exists():r=json.loads(path.read_text())["meta"]
            else:r=fit(key,seed,a,b,env,smoke)
            records.append(r);print(len(records),key,seed,"e",r["best"],"val",round(r["score"],3),"changed",r["changed"],"wall",round(time.perf_counter()-start,2),flush=True)
            if not smoke:dump("runs/status.json",records)
            gc.collect()
    if not smoke:
        assert len(records)==51;dump("runs/done.json",dict(count=len(records),steps=sum(v["steps"] for v in records),duration=time.perf_counter()-start,peakMB=torch.cuda.max_memory_allocated()/1e6 if dev=="cuda" else None))
if __name__=="__main__":main()
