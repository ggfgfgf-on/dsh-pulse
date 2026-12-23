"""Run one estimator online. Paired baselines consume its archived frames offline."""
import concurrent.futures
import gzip
import json
import platform
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import psutil

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from setup_lab import Gate,MS,Script,Flash
from stimuli import TEXTS,frames,plan,script
from watch import Watch
from run import wait_until,hashes,digest
from score import require

FILES=("app.jsonl","observations.jsonl","raw.gz")
INPUTS=("measure.py","stimuli.py","Gate.cpp","watch.py","build.py","setup_lab.py","flash.mjs","PROTOCOL.zh.md",
        "../handoff/wire.py","../handoff/cases.py","../handoff/mock.mjs",
        *("../online/"+n for n in ("Online.cpp","Session.cpp","adapter.py","scenarios.py","session.py")),
        *("../frameclock/"+n for n in ("FrameSource.cpp","Wake.cpp","native.py","wake.py","run.py","score.py","fixture.py")),
        "../../dsh-pulse/planner.js",
        *("../../dsh-pulse/visual/"+n for n in ("host.js","Sight.cs","handoff.py","continuity.py","phase_guard.py",
          "split_search.py","validity.py","track.py","motion.py","competition.py","freshness.py","pacing.py")))


def play(cam,provider,requester,worker,task,epoch,app,raw,remote):
    scene,seed,delay=task
    span=4350 if remote else delay+260
    source=list(frames(scene,seed,span))
    fingerprint=digest(source[0][2])
    def send(packet,frame_digest):
        require(frame_digest==fingerprint,"only the original self-drawn image may leave the capture stage")
        return requester.submit(provider.answer,packet,None if remote else script(scene,seed),delay,cam.clock)
    cam.render(np.full_like(source[0][2],(31,31,31,255)))
    time.sleep(.04)
    cpu=time.process_time_ns()
    cutoff=cam.arm(epoch);start=cam.clock()+12*MS;deadline=start+span*MS
    cam.begin(epoch,deadline)
    old=cam.finish(epoch-1,1,2,0,(25,80,44,44),75)
    require(old["reason"]=="cancelled" and cam.marker(epoch) is None,"cross-generation marker")
    watch=Watch(cam,epoch,TEXTS[seed%3],deadline,send,scene=="race")
    pending=worker.submit(watch.run)
    draws=[]
    try:
        for i,offset,px in source:
            wait_until(cam.clock,start+offset*MS)
            issued=cam.clock();at=cam.render(px)
            draws.append(dict(i=i,issued=issued,at=at,digest=digest(px)))
            if scene=="stop" and offset>=450:break
        if scene!="stop":wait_until(cam.clock,deadline)
    finally:
        requested=cam.clock();seal=cam.seal(epoch);stream=cam.stop()
    post=cam.render(source[-1][2]) if scene=="stop" else None
    result=pending.result(timeout=14)
    cost=time.process_time_ns()-cpu
    require(not cam.marker(epoch) and not cam.read(epoch) and not stream["inputs"] and not stream["failure"],"fixture state")
    for i,e in enumerate(stream["events"]):
        pixels=cam.archived(i);e["digest"]=digest(pixels);raw.write(pixels)
    print(json.dumps(dict(epoch=epoch,scene=scene,seed=seed,start=start,span=span,draws=draws,post=post),
                     separators=(",",":")),file=app,flush=True)
    return dict(epoch=epoch,cutoff=cutoff,deadline=deadline,request=requested,seal=seal,stream=stream,
                stale=old,cpuNs=cost,**result)


def run(dll,mode,dest):
    require(dest.parent==base and mode in ("pilot","run","flash"),"new local subdirectory required")
    tasks=plan(mode);remote=mode=="flash"
    sources=hashes(base,INPUTS)
    dest.mkdir()
    start=time.monotonic_ns()
    with (Gate(dll) as cam,(Flash() if remote else Script()) as provider,
          concurrent.futures.ThreadPoolExecutor(max_workers=1) as worker,
          concurrent.futures.ThreadPoolExecutor(max_workers=1) as requester,
          (dest/FILES[0]).open("x") as app,(dest/FILES[1]).open("x") as log,gzip.open(dest/FILES[2],"xb",compresslevel=1) as raw):
        for i,task in enumerate(tasks,1):
            trace=play(cam,provider,requester,worker,task,i,app,raw,remote)
            print(json.dumps(trace,separators=(",",":")),file=log,flush=True)
            if remote and trace["reply"] and trace["reply"]["remote"]["http"] in (401,402,403,404,429):
                raise RuntimeError("provider not available; batch stopped")
    require(sources==hashes(base,INPUTS),"measurement sources changed")
    meta=dict(trials=len(tasks),mode=mode,ticksPerMs=MS,threads=cv2.getNumThreads(),os=platform.version(),
              opencv=cv2.__version__,numpy=np.__version__,python=sys.version.split()[0],
              elapsedMs=(time.monotonic_ns()-start)/1e6,peakBytes=psutil.Process().memory_info().peak_wset,
              sources=sources,files=hashes(dest,FILES))
    with (dest/"manifest.json").open("x") as f:json.dump(meta,f,indent=2)
    print(json.dumps({k:v for k,v in meta.items() if k not in ("sources","files")}))


if __name__=="__main__":run(sys.argv[1],sys.argv[2],Path(sys.argv[3]).resolve())
