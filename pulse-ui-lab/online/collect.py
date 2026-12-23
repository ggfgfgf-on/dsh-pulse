"""One run, three policies, randomized within each seed, same original WGC source."""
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

sys.path.insert(0,str(Path(__file__).resolve().parent))
from adapter import BASE,LiveCamera,MS
from observer import Observer
from scenarios import plan,selection,stimulus,SPAN
from run import wait_until,digest,hashes

FILES=("app.jsonl","observations.jsonl","raw.gz")
INPUTS=("Online.cpp","adapter.py","observer.py","collect.py","scenarios.py","build.py","PROTOCOL.zh.md",
        *("../frameclock/"+f for f in ("FrameSource.cpp","Wake.cpp","wake.py","native.py","fixture.py","run.py")),
        *("../../dsh-pulse/visual/"+f for f in ("competition.py","motion.py","track.py","freshness.py","pacing.py")))


def play(cam,pool,task,epoch,raw,app):
    scene,seed,policy=task
    frames=list(stimulus(scene,seed))
    cam.render(np.full_like(frames[0][1],(31,31,31,255)))
    time.sleep(.040)
    cpu=time.process_time_ns()
    cutoff=cam.arm(epoch)
    start=cam.clock()+12*MS
    deadline=start+SPAN*MS
    cam.begin(epoch,deadline)
    old=cam.decide(epoch-1,1,True,(0,0,44,44))
    if old["reason"]!="cancelled" or cam.marker(epoch):
        raise RuntimeError("previous epoch accepted")
    stress=scene if scene in ("block","stop","lag","race") else None
    worker=Observer(cam,epoch,start,deadline,policy,selection(seed),stress)
    future=pool.submit(worker.run)
    draws=[]
    try:
        for i,(offset,px) in enumerate(frames):
            wait_until(cam.clock,start+offset*MS)
            issued=cam.clock()
            at=cam.render(px)
            draws.append(dict(i=i,issued=issued,at=at))
            if scene=="stop" and i==3:
                break
        if scene=="stop":
            worker.injected.wait(.020)
        else:
            wait_until(cam.clock,deadline)
    finally:
        requested=cam.clock()
        seal=cam.seal(epoch)
        stream=cam.stop()
    post=cam.render(frames[4][1]) if scene=="stop" else None
    future.result(timeout=4)
    outcome=worker.close()
    elapsed=time.process_time_ns()-cpu
    if cam.marker(epoch) or cam.read(epoch) or stream["inputs"] or stream["failure"]:
        raise RuntimeError("old output or fixture failure")
    for d,(_,px) in zip(draws,frames):
        d["digest"]=digest(px)
    print(json.dumps(dict(epoch=epoch,scene=scene,seed=seed,start=start,draws=draws,post=post),
                     separators=(",",":")),file=app,flush=True)
    for i,e in enumerate(stream["events"]):
        px=cam.archived(i)
        e["digest"]=digest(px)
        raw.write(px)
    return dict(epoch=epoch,cutoff=cutoff,begin=start,policy=policy,selection=selection(seed),staleTicket=old,
                stream=stream,request=requested,seal=seal,cpuNs=elapsed,**outcome)


def run(dll,mode,destination):
    folder=Path(destination).resolve()
    if folder.parent!=BASE or mode not in ("pilot","run"):
        raise ValueError("choose a fresh subfolder")
    repeats=1 if mode=="pilot" else 30
    tasks=plan(repeats)
    sources=hashes(BASE,INPUTS)
    folder.mkdir()
    proc=psutil.Process()
    begin=time.monotonic_ns()
    with LiveCamera(dll) as cam, concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        with (folder/FILES[0]).open("x") as app, (folder/FILES[1]).open("x") as log, gzip.open(folder/FILES[2],"xb",compresslevel=1) as raw:
            for epoch,task in enumerate(tasks,1):
                row=play(cam,pool,task,epoch,raw,app)
                print(json.dumps(row,separators=(",",":")),file=log,flush=True)
    if hashes(BASE,INPUTS)!=sources:
        raise RuntimeError("source change during measurement")
    record=dict(trials=len(tasks),repeats=repeats,os=platform.version(),ticksPerMs=MS,
                elapsedMs=(time.monotonic_ns()-begin)/1e6,peakBytes=proc.memory_info().peak_wset,
                opencv=cv2.__version__,numpy=np.__version__,python=sys.version.split()[0],
                sources=sources,files=hashes(folder,FILES))
    with (folder/"manifest.json").open("x") as f:
        json.dump(record,f,indent=2)
    print(json.dumps({k:v for k,v in record.items() if k not in ("sources","files")}))


if __name__=="__main__":
    run(*sys.argv[1:])
