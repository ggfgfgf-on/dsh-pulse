"""Frozen instance descriptor. Only numeric int8 weights; no model runtime or I/O beyond the packaged file."""
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path

import cv2
import numpy as np


MODEL_HASH = "64dea42414971d5ba5e88ab158a67d0e0e56d5bb7f9cbf0321a87b73e6f056fe"
LAYERS = ((3,16,5,2),(16,24,3,2),(24,40,3,2),(40,40,3,1),(480,64,1,1))


class Encoder:
    def __init__(self,raw):
        model=json.loads(raw)
        if model["format"]!="pulse-appearance-1" or len(model["layers"])!=len(LAYERS):
            raise ValueError("Unexpected appearance model")
        self.layers=[]
        for layer,(channels,width,k,stride) in zip(model["layers"],LAYERS):
            weight=np.asarray(layer["weights"],dtype=np.float32)
            scale=np.asarray(layer["scale"],dtype=np.float32)
            bias=np.asarray(layer["bias"],dtype=np.float32)
            if (weight.shape!=(width,channels*k*k) or bias.shape!=(width,) or scale.shape!=(width,)
                or not np.all(np.abs(weight)<=127) or not np.all(weight==np.rint(weight))
                or not np.isfinite(scale).all() or not np.isfinite(bias).all() or not np.all(scale>0)):
                raise ValueError("Bad appearance parameters")
            weight*=scale[:,None]
            if k>1:
                weight=weight.reshape(width,channels,k,k).transpose(0,2,3,1).reshape(width,-1)
            self.layers.append((np.ascontiguousarray(weight.T),bias,k,stride))

    def encode(self,patches):
        if not len(patches):return np.empty((0,64),np.float32)
        pixels=np.stack([cv2.resize(im,(32,24),interpolation=cv2.INTER_AREA) for im in patches])
        if pixels.ndim!=4 or pixels.shape[-1]!=3:raise ValueError("BGR patch required")
        x=pixels.astype(np.float32)*(1/127.5)-1
        for weight,bias,k,stride in self.layers[:-1]:
            pad=k//2
            padded=np.pad(x,((0,0),(pad,pad),(pad,pad),(0,0)))
            windows=np.lib.stride_tricks.sliding_window_view(padded,(k,k),axis=(1,2))
            windows=windows[:,::stride,::stride].transpose(0,1,2,4,5,3)
            batch,h,w=windows.shape[:3]
            cols=np.ascontiguousarray(windows).reshape(batch*h*w,-1)
            x=cv2.gemm(cols,weight,1,None,0).reshape(batch,h,w,-1)
            x+=bias;np.maximum(x,0,out=x)
        weight,bias,_,_=self.layers[-1]
        x=cv2.gemm(x.transpose(0,3,1,2).reshape(len(patches),-1),weight,1,None,0)+bias
        return x/np.maximum(np.linalg.norm(x,axis=1,keepdims=True),1e-8)


@lru_cache(maxsize=1)
def encoder():
    path=Path(__file__).with_name("appearance-v1.json")
    with path.open("rb") as stream:raw=stream.read(900001)
    if len(raw)>900000 or sha256(raw.replace(b"\r\n",b"\n")).hexdigest()!=MODEL_HASH:
        raise ValueError("Appearance model integrity check failed")
    return Encoder(raw)
