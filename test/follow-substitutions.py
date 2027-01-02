"""Offline substitution controls. Optionally pass a previous Pulse directory for a paired comparison."""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

root=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"visual"))
from recovery import Recovery

cv2.setNumThreads(1)


def sample(seed,kind,x):
    rng=np.random.default_rng(seed);img=np.full((190,320,3),52,np.uint8)
    levels=rng.integers(40,201,(9,13,3),dtype=np.uint8)
    crop=cv2.resize(levels,(66,48),interpolation=cv2.INTER_LINEAR)
    if kind=="empty":return img
    if kind=="replace":crop=255-crop
    if kind=="family":
        crop=crop.copy();crop[12:40,18:55]=cv2.resize(rng.integers(28,211,(4,6,3),dtype=np.uint8),(37,28))
    if kind=="recolor":crop=crop[:,:,::-1]
    if kind!="seed":crop=cv2.convertScaleAbs(crop,alpha=.93,beta=17)
    img[50:98,x:x+66]=crop
    if kind=="pair":img[120:168,215:281]=crop
    return img


def observe(seed,kind):
    seedimg=sample(seed,"seed",20);tr=Recovery([62,263,269,516])
    for j in range(12):tr.step(seedimg,j*80)
    for j in range(12,40):
        missing=tr.step(sample(seed,"empty",0),j*80)
        if missing["region"] is not None:raise AssertionError("reported while hidden")
    result=[]
    for j in range(40,58):
        img=sample(seed,kind,80+j);z=tr.step(img,j*80)["region"]
        if z is not None:
            if kind=="same" and abs((z[0]+z[2])*.16-(113+j))>8:raise AssertionError("incorrect centre")
            result.append(j-40)
    return result

for name,seeds in (("development",range(98101,98133)),("fresh",range(752701,752717))):
    for kind in ("same","empty","pair","replace","recolor","family"):
        runs=[observe(k,kind) for k in seeds]
        print(json.dumps(dict(split=name,kind=kind,n=len(runs),
                              accepted=sum(bool(x) for x in runs),visible=sum(map(len,runs)))),flush=True)
