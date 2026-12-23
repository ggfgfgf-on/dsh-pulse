"""Experimental admission check for the reduced competition map."""
import cv2
import numpy as np

from competition import PoseMotion
from split_search import SplitSearch


def minimum_fidelity(template):
    """Measure normalized retained structure for every 2x2 sampling phase."""
    gray=cv2.cvtColor(template,cv2.COLOR_BGR2GRAY)
    h,w=gray.shape
    values=[]
    for y in (0,1):
        for x in (0,1):
            padded=cv2.copyMakeBorder(gray,y,2+h%2-y,x,2+w%2-x,cv2.BORDER_REPLICATE)
            reduced=cv2.resize(padded,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA)
            full=cv2.resize(reduced,None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST)
            restored=full[y:y+h,x:x+w]
            if min(cv2.meanStdDev(restored)[1].flat)<6:
                return 0.
            values.append(float(cv2.matchTemplate(gray,restored,cv2.TM_CCOEFF_NORMED)[0,0]))
    return min(values) if np.isfinite(values).all() else 0.


class PhaseGuard:
    """Choose once per selection. Never switch search modes to rescue a rejected match."""
    MIN_FIDELITY=.90

    def __init__(self,frame,selection,stamp):
        native=PoseMotion(frame,selection,stamp)
        self.fidelity=minimum_fidelity(native.original)
        # Odd frame dimensions alter the effective downscale grid across the image.
        self.route="native"
        self.worker=native
        h,w=frame.shape[:2]
        if (self.fidelity>=self.MIN_FIDELITY and not (h%2 or w%2) and
                min(native.original.shape[:2])>=24 and max(selection[2:])<=192 and h<=480 and w<=720):
            self.worker=SplitSearch(frame,selection,stamp)
            self.route="split"

    def observe(self,frame,stamp):
        return self.worker.observe(frame,stamp)
