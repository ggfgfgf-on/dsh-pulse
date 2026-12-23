"""Independent phase-guard experiment using the locked WGC path and original oracle."""
import concurrent.futures
import gzip
import json
import random
import sys
import time
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np
import psutil

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from methods import METHODS,MS
from phase_guard import PhaseGuard
from measure import INPUTS,FILES,SessionCamera
from assess import score_trial,contrast,summary
from scenarios import stimulus
from score import sha,rows,load,require
from run import hashes
import observer,collect,evaluate,replay

CASES=("icons","grid-motion","grid-twin")
ADDITIONAL=(*INPUTS,"verify_phase.py","phase_build.py","PHASE.zh.md","assess.py","replay.py",
            "../../dsh-pulse/visual/phase_guard.py")


def plan():
    rng=random.Random(792381)
    groups=[]
    for k in CASES:
        for j,n in enumerate(rng.sample(range(4100000,4900000),30)):
            seed=n*3+j%3
            methods=["split","guard"]
            rng.shuffle(methods)
            groups.append([(k,"twin" if k=="grid-twin" else "burst",seed,m) for m in methods])
    require(len(set(g[0][2] for g in groups))==90,"duplicate seed")
    rng.shuffle(groups)
    return [r for g in groups for r in g]


def textured(scene,seed):
    rng=random.Random(seed)
    bg=rng.randrange(22,50)
    color=bg+rng.randrange(53,82)
    grid=np.full((44,44,4),(bg,bg,bg,255),np.uint8)
    inset=rng.choice((4,5,6))
    spacing=rng.choice((2,3))
    grid[inset:-inset:2,inset:-inset,:3]=color
    grid[inset:-inset,inset:-inset:spacing,:3]=color-10
    grid[inset:inset+3,inset:inset+3,:3]=color+8
    other_x=(226 if seed%2==0 else 70)+rng.randrange(2)
    other_y=71+rng.randrange(2)
    for i,(offset,frame) in enumerate(stimulus(scene,seed)):
        pos=i if scene=="burst" else 0
        cx=55+9*pos
        x=(frame.shape[1]-cx if seed%2 else cx)-22
        y=84+round(15*np.sin(pos*.7))
        frame[y:y+44,x:x+44]=grid
        if scene=="twin" and i>=4:
            # Replace the fixture twin with the same texture at a distinct parity.
            ox=frame.shape[1]-x-44
            frame[y:y+44,ox:ox+44]=frame[0,0]
            frame[other_y:other_y+44,other_x:other_x+44]=grid
        yield offset,frame


def capture(dll,dest):
    tasks=plan()
    require(dest.parent==root,"fresh subdirectory required")
    sources=hashes(root,ADDITIONAL)
    dest.mkdir()
    begin=time.monotonic_ns()
    with SessionCamera(dll) as cam,concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        with (dest/FILES[0]).open("x") as app,(dest/FILES[1]).open("x") as trace,gzip.open(dest/FILES[2],"xb",compresslevel=1) as tape:
            for epoch,(kind,scene,seed,name) in enumerate(tasks,1):
                method=PhaseGuard if name=="guard" else METHODS["split"]
                routes=[]
                def init(*args):
                    instance=method(*args)
                    routes.append(getattr(instance,"route","split"))
                    return instance
                source=stimulus if kind=="icons" else textured
                with patch.object(observer,"PoseMotion",init),patch.object(collect,"stimulus",source):
                    log=collect.play(cam,pool,(scene,seed,"clear"),epoch,tape,app)
                require(len(routes)<=1,"implicit reinitialization")
                log.update(case=kind,method=name,route=routes[0] if routes else None)
                print(json.dumps(log,separators=(",",":")),file=trace,flush=True)
    require(hashes(root,ADDITIONAL)==sources,"source changed")
    result=dict(trials=len(tasks),ticksPerMs=MS,elapsedMs=(time.monotonic_ns()-begin)/1e6,
                peakBytes=psutil.Process().memory_info().peak_wset,opencv=cv2.__version__,numpy=np.__version__,
                sources=sources,files=hashes(dest,FILES))
    with (dest/"manifest.json").open("x") as f:json.dump(result,f,indent=2)
    print(len(tasks),"live paired trials")


def validate(folder):
    manifest=load(folder/"manifest.json")
    require(hashes(root,ADDITIONAL)==manifest["sources"] and hashes(folder,FILES)==manifest["files"],"source/tape mismatch")
    require(manifest["trials"]==len(plan()) and manifest["ticksPerMs"]==MS,"missing trials")
    return [(scene,seed,method) for _,scene,seed,method in plan()]


def analyze(folder):
    tasks=validate(folder)
    app=rows(folder/FILES[0]); logs=rows(folder/FILES[1])
    results=[]
    for epoch,(a,t,task,meta) in enumerate(zip(app,logs,tasks,plan(),strict=True),1):
        kind,scene,seed,method=meta
        require(t["case"]==kind,"wrong case")
        with patch.object(evaluate,"stimulus",stimulus if kind=="icons" else textured):
            r=score_trial(a,t,epoch,task)
        r.update(case=kind,viaNative=int(t["route"]=="native"),viaSplit=int(t["route"]=="split"),
                 missingFirst=int(not r["first"]),visibleBeforeRisk=int(bool(r["first"])))
        results.append(r)
    report={}
    for k in CASES:
        group=[r for r in results if r["case"]==k]
        report[k]={key:summary([{f:v for f,v in r.items() if f!="case"} for r in group if r["policy"]==key])
                   for key in ("split","guard")}
        report[k]["contrast"]=contrast(group,"split","guard")
        for key in ("split","guard"):
            print(k,key,{v:report[k][key][v] for v in ("viaNative","viaSplit","missingFirst","twinQuiet","riskAfterNewFrame","riskBox","by50","goodPct","emptyPct")})
    return dict(manifest=sha(folder/"manifest.json"),groups=report,
                failures=[{k:r[k] for k in ("epoch","seed","case","policy","issues")} for r in results if r["issues"]])


def repeat(folder):
    expected=[r["route"] for r in rows(folder/FILES[1]) if r["method"]=="guard" and r["route"]]
    actual=[]
    def factory(*args):
        model=PhaseGuard(*args)
        actual.append(model.route)
        return model
    with patch.dict(METHODS,{"guard":factory}),patch.object(replay,"verify",validate):
        audit=replay.replay(folder)
    require(actual==expected,"different phase admission")
    audit["routes"]=len(actual)
    print(json.dumps(audit["groups"]),"routes",len(actual))
    return audit


if __name__=="__main__":
    if len(sys.argv)==4 and sys.argv[2]=="run":
        capture(sys.argv[1],Path(sys.argv[3]).resolve())
    elif len(sys.argv)==3 and sys.argv[1] in ("score","audit"):
        folder=Path(sys.argv[2])
        data=analyze(folder) if sys.argv[1]=="score" else repeat(folder)
        out=folder/("summary.json" if sys.argv[1]=="score" else "audit.json")
        if out.exists():require(data==load(out),"modified result")
        else:
            with out.open("x") as f:json.dump(data,f,indent=2)
    else:
        raise SystemExit("verify_phase.py score|audit <folder>")
