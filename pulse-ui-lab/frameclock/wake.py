"""Second live arm: an actual thread waits on the WinRT event, never on the app."""
import concurrent.futures
import ctypes as c
import gzip
import json
import platform
import sys
import threading
import time
from pathlib import Path

import cv2
import numpy as np
import psutil

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from native import Camera,Tick,MS
from fixture import changes,picture,schedule,SPAN,SKIP
from run import digest,wait_until,hashes,SOURCES,FILES


class WakeCamera(Camera):
    def __init__(self,dll):
        super().__init__(dll)
        self.lib.subscribe.argtypes=[]
        self.lib.subscribe.restype=c.c_int
        self.lib.unsubscribe.argtypes=[]
        self.lib.unsubscribe.restype=None
        self.lib.wait_ready.argtypes=[Tick,Tick]
        self.lib.wait_ready.restype=c.c_int
        self._stop=self.lib.cancel_wait
        self._stop.argtypes=[c.POINTER(Tick)]
        self._stop.restype=Tick

    def __enter__(self):
        super().__enter__()
        if self.lib.subscribe():
            self._close()
            raise RuntimeError("could not subscribe to the private frame pool")
        return self

    def __exit__(self,*args):
        self.lib.unsubscribe()
        super().__exit__(*args)


class Reader:
    def __init__(self,cam,start,epoch,block,stop):
        self.cam,self.start,self.epoch=cam,start,epoch
        self.block,self.stop=block,stop
        self.lock=threading.Lock()
        self.rows=[]
        self.busy=False
        self.cut=None
        self.slow=threading.Event()

    def cancel(self):
        with self.lock:
            self.cut=self.cam.clock()
            return dict(at=self.cut,busy=self.busy)

    def run(self):
        cam=self.cam
        end=self.start+SPAN*MS
        wait_until(cam.clock,self.start)
        while cam.clock()<end:
            tick=cam.clock()-self.start
            if self.block and SKIP[0]*MS<=tick<SKIP[1]*MS:
                wait_until(cam.clock,self.start+SKIP[1]*MS)
            until=self.start+SKIP[0]*MS if self.block and tick<SKIP[0]*MS else end
            issued=cam.clock()
            result=cam.lib.wait_ready(self.epoch,until)
            if result==-1:
                break
            if result==0:
                continue
            if result!=1:
                raise RuntimeError(f"event wait failed {result}")
            with self.lock:
                if self.cut is not None:
                    break
                self.busy=True
            read,px=cam.take("wgc")
            if px is None:
                if self.cut is not None:
                    break
                raise RuntimeError("notified without data")
            if self.stop and read["sampled"]-self.start>=100*MS:
                self.slow.set()
                time.sleep(.090)
            revision=digest(px)
            with self.lock:
                published=cam.clock()
                ok=self.cut is None
                self.busy=False
            self.rows.append(dict(issued=issued,**read,digest=revision,published=published,valid=ok))
            if self.slow.is_set():
                break


def trial(cam,pool,epoch,scene,seed,raw,app):
    offsets=changes(scene)
    frames=[picture(seed,scene,i) for i in range(len(offsets))]
    cam.render(np.full_like(frames[0],(31,31,31,255)))
    time.sleep(.040)
    cutoff=cam.arm(epoch)
    start=cam.clock()+12*MS
    worker=Reader(cam,start,epoch,scene=="block",scene=="stop")
    future=pool.submit(worker.run)
    draws=[]
    for i,(due,frame) in enumerate(zip(offsets,frames)):
        wait_until(cam.clock,start+due*MS)
        issued=cam.clock()
        at=cam.render(frame)
        draws.append(dict(index=i,issued=issued,at=at))
        if scene=="stop" and i==4:
            break
    if scene=="stop":
        worker.slow.wait(.015)
    else:
        wait_until(cam.clock,start+SPAN*MS)
    request=cam.clock()
    stopped=worker.cancel()
    info=cam.stop()
    post=cam.render(frames[5]) if scene=="stop" else None
    future.result(timeout=4)
    if cam.take("wgc")[1] is not None or info["failure"] or info["inputs"]:
        raise RuntimeError("unexpected input, callback failure or late frame")
    for d,px in zip(draws,frames):
        d["digest"]=digest(px)
    print(json.dumps(dict(epoch=epoch,scene=scene,seed=seed,start=start,draws=draws,post=post),
                     separators=(",",":")),file=app,flush=True)
    for i,e in enumerate(info["events"]):
        px=cam.archived(i)
        e["digest"]=digest(px)
        raw.write(px)
    return dict(epoch=epoch,cutoff=cutoff,begin=start,stop_request=request,stops={"wgc":stopped},
                stream=info,readers={"wgc":worker.rows})


def run(dll,mode,name):
    folder=Path(name).resolve()
    if folder.parent!=root:
        raise ValueError("fresh output under frameclock required")
    repeats=2 if mode=="pilot" else 30
    plan=schedule(repeats)
    inputs=(*SOURCES,"wake_build.py","wake.py","Wake.cpp","WAKE.zh.md")
    sources=hashes(root,inputs)
    folder.mkdir()
    proc=psutil.Process()
    cpu=time.process_time_ns()
    start=time.monotonic_ns()
    with WakeCamera(dll) as cam, concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        with (folder/"app.jsonl").open("x") as app,(folder/"events.jsonl").open("x") as log,gzip.open(folder/"raw.gz","xb",compresslevel=1) as raw:
            for epoch,(scene,seed) in enumerate(plan,1):
                r=trial(cam,pool,epoch,scene,seed,raw,app)
                print(json.dumps(r,separators=(",",":")),file=log,flush=True)
    if hashes(root,inputs)!=sources:
        raise RuntimeError("sources changed")
    result=dict(repeats=repeats,trials=len(plan),ticksPerMs=MS,os=platform.version(),profile="wake",
                python=sys.version.split()[0],opencv=cv2.__version__,numpy=np.__version__,
                peakBytes=proc.memory_info().peak_wset,cpuMs=(time.process_time_ns()-cpu)/1e6,
                elapsedMs=(time.monotonic_ns()-start)/1e6,sources=sources,files=hashes(folder,FILES))
    with (folder/"manifest.json").open("x") as f:
        json.dump(result,f,indent=2)
    print(json.dumps({k:v for k,v in result.items() if k not in ("sources","files")}))


if __name__=="__main__":
    run(*sys.argv[1:])
