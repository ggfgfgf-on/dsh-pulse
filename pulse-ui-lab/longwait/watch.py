"""An independent model future, single-consumer WGC and bounded local tracks."""
import threading
import time

import cv2
import numpy as np

from setup_lab import MS,Continuity
from run import digest
from freshness import unchanged


def array_bytes(obj):
    """Count distinct retained NumPy backing arrays, excluding fixture logs and input."""
    visited=set()
    def walk(value):
        if id(value) in visited:return 0
        visited.add(id(value))
        if isinstance(value,np.ndarray):
            return walk(value.base) if isinstance(value.base,np.ndarray) else value.nbytes
        if isinstance(value,(list,tuple)):return sum(walk(v) for v in value)
        if isinstance(value,dict):return sum(walk(v) for v in value.values())
        if hasattr(value,"__dict__"):return walk(vars(value))
        return 0
    return walk(obj)


class Watch:
    def __init__(self,cam,epoch,task,deadline,send,inject=False):
        self.cam,self.epoch,self.task,self.deadline,self.send=cam,epoch,task,deadline,send
        self.inject=inject
        self.reads=[];self.clears=[];self.reply=None;self.accepted=None
        self.bridge=None;self.pending=None;self.peak=0;self.last=None
        self.reply_ready=threading.Event()

    def receive(self):
        if self.reply or not self.pending or not self.pending.done():return
        self.reply=self.pending.result()
        received=self.reply["received"]/MS
        state=self.bridge.accept(self.reply["packet"],received,self.cam.geometry(),self.task)
        self.accepted=dict(status=state,at=self.cam.clock())
        if state=="confirm":
            if self.bridge.accept(self.reply["packet"],received,self.cam.geometry(),self.task)!="inactive":
                raise RuntimeError("duplicate response")
        elif state!="inactive":self.bridge.stop(state)
        self.reply_ready.set()

    def run(self):
        cam=self.cam
        while cam.clock()<self.deadline:
            self.receive()
            now=cam.clock();bridge=self.bridge;wait=self.deadline
            if bridge:
                if bridge.stage=="closed":break
                if bridge.stage=="pending":
                    if now>=round((bridge.start+bridge.MAX_REPLY_MS)*MS):
                        bridge.stop("timeout");break
                    wait=min(wait,now+5*MS)
                elif bridge.stage=="confirm":
                    wait=min(wait,self.reply["received"]+bridge.FIRST_MS*MS)
                    if now>=wait:
                        bridge.stop("no-fresh-frame");break
            rc=cam.lib.wait_ready(self.epoch,wait)
            if rc==-1:break
            if not rc:continue
            if rc!=1:raise RuntimeError("capture failure")
            self.receive()
            if bridge and bridge.stage=="closed":break
            taken=cam.read(self.epoch)
            if not taken:break
            raw,event,sampled=taken
            stamp=event["arrived"]/MS;seq=event["seq"]
            frame=cv2.cvtColor(raw,cv2.COLOR_BGRA2BGR)
            if self.last:
                old,prior,box=self.last
                if not unchanged(prior,frame,box):
                    at=cam.retract(self.epoch,old,False)
                    if at:self.clears.append(dict(seq=old,kind="change",at=at))
            before=bridge.stage if bridge else "source"
            start=cam.clock();role=0;ttl=0;box=None
            rx=self.reply["received"] if self.reply else 0
            if not bridge:
                self.bridge=bridge=Continuity(self.epoch,self.task,cam.geometry(),frame,seq,stamp)
                request=bridge.request()
                # The caller checks the first frame against the private render before any upload.
                self.pending=self.send(request,digest(raw))
                bridge.prepare()
                role=1
            else:
                match=bridge.frame(frame,self.epoch,cam.geometry(),seq,stamp)
                if match:
                    box,ttl=match
                    role=2 if before=="confirm" else 3
            computed=cam.clock()
            if role==2 and self.inject:time.sleep(.065)
            decision=cam.finish(self.epoch,seq,role,rx,box,ttl)
            if role>=2:bridge.committed(decision["reason"])
            elif decision["reason"]!="held":bridge.stop(decision["reason"])
            repeated=cam.finish(self.epoch,seq,2,rx,box,75)
            if repeated["reason"]!="cancelled":raise RuntimeError("reused ticket")
            self.last=(seq,frame,box) if decision["reason"]=="shown" else None
            retained=array_bytes(bridge)
            self.peak=max(self.peak,retained)
            self.reads.append(dict(sampled=sampled,event=event,digest=digest(raw),before=before,stage=bridge.stage,
                retained=retained,tracks=bridge.snapshot(),role=role,ttl=ttl,box=box,rx=rx,started=start,computed=computed,
                duplicate=repeated,**decision))
        end=cam.clock()
        if self.bridge:
            if self.bridge.stage!="closed":self.bridge.stop("stopped" if end<self.deadline else "deadline")
            if self.pending and not self.reply:
                self.pending.result(timeout=13)
                self.receive()
        return dict(reads=self.reads,clears=self.clears,reply=self.reply,accepted=self.accepted,end=end,
                    closed=self.bridge.reason if self.bridge else "no-source",peakStorage=self.peak,
                    released=array_bytes(self.bridge)==0)
