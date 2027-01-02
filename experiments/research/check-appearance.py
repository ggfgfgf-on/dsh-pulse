"""Frozen synthetic transfer probe for the appearance encoder. Run from a checkout or a Windows package."""
import json
from pathlib import Path
import runpy
import sys
import time

import cv2
import numpy as np
import torch
from torch.nn import functional as F

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"visual"))
from appearance import encoder, LAYERS
designs=runpy.run_path(str(Path(__file__).with_name("train-appearance.py")))


def reference(images):
    model=json.loads((ROOT/"visual/appearance-v1.json").read_text(encoding="utf8"))
    x=torch.tensor(images).permute(0,3,1,2).float()/127.5-1
    for row,(ch,width,k,s) in zip(model["layers"],LAYERS):
        w=torch.tensor(row["weights"],dtype=torch.float32)*torch.tensor(row["scale"])[:,None]
        b=torch.tensor(row["bias"])
        if k>1:x=F.conv2d(x,w.reshape(width,ch,k,k),b,stride=s,padding=k//2).relu()
        else:x=F.linear(x.flatten(1),w,b)
    return F.normalize(x,dim=1).numpy()


def scores(family,seed):
    gen=designs[family]("cpu",seed);records=[]
    for _ in range(32):
        batch=gen.pair(128)
        pixels=((batch+1)*127.5).round().byte().permute(0,2,3,1).contiguous().numpy()
        z=np.concatenate([encoder().encode(group) for group in np.split(pixels,8)])
        colour=batch.flatten(1);colour=F.normalize(colour-colour.mean(1,keepdims=True),dim=1).numpy()
        def matrix(x):
            q,g=x.reshape(2,8,16,-1)
            return (q@g.transpose(0,2,1)).reshape(-1,16)
        records.append(np.stack((matrix(colour),matrix(z))))
    return np.concatenate(records,axis=1)


def summary(values,threshold=None):
    pos=np.arange(len(values))%16
    true=values[np.arange(len(values)),pos]
    others=values.copy();others[np.arange(len(values)),pos]=-np.inf
    best=others.max(axis=1)
    if threshold is None:threshold=float(np.ceil(np.quantile(best,.995)*100)/100)
    return dict(queries=len(true),correctTop=int(np.sum(true>best)),threshold=threshold,
                verified=int(np.sum((true>=threshold)&(true>best))),
                wrongAccepted=int(np.sum((best>=threshold)&(best>=true))),
                absentAccepted=int(np.sum(best>=threshold)))


if __name__=="__main__":
    torch.set_num_threads(2);cv2.setNumThreads(1);cv2.ocl.setUseOpenCL(False)
    sample=np.random.default_rng(201).integers(0,256,(16,24,32,3),dtype=np.uint8)
    error=float(np.max(np.abs(reference(sample)-encoder().encode(sample))))
    if error>2e-5:raise AssertionError(error)
    timings=[]
    for _ in range(65):
        start=time.perf_counter();encoder().encode(sample[:5]);timings.append((time.perf_counter()-start)*1000)
    print(json.dumps(dict(maxAbsoluteDifference=error,msFiveP50=float(np.median(timings[5:])),msFiveP95=float(np.percentile(timings[5:],95)))),flush=True)
    for family in ("Scenes","ViewScenes"):
        dev=scores(family,49157);calibration=[summary(v) for v in dev]
        print(json.dumps(dict(family=family,split="calibration",pixel=calibration[0],learned=calibration[1])),flush=True)
        held=scores(family,948761);result=[summary(v,p["threshold"]) for v,p in zip(held,calibration)]
        print(json.dumps(dict(family=family,split="held-out",pixel=result[0],learned=result[1])),flush=True)
