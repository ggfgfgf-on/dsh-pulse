"""Bounded pre-tracking for a delayed, read-only single-box suggestion."""
from dataclasses import dataclass
import math

import cv2
import numpy as np

from handoff import Handoff,pixel_box
from phase_guard import PhaseGuard
from validity import Validity


def components(image):
    """Isolated, high-contrast shapes on a quiet background. No semantic labels."""
    height,width=image.shape[:2]
    rim=np.concatenate([image[0],image[-1],image[:,0],image[:,-1]])
    bg=tuple(int(x) for x in np.median(rim,axis=0))
    mask=cv2.bitwise_not(cv2.inRange(cv2.absdiff(image,bg),(0,0,0),(30,30,30)))
    mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8))
    contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    boxes=[]
    for contour in contours:
        x,y,w,h=cv2.boundingRect(contour)
        if min(w,h)<10 or max(w,h)>112 or max(w,h)>4*min(w,h):continue
        if x<3 or y<3 or x+w+3>width or y+h+3>height:continue
        boxes.append((x-3,y-3,w+6,h+6))
    return sorted(boxes)


def aligns(a,b):
    x,y,w,h=a;u,v,p,q=b
    shared=max(0,min(x+w,u+p)-max(x,u))*max(0,min(y+h,v+q)-max(y,v))
    distance=math.hypot((x+w/2-u-p/2)/p,(y+h/2-v-q/2)/q)
    return shared>=.44*(w*h+p*q-shared) and distance<=.24


@dataclass
class Track:
    origin: tuple
    worker: object
    clock: object
    reason: str|None=None
    lost_at: int|None=None
    box: tuple|None=None
    ttl: int=0

    def retire(self,reason,seq):
        if not self.reason:
            self.reason=reason;self.lost_at=seq
            self.worker=self.clock=self.box=None
            self.ttl=0

    def see(self,frame,stamp,seq):
        if self.reason:return
        status,box=self.worker.observe(frame,stamp/1000)
        if status!="match" or box is None:
            self.retire(status,seq);return
        if self.box is None and box!=self.origin:
            self.retire("origin",seq);return
        self.box=box
        self.ttl=self.clock.limit(stamp,box)[0]


class Continuity(Handoff):
    """Consume each image once. Nothing is publishable until a reply and a fresh frame."""
    MAX_TRACKS=4
    MAX_REPLY_MS=4000
    MAX_SEEN=100
    FIRST_MS=120
    MAX_GAP_MS=90

    def __init__(self,epoch,task,geometry,frame,seq,stamp):
        if not isinstance(task,str) or not task.strip() or len(task)>240:raise ValueError("task")
        super().__init__("chain",epoch,geometry,frame,seq,stamp)
        self.task=task
        self.entries=[]
        self.selected=None
        self.seen=1
        self.peak=0
        self.origin_seq=seq
        self.started=False

    def prepare(self):
        if self.started or not self.issued or self.stage!="pending":return self.stop("invalid-order")
        self.started=True
        boxes=components(self.source)
        if not boxes:return self.stop("no-candidate")
        if len(boxes)>self.MAX_TRACKS:return self.stop("over-capacity")
        for box in boxes:
            try:
                worker=PhaseGuard(self.source,box,self.start/1000)
                track=Track(box,worker,Validity("adaptive"))
                track.see(self.source,self.start,self.seq)
            except ValueError:
                track=Track(box,None,None,"invalid-seed",self.seq)
            self.entries.append(track)
        self.peak=len(self.entries)
        return self.stage

    def request(self):
        return super().request(self.task)

    def stop(self,reason):
        for track in self.entries:track.retire(reason,self.seq)
        self.selected=None
        return super().stop(reason)

    def accept(self,packet,received,geometry,task):
        if self.stage!="pending" or not self.started:return "inactive"
        if not isinstance(packet,dict) or type(packet.get("id")) is not int:return self.stop("invalid")
        if packet["id"]!=self.epoch:return "foreign"
        if task!=self.task:return self.stop("task-changed")
        if tuple(geometry)!=self.geometry:return self.stop("geometry")
        if not math.isfinite(received) or not self.start<=received<self.start+self.MAX_REPLY_MS:
            return self.stop("timeout")
        if packet=={"kind":"pause","id":self.epoch}:return self.stop("pause")
        try:box=pixel_box(packet,self.shape[1],self.shape[0])
        except ValueError:return self.stop("invalid")
        # Include dead tracks in the join: never silently substitute a nearby live one.
        options=[row for row in self.entries if aligns(box,row.origin)]
        if len(options)!=1:return self.stop("unresolved")
        self.selected=options[0]
        if self.selected.reason:return self.stop(self.selected.reason)
        for entry in self.entries:
            if entry is not self.selected:entry.retire("not-selected",self.seq)
        self.received=received;self.stage="confirm"
        self.source=None
        return self.stage

    def frame(self,image,epoch,geometry,seq,stamp):
        if self.stage=="closed":return None
        if not self.started or epoch!=self.epoch or tuple(geometry)!=self.geometry or not self.valid(image) or image.shape!=self.shape:
            self.stop("geometry");return None
        if type(seq) is not int or seq!=self.seq+1 or not math.isfinite(stamp) or not 0<stamp-self.last<=self.MAX_GAP_MS:
            self.stop("gap");return None
        if self.stage=="pending" and (self.seen>=self.MAX_SEEN or stamp>=self.start+self.MAX_REPLY_MS):
            self.stop("timeout");return None
        self.seq=seq;self.last=stamp;self.seen+=1
        for track in self.entries:track.see(image,stamp,seq)
        if self.stage=="pending":return None
        if self.selected.reason:
            self.stop(self.selected.reason);return None
        if self.stage=="confirm":
            if stamp<self.received:return None
            if stamp>=self.received+self.FIRST_MS:
                self.stop("no-fresh-frame");return None
        return self.selected.box,self.selected.ttl

    def snapshot(self):
        return [dict(origin=row.origin,box=row.box,reason=row.reason,lost=row.lost_at) for row in self.entries]
