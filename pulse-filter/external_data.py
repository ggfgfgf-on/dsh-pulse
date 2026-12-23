"""Decode matched own-window captures and cue visibility for audit."""
import gzip,struct,numpy as np
from pathlib import Path
from PIL import Image
MS=np.arange(64)*16
def read_capture(filename):
    groups=[];frameCount=0
    with gzip.open(filename,"rb") as source:
        def get(fmt):
            b=source.read(struct.calcsize("<"+fmt));assert len(b)==struct.calcsize("<"+fmt);return struct.unpack("<"+fmt,b)
        count=get("i")[0]
        for gid in range(count):
            h=get("13i");stored,cadence,style,onset,pa,pb,change,pulse,phaseMilli,l0,l1,l2,l3=h;assert stored==gid and l0==0
            stamp=[];images=[];events=[]
            while True:
                kind=get("B")[0]
                if kind==0:break
                if kind==1:events.append([get("d")[0],1040.])
                elif kind==2:events[-1][1]=get("d")[0]
                else:
                    assert kind==3;start,finish,phase,freq=get("4d");raw=source.read(96*64*4);assert len(raw)==96*64*4
                    image=Image.frombytes("RGBA",(96,64),raw,"raw","BGRA").convert("RGB");images.append(np.asarray(image));stamp.append((start,finish,phase,freq));frameCount+=1
            stamp=np.asarray(stamp);image=np.stack(images);assert len(stamp)>=38 and np.all(np.diff(stamp[:,1])>0) and len(events)>=3
            indices=np.searchsorted(stamp[:,1],MS,side="right")-1;have=indices>=0;ix=np.clip(indices,0,len(stamp)-1);captureStart=stamp[ix,0]
            age=(MS-captureStart).astype(np.float32);age[~have]=0;durations=[0,l1,l2,l3];lanes=[]
            for lane,mechanism in enumerate(["clear","stripe","blackout","dropout"]):
                x=lane%2*48;y=lane//2*32;rgb=image[ix,y:y+32,x:x+48].copy();rgb[~have]=0
                available=have.copy();inside=(MS>=onset)&(MS<onset+durations[lane])
                if mechanism=="dropout":available[inside]=False;rgb[inside]=0
                pixels=rgb[:,np.array([17,18,19,20,21]),np.array([22,22,22,22,22])].astype(int)
                center=rgb[:,19,24].astype(np.int32);light=(center[:,1]>135)&((center[:,1]-center[:,0])>48)&available
                if mechanism=="blackout":light[inside]=False
                obsEvents=[]
                for start,end in events:
                    if start>1008:continue
                    vis=(MS>=start)&(MS<end)&light;obsEvents.append((start,end,vis.copy()))
                luminance=(.2126*rgb[...,0]+.7152*rgb[...,1]+.0722*rgb[...,2]).astype(np.float32)
                contrast=luminance[:,0:12].std(axis=(1,2))/40
                lanes.append(dict(rgb=rgb,available=available,age=age.copy(),phase=stamp[ix,2].astype(np.float32),
                    omega=(1000/stamp[ix,3]).astype(np.float32),contrast=contrast,events=obsEvents,group=gid,mode=cadence,style=style,
                    mechanism=mechanism,duration=durations[lane],onset=onset,periodA=pa,periodB=pb,transition=change))
            groups.append(lanes)
    return groups,frameCount
