import json,torch,hashlib
from train import Paired,load,dump,cfg,Path
lock=json.loads(Path("fit/locked.json").read_text())
params=Paired();examples=load("val")[[0,68,129,192,256,371]].cpu()
with torch.no_grad():
    for i,item in enumerate(lock["selected"]):
        rec=json.loads(Path(item["path"]).read_text())["models"][i]
        for k,v in params.named_parameters():
            if k not in rec:continue
            v[i%len(v)].copy_(torch.tensor(rec[k]))
    pred,h=params(examples,True)
    assert torch.isfinite(pred).all() and torch.isfinite(h).all()
    dump("fit/forward.json",dict(x=examples.tolist(),pred=pred.tolist(),state=h.tolist()))
