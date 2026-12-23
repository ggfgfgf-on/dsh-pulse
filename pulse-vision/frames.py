"""Episode construction and independent captures. The policy only receives RGB and capture age."""
import sys,json,hashlib,os,math,time,struct,gzip
from pathlib import Path
import numpy as np
import torch
P=json.loads(Path("plan.json").read_text(encoding="utf8"));T=64;L=12;G=np.arange(2,9);ms=np.arange(T)*16
def sha(name):return hashlib.sha256(Path(name).read_bytes()).hexdigest()
def read(name):return json.loads(Path(name).read_text(encoding="utf8"))
def dump(name,o):
    path=Path(name);path.parent.mkdir(exist_ok=True,parents=True);tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(o,indent=2,allow_nan=False),encoding="utf8");tmp.replace(path)
def legal(t,j):
    steps=L-1-j;end=t[:,None]+G;return (end+steps*2<=63)&(end+steps*8>=63)
def snap(want,t,j):return G[np.argmin(np.where(legal(t,j),abs(G-want[:,None]),1e8),axis=1)]
def sensor_data(rows):
    return {k:np.stack([r[k] for r in rows]) for k in ("rgb","age")}
def truth(rows):
    vals=[(i,s,e,det) for i,r in enumerate(rows) for s,e,det in r["events"] if s<=1008]
    return np.array([z[0] for z in vals]),np.array([z[1] for z in vals]),np.stack([z[3] for z in vals])
def measure(path,y):
    idx,on,found=y;candidate=path[idx];timing=found[np.arange(len(idx))[:,None],candidate];good=timing.any(1)
    cost=np.where(good,16*candidate[np.arange(len(idx)),timing.argmax(1)]-on,300.)
    assert np.all(cost>=0);return cost,~good

def oscillator(seed,mode):
    r=np.random.default_rng(seed);i=r.integers
    a,b=int(i(119,152)),int(i(203,252));change=i(361,650);delta=i(40,85)
    if r.random()<.5:a,b=b,a
    if mode==0:a=b=i(130,243)
    phase=r.uniform(.01,.94);period=a;events=[];ph=[]
    # Snapshot starts 1..14 ms before the candidate tick; no future visual is allowed.
    age=i(2,15,T);age[0]=-1;capture=ms-age;capture[0]=0
    for step in range(1025):
        if mode==1 and step>=change:period=b
        if mode==2:period=a+(b-a)*step/1024
        if step>0:phase+=1/period
        if phase>=1:
            phase-=1;events.append((step,step+delta))
            if mode==3:period=i(120,250)
        ph.append(phase)
    phase=np.asarray(ph)[capture];phase[0]=0;lamps=np.zeros(T,bool);signals=[]
    for s,e in events:
        observed=(capture>=s)&(capture<e);lamps|=observed
        if s<=1008:signals.append((s,e,observed&(ms<e)))
    return dict(phase=phase,light=lamps,age=age.astype(np.float32),events=signals)
def paint(trace,seed,view):
    # Palette, short rail, mask and row are independent of phase and period.
    r=np.random.default_rng(seed);integer=r.integers
    bg=np.array([25,32,43]);track=bg;bar=np.array([70,130,180]);y=1;h=5;w=46;x=1;block=0
    if view!="original":
        w=int(integer(25,44));x=int(integer(1,48-w));h=int(integer(3,6));y=int(r.choice([0,2,4,6,24,27] if view=="mixed" else [8,26,28]));h=min(h,32-y)
        if view=="mixed":
            bright=r.random()<.4;bg=integer(193,250,3) if bright else integer(8,56,3)
            track=np.clip(bg+(-1 if bright else 1)*integer(18,56),0,255)
            bar=integer(15,110,3) if bright else integer(118,236,3)
            if r.random()<.18:block=int(.16*w)
        elif view in ("relocated","occluded"):
            track=np.array([56,62,73]);bar=np.array([70,130,180]) if view=="relocated" else np.array([217,148,60])
            if view=="occluded":block=int(w*.25)
        elif view=="recolor":bg=np.array([242,236,225]);track=np.array([203,196,185]);bar=np.array([118,29,88])
    canvas=np.empty((T,32,48,3),np.uint8);canvas[:]=bg
    canvas[:,12:14,2:11]=[47,79,79];canvas[:,16:17,2:7]=[105,105,105]
    if view=="mixed":
        for j in range(int(integer(4))):
            k=int(integer(12,24));canvas[:,k:k+1,30:30+int(integer(4,16))]=integer(38,190,3)
    fraction=np.clip(trace["phase"][:,None]*w-np.arange(w),0,1)
    fill=track[None,None,:]+fraction[:,:,None]*(bar-track)[None,None,:]
    canvas[:,y:y+h,x:x+w]=fill[:,None,:,:].round().astype(np.uint8)
    if block:
        where=x+int(w*r.uniform(.2,.48));canvas[:,y:y+h,where:where+block]=bg
    canvas[:,16:22,16:34]=[47,79,79];canvas[trace["light"],16:22,16:34]=[60,179,113]
    canvas[0]=31
    return canvas
def synth(split,variant="mixed"):
    assert split in ["train","validation","test"]
    if split=="test":assert Path("locked.json").exists()
    spec=P[split];rows=[]
    for i in range(spec["groups"]):
        tr=oscillator(spec["seed"]+i,i%4)
        views=[variant] if split=="train" else P["views"]
        for view in views:
            rows.append({**tr,"rgb":paint(tr,10000000+spec["seed"]+i,view),"group":i,"mode":i%4,"view":view})
    return rows

def external():
    assert Path("locked.json").is_file();rows=[];total=0
    with gzip.open("external.gz","rb") as f:
        def get(fmt):return struct.unpack("<"+fmt,f.read(struct.calcsize("<"+fmt)))
        n=get("i")[0];assert n==P["external"]["groups"]
        for group in range(n):
            gid,mode,a,b,change,width,bw,yy,xx=get("9i");assert gid==group
            events=[];frames=[];times=[]
            while True:
                kind=get("B")[0]
                if kind==0:break
                if kind==1:events.append([get("d")[0],1040.])
                elif kind==2:events[-1][1]=get("d")[0]
                else:
                    assert kind==3;times.append(get("dd"));frames.append(np.frombuffer(f.read(96*64*4),np.uint8).reshape(64,96,4)[:,:,:3][:,:,::-1])
            frames=np.stack(frames);times=np.array(times);total+=len(frames);assert np.all(np.diff(times[:,1])>0)
            ix=np.searchsorted(times[:,1],ms,side="right")-1;ok=ix>=0;age=(ms-times[ix,0]).astype(np.float32);age[~ok]=-1
            assert (times[ix[ok],1]<=ms[ok]).all()
            for j,view in enumerate(P["views"]):
                y=j//2*32;x=j%2*48;image=frames[ix,y:y+32,x:x+48].copy();image[~ok]=31
                indicator=image[:,19,24].astype(int);lit=(indicator[:,1]>135)&(indicator[:,1]-indicator[:,0]>48)
                signals=[(s,e,ok&lit&(times[ix,0]>=s)&(ms<e)) for s,e in events if s<=1008]
                rows.append(dict(rgb=image,age=age.copy(),group=group,mode=mode,view=view,events=signals,change=change))
        assert f.read(1)==b""
    return rows,total
