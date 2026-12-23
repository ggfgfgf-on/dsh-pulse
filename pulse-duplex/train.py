from __future__ import annotations
import json,math,os,time
from pathlib import Path
import torch
from torch.utils.data import DataLoader,TensorDataset
from model import build,loss_of
torch.manual_seed(8127);torch.set_num_threads(2)
device="cuda" if torch.cuda.is_available() and "--cpu" not in __import__("sys").argv else "cpu"
plan=json.loads(Path("plan.json").read_text())
def load(name):
    raw=torch.load(f"data/{name}.pt",weights_only=False)
    keys=["token","visual","audio","history","dt","future_visual","interval","miss","ready","handoff","reset"]
    allx=[]
    for d in raw.values():allx.append(TensorDataset(*[d[k] for k in keys]))
    return torch.utils.data.ConcatDataset(allx)
def batch_to(b):
    names=["token","visual","audio","history","dt","future_visual","interval","miss","ready","handoff","reset"]
    return {n:x.to(device) for n,x in zip(names,b)}
def metrics(model,data):
    loader=DataLoader(data,batch_size=64,shuffle=False);tot={};n=0;model.eval()
    with torch.no_grad():
      for b in loader:
        out=model(batch_to(b));loss,parts=loss_of(out,batch_to(b));
        for k,v in parts.items():tot[k]=tot.get(k,0.)+float(v)*len(b[0])
        n+=len(b[0])
    return {k:v/n for k,v in tot.items()}
def main():
    Path("runs").mkdir(exist_ok=True);train=load("train");val=load("val")
    configs=[("base32",32,False,False),("residual64",64,True,False),("liquid64",64,True,True),("liquid128",128,True,True)]
    summary=[]
    for name,h,res,gdn in configs:
        torch.manual_seed(100+len(name));model=build(name).to(device);opt=torch.optim.AdamW(model.parameters(),lr=plan["lr"],weight_decay=plan["weight_decay"])
        loader=DataLoader(train,batch_size=plan["batch"],shuffle=True);best=None;history=[]
        for epoch in range(1,plan["epochs"]+1):
            model.train();total=0.
            for b in loader:
                batch=batch_to(b);opt.zero_grad(set_to_none=True);loss,_=loss_of(model(batch),batch);loss.backward();torch.nn.utils.clip_grad_norm_(model.parameters(),plan["grad_clip"]);opt.step();total+=float(loss)*len(b[0])
            valparts=metrics(model,val);record={"epoch":epoch,"train":total/len(train),"val":valparts};history.append(record)
            score=valparts["interval"]*100+valparts["miss"]*100+valparts["pred"]*10+valparts["ready"]*20
            if best is None or score<best[0]:best=(score,epoch,{k:v.detach().cpu() for k,v in model.state_dict().items()})
        out=Path("runs")/name;out.mkdir(exist_ok=True);torch.save({"name":name,"epoch":best[1],"score":best[0],"state":best[2]},out/"best.pt");(out/"history.json").write_text(json.dumps(history,indent=2));summary.append({"name":name,"bestEpoch":best[1],"valScore":best[0],"params":sum(p.numel() for p in model.parameters())})
    (Path("runs")/"summary.json").write_text(json.dumps(summary,indent=2));print(json.dumps({"device":device,"summary":summary},indent=2))
if __name__=="__main__":main()
