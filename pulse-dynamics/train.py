from clock import *
import time,math
torch.set_num_threads(2)
DEV="cuda" if torch.cuda.is_available() else "cpu"
def result(path,targets):
    x,fail=measure(path,targets);return dict(cost=float(x.mean()),miss=int(fail.sum()),signals=int(len(x)))
def calibrate(val,vt):
    rows=[]
    for kind in ["pll","nominal"]:
        for lag in (10,16,22,28,34):
            s=result(route(val,kind,lag)["path"],vt);rows.append(dict(method=kind,margin=lag,**s))
    return {k:min((r for r in rows if r["method"]==k),key=lambda r:r["cost"]) for k in ["pll","nominal"]},rows

def fit(seed,data,devset,val,vt,margin):
    torch.manual_seed(seed);rng=np.random.default_rng(seed+917);m=Forecaster().to(DEV)
    opt=torch.optim.AdamW(m.parameters(),lr=.003,weight_decay=.0002,fused=DEV=="cuda");B=192
    history=[];start=time.perf_counter();dest=Path("runs")/str(seed);dest.mkdir(exist_ok=False);
    for e in range(1,P["epochs"]+1):
        m.train();lr=.0002+.0028*.5*(1+np.cos(np.pi*(e-1)/(P["epochs"]-1)));opt.param_groups[0]["lr"]=float(lr)
        means=[];norms=[]
        for ids in np.split(rng.permutation(len(data[0])),len(data[0])//B):
            indices=torch.as_tensor(ids,device=DEV);batch=[v.index_select(0,indices) for v in data]
            opt.zero_grad(set_to_none=True);loss,parts=mse_loss(m,*batch);loss.backward();norm=nn.utils.clip_grad_norm_(m.parameters(),1.)
            means.append(parts);norms.append(norm);opt.step()
        m.eval()
        with torch.no_grad():
            grad=float(torch.stack(norms).mean());tr=torch.stack(means).mean(0);vtotal,parts=mse_loss(m,*devset)
            assert grad>0 and math.isfinite(grad) and torch.isfinite(tr).all() and torch.isfinite(parts).all()
            row=dict(epoch=e,lr=float(lr),train=tr.tolist(),val=parts.tolist(),norm=grad,updates=len(means))
            if e%5==0:
                f=dest/f"epoch-{e:02d}.pt";torch.save(m.state_dict(),f)
                cp=Forecaster();cp.load_state_dict(torch.load(f,map_location="cpu",weights_only=True));cp.eval()
                row.update(path=f.as_posix(),sha=sha(f),scores={k:result(route(val,k,margin,cp)["path"],vt) for k in ("world","residual","once")})
                print(seed,e,"loss",round(float(vtotal),4),"residual",round(row["scores"]["residual"]["cost"],3),"sec",round(time.perf_counter()-start,1),flush=True)
        history.append(row)
    dump(dest/"curve.json",history)
    return min([x for x in history if "scores" in x],key=lambda r:r["scores"]["residual"]["cost"])
def tensors(arr):return [torch.as_tensor(u,device=DEV,dtype=torch.long if j==3 else torch.float32) for j,u in enumerate(arr)]
def train():
    assert not Path("locked.json").exists() and not Path("runs").exists()
    x,y,_=load("train");val,vy,_=load("val");targets=flatten(vy);cal,table=calibrate(val,targets)
    print("PLL/nominal validated",cal);train=tensors(examples(x,y,5001));devset=tensors(examples(val,vy,971,4))
    start=time.perf_counter();Path("runs").mkdir();dump("runs/calibration.json",dict(selected=cal,table=table))
    chosen={s:fit(s,train,devset,val,targets,cal["pll"]["margin"]) for s in P["seedList"]}
    dump("runs/trained.json",dict(selected=chosen,seconds=time.perf_counter()-start,trainingPaths=len(train[0]),parameters=sum(v.numel() for v in Forecaster().parameters()),
        device=DEV,torch=torch.__version__,numpy=np.__version__,gpu=torch.cuda.get_device_name() if DEV=="cuda" else None))
if __name__=="__main__":train()
