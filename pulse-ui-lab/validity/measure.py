"""Same WGC frame and matching path in all arms. Only the evidence deadline changes."""
import concurrent.futures
import gzip
import json
import platform
import sys
import time
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np
import psutil

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from shared import MS,TimedCamera,plan,render
from live_match import TimedObserver
import collect
from run import hashes
from score import require

INPUTS=("Bounded.cpp","shared.py","live_match.py","measure.py","build.py","PROTOCOL.zh.md",
        *("../online/"+name for name in ("Online.cpp","Session.cpp","session.py","adapter.py","observer.py","collect.py","scenarios.py")),
        *("../frameclock/"+name for name in ("FrameSource.cpp","Wake.cpp","native.py","wake.py","fixture.py","run.py","score.py")),
        *("../../dsh-pulse/visual/"+name for name in ("validity.py","split_search.py","phase_guard.py","motion.py",
                                                  "track.py","competition.py","freshness.py","pacing.py")))


def run(dll,mode,folder):
    require(mode in ("pilot","run") and folder.parent==base,"fresh child directory required")
    repeats=1 if mode=="pilot" else 30
    groups=plan(repeats)
    snapshot=hashes(base,INPUTS)
    folder.mkdir()
    start=time.monotonic_ns()
    with TimedCamera(dll) as cam, concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        with (patch.object(collect,"Observer",TimedObserver),patch.object(collect,"stimulus",render),
              (folder/"app.jsonl").open("x") as app,(folder/"observations.jsonl").open("x") as log,
              gzip.open(folder/"raw.gz","xb",compresslevel=1) as raw):
            for epoch,(scene,seed,rule) in enumerate(groups,1):
                cam.rule=rule
                # play() joins the worker before moving to the next epoch.
                row=collect.play(cam,pool,(scene,seed,"clear"),epoch,raw,app)
                row["rule"]=rule
                print(json.dumps(row,separators=(",",":")),file=log,flush=True)
    require(snapshot==hashes(base,INPUTS),"versions changed during measurement")
    result=dict(repeats=repeats,trials=len(groups),os=platform.version(),ticksPerMs=MS,python=sys.version.split()[0],
                opencv=cv2.__version__,threads=cv2.getNumThreads(),numpy=np.__version__,psutil=psutil.__version__,
                elapsedMs=(time.monotonic_ns()-start)/1e6,peakBytes=psutil.Process().memory_info().peak_wset,
                sources=snapshot,files=hashes(folder,collect.FILES))
    with (folder/"manifest.json").open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps({k:v for k,v in result.items() if k not in ("sources","files")}))


if __name__=="__main__":
    run(sys.argv[1],sys.argv[2],Path(sys.argv[3]).resolve())
