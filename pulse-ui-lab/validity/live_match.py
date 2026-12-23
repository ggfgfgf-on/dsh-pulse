"""One online matcher. It has no access to fixture states or the offline tape."""
import time
import cv2
from adapter import MS
from shared import PhaseGuard,Validity
from freshness import unchanged
from run import digest,wait_until
from observer import Observer as BaseObserver


class TimedObserver(BaseObserver):
    def run(self):
        cam=self.cam
        detector=last=None
        timer=Validity(cam.rule)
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
                    detector=PhaseGuard(pixels,self.selection,timestamp)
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
            ttl,phase=timer.limit(event["arrived"]/MS,box) if box else (75,"lost")
            result=cam.bounded(self.epoch,seq,box,ttl)
            reason=result["reason"]
            duplicate=None
            if not self.traces:
                duplicate=cam.bounded(self.epoch,seq,box,75)
                if duplicate["reason"]!="cancelled":
                    raise RuntimeError("duplicate submission")
            last=(seq,pixels,box) if reason=="shown" else None
            self.schedule(seq,result)
            self.traces.append(dict(waiting=waiting,sampled=sampled,event=event,digest=digest(image),
                ttl=ttl,phase=phase,route=detector.route if detector else None,
                started=started,computed=computed,status=status,box=box,injection=injected,duplicate=duplicate,**result))
            if reason not in ("shown","superseded","aged"):
                break
