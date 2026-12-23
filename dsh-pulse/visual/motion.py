"""Experimental pixel-only tracking. A loss stays latched until an explicit new selection."""
import math

import cv2
import numpy as np

from track import core_rect


class MotionTracker:
    """BGR observations, monotonic timestamps in seconds, boxes in frame pixels.

    The crop is immutable. Motion can veto a match but never publish a prediction.
    Construct a new instance for a new user selection (including after a loss).
    """

    def __init__(self, image, selection, timestamp):
        x, y, width, height = selection
        if (not self._valid(image) or not math.isfinite(timestamp) or
                not (12 <= width <= 384 and 12 <= height <= 384 and
                     0 <= x <= image.shape[1] - width and 0 <= y <= image.shape[0] - height)):
            raise ValueError("invalid selection")
        anchor = image[y:y+height, x:x+width].copy()
        ox, oy, cw, ch = core_rect(anchor)
        template = anchor[oy:oy+ch, ox:ox+cw]
        if cv2.cvtColor(template, cv2.COLOR_BGR2GRAY).std() < 10:
            raise ValueError("insufficient contrast")
        self.original = template
        self.shape = image.shape
        self.bank = []
        sizes = set()
        for exponent in range(-5, 6):
            scale = 1.08 ** exponent
            w, h = round(cw*scale), round(ch*scale)
            if min(w, h) < 8 or w > image.shape[1] or h > image.shape[0] or (w, h) in sizes:
                continue
            sizes.add((w, h))
            patch = cv2.resize(template, (w, h), interpolation=cv2.INTER_LINEAR)
            self.bank.append((scale, patch, cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY)))
        self.crop = ox, oy, width, height
        self.center = (x + width/2, y + height/2)
        self.scale = 1.0
        self.previous = None
        self.timestamp = timestamp
        self.failure = None

    @staticmethod
    def _valid(image):
        return (isinstance(image, np.ndarray) and image.dtype == np.uint8 and
                image.ndim == 3 and image.shape[2] == 3 and
                20 <= image.shape[0] <= 960 and 20 <= image.shape[1] <= 1440)

    def _stop(self, reason):
        self.failure = reason
        return reason, None

    def observe(self, image, timestamp):
        if self.failure:
            return "needs_selection", None
        if not self._valid(image) or image.shape != self.shape:
            return self._stop("geometry")
        dt = timestamp - self.timestamp
        if not math.isfinite(dt) or dt < 0 or dt > .750 or (self.previous is not None and dt == 0):
            return self._stop("stale")
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        if np.ptp(gray) < 24:
            return self._stop("blank")
        # Search globally even when the expected motion is small. A local search alone
        # can miss an identical second object approaching from outside the search area.
        peaks = []
        for scale, patch, pattern in self.bank:
            h, w = pattern.shape
            scores = cv2.matchTemplate(gray, pattern, cv2.TM_CCOEFF_NORMED)
            if not np.isfinite(scores).all():
                return self._stop("invalid")
            for _ in range(2):
                _, score, _, (x, y) = cv2.minMaxLoc(scores)
                if score < .78:
                    break
                peaks.append((score, x, y, scale, patch))
                dx, dy = max(2, w//3), max(2, h//3)
                scores[max(0,y-dy):y+dy+1, max(0,x-dx):x+dx+1] = -1
        if not peaks:
            return self._stop("lost")
        best, x, y, scale, patch = max(peaks, key=lambda p:p[0])
        # Refine only around a plausible coarse maximum. A global runner-up still
        # vetoes ambiguity: this is not permission to ignore a second object.
        if best < .96:
            coarse = scale
            cx, cy = x+patch.shape[1]/2, y+patch.shape[0]/2
            sizes = set()
            for s in (coarse / math.sqrt(1.08), coarse * math.sqrt(1.08)):
                # A rasterized edge can round independently on either axis.
                dw, dh = self.original.shape[1]*s, self.original.shape[0]*s
                for tw in (math.floor(dw), math.ceil(dw)):
                    for th in (math.floor(dh), math.ceil(dh)):
                        sizes.add((tw,th))
            for tw, th in sorted(sizes):
                s = .5*(tw/self.original.shape[1] + th/self.original.shape[0])
                x0 = max(0, math.floor(cx-tw/2)-3)
                y0 = max(0, math.floor(cy-th/2)-3)
                local = gray[y0:math.ceil(cy+th/2)+3, x0:math.ceil(cx+tw/2)+3]
                if min(tw, th) < 8 or local.shape[0] < th or local.shape[1] < tw:
                    continue
                refined = cv2.resize(self.original, (tw,th), interpolation=cv2.INTER_LINEAR)
                scores = cv2.matchTemplate(local, cv2.cvtColor(refined, cv2.COLOR_BGR2GRAY),
                                           cv2.TM_CCOEFF_NORMED)
                _, score, _, (rx,ry) = cv2.minMaxLoc(scores)
                if score > best:
                    best, x, y, scale, patch = score, rx+x0, ry+y0, s, refined
        if best < .88:
            return self._stop("lost")
        h, w = patch.shape[:2]
        for score, px, py, _, other in peaks:
            if score < min(.84, best-.10):
                continue
            if (abs(px+other.shape[1]/2-x-w/2) > w/3 or
                    abs(py+other.shape[0]/2-y-h/2) > h/3):
                return self._stop("ambiguous")
        diff = cv2.absdiff(image[y:y+h, x:x+w], patch)
        if max(cv2.mean(diff)[:3]) > 22 or np.count_nonzero(diff.max(axis=2) > 72) > 0.16*w*h:
            return self._stop("appearance")
        ox, oy, width, height = self.crop
        left, top = x-round(ox*scale), y-round(oy*scale)
        bw, bh = round(width*scale), round(height*scale)
        if not (0 <= left <= image.shape[1]-bw and 0 <= top <= image.shape[0]-bh):
            return self._stop("clipped")
        current = (left+bw/2, top+bh/2)
        # Hard spatial bound plus a limited constant-velocity consistency test.
        radius = max(width, height)*self.scale
        if not .70 <= scale/self.scale <= 1.42 or math.dist(current,self.center) > 1.10*radius:
            return self._stop("jump")
        if self.previous is None:
            if math.dist(current,self.center) > 2 or abs(scale-1) > .10:
                return self._stop("seed_mismatch")
        else:
            position, last_dt = self.previous
            if last_dt > 0:
                ratio = min(1.5,dt/last_dt)
                predicted = tuple(a+(a-b)*ratio for a,b in zip(self.center,position))
                if math.dist(predicted,current) > .85*radius:
                    return self._stop("motion")
        self.previous = self.center, dt
        self.center, self.scale, self.timestamp = current, scale, timestamp
        return "match", (left, top, bw, bh)
