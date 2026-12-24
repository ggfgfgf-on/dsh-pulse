import sys
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"authoring/runtime"))
from automatic import Automatic
from engine import Unavailable
if not __debug__:raise SystemExit("Assertions required")
class BadHead:
    def __init__(self,failure):self.failure=failure
    def reset(self):self.fresh=True
    def step(self,*args,**kw):
        self.fresh=False;raise Unavailable(self.failure)
for error in ("numeric","integrity"):
    head=BadHead(error);guard=Automatic({"sync":head,"value":head,"filter":head})
    rgb=np.zeros((32,48,3),dtype=np.uint8);guard.step(0,1,rgb=rgb)
    rgb[:6,:24]=180
    try:out=guard.step(80,1,rgb=rgb)
    except Unavailable as caught:
        assert str(caught)=="integrity" and error=="integrity";continue
    assert error=="numeric" and out==dict(interval=80,reason="weak",depth=0,choice="fixed",basis="numeric")
    assert head.fresh
    for i in (2,3,4):assert guard.step(80*i,1,rgb=rgb)["basis"]=="cooldown"
print("invalid rate => fixed, reset, three cooldowns; integrity error propagated")
