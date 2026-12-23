"""Preflight only. Independent frame sequence with no real desktop or UI actions."""
import sys
import time
from collections import Counter
from pathlib import Path

import cv2

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from methods import METHODS
from scenarios import selection,stimulus
from score import stats


if __name__=="__main__":
    for method in ("split","native"):
        for scene in ("burst","move","twin","cover","static","corner"):
            counts=Counter(); duration=[]; detail=[]
            for seed in range(662,668):
                tracker=None
                for i,(offset,raw) in enumerate(stimulus(scene,seed)):
                    frame=cv2.cvtColor(raw,cv2.COLOR_BGRA2BGR)
                    stamp=1+offset/1000
                    start=time.perf_counter_ns()
                    if tracker is None:tracker=METHODS[method](frame,selection(seed),stamp)
                    status,box=tracker.observe(frame,stamp)
                    duration.append((time.perf_counter_ns()-start)/1e6)
                    counts[status]+=1
                    if not box:
                        detail.append((seed,i,status))
                        break
            print(method,scene,dict(counts),stats(duration),detail)
