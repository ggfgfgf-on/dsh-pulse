from gate import *
import time
assert not Path("sealed.json").exists()
def train(seed,train,val):
    torch.manual_seed(seed);rng=np.random.default_rng(seed+820);models=nets(seed)
    samples=[supervised(train,route(train,models,method)) for method in ["uniform","ewma","vision","dual","equal","rule"]]
    x,y,mask,q=[torch.tensor(np.concatenate(parts)) for parts in zip(*samples)]
    net=Gate();opt=torch.optim.AdamW(net.parameters(),lr=.003,weight_decay=.0008)
    reference=assess(val,route(val,models,"dual"))[0]["linked"]["cost"]
    rows=[];best=None;root=Path("run")/str(seed);root.mkdir(parents=True,exist_ok=False)
    for epoch in range(P["trainSteps"]+1):
        row=dict(epoch=epoch)
        if epoch:
            total=[];net.train()
            for ix in np.array_split(rng.permutation(len(x)),15):
                loss=objective(net,x[ix],y[ix],mask[ix],q[ix]);opt.zero_grad(set_to_none=True);loss.backward();norm=torch.nn.utils.clip_grad_norm_(net.parameters(),1);opt.step()
                assert float(norm)>0 and np.isfinite(float(loss));total.append(float(loss))
            row.update(loss=np.mean(total).item(),steps=len(total))
        if epoch in P["checkpoints"]:
            net.eval();stats=assess(val,route(val,models,"gate",net))[0];c=stats["linked"]["cost"];u=stats["independent"]["cost"]
            value=.5*(c+u)+2*max(0,c-reference-5);fn=root/f"epoch-{epoch:02d}.pt"
            torch.save(net.state_dict(),fn);row.update(cost=value,stats=stats,base=reference,path=fn.as_posix(),sha=sha(fn))
            if best is None or value<best["cost"]:best=row
        rows.append(row)
    dump(root/"log.json",rows);print(seed,"checkpoint",best["epoch"],"validation",round(best["cost"],3),flush=True)
    return dict(epoch=best["epoch"],seed=seed,score=best["cost"],path=best["path"],sha=best["sha"])
if __name__=="__main__":
    assert not Path("run").exists();started=time.perf_counter();a,b=load("train"),load("validation")
    rows=[train(s,a,b) for s in P["seeds"]]
    dump("run/fitted.json",dict(parameters=sum(p.numel() for p in Gate().parameters()),seconds=time.perf_counter()-started,selected=rows))
