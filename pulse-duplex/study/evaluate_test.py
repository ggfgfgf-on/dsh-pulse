import json,torch,numpy as np
from pathlib import Path
from model import Duplex
from policy import genroll,play
from tapes import make
P=json.loads(Path("plan.json").read_text());lock=json.loads(Path("selection-lock.json").read_text());assert lock["testRead"] is False
dev="cuda" if torch.cuda.is_available() else "cpu";rows=make("test");ctx=genroll(rows)
out={};baselines={k:play(k,ctx,device,details=True) for k in ["fixed","ewma"]};out.update({k:v["score"] for k,v in baselines.items()})
for name,meta in lock["best"].items():
    m=Duplex(name).to(dev);m.load_state_dict(torch.load(meta["checkpoint"],map_location=dev,weights_only=True));m.eval()
    r,_,_,_=play(m,ctx,dev,details=True);out[name]=r
Path("test-results.json").write_text(json.dumps(out,indent=2));print(json.dumps({k:(v["score"] if isinstance(v,dict) else v) for k,v in out.items()},indent=2))
