"""Causal auto routing or explicitly requested dual CPU sampling."""
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import ExitStack, contextmanager
import json
import math

import numpy as np

from engine import CAT, LOCK, Stream, Unavailable, open_model, require

AUTO=("auto", "auto-rgb", "pair")

@contextmanager
def sampling_model(pack, route, stage, device):
    if route not in AUTO:
        with open_model(pack, route, stage, device) as model:
            yield model
        return
    if route=="pair":
        require(device=="cpu","gpu-unavailable")
        with ExitStack() as stack:
            # Each family ships a different model.py. End the import scope
            # before loading the next; these two streams use only resident nets.
            experts={}
            for name in ("sync","gru"):
                with open_model(pack,name,stage/name,"cpu") as expert:
                    experts[name]=expert
            pool=stack.enter_context(ThreadPoolExecutor(max_workers=2,thread_name_prefix="sampling"))
            yield Consensus(experts,pool)
        return
    # The first Value expert is the identical locked Sync Dual2, not a second copy.
    bank=json.loads(LOCK.read_bytes())
    require(bank["value"]["files"]["weights/dual2-17.pt"] == bank["sync"]["files"]["fit/dual2-17/step-06.pt"], "integrity")
    with ExitStack() as stack:
        value=stack.enter_context(open_model(pack,"value",stage/"value",device))
        experts={"value":value, "sync":Stream(CAT["routes"]["sync"],value.nets[:1],device)}
        if route=="auto-rgb":
            experts["filter"]=stack.enter_context(open_model(pack,"filter",stage/"filter",device))
        yield Automatic(experts)

class Automatic:
    def __init__(self,experts):
        self.experts=experts
        self.pixels="filter" in experts
        self.reset()

    def reset(self):
        for expert in self.experts.values():expert.reset()
        self.previous=None;self.last_at=None;self.last_cost=0.
        self.cooldown=self.quiet=self.run=self.votes=0
        self.active="fixed";self.proposed=None

    def warm(self):
        rgb=np.arange(32*48*3,dtype=np.uint8).reshape(32,48,3)
        grid=np.linspace(.1,.9,16)
        for expert in self.experts.values():
            for i in range(12):expert.step(80*i,3,grid=grid,rgb=rgb)
        self.reset()

    def report_cost(self,ms):
        require(math.isfinite(ms) and ms>=0)
        self.last_cost=ms

    def _switch(self,name):
        if name!=self.active:
            if self.active!="fixed":self.experts[self.active].reset()
            if name!="fixed":self.experts[name].reset()
            self.active=name;self.run=0
        self.votes=0;self.proposed=None

    def _fixed(self,why):
        self._switch("fixed")
        return dict(interval=80,reason="weak",depth=0,choice="fixed",basis=why)

    def step(self,stamp,work,grid=None,rgb=None):
        require(math.isfinite(stamp+work) and stamp>=0 and 0<=work<=40)
        if self.last_at is not None:
            require(stamp>self.last_at)
            if stamp-self.last_at>320:self.reset()
        if self.pixels:
            require(rgb is not None and rgb.shape==(32,48,3) and rgb.dtype==np.uint8)
            lum=rgb.astype(np.float32) @ np.array([.299,.587,.114],np.float32)
            cells=lum.reshape(4,8,4,12).mean((1,3)).ravel()/255.
        else:
            cells=np.asarray(grid,dtype=np.float32)
            require(cells.shape==(16,) and np.isfinite(cells).all() and cells.min()>=0 and cells.max()<=1)
        old=self.previous;self.previous=cells.copy();self.last_at=stamp
        cost=self.last_cost;self.last_cost=0.
        if work>=22 or cost>=18:
            self.cooldown=3;self.quiet=0
            return self._fixed("load")
        if self.cooldown:
            self.cooldown-=1
            return self._fixed("cooldown")
        if old is None:return self._fixed("start")
        diff=np.abs(cells-old)
        if np.count_nonzero(diff>.15)>=9:
            self.cooldown=2;self.quiet=0
            return self._fixed("scene")
        self.quiet=self.quiet+1 if float(diff.max())<.009 else 0
        if self.quiet>=2:return self._fixed("still")
        # A moving, contrasted upper strip is evidence for the phase head. No
        # string, event time, application identity or unobserved frame enters here.
        stripe=self.pixels and np.ptp(lum[:12])>=38 and float(diff[:4].sum())>.023
        if work>=10 or cost>=9:
            candidate,basis="sync","lighter"
        elif stripe:
            candidate,basis="filter","strip"
        elif np.count_nonzero(diff>.018)<=4:
            candidate,basis="value","local"
        else:
            candidate,basis="sync","wide"
        if candidate!=self.active:
            self.votes=self.votes+1 if self.proposed==candidate else 1;self.proposed=candidate
            if self.active=="fixed" or basis=="lighter" or (self.run>=4 and self.votes>=2):
                self._switch(candidate)
            else:basis="hold"
        else:self.votes=0;self.proposed=None
        self.run+=1
        try:
            decision=self.experts[self.active].step(stamp,work,grid=cells,rgb=rgb if self.active=="filter" else None)
        except Unavailable as error:
            # A nonphysical phase estimate invalidates this prefix, not the entire preview.
            if str(error)!="numeric":raise
            self.cooldown=3;self.quiet=0
            return self._fixed("numeric")
        return dict(**decision,choice=self.active,basis=basis)

class Consensus(Automatic):
    """Two independent streams consume the same luminance sample; no speculative action."""
    def __init__(self, experts, pool):
        self.pool=pool
        super().__init__(experts)

    def reset(self):
        super().reset()
        self.disputes=0

    def step(self,stamp,work,grid=None,rgb=None):
        require(math.isfinite(stamp+work) and stamp>=0 and 0<=work<=40)
        cells=np.asarray(grid,dtype=np.float32)
        require(cells.shape==(16,) and np.isfinite(cells).all() and cells.min()>=0 and cells.max()<=1)
        if self.last_at is not None:
            require(stamp>self.last_at)
            if stamp-self.last_at>320:self.reset()
        self.last_at=stamp
        old=self.previous;self.previous=cells.copy()
        cost=self.last_cost;self.last_cost=0.
        if work>=18 or cost>=15:
            self.cooldown=3
            return self._fixed("load")
        if self.cooldown:
            self.cooldown-=1
            return self._fixed("cooldown")
        if old is not None:
            delta=np.abs(old-cells)
            if np.count_nonzero(delta>.15)>=9:
                self.cooldown=1
                return self._fixed("scene")
            self.quiet=self.quiet+1 if delta.max()<.009 else 0
            if self.quiet>=2:return self._fixed("still")
        futures=[self.pool.submit(m.step,stamp,work,grid=cells.copy()) for m in self.experts.values()]
        # Both tasks must have stopped before reset can touch either stream.
        wait(futures)
        left,right=[f.result() for f in futures]
        if left["depth"]!=right["depth"] or left["reason"]!="ok" or right["reason"]!="ok":
            return self._fixed("start")
        if abs(left["interval"]-right["interval"])>16:
            self.disputes+=1
            if self.disputes>=3:
                self.cooldown=2;self.disputes=0
                for m in self.experts.values():m.reset()
            return self._fixed("diverged")
        self.disputes=0
        return dict(interval=min(left["interval"],right["interval"]),reason="ok",depth=left["depth"],choice="pair",basis="agreement")
