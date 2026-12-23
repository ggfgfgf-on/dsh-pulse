"""Build paired condition rows; the controller receives only time-aligned sensor arrays."""
import numpy as np
from filter_data import transform,labels,random_path,wrap
MECHANISMS=["clear","stripe","blackout","dropout"];DURATIONS=[0,5,10,20,31]

def make_cases(data,split,external=False):
    n=len(data["age"]);group=[];kind=[];duration=[];onset=[]
    if external:
        # external cache has one row per already-rendered pane and logs truthful stimuli separately
        group=np.arange(n);kind=list(data["mechanism"]);duration=np.asarray(data["duration"]);onset=np.asarray(data["maskStart"])
    else:
        for i in range(n):
            r=np.random.default_rng(int(data["seed"][i])+773)
            start=int(r.integers(8,45))
            for mech in MECHANISMS:
                for dur in DURATIONS:group.append(i);kind.append(mech);duration.append(dur);onset.append(start)
    group=np.asarray(group,int);kind=np.asarray(kind);duration=np.asarray(duration,int);onset=np.asarray(onset,int);m=len(group)
    t=np.arange(64)[None,:];mask=(t>=onset[:,None])&(t<(onset+duration)[:,None])
    z=np.asarray(data["zclean"])[group].copy();contrast=np.asarray(data["contrast"])[group,:,0].copy()
    for i,k in enumerate(kind):
        if k=="stripe":z[i,mask[i]]=data["zstripe"][group[i],mask[i]];contrast[i,mask[i]]=data["contrast"][group[i],mask[i],1]
        elif k=="blackout":z[i,mask[i]]=data["zblack"][group[i],mask[i]];contrast[i,mask[i]]=0
        elif k=="dropout":z[i,mask[i]]=0;contrast[i,mask[i]]=0
        elif k!="clear":raise ValueError(k)
    valid=np.ones((m,64),bool);valid[(kind=="dropout")[:,None]&mask]=False
    cue=np.asarray(data["cue"])[group].astype(bool)&valid
    cue[(kind=="blackout")[:,None]&mask]=False
    age=np.asarray(data["age"])[group].astype(float);phase=np.asarray(data["phase"])[group].astype(float);omega=np.asarray(data["omega"])[group].astype(float)
    view=np.asarray(data["style"])[group];mode=np.asarray(data["mode"])[group]
    raw=data["events"] if isinstance(data["events"],list) else None
    onframes=np.asarray(data["eventOn"]).shape if "eventOn" in data else None
    out=dict(zclean=np.asarray(data["zclean"])[group],z=z,contrast=contrast,available=valid,cue=cue,age=age,phase=phase,omega=omega,group=group,
        mechanism=kind,duration=duration,onset=onset,view=view,mode=mode,events=data.get("events"),style=view)
    return out

def event_list(cases):
    idx=[];start=[];end=[];visible=[]
    for i,row in enumerate(cases["group"]):
        cue=cases["cue"][i];active=np.r_[False,cue,False];edge=np.diff(active.astype(np.int8));lo=np.flatnonzero(edge==1);hi=np.flatnonzero(edge==-1)
        for a,b in zip(lo,hi):
            if a>=64:continue
            idx.append(i);start.append(a);end.append(b);visibility=np.zeros(64,bool);visibility[a:b]=True;visible.append(visibility)
    return dict(row=np.asarray(idx,int),start=np.asarray(start,int),end=np.asarray(end,int),visible=np.stack(visible) if visible else np.zeros((0,64),bool))

def obs_at(cases,row,t,previous_time,last_capture):
    available=cases["available"][row,t];capture=t*16-cases["age"][row,t]
    nextlast=capture if available else last_capture
    age=cases["age"][row,t] if available else t*16-last_capture
    dt=(t-previous_time)*16
    clock=np.array([dt/160,np.clip(age/32,0,32),float(available),np.clip(cases["contrast"][row,t]/1.2,0,1)],np.float32)
    z=cases["z"][row,t].astype(np.float32) if available else np.zeros(48,np.float32)
    return z,clock,nextlast

def score_path(path,cases,events):
    i=events["row"];starts=events["start"];ends=events["end"];ticks=path[i];visible=events["visible"]
    hit=visible[np.arange(len(i))[:,None],ticks]&cases["available"][i[:,None],ticks]
    found=hit.any(1);latency=np.where(found,ticks[np.arange(len(i)),hit.argmax(1)]*16-starts*16,300.)
    assert (latency>=0).all();return latency,~found

def circular(v):return np.abs(np.remainder(v+.5,1.)-.5)
