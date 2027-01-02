"""Read-only single-object lab. Use local VOT-LT 2018 carchase archives, never a live target."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import math
from pathlib import Path
import sys
import zipfile

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"visual"))
from pixel_follow import PixelFollow
from recovery import Recovery

COUNT, WIDTH, HEIGHT, FPS = 9928, 290, 217, 30
SEED = (145,84,200,122)
DIMS = (WIDTH,HEIGHT,WIDTH,HEIGHT)
FRAMES = "0d5fbd1b6c4ce3ae52782497c8a823b17cb969ce4fc0a261bd1fd543fb31a305"
LABELS = "25bdc39ce25fa4e09ed9fb4feda11e5dbff520b8e0220dd397d6ca8de5c2c4e5"

def verified(path,expected):
    with path.open("rb") as stream:
        h=sha256()
        for chunk in iter(lambda:stream.read(1048576),b""):h.update(chunk)
    if h.hexdigest()!=expected:raise ValueError("Unexpected VOT-LT archive: "+path.name)
    return zipfile.ZipFile(path)

def observe(folder,mode,hz):
    cv2.setNumThreads(1);cv2.ocl.setUseOpenCL(False);cv2.setRNGSeed(1234)
    tracker=(PixelFollow if mode=="visual" else Recovery)([round(x*1000/d) for x,d in zip(SEED,DIMS)])
    n=COUNT if hz==FPS else hz*(60 if mode=="visual" else 300)
    records=[];stopped=False
    diagnostics={"renewals":0,"rejected":0,"renewedAt":[]}
    with verified(folder/"color.zip",FRAMES) as archive:
        for sample in range(n):
            index=1+sample*FPS//hz
            if stopped:records.append((index,"ended",None));continue
            raw=archive.read("%08d.jpg"%index)
            frame=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR)
            if frame is None or frame.shape!=(HEIGHT,WIDTH,3):raise ValueError("geometry")
            result=tracker.step(frame,(index-1)*1000/FPS)
            if result.get("renewals",0)>diagnostics["renewals"]:diagnostics["renewedAt"].append(index)
            for key in ("renewals","rejected"):diagnostics[key]=result.get(key,diagnostics[key])
            box=result["region"];stopped=result["status"]=="stopped"
            region=None if box is None else tuple(round(k*d/1000) for k,d in zip(box,DIMS))
            records.append((index,result["status"]+":"+result["reason"],region))
    return records,diagnostics

def iou(a,b):
    x,y,r,t=a;l,u,v,w=b
    area=max(0,min(r,v)-max(x,l))*max(0,min(t,w)-max(y,u))
    return area/((r-x)*(t-y)+(v-l)*(w-u)-area)

def score(folder,rows):
    # Only score after all predictions have been produced and sealed.
    with verified(folder/"annotation.zip",LABELS) as archive:
        lines=archive.read("groundtruth.txt").decode("ascii").splitlines()
    if len(lines)!=COUNT:raise ValueError("annotation count")
    visible=hit=wrong=ghost=gaps=returned=0;hidden=waiting=False
    first_hits=[];last_hit=None
    for index,_,region in rows[1:]:
        x,y,w,h=map(float,lines[index-1].split(","))
        if math.isnan(x):
            ghost+=int(region is not None);hidden=True;continue
        if hidden:waiting=True;gaps+=1;hidden=False
        visible+=1
        if region is None:continue
        if iou((x,y,x+w,y+h),region)<.5:wrong+=1;continue
        hit+=1;last_hit=index
        if waiting:
            returned+=1;waiting=False
            first_hits.append([gaps,index])
    return dict(samples=len(rows),annotated=visible,hits=hit,withheld=visible-hit-wrong,
                misplaced=wrong,unlabelled=len(rows)-1-visible,unlabelledBox=ghost,
                returns=gaps,foundAgain=returned,lastHit=last_hit,firstReturnHits=first_hits,
                reasons=Counter(r[1] for r in rows[1:]))

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder",type=Path)
    parser.add_argument("--hz",type=int,choices=(12,30),default=30)
    parser.add_argument("--mode",choices=("visual","recover","both"),default="both")
    args=parser.parse_args()
    paths=["visual","recover"] if args.mode=="both" else [args.mode]
    observations={m:observe(args.folder,m,args.hz) for m in paths}
    for name,(records,diagnostics) in observations.items():
        print(json.dumps(dict(mode=name,hz=args.hz,**score(args.folder,records),**diagnostics)),flush=True)
