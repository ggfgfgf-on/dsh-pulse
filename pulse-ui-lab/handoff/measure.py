"""Collect an independent application, WGC, host and marker timeline for each epoch."""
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
from wire import MS,Gate,Script
from observe import Observer
from cases import plan,draw,scripted,SPAN
from run import hashes,digest,wait_until
from score import require

FILES=("app.jsonl","observations.jsonl","raw.gz")
INPUTS=("measure.py","cases.py","build.py","observe.py","wire.py","mock.mjs","Gate.cpp","PROTOCOL.zh.md",
        *("../online/"+n for n in ("Online.cpp","Session.cpp","adapter.py","scenarios.py","session.py")),
        *("../frameclock/"+n for n in ("FrameSource.cpp","Wake.cpp","native.py","wake.py","run.py","score.py","fixture.py")),
        "../../dsh-pulse/planner.js",
        *("../../dsh-pulse/visual/"+n for n in ("host.js","Sight.cs","handoff.py","phase_guard.py","split_search.py",
                                               "validity.py","track.py","motion.py","competition.py","freshness.py","pacing.py")))


def play(cam,service,requester,worker,task,epoch,app,raw):
    scene,seed,mode=task
    frames=list(draw(scene,seed))
    line,delay=scripted(scene,seed)
    def submit(packet):return requester.submit(service.answer,packet,line,delay,cam.clock)
    cam.render(np.full_like(frames[0][1],(31,31,31,255)))
    time.sleep(.035)
    cpu=time.process_time_ns()
    cutoff=cam.arm(epoch)
    start=cam.clock()+10*MS;deadline=start+SPAN*MS
    cam.begin(epoch,deadline)
    stale=cam.finish(epoch-1,1,2,0,(33,84,44,44),75)
    require(stale["reason"]=="cancelled" and cam.marker(epoch) is None,"prior ticket leaked")
    reader=Observer(cam,epoch,mode,deadline,submit,scene if scene in ("race","cut") else None)
    future=worker.submit(reader.run)
    draws=[];forced=False
    try:
        for i,(due,px) in enumerate(frames):
            wait_until(cam.clock,start+due*MS)
            issued=cam.clock()
            at=cam.render(px)
            draws.append(dict(i=i,issued=issued,at=at,digest=digest(px)))
            if scene=="stop" and i==2:break
            if scene=="cut" and i==4:
                forced=reader.ready.wait(.065)
                break
        if scene not in ("cut","stop"):wait_until(cam.clock,deadline)
    finally:
        requested=cam.clock()
        seal=cam.seal(epoch)
        stream=cam.stop()
    post=cam.render(frames[-1][1]) if scene in ("stop","cut") else None
    result=future.result(timeout=3)
    cost=time.process_time_ns()-cpu
    require(not cam.marker(epoch) and not cam.read(epoch) and not stream["failure"] and not stream["inputs"],"capture failure")
    for j,event in enumerate(stream["events"]):
        data=cam.archived(j)
        event["digest"]=digest(data)
        raw.write(data)
    print(json.dumps(dict(epoch=epoch,scene=scene,seed=seed,start=start,draws=draws,post=post),
                     separators=(",",":")),file=app,flush=True)
    return dict(epoch=epoch,mode=mode,cutoff=cutoff,deadline=deadline,cpuNs=cost,forced=forced,
                stale=stale,request=requested,seal=seal,stream=stream,**result)


def collect(dll,mode,dest):
    require(dest.parent==base and mode in ("pilot","run"),"choose a new child directory")
    repeats=30 if mode=="run" else 1
    tasks=plan(repeats)
    sources=hashes(base,INPUTS)
    dest.mkdir()
    start=time.monotonic_ns()
    with (Gate(dll) as cam,Script() as service,concurrent.futures.ThreadPoolExecutor(max_workers=1) as worker,
          concurrent.futures.ThreadPoolExecutor(max_workers=1) as requester,
          (dest/FILES[0]).open("x") as app,(dest/FILES[1]).open("x") as log,gzip.open(dest/FILES[2],"xb",compresslevel=1) as raw):
        for i,task in enumerate(tasks,1):
            trace=play(cam,service,requester,worker,task,i,app,raw)
            print(json.dumps(trace,separators=(",",":")),file=log,flush=True)
    require(sources==hashes(base,INPUTS),"inputs changed")
    meta=dict(trials=len(tasks),repeats=repeats,ticksPerMs=MS,threads=cv2.getNumThreads(),
              os=platform.version(),opencv=cv2.__version__,numpy=np.__version__,python=sys.version.split()[0],
              elapsedMs=(time.monotonic_ns()-start)/1e6,peakBytes=psutil.Process().memory_info().peak_wset,
              sources=sources,files=hashes(dest,FILES))
    with (dest/"manifest.json").open("x") as f:json.dump(meta,f,indent=2)
    print(json.dumps({k:v for k,v in meta.items() if k not in ("sources","files")}))


if __name__=="__main__":collect(sys.argv[1],sys.argv[2],Path(sys.argv[3]).resolve())
