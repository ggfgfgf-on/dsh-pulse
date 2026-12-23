"""Follow-up: force real template matching to overlap WGC arrivals without a sleep."""
import concurrent.futures
import gzip
import json
import platform
import random
import sys
import time
from pathlib import Path
from unittest.mock import patch

import cv2
import psutil

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from adapter import MS
from session import SessionCamera
from collect import play,INPUTS,FILES
from competition import PoseMotion
from run import hashes
from scenarios import POLICIES,plan
from score import require,sha,rows,load
import observer
import audit
from evaluate import validate,detail,summary,contrast


class Enlarged:
    """Increase work by matching at 2x per axis, never alter the captured input or truth."""
    def __init__(self, image, selection, stamp):
        self.worker=PoseMotion(self.scaled(image),tuple(2*v for v in selection),stamp)

    @staticmethod
    def scaled(image):
        return cv2.resize(image,None,fx=2,fy=2,interpolation=cv2.INTER_NEAREST)

    def observe(self,image,stamp):
        status,box=self.worker.observe(self.scaled(image),stamp)
        return status,tuple(round(v/2) for v in box) if box else None


def schedule():
    rng=random.Random(401271)
    previous={seed for _,seed,_ in plan(30)}
    cases=[]
    for j,seed in enumerate(rng.sample(range(50000,1800000),30)):
        seed=seed*3+j%3
        require(seed not in previous,"seed collision")
        choices=list(POLICIES)
        rng.shuffle(choices)
        cases.extend(("burst",seed,p) for p in choices)
    return cases


def measure(dll, folder):
    tasks=schedule()
    inputs=(*INPUTS,"session.py","Session.cpp","overload.py","overload_build.py","LOAD.zh.md",
            "audit.py","evaluate.py","../frameclock/score.py")
    original=hashes(root,inputs)
    folder.mkdir()
    begin=time.monotonic_ns()
    # Isolated test process; all three randomized arms use exactly the same estimator.
    with patch.object(observer,"PoseMotion",Enlarged), SessionCamera(dll) as camera, concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        with (folder/FILES[0]).open("x") as app,(folder/FILES[1]).open("x") as log,gzip.open(folder/FILES[2],"xb",compresslevel=1) as raw:
            for epoch,task in enumerate(tasks,1):
                record=play(camera,pool,task,epoch,raw,app)
                print(json.dumps(record,separators=(",",":")),file=log,flush=True)
    require(hashes(root,inputs)==original,"changed inputs")
    meta=dict(trials=len(tasks),ticksPerMs=MS,os=platform.version(),scale=2,opencv=cv2.__version__,
              elapsedMs=(time.monotonic_ns()-begin)/1e6,peakBytes=psutil.Process().memory_info().peak_wset,
              sources=original,files=hashes(folder,FILES))
    with (folder/"manifest.json").open("x") as f:json.dump(meta,f,indent=2)
    print(meta["trials"],"online trials complete")


def score(folder):
    manifest=load(folder/"manifest.json")
    require(hashes(root,manifest["sources"])==manifest["sources"] and hashes(folder,FILES)==manifest["files"],"hash mismatch")
    all_rows=[]
    logs=rows(folder/FILES[1])
    for i,(a,t,task) in enumerate(zip(rows(folder/FILES[0]),logs,schedule(),strict=True),1):
        validate(a,t,i,task)
        r=detail(a,t)
        r["actualOverlap"]=sum(bool(s["box"]) and any(s["started"]<e["ready"]<=s["computed"]
                                   for e in t["stream"]["events"]) for s in t["reads"])
        r["anyShown"]=int(r["shown"]>0)
        all_rows.append(r)
    result={p:summary([r for r in all_rows if r["policy"]==p]) for p in POLICIES}
    result["fence-direct"]=contrast(all_rows,"direct","fence")
    result["clear-fence"]=contrast(all_rows,"fence","clear")
    result["manifest"]=sha(folder/"manifest.json")
    dest=folder/"summary.json"
    if dest.exists():require(load(dest)==result,"statistics changed")
    else:
        with dest.open("x") as f:json.dump(result,f,indent=2)
    for p in POLICIES:
        print(p,{k:result[p][k] for k in ("n","reads","newer","actualOverlap","oldShown","rejected","by50","shown","goodPct","badPct","emptyPct")})


if __name__=="__main__":
    if len(sys.argv)==4 and sys.argv[2]=="run":
        dest=Path(sys.argv[3]).resolve()
        require(dest.parent==root,"new output folder under online required")
        measure(sys.argv[1],dest)
    elif len(sys.argv)==3 and sys.argv[1]=="score":
        score(Path(sys.argv[2]))
    elif len(sys.argv)==3 and sys.argv[1]=="audit":
        dest=Path(sys.argv[2])
        with patch.object(audit,"PoseMotion",Enlarged):
            result=audit.audit(dest)
        path=dest/"audit.json"
        if path.exists():require(load(path)==result,"replay changed")
        else:
            with path.open("x") as f:json.dump(result,f,indent=2)
        print(json.dumps(result))
    else:
        raise SystemExit("python -I -B overload.py score|audit <folder>")
