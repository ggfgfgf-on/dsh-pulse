"""A private WGC window with no OS input and no external handle option."""
import concurrent.futures
import gzip
import json
import platform
import random
import subprocess
import sys
import time
import threading
from pathlib import Path

import cv2
import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base.parent/"online"))
from session import SessionCamera
from adapter import MS,WIDTH,HEIGHT
from run import digest,wait_until,hashes
from score import require

KINDS=("right","left","still","return","missing","twin","gap","stop")
FILES=("app.jsonl","observations.jsonl","raw.gz")
INPUTS=("PROTOCOL.zh.md","model.json","release.json","measure.py","build.py","listen.mjs",
        "../authoring/host.mjs","../online/adapter.py","../online/session.py","../online/Online.cpp","../online/Session.cpp",
        *("../frameclock/"+name for name in ("FrameSource.cpp","Wake.cpp","native.py","wake.py","score.py","run.py","fixture.py")))


def plan(repeats):
    require(repeats in (1,18),"unexpected trial count")
    rng=random.Random(713412 if repeats==18 else 881)
    cases=[(kind,n+100000*j) for j,kind in enumerate(KINDS) for n in rng.sample(range(1000,90000),repeats)]
    rng.shuffle(cases)
    return cases


def image(kind,seed,i):
    rng=random.Random(seed)
    bg=(rng.randrange(18,48),rng.randrange(20,42),rng.randrange(12,40),255)
    ink=(rng.randrange(112,157),rng.randrange(196,235),rng.randrange(17,52),255)
    frame=np.full((HEIGHT,WIDTH,4),bg,np.uint8)
    cv2.rectangle(frame,(12,11),(WIDTH-12,17),(122,99,76,255),-1)
    x0=rng.randrange(50,103);dx=rng.randrange(15,23)
    step=0 if kind=="still" else min(i,10-i) if kind=="return" else i
    x=x0+dx*step
    if kind=="left" or (kind not in ("left","right") and seed%2):x=WIDTH-x
    y=76+seed%43
    cv2.circle(frame,(45+(seed+9*i)%243,165),13,(237,115,40,255),-1)
    if kind!="missing" or i!=5:cv2.rectangle(frame,(x-13,y-13),(x+13,y+13),ink,-1)
    if kind=="twin" and i==5:
        other=WIDTH-51 if x<WIDTH/2 else 51
        cv2.rectangle(frame,(other-13,y-13),(other+13,y+13),ink,-1)
    return frame


def project(px):
    # Generic color grid, no detected objects, coordinates, labels or scene features.
    tile=cv2.resize(px[:,:,:3],(44,26),interpolation=cv2.INTER_AREA).astype(np.uint32)
    packed=(tile[:,:,2]<<16)|(tile[:,:,1]<<8)|tile[:,:,0]
    return dict(width=44,height=26,rgb=packed.ravel().tolist())


pipe=threading.Lock()


def send(child,message):
    with pipe:
        print(json.dumps(message,separators=(",",":")),file=child.stdin,flush=True)


def receive(child):
    line=child.stdout.readline()
    if not line:raise RuntimeError("host closed")
    return json.loads(line)


def forward(cam,epoch,end,child):
    reads=[]
    while cam.clock()<end:
        state=cam.lib.wait_ready(epoch,end)
        if state in (-1,0):break
        require(state==1,"notification fault")
        read,px=cam.take("wgc")
        if px is None:break
        event=read["event"]
        grid=project(px)
        read["digest"]=digest(px)
        read["sent"]=cam.clock()
        send(child,dict(kind="frame",epoch=epoch,seq=event["seq"],arrived=event["arrived"],
                        sent=read["sent"],observation=grid))
        reads.append(read)
    return reads


def trial(cam,worker,epoch,task,child,app,log,raw):
    kind,seed=task
    stimuli=[image(kind,seed,i) for i in range(11)]
    cam.render(np.full_like(stimuli[0],(24,24,24,255)))
    time.sleep(.04)
    send(child,dict(kind="subscribe",epoch=epoch))
    grant=receive(child)
    require(grant["epoch"]==epoch and grant["ready"],"missing subscription")
    cutoff=cam.arm(epoch);start=cam.clock()+8*MS;end=start+670*MS
    pending=worker.submit(forward,cam,epoch,end,child)
    draws=[];stop=None
    try:
        for i,frame in enumerate(stimuli):
            if kind=="gap" and 3<=i<=6:continue
            wait_until(cam.clock,start+i*55*MS)
            issued=cam.clock();stamp=cam.render(frame)
            draws.append(dict(i=i,issued=issued,at=stamp,digest=digest(frame)))
            if kind=="stop" and i==4:
                stop=cam.clock()
                send(child,dict(kind="stop",epoch=epoch))
        wait_until(cam.clock,end)
    finally:
        stream=cam.stop()
    reads=pending.result(timeout=2)
    send(child,dict(kind="finish",epoch=epoch))
    result=receive(child)
    require(result["epoch"]==epoch and not stream["inputs"] and not stream["failure"],"capture invalid")
    for j,e in enumerate(stream["events"]):
        data=cam.archived(j);e["digest"]=digest(data);raw.write(data)
    print(json.dumps(dict(epoch=epoch,kind=kind,seed=seed,start=start,draws=draws,stop=stop),separators=(",",":")),file=app,flush=True)
    print(json.dumps(dict(epoch=epoch,cutoff=cutoff,end=end,reads=reads,stream=stream,host=result),separators=(",",":")),file=log,flush=True)


def collect(dll,mode,folder):
    require(mode in ("pilot","run") and folder.parent==base,"new subdirectory required")
    n=1 if mode=="pilot" else 18
    tasks=plan(n);sources=hashes(base,INPUTS)
    folder.mkdir()
    start=time.monotonic_ns()
    with (SessionCamera(dll) as cam,concurrent.futures.ThreadPoolExecutor(max_workers=1) as worker,
          subprocess.Popen(["node",str(base/"listen.mjs")],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="utf8",cwd=base) as child,
          (folder/FILES[0]).open("x") as app,(folder/FILES[1]).open("x") as log, gzip.open(folder/FILES[2],"xb",compresslevel=1) as tape):
        try:
            require(receive(child)["ready"],"host startup")
            for epoch,task in enumerate(tasks,1):trial(cam,worker,epoch,task,child,app,log,tape)
        finally:
            child.stdin.close()
            try:code=child.wait(timeout=7)
            except subprocess.TimeoutExpired:child.kill();child.wait();raise
            require(code==0,"host failure")
    require(sources==hashes(base,INPUTS),"source changes")
    meta=dict(repeats=n,trials=len(tasks),os=platform.version(),python=sys.version.split()[0],opencv=cv2.__version__,
              elapsedMs=(time.monotonic_ns()-start)/1e6,sources=sources,files=hashes(folder,FILES))
    with (folder/"manifest.json").open("x") as f:json.dump(meta,f,indent=2)
    print(meta["trials"],"trials",round(meta["elapsedMs"],2),"ms")


if __name__=="__main__":collect(sys.argv[1],sys.argv[2],Path(sys.argv[3]).resolve())
