"""One consumer, three backends. Keep the WGC event gate and scorer unchanged."""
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
from methods import METHODS, MS
from cases import schedule
from session import SessionCamera
from collect import play,FILES
from run import hashes
from score import require
import observer


INPUTS=("measure.py","cases.py","methods.py","build.py","PROTOCOL.zh.md",
        *("../online/"+n for n in ("collect.py","observer.py","scenarios.py","overload.py","audit.py","evaluate.py",
                                   "session.py","Session.cpp","Online.cpp","adapter.py")),
        *("../frameclock/"+n for n in ("native.py","Wake.cpp","FrameSource.cpp","fixture.py","run.py","score.py","wake.py")),
        *("../../dsh-pulse/visual/"+n for n in ("motion.py","competition.py","pacing.py","freshness.py","track.py","split_search.py")))


def measure(dll,mode,folder):
    require(folder.parent==base and mode in ("pilot","run"),"choose an unused child directory")
    repeats=30 if mode=="run" else 1
    tasks=schedule(repeats)
    versions=hashes(base,INPUTS)
    folder.mkdir()
    begin=time.monotonic_ns()
    with SessionCamera(dll) as camera, concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        with (folder/FILES[0]).open("x") as app, (folder/FILES[1]).open("x") as log, gzip.open(folder/FILES[2],"xb",compresslevel=1) as raw:
            for epoch,(scene,seed,method) in enumerate(tasks,1):
                # play joins its only worker before returning. This override is process-local.
                with patch.object(observer,"PoseMotion",METHODS[method]):
                    row=play(camera,pool,(scene,seed,"clear"),epoch,raw,app)
                row["method"]=method
                print(json.dumps(row,separators=(",",":")),file=log,flush=True)
    require(hashes(base,INPUTS)==versions,"changed source")
    result=dict(repeats=repeats,trials=len(tasks),ticksPerMs=MS,os=platform.version(),
                python=sys.version.split()[0],opencv=cv2.__version__,threads=cv2.getNumThreads(),
                numpy=np.__version__,psutil=psutil.__version__,elapsedMs=(time.monotonic_ns()-begin)/1e6,
                peakBytes=psutil.Process().memory_info().peak_wset,sources=versions,files=hashes(folder,FILES))
    with (folder/"manifest.json").open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps({k:v for k,v in result.items() if k not in ("sources","files")}))


if __name__=="__main__":
    measure(sys.argv[1],sys.argv[2],Path(sys.argv[3]).resolve())
