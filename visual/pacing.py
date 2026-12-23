"""Experimental capture pacing. Only accepted boxes and their timestamps are inputs."""
import math
import threading


class Pacer:
    """Single-flight scheduler. No catch-up bursts or changes to match thresholds."""
    MIN_MS = 32
    PERIODS = {"fast": 32, "medium": 48, "panel": 145}

    def __init__(self, policy):
        if policy not in (*self.PERIODS, "adaptive"):
            raise ValueError("unknown policy")
        self.policy = policy
        self.previous = None
        self.quiet = 0
        self.period = self.PERIODS.get(policy, self.MIN_MS)

    def accept(self, stamp, box):
        """stamp is monotonic seconds; rejected/late results never update this state."""
        if not math.isfinite(stamp) or (self.previous and stamp <= self.previous[0]):
            raise ValueError("nonmonotonic observation")
        x, y, w, h = box
        if min(w,h) <= 0 or not all(map(math.isfinite,box)):
            raise ValueError("invalid box")
        center = x + w/2, y + h/2
        size = max(w,h)
        if self.policy == "adaptive" and self.previous:
            old_time, prior, span = self.previous
            speed = math.dist(center,prior) / span
            scale = abs(math.log(size/span))
            # Prefer a short interval during motion, including a size-only change.
            # Require consecutive quiet observations before reducing the capture rate.
            if speed > .035 or scale > .035:
                self.quiet = 0
                load = max(speed,2*scale) / (stamp-old_time)
                self.period = max(self.MIN_MS, min(48, round(220/max(load,1))))
            else:
                self.quiet += 1
                if self.quiet >= 3:
                    self.period = min(48, self.period+8)
        self.previous = stamp,center,size
        return self.period

    def next_due(self, issued, completed, ticks_per_ms):
        """First unmissed start after a completed request; never enqueue old ticks."""
        if completed < issued or ticks_per_ms <= 0:
            raise ValueError("invalid clock")
        step = self.period*ticks_per_ms
        missed = (completed-issued)//step
        return issued + (missed+1)*step, missed


class PreviewGate:
    """Invalidation and publication use one lock. It is never held over capture or inference."""
    MAX_AGE_MS = 75

    def __init__(self, clock, ticks_per_ms):
        self.clock, self.limit = clock, ticks_per_ms*self.MAX_AGE_MS
        self.guard = threading.Lock()
        self.generation = 1
        self.marker = None
        self.stopped = threading.Event()
        self.cut = None
        self.expired = None
        self.pending = None

    def begin(self, deadline=None):
        with self.guard:
            if self.stopped.is_set() or self.pending is not None:
                return None
            # Admission and issue share one clock reading, including at the exact cutoff.
            issued = self.clock()
            if deadline is not None and issued >= deadline:
                return None
            self.pending = self.generation, issued
            return self.pending

    def stop(self):
        received = self.clock()
        with self.guard:
            if self.cut is not None:
                return self.cut
            in_flight = self.pending is not None
            self.pending = None
            self.generation += 1
            had_marker = self.marker is not None
            self.marker = None
            self.cut = dict(received=received, invalidated=self.clock(), busy=in_flight, had_marker=had_marker)
            self.stopped.set()
            return self.cut

    def expire(self, ticket):
        """Can run on a watchdog thread even while the detector is blocked."""
        with self.guard:
            if self.pending is not ticket or self.stopped.is_set():
                return False
            if self.clock()-ticket[1] < self.limit:
                return False
            self._expire_locked()
            return True

    def _expire_locked(self):
        self.generation += 1
        self.pending = None
        self.marker = None
        self.expired = self.clock()
        self.stopped.set()

    def finish(self, ticket, reason, box):
        with self.guard:
            now = self.clock()
            if self.stopped.is_set() or ticket[0] != self.generation:
                return now, "expired" if self.expired is not None else "cancelled", None
            if self.pending is not ticket:
                raise RuntimeError("response without request")
            if not 0 <= now-ticket[1] < self.limit:
                self._expire_locked()
                return now, "expired", None
            self.pending = None
            if reason != "match" or box is None:
                self.generation += 1
                self.marker = None
                self.stopped.set()
            else:
                self.marker = box
            return now, reason, self.marker
