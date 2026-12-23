"""One online matcher. It has no access to fixture states or the offline tape."""
import threading
import time

import cv2

from adapter import MS
from competition import PoseMotion
from freshness import unchanged
from run import digest,wait_until


class Observer:
    def __init__(self, camera, epoch, begin, deadline, policy, selection, stress=None):
        self.cam, self.epoch = camera,epoch
        self.begin, self.deadline = begin,deadline
        self.policy, self.selection, self.stress = policy,selection,stress
        self.injected=threading.Event()
        self.traces=[]
        self.retractions=[]
        self.timer=None

    def retire(self,seq,expiry):
        t=self.cam.retract(self.epoch,seq,expiry)
        if t:
            self.retractions.append(dict(seq=seq,at=t,kind="age" if expiry else "change"))

    def schedule(self,seq,result):
        if self.timer is not None:
            self.timer.cancel()
            self.timer.join(timeout=.25)
        if result["reason"]=="shown":
            delay=max(0,(result["until"]-self.cam.clock())/1e7)
            self.timer=threading.Timer(delay,self.retire,args=(seq,True))
            self.timer.start()

    def run(self):
        cam=self.cam
        detector=last=None
        wait_until(cam.clock,self.begin)
        while cam.clock()<self.deadline:
            tick=cam.clock()-self.begin
            if self.stress=="block" and 120*MS<=tick<264*MS:
                wait_until(cam.clock,self.begin+264*MS)
            until=self.begin+120*MS if self.stress=="block" and tick<120*MS else self.deadline
            waiting=cam.clock()
            state=cam.lib.wait_ready(self.epoch,until)
            if state==-1:
                break
            if state==0:
                continue
            if state!=1:
                raise RuntimeError(f"capture callback error {state}")
            taken=cam.read(self.epoch)
            if taken is None:
                break
            image,event,sampled=taken
            seq=event["seq"]
            pixels=cv2.cvtColor(image,cv2.COLOR_BGRA2BGR)
            if last is not None and self.policy=="clear":
                previous,old,box=last
                if not unchanged(old,pixels,box):
                    self.retire(previous,False)
            started=cam.clock()
            timestamp=event["arrived"]/1e7
            try:
                if detector is None:
                    detector=PoseMotion(pixels,self.selection,timestamp)
                status,box=detector.observe(pixels,timestamp)
            except ValueError:
                if self.traces:
                    raise
                status,box="invalid-seed",None
            computed=cam.clock()
            injected=None
            if len(self.traces)==2 and self.stress in ("race","lag","stop"):
                # A real match is in hand, but its hypothetical consumer is slow.
                injected=self.stress
                self.injected.set()
                time.sleep(.052 if injected=="race" else .105)
            result=cam.decide(self.epoch,seq,self.policy!="direct",box)
            reason=result["reason"]
            duplicate=None
            if not self.traces:
                duplicate=cam.decide(self.epoch,seq,False,box)
                if duplicate["reason"]!="cancelled":
                    raise RuntimeError("duplicate submission")
            last=(seq,pixels,box) if reason=="shown" else None
            self.schedule(seq,result)
            self.traces.append(dict(waiting=waiting,sampled=sampled,event=event,digest=digest(image),
                started=started,computed=computed,status=status,box=box,injection=injected,duplicate=duplicate,**result))
            if reason not in ("shown","superseded"):
                break

    def close(self):
        if self.timer is not None:
            self.timer.cancel()
            self.timer.join(timeout=.25)
            if self.timer.is_alive():
                raise RuntimeError("expiry timer still active")
        return dict(reads=self.traces,clears=sorted(self.retractions,key=lambda c:c["at"]))
