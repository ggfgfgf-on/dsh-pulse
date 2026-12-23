"""Offline numeric check: use input features from a seeded, non-test stimulus."""
import numpy as np, json, torch
from pathlib import Path
from train import pack, cfg, models
rng=np.random.default_rng(88723)
x=rng.uniform(0,1,(500,3)).astype(np.float32);x[:,1]=(x[:,1]>.6);
dt=rng.integers(24,450,(500,),dtype=np.int32)
lock=json.loads(Path("run/locked.json").read_text())
selected=[json.loads(Path(s["path"]).read_text())["models"][s["i"]] for s in lock["choices"]]
p=torch.tensor(np.stack([pack(m) for m in selected]),device="cpu")
state=torch.zeros(6,8);core=p[:,:88].reshape(-1,11,8);bias=p[:,88:96];tau=25+1775*p[:,96:104].sigmoid()
gate=p[:,116:204].reshape(-1,11,8); gb=p[:,204:212]
history=[]
for t in range(len(dt)):
    feat=torch.tensor(x[t]).expand(6,-1);v=torch.cat((feat,state),1)
    target=torch.tanh(torch.bmm(v[:,None,:],core).squeeze(1)+bias)
    gain=1+3*(torch.bmm(v[:,None,:],gate).squeeze(1)+gb).sigmoid();gain[:3]=2.5
    state=state-torch.expm1(-float(dt[t])*gain/tau)*(target-state)
    prediction=(torch.sum(torch.cat((feat,state),1)*p[:,104:115],1)+p[:,115]).sigmoid()
    history.append(prediction.tolist())
print(json.dumps(dict(features=x.tolist(),dt=dt.tolist(),predictions=history)))
