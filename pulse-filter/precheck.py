import numpy as np,torch
from pathlib import Path
from filter_data import *
from filter_model import FilterNet,state_loss
from controller import *
torch.manual_seed(701);torch.set_num_threads(1)
raw=np.load("cache/train-17.npz",allow_pickle=False);data={k:raw[k] for k in raw.files}
x,y=make_train(data,17,0,"cpu");assert x[0].shape==(2048,13,48) and x[1].shape==(2048,13,4)
results=[]
for name in P["models"]:
    model=FilterNet(name);loss,parts=state_loss(model,(x[0][:12],x[1][:12]),{k:v[:12] for k,v in y.items()});loss.backward()
    assert torch.isfinite(loss) and torch.isfinite(parts).all() and all(p.grad is not None and torch.isfinite(p.grad).all() for p in model.parameters())
    model.eval();short=(x[0][:4,:6],x[1][:4,:6]);full=(x[0][:4,:10].clone(),x[1][:4,:10].clone());full[0][:,6:]=0;full[1][:,6:,2:]=0
    with torch.no_grad():a=model(*short);b=model(*full);prediction=model(*x[:0]) if False else model(*short)
    err=float((a["phase"]-b["phase"][:,:6]).abs().max());assert err<1e-6
    if name.startswith("neural-kalman"):assert a["gain"][0,0].abs().max()>=0 and torch.isfinite(a["gain"]).all()
    results.append(dict(name=name,loss=float(loss.detach()),trainable=sum(p.numel() for p in model.parameters()),prefixError=err,var=float(a["var"].mean())))
cases=make_cases(data,"validation");assert len(cases["z"])==len(data["age"])*20
for kind in range(4):
    z,clock=cases["z"][cases["mechanism"]==kind],None
    subset=cases["mechanism"]==kind;mask=cases["mask"][subset];valid=cases["available"][subset]
    if kind==0:assert not mask.any() and valid.all()
    if kind==1:assert mask.any() and valid.all()
    if kind==2:assert mask.any() and valid.all() and np.allclose(cases["contrast"][subset][mask],0)
    if kind==3:assert mask.any() and (~valid[mask]).all() and np.all(cases["z"][subset][mask]==0)
import json;Path("precheck.json").write_text(json.dumps(dict(ok=True,models=results,cache="cache/train-17.npz"),indent=2),encoding="utf-8");print("PASS",results)
