import sys,math,json,time,hashlib
from pathlib import Path
import numpy as np,torch
from torch import nn
from controller import *
from filter_model import state_loss
device="cuda" if torch.cuda.is_available() and "--cpu" not in sys.argv else "cpu"
torch.set_num_threads(2)
def digest(file):return hashlib.sha256(Path(file).read_bytes()).hexdigest()
def dump(file,value):
    file=Path(file);file.parent.mkdir(exist_ok=True,parents=True);tmp=file.with_suffix(".tmp");tmp.write_text(json.dumps(value,allow_nan=False,indent=2),encoding="utf-8");tmp.replace(file)
def jread(file):return json.loads(Path(file).read_text(encoding="utf-8"))
def val_scan(model,data,prior):
    cases=make_cases(data,"validation");ev=event_table(cases);results=[]
    for threshold in P["riskThresholds"]:
        r=run_controller(cases,model.kind,model,prior,threshold,device=device);delay,miss=event_cost(r["path"],ev)
        results.append(dict(threshold=threshold,cost=float(delay.mean()),miss=int(miss.sum()),n=len(delay)))
    return min(results,key=lambda x:(x["cost"],-x["threshold"])),results

def fit(train,val,name,seed):
    torch.manual_seed(seed+1777*P["models"].index(name));model=FilterNet(name).to(device)
    folder=Path("runs")/f"{name}-{seed}";folder.mkdir(parents=True,exist_ok=False)
    opt=torch.optim.AdamW(model.parameters(),lr=P["lr"],weight_decay=P["wd"],fused=device=="cuda");steps=(len(train["age"])*4+P["batch"]-1)//P["batch"]
    prior=load_prior(seed,device);log=[];start=time.perf_counter()
    for epoch in range(P["epochs"]+1):
        item=dict(epoch=epoch,updates=0)
        if epoch:
            model.train();rate=P["lr"]*(.12+.88*(1+math.cos(math.pi*(epoch-1)/max(1,P["epochs"]-1)))/2);opt.param_groups[0]["lr"]=rate
            x,y=make_train(train,seed,epoch,device);order=np.random.default_rng(seed+12971*epoch).permutation(len(x[0]));parts=[];norms=[]
            for start in range(0,len(order),P["batch"]):
                indices=torch.as_tensor(order[start:start+P["batch"]],device=device);opt.zero_grad(set_to_none=True)
                loss,part=state_loss(model,(x[0][indices],x[1][indices]),{k:(v[indices] if v.ndim>0 and v.shape[0]==len(order) else v) for k,v in y.items()});loss.backward()
                norm=nn.utils.clip_grad_norm_(model.parameters(),1.);opt.step()
                assert torch.isfinite(loss) and torch.isfinite(norm) and norm>0;parts.append(part);norms.append(norm.detach())
            item.update(train=torch.stack(parts).mean(0).cpu().tolist(),updates=len(parts),lr=rate,grad=float(torch.stack(norms).mean().cpu()))
        if epoch in P["save"]:
            model.eval();score,grid=val_scan(model,val,prior);snap=folder/f"epoch-{epoch:02d}.pt";torch.save(model.state_dict(),snap)
            item.update(snapshot=snap.as_posix(),sha=digest(snap),validation=score,thresholds=grid)
            print(seed,name,epoch,"val",round(score["cost"],3),"tau",score["threshold"],"sec",round(time.perf_counter()-start,1),flush=True)
        log.append(item)
    candidates=[x for x in log if "validation" in x];best=min(candidates,key=lambda x:(x["validation"]["cost"],-x["validation"]["threshold"]))
    winner=folder/f"epoch-{best['epoch']:02d}.pt";params=sum(p.numel() for p in model.parameters() if p.requires_grad)
    result=dict(name=name,seed=seed,epoch=best["epoch"],threshold=best["validation"]["threshold"],cost=best["validation"]["cost"],miss=best["validation"]["miss"],
        weights=winner.as_posix(),sha=digest(winner),parameters=params,updates=sum(x["updates"] for x in log),riskResponse=P["riskResponse"])
    dump(folder/"curve.json",dict(meta=result,epochs=log));return result

def train_all():
    assert jread("precheck.json")["ok"] and not Path("lock.json").exists()
    root=Path("runs");root.mkdir(exist_ok=True);files=["protocol.json","plan.json","vision.py","filter_data.py","filter_model.py","controller.py","train.py","precheck.py","precheck.json","make_data.py","cache_features.py","FilterForm.cs","capture.py","external_data.py"]
    code={f:digest(f) for f in files};env=root/"environment.json"
    if env.exists():assert jread(env)["code"]==code
    else:dump(env,dict(code=code,torch=torch.__version__,numpy=np.__version__,gpu=torch.cuda.get_device_name() if device=="cuda" else "cpu",device=device))
    selected=[];time0=time.perf_counter()
    for seed in P["seeds"]:
        train=base_feature(seed,"train");val=base_feature(seed,"validation")
        for name in P["models"]:
            path=root/f"{name}-{seed}"/"curve.json";row=jread(path)["meta"] if path.exists() else fit(train,val,name,seed)
            selected.append(row);dump(root/"progress.json",selected);print("chosen",seed,name,row["epoch"],round(row["cost"],2),flush=True)
    dump(root/"trained.json",dict(selected=selected,models=len(selected),epochs=P["epochs"],updates=sum(r["updates"] for r in selected),seconds=time.perf_counter()-time0))
def loadjson(path):return json.loads(Path(path).read_text(encoding="utf8"))
if __name__=="__main__":train_all()
