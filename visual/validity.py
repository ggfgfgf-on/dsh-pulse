"""Bound the lifetime of a measured visual marker. Never generate a position."""
import math
from collections import deque
from statistics import median


class Validity:
    """One instance per selection. Only consumed WGC timestamps and measured boxes enter."""

    MAX_MS=75
    SHORT_MS=12
    MIN_MS=8
    RULES=("long","short","adaptive")

    def __init__(self,rule):
        if rule not in self.RULES:
            raise ValueError("unknown timing policy")
        self.rule=rule
        self.previous=None
        self.velocity=None
        self.intervals=deque(maxlen=5)
        self.quiet=0
        self.last_limit=self.MAX_MS

    def limit(self,stamp_ms,box):
        """Return a duration since arrival, never a duration since inference ended."""
        if not math.isfinite(stamp_ms) or (self.previous and stamp_ms<=self.previous[0]):
            raise ValueError("invalid observation clock")
        if len(box)!=4 or not all(map(math.isfinite,box)) or min(box[:2])<0 or min(box[2:])<=0:
            raise ValueError("invalid observation geometry")
        x,y,w,h=box
        center=(x+w/2,y+h/2)
        size=max(w,h)
        old=self.previous
        self.previous=(stamp_ms,center,size)
        if self.rule=="long":
            return self.MAX_MS,"fixed"
        if self.rule=="short":
            return self.SHORT_MS,"fixed"
        if not old:
            return self.MAX_MS,"initial"
        dt=stamp_ms-old[0]
        dx,dy=center[0]-old[1][0],center[1]-old[1][1]
        distance=math.hypot(dx,dy)
        scale=abs(math.log(size/old[2]))
        if dt>self.MAX_MS:
            # After a long gap do not extrapolate the old trend or grant a long lease.
            self.intervals.clear()
            self.velocity=None
            self.quiet=0
            self.last_limit=self.SHORT_MS
            return self.last_limit,"gap"
        if distance<=1.5 and scale<.035:
            self.quiet+=1
            if self.quiet>=2:
                self.intervals.clear()
                self.velocity=None
                self.last_limit=self.MAX_MS
            return self.last_limit,"quiet"
        self.quiet=0
        self.intervals.append(dt)
        cadence=median(self.intervals)
        deviation=median(abs(v-cadence) for v in self.intervals)
        speed=distance/dt
        reason="moving"
        # A faster displacement, jitter or a sharp turn reduces the estimated safe
        # horizon. The current and past observations are never moved or reissued.
        reserve=min(8.,3.+4*speed+deviation)
        horizon=min(dt,cadence)-reserve
        if self.velocity and speed>0:
            vx,vy=self.velocity
            cosine=(dx*vx+dy*vy)/(distance*math.hypot(vx,vy))
            if cosine<.4:
                horizon*=.65
                reason="turn"
        if scale>=.12:
            horizon*=.85
            reason="scale"
        self.velocity=(dx/dt,dy/dt) if speed>0 else None
        self.last_limit=max(self.MIN_MS,min(self.MAX_MS,round(horizon)))
        return self.last_limit,reason
