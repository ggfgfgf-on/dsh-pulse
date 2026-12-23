"""Read-only bridge from a single Sight candidate to measured local observations."""
import base64

import cv2
import numpy as np

from phase_guard import PhaseGuard
from validity import Validity


def pixel_box(packet,width,height):
    """Match Sight.Accept: normalized inclusive endpoints, half-open pixel edges."""
    if type(packet) is not dict or set(packet)!={"kind","id","left","top","right","bottom"}:
        raise ValueError("schema")
    if (packet["kind"]!="candidate" or type(packet["id"]) is not int or
            not 0<=packet["id"]<=2**53-1):
        raise ValueError("packet")
    l,t,r,b=(packet[k] for k in ("left","top","right","bottom"))
    if not all(type(v) is int and 0<=v<=999 for v in (l,t,r,b)) or r<=l or b<=t:
        raise ValueError("coordinates")
    x,y=l*width//1000,t*height//1000
    w,h=((r+1)*width+999)//1000-x,((b+1)*height+999)//1000-y
    if not (12<=w<=384 and 12<=h<=384 and x+w<=width and y+h<=height):
        raise ValueError("size")
    return x,y,w,h


class Handoff:
    """Serialized consumer. The caller seals the native generation independently.

    Original and recent images are local, bounded, lossless BGR copies. Timestamps
    are monotonic milliseconds, including the adapter receive time, never model time.
    """
    MAX_PENDING=12
    MAX_BYTES=12*1024*1024
    MAX_REPLY_MS=200
    MAX_GAP_MS=90
    FIRST_MS=100
    MODES=("same","ends","chain")

    def __init__(self,mode,epoch,geometry,image,seq,stamp):
        if mode not in self.MODES or type(epoch) is not int or not 0<epoch<=2**53-1:
            raise ValueError("binding")
        if (type(seq) is not int or seq<1 or not np.isfinite(stamp) or stamp<0 or
                not self.valid(image) or not geometry):raise ValueError("source")
        self.mode=mode
        self.epoch=epoch
        self.geometry=tuple(geometry)
        self.source=image.copy()
        self.shape=image.shape
        self.seq=seq
        self.start=self.last=stamp
        self.stage="pending"
        self.reason=None
        self.received=None
        self.tracker=None
        self.window=[]
        self.timing=Validity("adaptive")
        self.replayed=0
        self.issued=False

    @staticmethod
    def valid(image):
        return (isinstance(image,np.ndarray) and image.ndim==3 and image.shape[2]==3 and
                image.dtype==np.uint8 and 20<=image.shape[0]<=960 and 20<=image.shape[1]<=1440)

    def request(self,text):
        if self.issued or self.stage!="pending" or not isinstance(text,str) or not text.strip() or len(text)>240:
            raise ValueError("one request per epoch")
        ok,data=cv2.imencode(".jpg",self.source,[cv2.IMWRITE_JPEG_QUALITY,90])
        if not ok:raise ValueError("encoding")
        jpeg=base64.b64encode(data).decode("ascii")
        if len(jpeg)>2400000:raise ValueError("image too large")
        self.issued=True
        return dict(kind="sight",id=self.epoch,text=text,jpeg=jpeg)

    def stop(self,reason):
        if self.stage!="closed":
            self.stage="closed"
            self.reason=reason
            self.window.clear()
            self.tracker=self.source=None
        return self.reason

    def _observe(self,image,stamp):
        status,box=self.tracker.observe(image,stamp/1000)
        if status!="match" or not box:
            self.stop(status)
            return None
        return box,self.timing.limit(stamp,box)[0]

    def accept(self,packet,received,geometry):
        if self.stage!="pending" or not self.issued:return "inactive"
        if type(packet) is not dict or type(packet.get("id")) is not int:return self.stop("invalid")
        if packet["id"]!=self.epoch:return "foreign"
        if tuple(geometry)!=self.geometry:return self.stop("geometry")
        if not np.isfinite(received) or not self.start<=received<self.start+self.MAX_REPLY_MS:
            return self.stop("timeout")
        if packet.get("kind")=="pause" and set(packet)=={"kind","id"}:return self.stop("pause")
        try:
            box=pixel_box(packet,self.shape[1],self.shape[0])
        except ValueError:
            return self.stop("invalid")
        self.received=received
        try:
            self.tracker=PhaseGuard(self.source,box,self.start/1000)
            initial=self._observe(self.source,self.start)
        except ValueError:
            return self.stop("invalid-seed")
        if not initial:return self.reason
        if initial[0]!=box:return self.stop("seed-mismatch")
        self.stage="confirm"
        for stamp,image in self.window:
            self.replayed+=1
            if not self._observe(image,stamp):return self.reason
        self.window.clear()
        return "confirm"

    def frame(self,image,epoch,geometry,seq,stamp):
        """Return a proposed box only on fresh post-reply evidence. No publication here."""
        if self.stage=="closed":return None
        if epoch!=self.epoch or tuple(geometry)!=self.geometry or not self.valid(image) or image.shape!=self.shape:
            self.stop("geometry");return None
        if type(seq) is not int or seq<=self.seq or not np.isfinite(stamp) or stamp<=self.last:
            self.stop("order");return None
        if self.mode=="chain" and (seq!=self.seq+1 or stamp-self.last>self.MAX_GAP_MS):
            self.stop("gap");return None
        self.seq=seq;self.last=stamp
        if self.stage!="tracking" and self.mode=="same" and not np.array_equal(image,self.source):
            self.stop("changed");return None
        if self.stage=="pending":
            if self.mode=="chain":
                if len(self.window)>=self.MAX_PENDING or (len(self.window)+2)*image.nbytes>self.MAX_BYTES:
                    self.stop("overflow");return None
                self.window.append((stamp,image.copy()))
            return None
        if self.stage=="confirm":
            if stamp<self.received:
                if self.mode=="chain":
                    self.replayed+=1
                    self._observe(image,stamp)
                return None
            if stamp>=self.received+self.FIRST_MS:
                self.stop("no-fresh-frame");return None
        return self._observe(image,stamp)

    def committed(self,status):
        if self.stage not in ("confirm","tracking"):return
        if status!="shown":
            self.stop(status);return
        self.stage="tracking"
        self.source=None
