"""Choose a scoped set of appearances from a fresh selection, or keep pixel tracking."""
import cv2
import numpy as np
from pixel_follow import PixelFollow, crop_at
from view_bank import ViewBank, bands, normalized


def select_family(image, region, groups):
    if not groups:
        return None
    x, y, w, h = crop_at(image, region)
    patch = cv2.resize(image[y:y+h, x:x+w], (32, 32), interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY)
    if gray.std() < 14:
        return None
    shape = normalized(cv2.GaussianBlur(gray, (3, 3), .8))
    colour = bands(patch)
    candidates = []
    for position, items in enumerate(groups):
        bank = ViewBank(items)
        scores = []
        for size, _, anchor, chroma in bank.views:
            if not .65 <= (w/h) / (size[0]/size[1]) <= 1.55:
                continue
            correlation = float(np.sum(shape * anchor))
            difference = float(np.mean(np.abs(chroma - colour)))
            if difference <= 2.65 and correlation >= .79:
                scores.append(correlation - .025*difference)
        if scores:
            candidates.append((max(scores), position, bank))
    candidates.sort(key=lambda c:c[0], reverse=True)
    if not candidates or candidates[0][0] < .8:
        return None
    if len(candidates) > 1 and candidates[0][0] - candidates[1][0] < .075:
        return None
    _, position, bank = candidates[0]
    try:
        bank.prepare(image.shape[1], image.shape[0])
    except ValueError:
        return None
    bank.origin = 0
    bank.scene = cv2.resize(image, (12, 8), interpolation=cv2.INTER_AREA)
    bank.cooperative = True
    return position, bank


def separate(a, b):
    for i in (0, 1):
        gap = abs(a[i] + a[i+2] - b[i] - b[i+2])
        if gap > .95 * min(a[i+2]-a[i], b[i+2]-b[i]):
            return True
    return False


class AutoFollow:
    def __init__(self, region, groups):
        if not isinstance(groups, list) or len(groups)>4:
            raise ValueError("invalid")
        self.groups = groups
        self.pixel = PixelFollow(region)
        self.bank = None
        self.group = 0
        self.segment = 1
        self.seen = False
        self.visible = False
        self.view_segment = None

    def step(self, image, stamp, control=None, gap=False):
        if self.groups is not None:
            match = select_family(image, self.pixel.region, self.groups)
            self.groups = None
            if match:
                position, self.bank = match
                self.group = position+1
        current = self.pixel.step(image, stamp, control)
        source = "recovery" if self.pixel.hold is not None or self.pixel.rescue else "pixel"
        if self.bank is None or current["status"] == "stopped":
            return dict(current, route=source, family=self.group)
        # Each route sees the same frame. A disagreement is never a reason to
        # promote a runner-up, or to borrow coordinates from the preceding frame.
        result = self.bank.step(image, stamp, control, gap)
        if result["status"] == "stopped":
            return dict(current, status="stopped", reason=result["reason"], region=None, route="views", family=self.group)
        local, saved = current["region"], result["region"]
        reason = result["reason"]
        if reason == "ambiguous" or current["reason"] in ("unverified", "ambiguous"):
            reason = "unverified" if current["reason"] == "unverified" else "ambiguous"
            saved = None
        elif saved and local and separate(saved, local):
            saved, reason = None, "ambiguous"
        if saved:
            if self.seen and (not self.visible or self.view_segment != result["segment"]):
                self.segment += 1
            self.view_segment = result["segment"]
            self.seen = True
        self.visible = saved is not None
        return dict(current, status="candidate" if saved else "searching", reason=reason,
                    region=saved, segment=self.segment, route="views", family=self.group)
