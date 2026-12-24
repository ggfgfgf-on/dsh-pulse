"""Deterministic adversarial routing cases with dependency-free fake heads, no captures."""
from pathlib import Path
import json, sys
import numpy as np
if not __debug__:raise SystemExit("Keep assertions enabled")
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"authoring/runtime"))
from automatic import Automatic
from engine import Unavailable

class Counter:
    def __init__(self,key):self.key=key;self.calls=0
    def reset(self):self.depth=0
    def step(self,stamp,work,grid=None,rgb=None):
        assert (rgb is not None)==(self.key=="filter")
        self.calls+=1;self.depth+=1
        return dict(interval=64,depth=self.depth,reason="ok")

heads={r:Counter(r) for r in ("sync","value")}
m=Automatic(heads);t=0;records=[]
def tick(grid,why,choice,work=3,previous=1):
    global t
    prior=sum(h.calls for h in heads.values());t+=80;m.report_cost(previous)
    out=m.step(t,work,grid=grid)
    assert out["basis"]==why and out["choice"]==choice,(why,choice,out)
    assert sum(h.calls for h in heads.values())-prior==int(choice!="fixed")
    records.append([why,choice,out["depth"]]);return out
base=np.full(16,.2,np.float32);local=base.copy();local[0]=.27
wide=base+.06
tick(base,"start","fixed");tick(local,"local","value");tick(wide,"hold","value")
tick(local,"hold","value");tick(wide,"hold","value");tick(local,"wide","sync")
tick(local,"hold","sync");tick(local,"still","fixed")
tick(base,"load","fixed",22)
for g in (wide,base,wide):tick(g,"cooldown","fixed")
assert tick(local,"wide","sync")["depth"]==1
tick(base,"lighter","sync",10);tick(local,"lighter","sync",previous=9)
tick(.9* np.ones(16),"scene","fixed");tick(base,"cooldown","fixed");tick(local,"cooldown","fixed")
tick(base,"load","fixed",previous=18);m.reset();tick(base,"start","fixed")
for bad in (np.full(16,np.nan),[-1]*16,[0]*15):
    try:m.step(t+80,4,grid=bad)
    except Unavailable:continue
    raise RuntimeError("invalid observation accepted")
print(json.dumps({"frames":records,"invalid":3,"heads":{k:v.calls for k,v in heads.items()}}))
