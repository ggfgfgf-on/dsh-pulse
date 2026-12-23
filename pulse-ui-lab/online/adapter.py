"""Only the frozen, private fixture source can be used as the session target."""
import ctypes as c
import sys
from pathlib import Path

import numpy as np

BASE=Path(__file__).resolve().parent
CLOCK=BASE.parent/"frameclock"
VISUAL=BASE.parents[1]/"dsh-pulse"/"visual"
sys.path[:0]=[str(CLOCK),str(VISUAL)]
from native import Tick, Stamp, MS, WIDTH, HEIGHT
from wake import WakeCamera


REASONS={1:"shown",2:"superseded",3:"expired",4:"cancelled",5:"lost",6:"deadline"}


class LiveCamera(WakeCamera):
    def __init__(self,dll):
        super().__init__(dll)
        ptr=c.POINTER(Tick)
        def bind(name,restype,*args):
            fn=getattr(self.lib,name)
            fn.argtypes=args
            fn.restype=restype
            return fn
        self._begin=bind("begin_preview",c.c_int,Tick,Tick)
        self._read=bind("read_frame",c.c_int,Tick,c.c_void_p,c.POINTER(Stamp),ptr)
        self._decide=bind("decide",c.c_int,Tick,Tick,c.c_int,c.c_int,c.c_int,c.c_int,c.c_int,ptr)
        self.retract=bind("retract",Tick,Tick,Tick,c.c_int)
        self._marker=bind("marker",c.c_int,Tick,ptr)
        self._seal=bind("seal",Tick,Tick,ptr)

    def begin(self,epoch,deadline):
        if self._begin(epoch,deadline)!=1:
            raise RuntimeError("bad epoch")

    def read(self,epoch):
        frame=np.empty((HEIGHT,WIDTH,4),dtype=np.uint8)
        stamp=Stamp()
        tick=Tick()
        state=self._read(epoch,frame.ctypes.data,c.byref(stamp),c.byref(tick))
        if state<0:
            raise RuntimeError("frame order")
        if not state:
            return None
        frame[:,:,3]=255
        return frame,stamp.event(),tick.value

    def decide(self,epoch,seq,guarded,box):
        out=(Tick*3)()
        code=self._decide(epoch,seq,guarded,*(box or (0,0,0,0)),out)
        return dict(reason=REASONS[code],at=out[0],latest=out[1],until=out[2])

    def marker(self,epoch):
        out=(Tick*6)()
        return list(out) if self._marker(epoch,out) else None

    def seal(self,epoch):
        out=(Tick*2)()
        at=self._seal(epoch,out)
        if not at:
            raise RuntimeError("stale seal")
        return dict(at=at,previous=out[0],latest=out[1])
