"""The adapter has no endpoint for arbitrary window handles or monitor capture."""
import ctypes as c

import numpy as np


WIDTH=352
HEIGHT=208
MS=10000
Tick=c.c_int64
Pointer=c.c_void_p


class Stamp(c.Structure):
    _fields_=[(name,Tick) for name in ("seq","source","arrived","ready","epoch","replaced")]

    def event(self):
        return {name:getattr(self,name) for name,_ in self._fields_}


class Camera:
    def __init__(self,path,wgc=True):
        self.wgc=wgc
        self.lib=c.CDLL(path)
        def bind(name,returns,*args):
            f=getattr(self.lib,name)
            f.argtypes=args
            f.restype=returns
            return f
        self.clock=bind("clock100",Tick)
        self.phase=bind("source_phase",c.c_char_p)
        self._open=bind("open_source",c.c_int,c.c_int)
        self._render=bind("render",Tick,Pointer)
        self._arm=bind("arm",Tick,Tick)
        self._snapshot=bind("snapshot",c.c_int,Pointer)
        self._latest=bind("latest",c.c_int,Pointer,c.POINTER(Stamp),c.POINTER(Tick))
        self._archived=bind("archived",c.c_int,c.c_int,Pointer)
        self._stop=bind("stop_source",Tick,c.POINTER(Tick))
        self._history=bind("history",c.c_int,c.POINTER(Stamp),c.c_int)
        self._close=bind("close_source",None)

    def __enter__(self):
        hr=self._open(int(self.wgc))
        if hr:
            phase=self.phase().decode("ascii")
            self._close()
            raise RuntimeError(f"{phase}: HRESULT 0x{hr & 0xffffffff:08X}")
        return self

    def __exit__(self,*args):
        self._close()

    def render(self,px):
        if px.dtype!=np.uint8 or px.shape!=(HEIGHT,WIDTH,4) or not px.flags.c_contiguous:
            raise ValueError("expected fixed BGRA frame")
        stamp=self._render(px.ctypes.data)
        if not stamp:
            raise RuntimeError("fixture binding lost")
        return stamp

    def arm(self,epoch):
        t=self._arm(epoch)
        if not t:
            raise RuntimeError("generation did not advance")
        return t

    def take(self,mode):
        if mode not in ("wgc","pw"):
            raise ValueError(mode)
        px=np.empty((HEIGHT,WIDTH,4),dtype=np.uint8)
        stamp=Stamp();sampled=Tick()
        start=self.clock()
        result=self._latest(px.ctypes.data,c.byref(stamp),c.byref(sampled)) if mode=="wgc" else self._snapshot(px.ctypes.data)
        end=self.clock()
        if result==0 and mode=="wgc":
            return dict(start=start,sampled=sampled.value,end=end,event=None),None
        if result!=1:
            raise RuntimeError(f"{mode} failed: 0x{result & 0xffffffff:08X}")
        # GDI does not provide meaningful alpha; the opaque fixture is scored on BGR.
        px[:,:,3]=255
        return dict(start=start,sampled=sampled.value or None,end=end,event=stamp.event() if mode=="wgc" else None),px

    def archived(self,index):
        px=np.empty((HEIGHT,WIDTH,4),dtype=np.uint8)
        if self._archived(index,px.ctypes.data)!=1:
            raise RuntimeError("no active replay access")
        px[:,:,3]=255
        return px

    def stop(self):
        counts=(Tick*11)()
        at=self._stop(counts)
        n=counts[0]
        events=(Stamp*n)()
        if self._history(events,n)!=n:
            raise RuntimeError("event log incomplete")
        return dict(at=at,events=[s.event() for s in events],replaced=counts[1],
                    ignored=counts[2],pending=counts[3],inputs=counts[4],failure=counts[5],
                    rawSource=counts[6],rawArrival=counts[7],tooEarly=counts[8],unordered=counts[9],future=counts[10])
