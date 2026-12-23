"""Optional motion estimator for exact repeats observed inside a short capture burst."""
import math

import numpy as np

from motion import MotionTracker


class DistinctMotion(MotionTracker):
    """Do not extrapolate velocity when the *whole* observation has not changed.

    The result is a proposal only. The refresh gate must confirm it on another
    capture. An identical observation never extends the 75 ms reuse window.
    """
    def __init__(self, image, selection, timestamp):
        super().__init__(image, selection, timestamp)
        self.last_frame = None
        self.last_box = None
        self.last_seen = None

    def observe(self, image, timestamp):
        if self.failure:
            return "needs_selection", None
        if not math.isfinite(timestamp) or (self.last_seen is not None and timestamp <= self.last_seen):
            return self._stop("stale")
        self.last_seen = timestamp
        if (self.last_frame is not None and 0 < timestamp-self.timestamp < .075 and
                self._valid(image) and np.array_equal(self.last_frame,image)):
            return "match", self.last_box
        status, box = super().observe(image,timestamp)
        if box is not None:
            self.last_frame = image.copy()
            self.last_box = box
        return status, box
