"""Real WGC events and local inference. A fixture service supplies only model packets."""
import threading
import time

import cv2

from wire import Handoff,MS
from run import digest
from freshness import unchanged


class Observer:
    def __init__(self,cam,epoch,mode,deadline,send,injection=None):
        self.cam=cam
        self.epoch=epoch
        self.mode=mode
        self.deadline=deadline
        self.send=send
        self.injection=injection
        self.ready=threading.Event()
        self.reads=[]
        self.clears=[]
        self.pending=None
        self.reply=None
        self.node=None
        self.previous=None
        self.accepted=None
        self.end=None

    def receive(self):
        if self.pending is None or self.reply or not self.pending.done():return
        self.reply=self.pending.result()
        rx=self.reply["received"]
        status=self.node.accept(self.reply["packet"],rx/MS,self.cam.geometry())
        self.accepted=dict(at=self.cam.clock(),status=status)
        if status=="confirm":
            if self.node.accept(self.reply["packet"],rx/MS,self.cam.geometry())!="inactive":
                raise RuntimeError("reply replay accepted")
        elif status not in ("inactive",):self.node.stop(status)

    def run(self):
        cam=self.cam
        while cam.clock()<self.deadline:
            self.receive()
            node=self.node
            now=cam.clock()
            if node and node.stage=="closed":break
            wait=self.deadline
            if node and node.stage=="pending":
                wait=min(wait,now+4*MS)
            if node and node.stage=="confirm":
                wait=min(wait,self.reply["received"]+Handoff.FIRST_MS*MS)
                if now>=wait:
                    node.stop("no-fresh-frame");break
            state=cam.lib.wait_ready(self.epoch,wait)
            if state==-1:break
            if not state:continue
            if state!=1:raise RuntimeError("WGC failure")
            self.receive()
            if node and node.stage=="closed":break
            sample=cam.read(self.epoch)
            if not sample:break
            raw,event,sampled=sample
            stamp=event["arrived"]/MS;seq=event["seq"]
            frame=cv2.cvtColor(raw,cv2.COLOR_BGRA2BGR)
            if self.previous:
                earlier,pixels,box=self.previous
                if not unchanged(pixels,frame,box):
                    at=cam.retract(self.epoch,earlier,False)
                    if at:self.clears.append(dict(seq=earlier,kind="change",at=at))
            started=cam.clock()
            before=node.stage if node else "source"
            box=None;ttl=0;role=0;rx=self.reply["received"] if self.reply else 0
            if node is None:
                self.node=node=Handoff(self.mode,self.epoch,cam.geometry(),frame,seq,stamp)
                packet=node.request("定位靠近上方横条下方的唯一目标图形")
                role=1
            else:
                candidate=node.frame(frame,self.epoch,cam.geometry(),seq,stamp)
                if candidate:
                    box,ttl=candidate
                    role=2 if before=="confirm" else 3
            computed=cam.clock()
            if role==2 and self.injection:
                self.ready.set()
                time.sleep(.055)
            report=cam.finish(self.epoch,seq,role,rx,box,ttl)
            if role>=2:node.committed(report["reason"])
            elif report["reason"]!="held":node.stop(report["reason"])
            if role==1 and report["reason"]=="held":self.pending=self.send(packet)
            duplicate=cam.finish(self.epoch,seq,2,rx,box,75)
            if duplicate["reason"]!="cancelled":raise RuntimeError("ticket accepted twice")
            self.previous=(seq,frame,box) if report["reason"]=="shown" else None
            self.reads.append(dict(sampled=sampled,event=event,digest=digest(raw),before=before,stage=node.stage,
                box=box,ttl=ttl,role=role,rx=rx,started=started,computed=computed,duplicate=duplicate,**report))
        self.end=cam.clock()
        if self.node:
            if self.node.stage!="closed":self.node.stop("stopped" if self.end<self.deadline else "deadline")
            if self.pending and not self.reply:
                self.pending.result(timeout=2)
                self.receive()
        return dict(reads=self.reads,clears=self.clears,reply=self.reply,accepted=self.accepted,
                    end=self.end,closed=self.node.reason if self.node else "missing",
                    replayed=self.node.replayed if self.node else 0)
