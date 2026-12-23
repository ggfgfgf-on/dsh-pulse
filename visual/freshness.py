"""Experimental read-only publication policies, independent of any application oracle."""
import numpy as np

from motion import MotionTracker
from pacing import PreviewGate


def unchanged(before, after, box):
    """Compare only the proposed footprint. This cannot rule out an off-box twin."""
    x, y, w, h = box
    if (before.shape != after.shape or before.dtype != after.dtype or min(w,h) < 1 or
            not (0 <= x <= after.shape[1]-w and 0 <= y <= after.shape[0]-h)):
        return False
    return np.array_equal(before[y:y+h, x:x+w], after[y:y+h, x:x+w])


class FrameGate(PreviewGate):
    """Only a tentative change can wait for a fresh observation. Loss stays terminal."""

    def active(self, ticket):
        with self.guard:
            if self.pending is not ticket or self.stopped.is_set():
                return False
            if self.clock()-ticket[1] >= self.limit:
                self._expire_locked()
                return False
            return True

    def remove(self, ticket):
        with self.guard:
            if self.pending is ticket and not self.stopped.is_set() and self.marker is not None:
                self.marker = None
                return self.clock()
            return None

    def defer(self, ticket):
        with self.guard:
            if self.pending is ticket and not self.stopped.is_set():
                now = self.clock()
                if 0 <= now-ticket[1] < self.limit:
                    self.marker = self.pending = None
                    return now, "changed", None
                self._expire_locked()
        return self.finish(ticket, "changed", None)


class CheckedTrack:
    """One immutable selection. No new identity is inferred after a loss or stop."""

    def __init__(self, policy, selection, clock, freq):
        if policy not in ("direct", "verify", "refresh"):
            raise ValueError("invalid publication policy")
        self.gate = FrameGate(clock, freq//1000)
        self.policy = policy
        self.selection = selection
        self.freq = freq
        self.tracker = None
        self.last = None

    def observe(self, ticket, read):
        """read() returns (BGR image, capture ticks). Retain at most one retry."""
        gate = self.gate
        attempts, clears = [], []
        last_image = None

        def capture():
            nonlocal last_image
            last_image, stamp = read()
            return last_image, stamp

        def clear():
            at = gate.remove(ticket)
            if at is not None:
                clears.append(at)

        def issue():
            if not gate.active(ticket):
                return gate.finish(ticket, "cancelled", None)
            pixels, at = capture()
            if not gate.active(ticket):
                return gate.finish(ticket, "cancelled", None)
            if self.policy == "refresh" and self.last is not None:
                if not unchanged(self.last[0], pixels, self.last[1]):
                    clear()
            if self.tracker is None:
                self.tracker = MotionTracker(pixels, self.selection, at/self.freq)
            for turn in range(2):
                if not gate.active(ticket):
                    return gate.finish(ticket, "cancelled", None)
                status, box = self.tracker.observe(pixels, at/self.freq)
                rec = dict(status=status, box=box, done=gate.clock())
                attempts.append(rec)
                if box is None or self.policy == "direct" or not gate.active(ticket):
                    return gate.finish(ticket, status, box)
                newer, stamp = capture()
                rec["stable"] = stamp > at and unchanged(pixels, newer, box)
                if rec["stable"]:
                    return gate.finish(ticket, status, box)
                clear()
                if stamp <= at or pixels.shape != newer.shape:
                    return gate.finish(ticket, "invalid", None)
                if self.policy != "refresh" or turn:
                    return gate.defer(ticket)
                # Reuse the just-captured frame but still require a global match and
                # one more fresh check. Never drive the tracker with predicted pixels.
                pixels, at = newer, stamp

        try:
            published, reason, marker = issue()
        except Exception:
            gate.stop()
            raise
        if marker is not None:
            self.last = (last_image, marker)
        else:
            self.last = None
        return dict(attempts=attempts,clears=clears,published=published,reason=reason,marker=marker)
