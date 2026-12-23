"""Same live fixture and polling deadline, two independent observers. No model or inputs."""
import concurrent.futures
import gzip
import hashlib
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
from native import Camera, MS
from fixture import schedule, changes, picture, SPAN, PERIOD, SKIP


SOURCES=("build.py","batch.py","FrameSource.cpp","native.py","fixture.py","run.py","PROTOCOL.zh.md")
FILES=("app.jsonl","events.jsonl","raw.gz")


def hashes(base,names):
    out={}
    for name in names:
        with (base/name).open("rb") as f:
            out[name]=hashlib.file_digest(f,"sha256").hexdigest()
    return out


def wait_until(clock,deadline):
    while (remaining:=deadline-clock())>0:
        time.sleep(remaining/10000000)


def digest(px):
    return hashlib.sha256(px).hexdigest()


class Consumer:
    """One work item in flight. The stop path never waits for its result."""
    def __init__(self,camera,mode,begin,stall,slow):
        self.camera,self.mode,self.begin=camera,mode,begin
        self.stall,self.slow=stall,slow
        self.lock=threading.Lock()
        self.stopped=None
        self.busy=False
        self.stop_ready=threading.Event()
        self.rows=[]
        self.pixels=[]

    def stop(self):
        with self.lock:
            self.stopped=self.camera.clock()
            return {"at":self.stopped,"busy":self.busy}

    def run(self):
        clock=self.camera.clock
        for tick in range(8,SPAN,PERIOD):
            if self.stall and SKIP[0]<=tick<SKIP[1]:
                continue
            due=self.begin+tick*MS
            wait_until(clock,due)
            with self.lock:
                if self.stopped is not None:
                    break
                issued=clock()
                if issued>=due+PERIOD*MS:
                    self.rows.append(dict(tick=tick,skipped=True,issued=issued))
                    continue
                self.busy=True
            read,px=self.camera.take(self.mode)
            if self.slow and tick==152:
                self.stop_ready.set()
                time.sleep(.090)
            signature=digest(px) if px is not None else None
            with self.lock:
                at=clock()
                valid=self.stopped is None and px is not None
                self.busy=False
            self.rows.append(dict(tick=tick,issued=issued,**read,digest=signature,published=at,valid=valid))
            if px is not None and self.mode=="pw":
                self.pixels.append(px)
            if self.slow and tick==152:
                break


def run_trial(cam,pool,epoch,scene,seed,raw,app,profile):
    offsets=changes(scene)
    frames=[picture(seed,scene,i) for i in range(len(offsets))]
    # Drain the previous generation before arming, then cause a fresh render.
    spacer=np.full_like(frames[0],(31,31,31,255))
    cam.render(spacer)
    time.sleep(.040)
    cutoff=cam.arm(epoch)
    start=cam.clock()+12*MS
    modes=("pw","wgc") if profile=="both" else (profile,)
    consumers={m:Consumer(cam,m,start,scene=="block",scene=="stop") for m in modes}
    tasks=[pool.submit(c.run) for c in consumers.values()]
    draws=[]
    for i,(due,pixels) in enumerate(zip(offsets,frames)):
        wait_until(cam.clock,start+due*MS)
        issued=cam.clock()
        at=cam.render(pixels)
        draws.append(dict(index=i,issued=issued,at=at))
        if scene=="stop" and i==4:
            break
    if scene=="stop":
        for c in consumers.values():
            c.stop_ready.wait(timeout=.015)
    else:
        wait_until(cam.clock,start+SPAN*MS)
    stop_request=cam.clock()
    stops={m:c.stop() for m,c in consumers.items()}
    info=cam.stop()
    if scene=="stop":
        # A later genuine render must not repopulate an invalidated generation.
        post=cam.render(frames[5])
    else:
        post=None
    for t in tasks:
        t.result(timeout=4)
    if cam.take("wgc")[1] is not None or info["failure"] or info["inputs"]:
        raise RuntimeError("unexpected input, callback failure or late frame")
    for d,px in zip(draws,frames):
        d["digest"]=digest(px)
    print(json.dumps(dict(epoch=epoch,scene=scene,seed=seed,start=start,draws=draws,post=post),
                     separators=(",",":")),file=app,flush=True)
    for i,e in enumerate(info["events"]):
        image=cam.archived(i)
        e["digest"]=digest(image)
        raw.write(image)
    for px in (consumers["pw"].pixels if "pw" in consumers else []):
        raw.write(px)
    return dict(epoch=epoch,cutoff=cutoff,begin=start,stop_request=stop_request,stops=stops,
                stream=info,readers={m:c.rows for m,c in consumers.items()})


def run(dll,mode,destination,profile):
    folder=Path(destination).resolve()
    if folder.parent.parent!=root or folder.name!=profile or profile not in ("pw","wgc","both"):
        raise ValueError("choose a new child folder under frameclock")
    repeats=2 if mode=="pilot" else 30
    plan=schedule(repeats)
    if len(set(seed for _,seed in plan))!=len(plan):
        raise ValueError("seed collision")
    sources=hashes(root,SOURCES)
    folder.mkdir()
    proc=psutil.Process()
    cpu=time.process_time_ns()
    start=time.monotonic_ns()
    with Camera(dll,profile!="pw") as camera, concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        with (folder/"app.jsonl").open("x") as oracle, (folder/"events.jsonl").open("x") as log, gzip.open(folder/"raw.gz","xb",compresslevel=1) as raw:
            for epoch,(scene,seed) in enumerate(plan,1):
                row=run_trial(camera,pool,epoch,scene,seed,raw,oracle,profile)
                print(json.dumps(row,separators=(",",":")),file=log,flush=True)
    if hashes(root,SOURCES)!=sources:
        raise RuntimeError("inputs changed while collecting")
    report=dict(profile=profile,repeats=repeats,trials=len(plan),ticksPerMs=MS,os=platform.version(),
                python=sys.version.split()[0],opencv=cv2.__version__,numpy=np.__version__,
                peakBytes=proc.memory_info().peak_wset,cpuMs=(time.process_time_ns()-cpu)/1e6,
                elapsedMs=(time.monotonic_ns()-start)/1e6,sources=sources,files=hashes(folder,FILES))
    with (folder/"manifest.json").open("x") as f:
        json.dump(report,f,indent=2)
    print(json.dumps({k:v for k,v in report.items() if k not in ("sources","files")}))


if __name__=="__main__":
    run(*sys.argv[1:])
