"""High-resolution local matching plus a same-frame, whole-image ambiguity veto."""
from copy import copy
import math

import cv2
import numpy as np

from competition import PoseMotion


def doubled(frame):
    return cv2.resize(frame,None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST)


def to_native(box):
    return tuple(round(v/2) for v in box) if box else None


class LocalPose:
    """Propose in the enlarged grid. A proposal alone must not be published."""
    def __init__(self, image, selection, stamp):
        self.model=PoseMotion(image,selection,stamp)

    @staticmethod
    def shift(point,dx,dy):
        return point[0]+dx,point[1]+dy

    def propose(self, image, stamp):
        m=self.model
        if m.failure:
            return "needs_selection",None
        if not m._valid(image) or image.shape!=m.shape:
            return "geometry",None
        cx,cy=m.center
        # The initial acquisition is tied to the explicit selection. Subsequent
        # windows include the previous full box plus a bounded motion margin.
        span=max(m.crop[2:])*m.scale
        reach=math.ceil(span*(.72 if m.pose is None else 1.25))
        x0,y0=max(0,int(cx)-reach),max(0,int(cy)-reach)
        window=image[y0:int(cy)+reach,x0:int(cx)+reach]
        probe=copy(m)
        probe.shape=window.shape
        probe.center=self.shift(m.center,-x0,-y0)
        if m.previous is not None:
            probe.previous=self.shift(m.previous[0],-x0,-y0),m.previous[1]
        if m.pose is not None:
            probe.pose=(m.pose[0]-x0,m.pose[1]-y0,*m.pose[2:])
        # Search nearby scales first and retain the original detector for misses.
        nearby=sorted(m.bank,key=lambda t:abs(math.log(t[0]/m.scale)))[:3]
        limited=copy(probe)
        limited.bank=nearby
        status,box=limited.observe(window,stamp)
        if status in ("lost","appearance","clipped"):
            status,box=probe.observe(window,stamp)
        else:
            probe=limited
        if box is None:
            return status,None
        result=(box[0]+x0,box[1]+y0,*box[2:])
        if probe.previous is not None:
            probe.previous=self.shift(probe.previous[0],x0,y0),probe.previous[1]
        probe.center=self.shift(probe.center,x0,y0)
        probe.shape=m.shape
        probe.pose=result
        probe.bank=m.bank
        # Do not advance the motion state until the veto passes.
        return result,probe


class Competition:
    """Scan the full field of view, regardless of where the local matcher looked."""
    def __init__(self, frame, selection, stamp):
        reference=PoseMotion(frame,selection,stamp)
        # Preserve detail for small/high-frequency glyphs; otherwise use half grid.
        gray=cv2.cvtColor(reference.original,cv2.COLOR_BGR2GRAY)
        texture=float(cv2.Laplacian(gray,cv2.CV_32F).std())
        self.divisor=1 if min(gray.shape)<24 or texture>160 else 2
        self.shape=frame.shape
        self.levels=[]
        self.ox,self.oy,_,_=reference.crop
        for scale,_,p in reference.bank:
            h,w=p.shape
            if self.divisor!=1:
                p=cv2.resize(p,(round(w/2),round(h/2)),interpolation=cv2.INTER_AREA)
            if min(p.shape)<6 or p.std()<6:
                raise ValueError("insufficient global detail")
            self.levels.append((scale,p))

    def check(self, frame, expected):
        if frame.shape!=self.shape:
            return "geometry"
        gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
        d=self.divisor
        if d!=1:
            gray=cv2.resize(gray,((gray.shape[1]+1)//2,(gray.shape[0]+1)//2),interpolation=cv2.INTER_AREA)
        x,y,bw,bh=expected
        inside=-1.
        outside=-1.
        for scale,p in self.levels:
            h,w=p.shape
            result=cv2.matchTemplate(gray,p,cv2.TM_CCOEFF_NORMED)
            if not np.isfinite(result).all():
                return "invalid"
            # A mask around the proposed center suppresses only the response cluster
            # for the same glyph. Keep all other positions, including ROI borders.
            cx=round((x+bw/2)/d-w/2)
            cy=round((y+bh/2)/d-h/2)
            rx,ry=max(2,w//3),max(2,h//3)
            left,top=max(0,cx-rx),max(0,cy-ry)
            right,bottom=min(cx+rx+1,result.shape[1]),min(cy+ry+1,result.shape[0])
            if left<right and top<bottom:
                focus=result[top:bottom,left:right]
                inside=max(inside,cv2.minMaxLoc(focus)[1])
                focus[:]=-1
            outside=max(outside,cv2.minMaxLoc(result)[1])
        if inside<.78:
            return "unconfirmed"
        if outside>=min(.74,inside-.12):
            return "ambiguous"
        return "unique"


class SplitSearch:
    """Same native input as the 2x workload baseline. No coordinate-only fallback."""
    def __init__(self, frame, selection, stamp):
        self.veto=Competition(frame,selection,stamp)
        self.local=LocalPose(doubled(frame),tuple(2*v for v in selection),stamp)
        self.failure=None

    def observe(self, frame, stamp):
        if self.failure:
            return "needs_selection",None
        if not PoseMotion._valid(frame) or frame.shape!=self.veto.shape:
            self.failure="geometry"
            return self.failure,None
        proposal,pending=self.local.propose(doubled(frame),stamp)
        if pending is None:
            self.failure=proposal
            return self.failure,None
        box=to_native(proposal)
        verdict=self.veto.check(frame,box)
        if verdict!="unique":
            self.failure=verdict
            return verdict,None
        self.local.model=pending
        return "match",box
